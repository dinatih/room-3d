import * as THREE from 'three';
import { CC3_TO_MIXAMO } from './boneMappings';
import { getDepth } from './hairChain';
import { resolveTargetBoneName } from './boneResolver';
import { buildFingerRestFrames } from './fingerRestFrames';
import { retargetH2Clip } from './unitreeH2Retarget';
import { bakeFootContacts } from './footContacts';
import { groundWalkClip } from './walkGrounding';
import { ANIMATION_WALK_SPEEDS } from '../ai/agent/agentWalkAnimations';
import { isSeatedInterXClip } from '../animations/interxSeatedDuos';

// Sternoclavicular joint anatomical depression limit from neutral/T-pose (~5°; blocked by the 1st rib).
// Excessive clavicle depression authored on CC4/Mixamo rigs collapses shoulders on external characters,
// so depression beyond this limit is smoothly compressed and transferred verbatim into LeftArm/RightArm.
const MAX_CLAVICLE_DEPRESSION_RAD = THREE.MathUtils.degToRad(5);

function resolveSourceBaseName(boneFull: string): string {
  const mapped = CC3_TO_MIXAMO[boneFull] ? 'mixamorig:' + CC3_TO_MIXAMO[boneFull] : boneFull;
  const match = mapped.match(/mixamorig[:_]?(.+)/i);
  return match ? match[1] : '';
}

function limitClavicleDepression(deltaQ: THREE.Quaternion, restDir: THREE.Vector3): THREE.Quaternion {
  const restElev = Math.atan2(restDir.y, Math.hypot(restDir.x, restDir.z));
  const rawDir = restDir.clone().applyQuaternion(deltaQ);
  const rawHoriz = Math.hypot(rawDir.x, rawDir.z);
  const rawElev = Math.atan2(rawDir.y, rawHoriz);
  const depression = restElev - rawElev;
  if (depression <= 0 || rawHoriz < 1e-5) {
    return deltaQ.clone();
  }
  const keptDepression = depression / (1 + depression / MAX_CLAVICLE_DEPRESSION_RAD);
  const keptElev = restElev - keptDepression;
  const cosKept = Math.cos(keptElev);
  const keptDir = new THREE.Vector3(
    (rawDir.x / rawHoriz) * cosKept,
    Math.sin(keptElev),
    (rawDir.z / rawHoriz) * cosKept
  );
  return new THREE.Quaternion().setFromUnitVectors(rawDir.normalize(), keptDir).multiply(deltaQ);
}

function subsampleTrackTo30Fps(track: THREE.KeyframeTrack): THREE.KeyframeTrack {
  const times = track.times;
  const numFrames = times.length;
  if (numFrames <= 4) {
    const cl = track.clone();
    cl.times = new Float32Array(times);
    cl.values = new Float32Array(track.values);
    return cl;
  }

  const duration = times[numFrames - 1] - times[0];
  if (duration <= 0) {
    const cl = track.clone();
    cl.times = new Float32Array(times);
    cl.values = new Float32Array(track.values);
    return cl;
  }

  const fps = (numFrames - 1) / duration;
  if (fps <= 40) {
    const cl = track.clone();
    cl.times = new Float32Array(times);
    cl.values = new Float32Array(track.values);
    return cl;
  }

  const stride = Math.round(fps / 30);
  if (stride <= 1) {
    const cl = track.clone();
    cl.times = new Float32Array(times);
    cl.values = new Float32Array(track.values);
    return cl;
  }

  const valueSize = track.getValueSize ? track.getValueSize() : (track.values.length / numFrames);
  const selectedIndices: number[] = [];
  for (let i = 0; i < numFrames - 1; i += stride) {
    selectedIndices.push(i);
  }
  selectedIndices.push(numFrames - 1);

  const newTimes = new Float32Array(selectedIndices.length);
  const newValues = new Float32Array(selectedIndices.length * valueSize);
  for (let k = 0; k < selectedIndices.length; k++) {
    const idx = selectedIndices[k];
    newTimes[k] = times[idx];
    const srcOffset = idx * valueSize;
    const dstOffset = k * valueSize;
    for (let s = 0; s < valueSize; s++) {
      newValues[dstOffset + s] = track.values[srcOffset + s];
    }
  }

  const cl = track.clone();
  cl.times = newTimes;
  cl.values = newValues;
  return cl;
}

// Anatomical swing-twist ratios matching the empirical Sims 4 auRig twist curves
// (used to synthesize smooth anti-candy-wrapper twist tracks on Mixamo/Inter-X/CC4 clips
// that do not author explicit twist channels).
const PROCEDURAL_TWIST_SPECS: ReadonlyArray<{
  twistBase: string;
  driverBase: string;
  axisChildBase: string;
  mode: 'parent' | 'child';
  ratio: number;
}> = [
  { twistBase: 'LeftArmTwist',      driverBase: 'LeftArm',     axisChildBase: 'LeftForeArm', mode: 'parent', ratio: -0.65 },
  { twistBase: 'RightArmTwist',     driverBase: 'RightArm',    axisChildBase: 'RightForeArm', mode: 'parent', ratio: -0.65 },
  { twistBase: 'LeftForeArmTwist',  driverBase: 'LeftHand',    axisChildBase: 'LeftHand',    mode: 'child',  ratio:  0.50 },
  { twistBase: 'RightForeArmTwist', driverBase: 'RightHand',   axisChildBase: 'RightHand',   mode: 'child',  ratio:  0.50 },
  { twistBase: 'LeftUpLegTwist',    driverBase: 'LeftUpLeg',   axisChildBase: 'LeftLeg',     mode: 'parent', ratio: -0.75 },
  { twistBase: 'RightUpLegTwist',   driverBase: 'RightUpLeg',  axisChildBase: 'RightLeg',    mode: 'parent', ratio: -0.75 },
];

const FACIAL_MOUTH_CORNER_MIRROR: Record<string, string> = {
  FaceLeftMouth: 'head_lip_lower_left_2',
  FaceRightMouth: 'head_lip_lower_right_2',
};

// Skin-surface displacement conservation ratio (w_sims4 / w_lara_native) measured on
// sims4_real_sim.glb vs lara_native.glb: Sims 4 auRig distributes facial weights diffusely
// across multiple CAS bones (max_w 0.30–0.51 on brows/cheeks), whereas Lara Native binds
// facial vertices more tightly (max_w 0.60–0.94).
const FACIAL_SKIN_WEIGHT_RATIO: Record<string, number> = {
  FaceLeftInBrow: 0.40,
  FaceRightInBrow: 0.40,
  FaceLeftMidBrow: 0.41,
  FaceRightMidBrow: 0.41,
  FaceLeftOutBrow: 0.55,
  FaceRightOutBrow: 0.55,
  FaceLeftCheek: 0.45,
  FaceRightCheek: 0.45,
  FaceUpLip: 0.55,
  FaceLeftUpLip: 0.55,
  FaceRightUpLip: 0.55,
  FaceLeftMouth: 0.78,
  FaceRightMouth: 0.78,
  FaceLoLip: 0.77,
  FaceLeftLoLip: 0.77,
  FaceRightLoLip: 0.77,
};

function extractSignedTwistAngle(qDelta: THREE.Quaternion, unitAxis: THREE.Vector3): number {
  const proj = qDelta.x * unitAxis.x + qDelta.y * unitAxis.y + qDelta.z * unitAxis.z;
  const w = qDelta.w;
  const norm = Math.hypot(proj, w);
  if (norm < 1e-8) return 0;
  let angle = 2 * Math.atan2(proj / norm, w / norm);
  if (angle > Math.PI) angle -= 2 * Math.PI;
  if (angle < -Math.PI) angle += 2 * Math.PI;
  return angle;
}

function synthesizeProceduralTwistTracks(
  targetInstance: THREE.Object3D,
  tracks: THREE.KeyframeTrack[],
  sourceHairMap: Map<string, string>,
): void {
  const existingNames = new Set(tracks.map(t => t.name));
  for (const spec of PROCEDURAL_TWIST_SPECS) {
    const twistName = resolveTargetBoneName(targetInstance, spec.twistBase, sourceHairMap);
    if (!twistName || existingNames.has(`${twistName}.quaternion`)) continue;

    const twistBone = targetInstance.getObjectByName(twistName) as any;
    const driverName = resolveTargetBoneName(targetInstance, spec.driverBase, sourceHairMap);
    const axisChildName = resolveTargetBoneName(targetInstance, spec.axisChildBase, sourceHairMap);
    if (!twistBone?.restLocalQuaternion || !driverName || !axisChildName) continue;

    const driverTrack = tracks.find(t => t.name === `${driverName}.quaternion`);
    if (!driverTrack) continue;

    const driverBone = targetInstance.getObjectByName(driverName) as any;
    const axisChildBone = targetInstance.getObjectByName(axisChildName) as any;
    if (!driverBone?.restLocalQuaternion || !axisChildBone) continue;

    // Limb axis in the twist bone's parent frame (i.e. LeftArm / LeftForeArm / LeftUpLeg local frame)
    const axisVec: THREE.Vector3 = (axisChildBone.defaultPosition ?? axisChildBone.position).clone();
    if (axisVec.lengthSq() < 1e-10) continue;
    const axisInTwistParent = axisVec.normalize();

    // Driver bone twist axis in driver's local rest frame
    const driverRestInv = driverBone.restLocalQuaternion.clone().invert();
    const axisInDriverLocal = spec.mode === 'parent'
      ? axisInTwistParent.clone()
      : axisInTwistParent.clone().applyQuaternion(driverRestInv).normalize();

    // Twist axis in the twist bone's own local rest frame
    const twistRestLocal: THREE.Quaternion = twistBone.restLocalQuaternion.clone();
    const axisInTwistLocal = axisInTwistParent.clone().applyQuaternion(twistRestLocal.clone().invert()).normalize();

    const frameCount = driverTrack.times.length;
    const values = new Float32Array(frameCount * 4);
    const qDriver = new THREE.Quaternion();
    const qDelta = new THREE.Quaternion();
    const qAxial = new THREE.Quaternion();
    const qOut = new THREE.Quaternion();
    const fullTurn = 2 * Math.PI;
    let previousTwist = 0;

    for (let j = 0; j < frameCount; j++) {
      qDriver.set(
        driverTrack.values[4 * j],
        driverTrack.values[4 * j + 1],
        driverTrack.values[4 * j + 2],
        driverTrack.values[4 * j + 3],
      );
      qDelta.copy(driverRestInv).multiply(qDriver).normalize();
      const signedTwist = extractSignedTwistAngle(qDelta, axisInDriverLocal);
      // Keep consecutive samples on the same angular branch before scaling the twist.
      const twist = signedTwist + fullTurn * Math.round((previousTwist - signedTwist) / fullTurn);
      previousTwist = twist;
      qAxial.setFromAxisAngle(axisInTwistLocal, twist * spec.ratio);
      qOut.copy(twistRestLocal).multiply(qAxial).normalize();

      if (j > 0) {
        const dot =
          values[4 * (j - 1)] * qOut.x +
          values[4 * (j - 1) + 1] * qOut.y +
          values[4 * (j - 1) + 2] * qOut.z +
          values[4 * (j - 1) + 3] * qOut.w;
        if (dot < 0) {
          qOut.x = -qOut.x;
          qOut.y = -qOut.y;
          qOut.z = -qOut.z;
          qOut.w = -qOut.w;
        }
      }
      values[4 * j] = qOut.x;
      values[4 * j + 1] = qOut.y;
      values[4 * j + 2] = qOut.z;
      values[4 * j + 3] = qOut.w;
    }

    tracks.push(new THREE.QuaternionKeyframeTrack(`${twistName}.quaternion`, new Float32Array(driverTrack.times), values));
    existingNames.add(`${twistName}.quaternion`);
  }
}

export function retargetClip(rawClip: THREE.AnimationClip, targetInstance: THREE.Object3D, animScene: THREE.Object3D | undefined, rootMotionSpace?: 'world-meters' | 'rest-meters', supportBone: 'ToeBase' | 'Foot' = 'ToeBase'): THREE.AnimationClip {
  if (targetInstance.getObjectByName('H2')?.userData.h2MotionDriver) {
    return retargetH2Clip(rawClip, targetInstance, animScene, rootMotionSpace, retargetClip);
  }
  const animBones: Record<string, any> = {};
  const sourceHairMap = new Map<string, string>();
  const isSims4BedDuo = /(?:^|\/)a2a_bed_/i.test(rawClip.name);

  if (animScene) {
    animScene.updateMatrixWorld(true);

    // Auto T-pose correction for A-pose models (like CC3/CC4)
    // We adjust the rest pose of the arms in animScene so it aligns with standard Mixamo T-pose.
    animScene.traverse((c: any) => {
      if (c.isBone) {
        let name = c.name;
        if (CC3_TO_MIXAMO[name]) name = CC3_TO_MIXAMO[name];
        const match = name.match(/mixamorig[:_]?(.+)/i);
        const baseName = match ? match[1] : name;
        if (baseName === 'LeftArm' || baseName === 'RightArm') {
          const wQ = c.getWorldQuaternion(new THREE.Quaternion());
          const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(wQ);
          // If the arm is pointing downwards (dir.y < -0.1), it's an A-pose.
          if (dir.y < -0.1) {
            const targetDir = name === 'LeftArm' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-1, 0, 0);
            const offsetQ = new THREE.Quaternion().setFromUnitVectors(dir.normalize(), targetDir);
            const pWQ = c.parent ? c.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
            const newWorldQ = offsetQ.clone().multiply(wQ);
            c.quaternion.copy(pWQ.invert().multiply(newWorldQ));
          }
        }
      }
    });
    // Update matrices again after our corrections
    animScene.updateMatrixWorld(true);

    const sourceHairBones: Array<{ bone: THREE.Object3D; baseName: string; depth: number }> = [];
    animScene.traverse(c => {
      if ((c as any).isBone) {
        const nameLower = (c.name || '').toLowerCase();
        if (nameLower.includes('hair') || nameLower.includes('ponytail')) {
          const match = c.name.match(/mixamorig[:_]?(.+)/i);
          const base = match ? match[1] : c.name;
          sourceHairBones.push({ bone: c, baseName: base, depth: getDepth(c) });
        }
      }
    });
    sourceHairBones.sort((a, b) => a.depth - b.depth);
    sourceHairBones.forEach((hb, idx) => {
      sourceHairMap.set(hb.baseName.toLowerCase(), `hair_${idx + 1}`);
    });

    animScene.traverse((c: any) => {
      if (c.isBone) {
        let name = c.name;
        if (CC3_TO_MIXAMO[name]) name = 'mixamorig:' + CC3_TO_MIXAMO[name];
        const match = name.match(/mixamorig[:_]?(.+)/i);
        if (match) {
          animBones[match[1]] = {
            restWorldQuaternion: c.getWorldQuaternion(new THREE.Quaternion()),
            restLocalQuaternion: c.quaternion.clone(),
            parentRestWorldQuaternion: c.parent ? c.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion(),
            defaultPosition: c.position.clone(),
            bone: c
          };
        } else if (name.toLowerCase() === 'cc_base_boneroot' || name.toLowerCase() === 'rootjoint') {
          animBones['RootJoint'] = {
            restWorldQuaternion: c.getWorldQuaternion(new THREE.Quaternion()),
            restLocalQuaternion: c.quaternion.clone(),
            parentRestWorldQuaternion: c.parent ? c.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion(),
            defaultPosition: c.position.clone(),
            bone: c
          };
        }
      }
    });
  }

  // Clone tracks and reduce high frame rates, except authored support bakes
  // whose interpolation accuracy depends on retaining the source sampling.
  const clonedTracks: THREE.KeyframeTrack[] = [];
  for (const track of rawClip.tracks) {
    clonedTracks.push(animScene?.userData.animationSampling === 'source' ? track.clone() : subsampleTrackTo30Fps(track));
  }
  const workingClip = new THREE.AnimationClip(rawClip.name, rawClip.duration, clonedTracks);

  const ccRoot = animScene?.getObjectByName('CC_Base_BoneRoot');
  const ccPositionScale = ccRoot?.parent?.getWorldScale(new THREE.Vector3()).x;

  // Character Creator units come from the GLB transform, including tiny
  // root movements that cannot be identified by their numerical magnitude.
  for (const track of workingClip.tracks) {
    if (track.name.endsWith('.position')) {
      if (ccPositionScale !== undefined) {
        for (let i = 0; i < track.values.length; i++) track.values[i] *= ccPositionScale;
        continue;
      }
      // Find the maximum absolute value in the track to determine if it's in cm
      let maxVal = 0;
      for (let i = 0; i < track.values.length; i++) {
        if (Math.abs(track.values[i]) > maxVal) {
          maxVal = Math.abs(track.values[i]);
        }
      }
      
      // If the track has values > 5.0, it's almost certainly in centimeters
      if (maxVal > 5.0) {
        for (let i = 0; i < track.values.length; i++) {
          track.values[i] *= 0.01;
        }
      }
    }
  }

  // Combine rootjoint and hips rotations
  const rootRotTrackIndex = workingClip.tracks.findIndex(t => (t.name.toLowerCase().includes('rootjoint') || t.name.toLowerCase().includes('cc_base_boneroot')) && t.name.endsWith('.quaternion'));
  const hipsRotTrackIndex = workingClip.tracks.findIndex(t => (t.name.toLowerCase().includes('hips') || t.name.toLowerCase().includes('hip') || t.name.toLowerCase().includes('pelvis')) && t.name.endsWith('.quaternion') && !(t.name.toLowerCase().includes('rootjoint') || t.name.toLowerCase().includes('cc_base_boneroot')));

  const evaluateQuaternionTrack = (track: THREE.KeyframeTrack, t: number): THREE.Quaternion => {
    const trackTimes = track.times;
    const trackValues = track.values;
    if (t <= trackTimes[0]) {
      return new THREE.Quaternion(trackValues[0], trackValues[1], trackValues[2], trackValues[3]);
    }
    if (t >= trackTimes[trackTimes.length - 1]) {
      const idx = (trackTimes.length - 1) * 4;
      return new THREE.Quaternion(trackValues[idx], trackValues[idx+1], trackValues[idx+2], trackValues[idx+3]);
    }
    let i = 0;
    while (i < trackTimes.length - 1 && trackTimes[i+1] < t) {
      i++;
    }
    const t0 = trackTimes[i];
    const t1 = trackTimes[i+1];
    const alpha = (t - t0) / (t1 - t0);
    const q0 = new THREE.Quaternion(trackValues[4*i], trackValues[4*i+1], trackValues[4*i+2], trackValues[4*i+3]);
    const q1 = new THREE.Quaternion(trackValues[4*(i+1)], trackValues[4*(i+1)+1], trackValues[4*(i+1)+2], trackValues[4*(i+1)+3]);
    return q0.slerp(q1, alpha);
  };

  if (rootRotTrackIndex !== -1) {
    const rootRotTrack = workingClip.tracks[rootRotTrackIndex];
    if (hipsRotTrackIndex !== -1) {
      const hipsRotTrack = workingClip.tracks[hipsRotTrackIndex];
      const timesSet = new Set<number>([...rootRotTrack.times, ...hipsRotTrack.times]);
      const times = Array.from(timesSet).sort((a, b) => a - b);
      const values = new Float32Array(times.length * 4);

      for (let i = 0; i < times.length; i++) {
        const t = times[i];
        const qRoot = evaluateQuaternionTrack(rootRotTrack, t);
        const qHips = evaluateQuaternionTrack(hipsRotTrack, t);
        
        // The true world rotation of the hips is the parent's world rotation * local rotation
        const qCombined = qRoot.clone().multiply(qHips);
        
        values[4*i] = qCombined.x;
        values[4*i+1] = qCombined.y;
        values[4*i+2] = qCombined.z;
        values[4*i+3] = qCombined.w;
      }
      
      const newHipsRotTrack = new THREE.QuaternionKeyframeTrack('mixamorig:Hips.quaternion', new Float32Array(times), values);
      workingClip.tracks.splice(hipsRotTrackIndex, 1, newHipsRotTrack);
      
      const updatedRootRotTrackIndex = workingClip.tracks.indexOf(rootRotTrack);
      if (updatedRootRotTrackIndex !== -1) {
        workingClip.tracks.splice(updatedRootRotTrackIndex, 1);
      }
    } else {
      rootRotTrack.name = 'mixamorig:Hips.quaternion';
    }
  }

  // Combine rootjoint and hips positions
  const rootPosTrackIndex = workingClip.tracks.findIndex(t => (t.name.toLowerCase().includes('rootjoint') || t.name.toLowerCase().includes('cc_base_boneroot')) && t.name.endsWith('.position'));
  const hipsPosTrackIndex = workingClip.tracks.findIndex(t => (t.name.toLowerCase().includes('hips') || t.name.toLowerCase().includes('hip') || t.name.toLowerCase().includes('pelvis') || t.name.toLowerCase().endsWith('hips.position')) && t.name.endsWith('.position') && !(t.name.toLowerCase().includes('rootjoint') || t.name.toLowerCase().includes('cc_base_boneroot')));

  if (rootPosTrackIndex !== -1) {
    const rootPosTrack = workingClip.tracks[rootPosTrackIndex];
    let hipsPosTrack = hipsPosTrackIndex !== -1 ? workingClip.tracks[hipsPosTrackIndex] : null;
    
    // If the animation doesn't have a hips position track (e.g. Miley animations where all translation is on root),
    // create a static one from the default position so we can still combine them.
    if (!hipsPosTrack && animBones['Hips']) {
      const defPos = animBones['Hips'].defaultPosition.clone();
      // Ensure it's in meters if it came from CC4 (centimeters)
      if (defPos.length() > 5.0) defPos.multiplyScalar(0.01);
      hipsPosTrack = new THREE.VectorKeyframeTrack(
        'mixamorig:Hips.position',
        [0],
        [defPos.x, defPos.y, defPos.z]
      );
    }

    if (hipsPosTrack) {
      const rootRotTrack = rawClip.tracks.find(t => (t.name.toLowerCase().includes('rootjoint') || t.name.toLowerCase().includes('cc_base_boneroot')) && t.name.endsWith('.quaternion'));
      if (rootRotTrack) {
        const posTimes = rootPosTrack.times;
        const posValues = new Float32Array(posTimes.length * 3);

        const evaluateVectorTrack = (track: THREE.KeyframeTrack, t: number): THREE.Vector3 => {
          const trackTimes = track.times;
          const trackValues = track.values;
          if (t <= trackTimes[0]) return new THREE.Vector3(trackValues[0], trackValues[1], trackValues[2]);
          if (t >= trackTimes[trackTimes.length - 1]) {
            const idx = (trackTimes.length - 1) * 3;
            return new THREE.Vector3(trackValues[idx], trackValues[idx+1], trackValues[idx+2]);
          }
          let i = 0;
          while (i < trackTimes.length - 1 && trackTimes[i+1] < t) i++;
          const alpha = (t - trackTimes[i]) / (trackTimes[i+1] - trackTimes[i]);
          const v0 = new THREE.Vector3(trackValues[3*i], trackValues[3*i+1], trackValues[3*i+2]);
          const v1 = new THREE.Vector3(trackValues[3*(i+1)], trackValues[3*(i+1)+1], trackValues[3*(i+1)+2]);
          return v0.lerp(v1, alpha);
        };
        const evaluateQuaternionTrack = (track: THREE.KeyframeTrack, t: number): THREE.Quaternion => {
          const trackTimes = track.times;
          const trackValues = track.values;
          if (t <= trackTimes[0]) return new THREE.Quaternion(trackValues[0], trackValues[1], trackValues[2], trackValues[3]);
          if (t >= trackTimes[trackTimes.length - 1]) {
            const idx = (trackTimes.length - 1) * 4;
            return new THREE.Quaternion(trackValues[idx], trackValues[idx+1], trackValues[idx+2], trackValues[idx+3]);
          }
          let i = 0;
          while (i < trackTimes.length - 1 && trackTimes[i+1] < t) i++;
          const alpha = (t - trackTimes[i]) / (trackTimes[i+1] - trackTimes[i]);
          const q0 = new THREE.Quaternion(trackValues[4*i], trackValues[4*i+1], trackValues[4*i+2], trackValues[4*i+3]);
          const q1 = new THREE.Quaternion(trackValues[4*(i+1)], trackValues[4*(i+1)+1], trackValues[4*(i+1)+2], trackValues[4*(i+1)+3]);
          return q0.slerp(q1, alpha);
        };

        const pRootRest = evaluateVectorTrack(rootPosTrack, posTimes[0]);

        for (let i = 0; i < posTimes.length; i++) {
          const t = posTimes[i];
          const pRoot = evaluateVectorTrack(rootPosTrack, t);
          const pHips = evaluateVectorTrack(hipsPosTrack, t);
          const qRoot = evaluateQuaternionTrack(rootRotTrack, t);
          
          // pRoot is in CC4 world space (Y-up). pHips is in CC4 root space (Z-up).
          // 1. Convert hips to Y-up world space:
          const pHipsWorld = pHips.clone().applyQuaternion(qRoot);
          
          // 2. Add root motion delta (also in Y-up world space)
          const pRootDelta = pRoot.clone().sub(pRootRest);
          const pFinalWorld = pRootDelta.add(pHipsWorld);
          
          // We leave it in world space because the generic loop will apply P_src (Identity) and P_tgt_inv (+90 X) 
          // to correctly project it onto the target bone.
          
          posValues[3*i] = pFinalWorld.x;
          posValues[3*i+1] = pFinalWorld.y;
          posValues[3*i+2] = pFinalWorld.z;
        }
        
        const newHipsPosTrack = new THREE.VectorKeyframeTrack('mixamorig:Hips.position', new Float32Array(posTimes), posValues);
        if (hipsPosTrackIndex !== -1) {
          workingClip.tracks.splice(hipsPosTrackIndex, 1, newHipsPosTrack);
        } else {
          workingClip.tracks.push(newHipsPosTrack);
        }
        
        const updatedRootPosTrackIndex = workingClip.tracks.indexOf(rootPosTrack);
        if (updatedRootPosTrackIndex !== -1) {
          workingClip.tracks.splice(updatedRootPosTrackIndex, 1);
        }
      }
    }
  }

  // Determine height translations scale multiplier dynamically
  let srcHipsDefaultY = 0.991;
  let computedHipsRatio = 100.0;
  for (const tr of workingClip.tracks) {
    const [boneFull, prop] = tr.name.split('.');
    const match = boneFull.match(/mixamorig[:_]?(.+)/i);
    if (match) {
      const baseName = match[1];
      if (prop === 'position' && baseName.toLowerCase() === 'hips') {
        const resolvedHipsName = resolveTargetBoneName(targetInstance, 'Hips', sourceHairMap);
        const bone = resolvedHipsName ? targetInstance.getObjectByName(resolvedHipsName) as any : null;
        let refSrcY = 0.991;
        const ccHips = ccRoot?.getObjectByName('CC_Base_Hip');
        if (ccHips) {
          refSrcY = ccHips.getWorldPosition(new THREE.Vector3()).length();
        } else if (animBones[baseName] && animBones[baseName].defaultPosition) {
          refSrcY = animBones[baseName].defaultPosition.length();
        } else {
          refSrcY = 0.991;
        }
        if (refSrcY > 5.0) {
          refSrcY *= 0.01;
        }
        srcHipsDefaultY = refSrcY;

        let targetHipsHeight = 99.1;
        if (bone && bone.defaultPosition) {
          targetHipsHeight = bone.defaultPosition.length();
        }
        if (Math.abs(refSrcY) > 0) {
          computedHipsRatio = targetHipsHeight / Math.abs(refSrcY);
        }
      }
    }
  }

  const tracks: THREE.KeyframeTrack[] = [];
  const fingerFrames = targetInstance.userData.matchSourceFingerPose && animScene
    ? buildFingerRestFrames(targetInstance, animBones)
    : undefined;

  // Cache source facial world displacement deltas (meters) per target bone name so nested
  // facial children (e.g. head_lip_upper_left_1 under head_lip_upper_middle) subtract their
  // parent's displacement instead of double-stacking it.
  const facialWorldDeltasByTarget = new Map<string, { times: Float32Array; deltas: Float32Array }>();
  const evaluateVec3At = (times: Float32Array, values: Float32Array, t: number, out: THREE.Vector3): THREE.Vector3 => {
    const n = times.length;
    if (n === 0) return out.set(0, 0, 0);
    if (t <= times[0] || n === 1) return out.set(values[0], values[1], values[2]);
    if (t >= times[n - 1]) {
      const idx = (n - 1) * 3;
      return out.set(values[idx], values[idx + 1], values[idx + 2]);
    }
    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid;
      else hi = mid;
    }
    const span = times[hi] - times[lo];
    const alpha = span > 1e-8 ? (t - times[lo]) / span : 0;
    const i0 = lo * 3;
    const i1 = hi * 3;
    return out.set(
      values[i0] + (values[i1] - values[i0]) * alpha,
      values[i0 + 1] + (values[i1 + 1] - values[i0 + 1]) * alpha,
      values[i0 + 2] + (values[i1 + 2] - values[i0 + 2]) * alpha,
    );
  };
  for (const tr of workingClip.tracks) {
    const [bFull, pName] = tr.name.split('.');
    if (pName !== 'position') continue;
    const m = bFull.match(/mixamorig[:_]?(.+)/i);
    if (!m || !m[1].startsWith('Face')) continue;
    const fBase = m[1];
    const tgtName = resolveTargetBoneName(targetInstance, fBase, sourceHairMap);
    if (!tgtName || !animBones[fBase]) continue;
    const P_src: THREE.Quaternion = animBones[fBase].parentRestWorldQuaternion;
    const srcRest: THREE.Vector3 = animBones[fBase].defaultPosition;
    const skinGain = tgtName.startsWith('head_') ? FACIAL_SKIN_WEIGHT_RATIO[fBase] ?? 1 : 1;
    const frameCount = tr.times.length;
    const deltas = new Float32Array(frameCount * 3);
    const tmp = new THREE.Vector3();
    for (let j = 0; j < frameCount; j++) {
      tmp.set(tr.values[3 * j] - srcRest.x, tr.values[3 * j + 1] - srcRest.y, tr.values[3 * j + 2] - srcRest.z)
        .multiplyScalar(skinGain)
        .applyQuaternion(P_src);
      deltas[3 * j] = tmp.x;
      deltas[3 * j + 1] = tmp.y;
      deltas[3 * j + 2] = tmp.z;
    }
    facialWorldDeltasByTarget.set(tgtName, { times: tr.times as Float32Array, deltas });
  }

  // Cache existence checks once for the entire clip
  const targetHasLeftClavicle = Boolean(resolveTargetBoneName(targetInstance, 'LeftShoulder', sourceHairMap));
  const targetHasRightClavicle = Boolean(resolveTargetBoneName(targetInstance, 'RightShoulder', sourceHairMap));
  const targetHasSpine1 = Boolean(resolveTargetBoneName(targetInstance, 'Spine1', sourceHairMap));

  const bedLimbAlignments = new Map<string, THREE.Quaternion>();
  if (isSims4BedDuo) {
    type RestJoint = THREE.Object3D & { restWorldPosition?: THREE.Vector3 };
    for (const side of ['Left', 'Right']) {
      for (const [joint, end] of [['Arm', 'ForeArm'], ['ForeArm', 'Hand'], ['UpLeg', 'Leg'], ['Leg', 'Foot'], ['Foot', 'ToeBase']]) {
        const base = side + joint;
        const tip = side + end;
        const targetName = resolveTargetBoneName(targetInstance, base);
        const targetTipName = resolveTargetBoneName(targetInstance, tip);
        const targetBone = targetName ? targetInstance.getObjectByName(targetName) as RestJoint | undefined : undefined;
        const targetTip = targetTipName ? targetInstance.getObjectByName(targetTipName) as RestJoint | undefined : undefined;
        const source = animBones[base]?.bone;
        const sourceTip = animBones[tip]?.bone;
        if (!targetBone?.restWorldPosition || !targetTip?.restWorldPosition || !source || !sourceTip) continue;

        const sourceAxis = sourceTip.getWorldPosition(new THREE.Vector3()).sub(source.getWorldPosition(new THREE.Vector3())).normalize();
        const targetAxis = targetTip.restWorldPosition.clone().sub(targetBone.restWorldPosition).normalize();
        bedLimbAlignments.set(targetBone.name, new THREE.Quaternion().setFromUnitVectors(targetAxis, sourceAxis));
      }
    }
  }

  type ClavicleTransfer = {
    restDir: THREE.Vector3;
    sourceClavTrack: THREE.KeyframeTrack;
    srcP: THREE.Quaternion;
    srcBInv: THREE.Quaternion;
  };
  const clavicleTransfers: Partial<Record<'Left' | 'Right', ClavicleTransfer>> = {};
  for (const side of ['Left', 'Right'] as const) {
    const clavBase = `${side}Shoulder`;
    const armBase = `${side}Arm`;
    const clavTargetName = resolveTargetBoneName(targetInstance, clavBase, sourceHairMap);
    const armTargetName = resolveTargetBoneName(targetInstance, armBase, sourceHairMap);
    const clavBone = clavTargetName ? targetInstance.getObjectByName(clavTargetName) as any : null;
    const armBone = armTargetName ? targetInstance.getObjectByName(armTargetName) as any : null;
    const srcClavInfo = animBones[clavBase];
    if (!clavBone || !armBone || armBone.parent !== clavBone || !clavBone.restWorldQuaternion || !armBone.restWorldQuaternion || !srcClavInfo) {
      continue;
    }
    const restDir = (armBone.defaultPosition ?? armBone.position).clone().applyQuaternion(clavBone.restWorldQuaternion);
    if (restDir.lengthSq() < 1e-10) continue;
    restDir.normalize();
    const sourceClavTrack = workingClip.tracks.find(
      t => t.name.endsWith('.quaternion') && resolveSourceBaseName(t.name.split('.')[0]) === clavBase
    );
    const hasSourceArmTrack = workingClip.tracks.some(
      t => t.name.endsWith('.quaternion') && resolveSourceBaseName(t.name.split('.')[0]) === armBase
    );
    if (!sourceClavTrack || !hasSourceArmTrack) continue;
    clavicleTransfers[side] = {
      restDir,
      sourceClavTrack,
      srcP: srcClavInfo.parentRestWorldQuaternion.clone(),
      srcBInv: srcClavInfo.restWorldQuaternion.clone().invert(),
    };
  }

  for (const tr of workingClip.tracks) {
    const [boneFull, prop] = tr.name.split('.');
    
    let mappedBoneFull = boneFull;
    if (CC3_TO_MIXAMO[boneFull]) mappedBoneFull = 'mixamorig:' + CC3_TO_MIXAMO[boneFull];
    
    let match = mappedBoneFull.match(/mixamorig[:_]?(.+)/i);
    let baseName = match ? match[1] : '';
    
    if (mappedBoneFull.toLowerCase() === 'cc_base_boneroot' || mappedBoneFull.toLowerCase() === 'rootjoint') {
      baseName = 'Hips';
      match = ['Hips', 'Hips'];
    }

    if (!match) continue;

    let isRootJointTranslation = false;
    if (prop === 'position' && (boneFull.toLowerCase().includes('rootjoint') || boneFull.toLowerCase().includes('cc_base_boneroot'))) {
      baseName = 'Hips';
      isRootJointTranslation = true;
    }

    const targetBoneName = resolveTargetBoneName(targetInstance, baseName, sourceHairMap);
    if (!targetBoneName) continue;

    if (prop === 'scale') continue;
    const isHips = targetBoneName.toLowerCase().endsWith('hips') || targetBoneName.toLowerCase().includes('pelvis');
    const isFacial = baseName.startsWith('Face');
    if (prop === 'position' && !isHips && !isFacial) continue;

    const clone = tr.clone();
    clone.name = `${targetBoneName}.${prop}`;

    // Retarget facial translation deltas (canonical parent frame meters -> target parent bone local frame)
    if (prop === 'position' && isFacial) {
      const bone = targetInstance.getObjectByName(targetBoneName) as any;
      const srcDeltaData = facialWorldDeltasByTarget.get(targetBoneName);
      if (bone?.defaultPosition && srcDeltaData) {
        const P_tgt: THREE.Quaternion = (bone.parent && bone.parent.restWorldQuaternion)
          ? bone.parent.restWorldQuaternion
          : new THREE.Quaternion();
        const P_tgt_inv = P_tgt.clone().invert();
        const parentFacialDelta = bone.parent ? facialWorldDeltasByTarget.get(bone.parent.name) : undefined;
        const deltaWorld = new THREE.Vector3();
        const parentWorld = new THREE.Vector3();
        const localOffset = new THREE.Vector3();
        const frameCount = clone.times.length;

        for (let j = 0; j < frameCount; j++) {
          deltaWorld.set(
            srcDeltaData.deltas[3 * j],
            srcDeltaData.deltas[3 * j + 1],
            srcDeltaData.deltas[3 * j + 2],
          );
          if (parentFacialDelta) {
            evaluateVec3At(parentFacialDelta.times, parentFacialDelta.deltas, clone.times[j], parentWorld);
            deltaWorld.sub(parentWorld);
          }
          localOffset.copy(deltaWorld).multiplyScalar(computedHipsRatio).applyQuaternion(P_tgt_inv);
          clone.values[3 * j] = bone.defaultPosition.x + localOffset.x;
          clone.values[3 * j + 1] = bone.defaultPosition.y + localOffset.y;
          clone.values[3 * j + 2] = bone.defaultPosition.z + localOffset.z;
        }
        tracks.push(clone);

        // Synchronize split lower mouth corner bone (head_lip_lower_left_2 / right_2 on Lara Native)
        // with the upper mouth corner track so smiling/frowning keeps the lip commissure sealed.
        const mirrorLowerCornerName = FACIAL_MOUTH_CORNER_MIRROR[baseName];
        if (mirrorLowerCornerName) {
          const lowerCorner = targetInstance.getObjectByName(mirrorLowerCornerName) as any;
          if (lowerCorner?.defaultPosition) {
            const lowerPTgt: THREE.Quaternion = (lowerCorner.parent && lowerCorner.parent.restWorldQuaternion)
              ? lowerCorner.parent.restWorldQuaternion
              : new THREE.Quaternion();
            const lowerPTgtInv = lowerPTgt.clone().invert();
            const mirrorValues = new Float32Array(frameCount * 3);
            for (let j = 0; j < frameCount; j++) {
              deltaWorld.set(
                srcDeltaData.deltas[3 * j],
                srcDeltaData.deltas[3 * j + 1],
                srcDeltaData.deltas[3 * j + 2],
              );
              localOffset.copy(deltaWorld).multiplyScalar(computedHipsRatio).applyQuaternion(lowerPTgtInv);
              mirrorValues[3 * j] = lowerCorner.defaultPosition.x + localOffset.x;
              mirrorValues[3 * j + 1] = lowerCorner.defaultPosition.y + localOffset.y;
              mirrorValues[3 * j + 2] = lowerCorner.defaultPosition.z + localOffset.z;
            }
            tracks.push(new THREE.VectorKeyframeTrack(`${mirrorLowerCornerName}.position`, new Float32Array(clone.times), mirrorValues));
          }
        }
      }
      continue;
    }

    // Retarget position for hips
    if (prop === 'position' && isHips) {
      const bone = targetInstance.getObjectByName(targetBoneName) as any;
      if (bone && bone.defaultPosition) {
        let P_src = null;
        if (isRootJointTranslation) {
          P_src = new THREE.Quaternion();
        } else if (animBones[baseName]) {
          P_src = animBones[baseName].parentRestWorldQuaternion;
        } else {
          P_src = new THREE.Quaternion();
        }

        const P_tgt = (bone.parent && bone.parent.restWorldQuaternion)
          ? bone.parent.restWorldQuaternion
          : new THREE.Quaternion();
        const P_tgt_inv = P_tgt.clone().invert();

        let srcRestPos = null;
        if (isRootJointTranslation) {
          srcRestPos = new THREE.Vector3(0, srcHipsDefaultY, 0);
        } else if (animBones[baseName]) {
          srcRestPos = animBones[baseName].defaultPosition.clone();
          if (srcRestPos.length() > 5.0) {
            srcRestPos.multiplyScalar(0.01);
          }
        } else {
          srcRestPos = new THREE.Vector3(0, srcHipsDefaultY * 100, 0);
          if (srcRestPos.length() > 5.0) {
            srcRestPos.multiplyScalar(0.01);
          }
        }

        const animNameLower = rawClip.name.toLowerCase();
        const isYoga = animNameLower.includes('yoga');
        // Registered locomotion is driven by navigation, including CC walks.
        // Other CC clips keep their authored motion (e.g. combat sidesteps).
        const isWalk = Object.prototype.hasOwnProperty.call(ANIMATION_WALK_SPEEDS, animNameLower) ||
                       !ccRoot && !isYoga && (animNameLower.includes('walk') ||
                        animNameLower.includes('run') ||
                        animNameLower.includes('step') ||
                        animNameLower.includes('stairs')) &&
                       !animNameLower.includes('dance');

        if (isSims4BedDuo) {
          const sourceParent = animBones[baseName]?.bone.parent;
          if (!sourceParent || !bone.parent) throw new Error(`Repère du duo au lit manquant : ${rawClip.name}`);
          targetInstance.updateWorldMatrix(true, true);
          const toTarget = bone.parent.matrixWorld.clone().invert();
          if (targetInstance.parent) toTarget.multiply(targetInstance.parent.matrixWorld);
          const position = new THREE.Vector3();
          for (let i = 0; i < clone.values.length; i += 3) {
            position.fromArray(clone.values, i).applyMatrix4(sourceParent.matrixWorld)
              .multiplyScalar(100).applyMatrix4(toTarget).toArray(clone.values, i);
          }
        } else if (rootMotionSpace === 'world-meters' || rootMotionSpace === 'rest-meters') {
          const sourceBone = animBones[baseName]?.bone as THREE.Bone | undefined;
          const originalTrack = rawClip.tracks.find(track => track.name === tr.name);
          if (!sourceBone?.parent || !bone.parent?.restWorldQuaternion || !originalTrack) {
            throw new Error(`Repère du root motion métrique manquant : ${rawClip.name}`);
          }
          // Source GLB transforms carry its exact metre scale. Target rest
          // rotation and current model scale map centimetres to bone space.
          // Do not use the target/source hip-height ratio for paired motion.
          const sourceToMeters = new THREE.Matrix3().setFromMatrix4(sourceBone.parent.matrixWorld);
          const targetRest = new THREE.Matrix4().compose(
            new THREE.Vector3(), bone.parent.restWorldQuaternion,
            bone.parent.getWorldScale(new THREE.Vector3())
          );
          const centimetersToTarget = new THREE.Matrix3().setFromMatrix4(targetRest).invert();
          // Solo imports retain their height relative to the standing bind pose;
          // paired Inter-X motion continues to use its first-frame origin.
          const origin = rootMotionSpace === 'rest-meters'
            ? sourceBone.position.clone()
            : new THREE.Vector3().fromArray(originalTrack.values);
          const positions = new THREE.LinearInterpolant(originalTrack.times, originalTrack.values, 3);
          for (let index = 0; index < clone.times.length; index++) {
            const displacement = new THREE.Vector3().fromArray(positions.evaluate(clone.times[index]))
              .sub(origin).applyMatrix3(sourceToMeters).multiplyScalar(100)
              .applyMatrix3(centimetersToTarget);
            bone.defaultPosition.clone().add(displacement).toArray(clone.values, index * 3);
          }
        } else {
          let yMinDelta = 0;
          if (animNameLower.includes('takedown')) {
            let minY = Infinity;
            for (let j = 0; j < clone.values.length / 3; j++) {
              if (clone.values[3*j+1] < minY) minY = clone.values[3*j+1];
            }
            if (minY < 0) {
              yMinDelta = -minY;
            }
          }

          const isLayingAnim = animNameLower.includes('laying') || animNameLower.includes('sleeping') || animNameLower.includes('situps') || animNameLower.includes('sitting-idle-1');

          if (isLayingAnim) {
            const targetHipsHeight = bone.defaultPosition.length();
            const groundHipsY = targetHipsHeight < 5.0 ? 0.12 : 12.0;

            const f0Raw = new THREE.Vector3(clone.values[0], clone.values[1], clone.values[2]);
            const f0World = f0Raw.applyQuaternion(P_src).multiplyScalar(computedHipsRatio);

            for (let j = 0; j < clone.values.length / 3; j++) {
              const rawPos = new THREE.Vector3(clone.values[3*j], clone.values[3*j+1], clone.values[3*j+2]);
              const worldPos = rawPos.applyQuaternion(P_src).multiplyScalar(computedHipsRatio);

              // On conserve les micro-variations naturelles de l'animation (respiration, tremblement) par rapport à f0
              const animDeltaX = worldPos.x - f0World.x;
              const animDeltaY = worldPos.y - f0World.y;
              const animDeltaZ = worldPos.z - f0World.z;

              const deltaWorld = new THREE.Vector3(
                animDeltaX,
                (groundHipsY + animDeltaY) - targetHipsHeight,
                animDeltaZ
              );

              const dP = deltaWorld.applyQuaternion(P_tgt_inv);
              const resPos = bone.defaultPosition.clone().add(dP);

              clone.values[3*j] = resPos.x;
              clone.values[3*j+1] = resPos.y;
              clone.values[3*j+2] = resPos.z;
            }
          } else {
            const walkStart = new THREE.Vector3().fromArray(clone.values).sub(srcRestPos).multiplyScalar(computedHipsRatio).applyQuaternion(P_src);
            const walkEnd = new THREE.Vector3().fromArray(clone.values, clone.values.length - 3).sub(srcRestPos).multiplyScalar(computedHipsRatio).applyQuaternion(P_src);
            for (let j = 0; j < clone.values.length / 3; j++) {
              let yVal = clone.values[3*j+1] + yMinDelta;
              // Substring matching also freezes twist-pose, boat-pose and split-pose.
              const isTPose = animNameLower === 't-pose';
              const dy = isTPose ? 0.0 : (yVal - srcRestPos.y) * computedHipsRatio;
              const dx = isTPose ? 0.0 : (clone.values[3*j] - srcRestPos.x) * computedHipsRatio;
              const dz = isTPose ? 0.0 : (clone.values[3*j+2] - srcRestPos.z) * computedHipsRatio;

              const dP = new THREE.Vector3(dx, dy, dz)
                .applyQuaternion(P_src)
                .applyQuaternion(P_tgt_inv);
              if (isWalk) {
                dP.applyQuaternion(P_tgt);
                // Keep authored weight transfer; remove only net horizontal travel over the loop.
                const phase = (clone.times[j] - clone.times[0]) / (clone.times[clone.times.length - 1] - clone.times[0]);
                dP.x -= THREE.MathUtils.lerp(walkStart.x, walkEnd.x, phase);
                dP.z -= THREE.MathUtils.lerp(walkStart.z, walkEnd.z, phase);
                dP.applyQuaternion(P_tgt_inv);
              }
              const resPos = bone.defaultPosition.clone().add(dP);

              clone.values[3*j] = resPos.x;
              clone.values[3*j+1] = resPos.y;
              clone.values[3*j+2] = resPos.z;
            }
          }
        }
      }
    }

    // Retarget rotations
    if (prop === 'quaternion') {
      const bone = targetInstance.getObjectByName(targetBoneName) as any;
      if (bone) {
        if (bone.restLocalQuaternion && bone.restWorldQuaternion) {
          let B_src = null;
          let P_src = null;
          let parentBakeTrack: THREE.KeyframeTrack | null = null;
          let parentBakeRestWorld = new THREE.Quaternion();
          if (animBones[baseName]) {
            B_src = animBones[baseName].restWorldQuaternion.clone();
            P_src = animBones[baseName].parentRestWorldQuaternion.clone();
            if (isHips) {
              // Hips world rest rotation must be neutralized so the character stands up (for Mixamo +90X rest poses)
              B_src = new THREE.Quaternion();
            }

            // Check if we need to bake a missing parent bone animation into the child (e.g. clavicle into arm, or Spine1 into Spine2)
            if (baseName === 'LeftArm' || baseName === 'RightArm') {
              const targetHasClavicle = baseName === 'LeftArm' ? targetHasLeftClavicle : targetHasRightClavicle;
              
              if (!targetHasClavicle) {
                // Target lacks clavicle. Find the clavicle track in the source animation.
                const clavicleSourceNode = animBones[baseName].bone.parent;
                if (clavicleSourceNode) {
                  const sNodeName = clavicleSourceNode.name.toLowerCase().replace(/[:_]/g, '');
                  parentBakeTrack = rawClip.tracks.find(t => {
                    if (!t.name.endsWith('.quaternion')) return false;
                    const bName = t.name.split('.')[0].toLowerCase().replace(/[:_]/g, '');
                    return bName === sNodeName || bName.endsWith(baseName === 'LeftArm' ? 'leftshoulder' : 'rightshoulder');
                  }) || null;
                  if (parentBakeTrack) {
                    const clavicleRestLocal = clavicleSourceNode.quaternion.clone(); // Rest local rotation
                    parentBakeRestWorld = P_src.clone().multiply(clavicleRestLocal.invert());
                  }
                }
              }
            } else if (baseName === 'Spine2' && !targetHasSpine1) {
              // Target lacks Spine1. Find the Spine1 track in the source animation.
              const spine1SourceNode = animBones[baseName].bone.parent;
              if (spine1SourceNode) {
                const sNodeName = spine1SourceNode.name.toLowerCase().replace(/[:_]/g, '');
                parentBakeTrack = rawClip.tracks.find(t => {
                  if (!t.name.endsWith('.quaternion')) return false;
                  const bName = t.name.split('.')[0].toLowerCase().replace(/[:_]/g, '');
                  return bName === sNodeName || bName.endsWith('spine1');
                }) || null;
                if (parentBakeTrack) {
                  const spine1RestLocal = spine1SourceNode.quaternion.clone();
                  parentBakeRestWorld = P_src.clone().multiply(spine1RestLocal.invert());
                }
              }
            }
          } else {
            B_src = new THREE.Quaternion();
            P_src = new THREE.Quaternion();
          }

          if (B_src && P_src) {
            let B_tgt = bone.restWorldQuaternion;
            if (!isSims4BedDuo && (baseName === 'LeftArm' || baseName === 'RightArm')) {
              const childBone = bone.children.find((c: any) => c.isBone && !/twist/i.test(c.name));
              if (childBone) {
                const boneWorldPos = bone.restWorldPosition || bone.getWorldPosition(new THREE.Vector3());
                const childWorldPos = childBone.restWorldPosition || childBone.getWorldPosition(new THREE.Vector3());
                const worldArmDir = childWorldPos.clone().sub(boneWorldPos).normalize();
                if (worldArmDir.y < -0.15) {
                  const targetDir = baseName === 'LeftArm'
                    ? new THREE.Vector3(1, 0, 0)
                    : new THREE.Vector3(-1, 0, 0);
                  const aPoseOffset = new THREE.Quaternion().setFromUnitVectors(worldArmDir, targetDir);
                  B_tgt = aPoseOffset.multiply(bone.restWorldQuaternion.clone());
                }
              }
            }
            const P_tgt = (bone.parent && bone.parent.restWorldQuaternion)
              ? bone.parent.restWorldQuaternion
              : new THREE.Quaternion();
            const fingerFrame = fingerFrames?.get(baseName);
            const P_tgt_inv = (fingerFrame?.parentRest ?? P_tgt).clone().invert();
            if (fingerFrame) B_tgt = fingerFrame.boneRest;
            const B_src_inv = B_src.clone().invert();
            const clavTransfer = isSims4BedDuo ? undefined :
              baseName === 'LeftShoulder' || baseName === 'LeftArm' ? clavicleTransfers.Left :
              baseName === 'RightShoulder' || baseName === 'RightArm' ? clavicleTransfers.Right :
              undefined;
            const isClavicleBone = baseName === 'LeftShoulder' || baseName === 'RightShoulder';
            const isUpperArmBone = baseName === 'LeftArm' || baseName === 'RightArm';
            const limbAlignment = bedLimbAlignments.get(targetBoneName);
            const parentLimbInverse = bedLimbAlignments.get(bone.parent?.name)?.clone().invert();

            for (let j = 0; j < clone.values.length / 4; j++) {
              const srcLocalQ = new THREE.Quaternion(
                clone.values[4*j],
                clone.values[4*j+1],
                clone.values[4*j+2],
                clone.values[4*j+3]
              );
              
              let currentP_src = P_src.clone();
              if (parentBakeTrack) {
                // Evaluate missing parent bone animation at this frame
                const t = clone.times[j];
                const parentAnimatedLocal = evaluateQuaternionTrack(parentBakeTrack, t);
                currentP_src = parentBakeRestWorld.clone().multiply(parentAnimatedLocal);
              }

              const animWorldQ = currentP_src.multiply(srcLocalQ);
              let deltaQ = animWorldQ.clone().multiply(B_src_inv);
              if (clavTransfer) {
                if (isClavicleBone) {
                  deltaQ = limitClavicleDepression(deltaQ, clavTransfer.restDir);
                } else if (isUpperArmBone) {
                  const srcClavLocalQ = evaluateQuaternionTrack(clavTransfer.sourceClavTrack, clone.times[j]);
                  const clavDeltaRaw = clavTransfer.srcP.clone().multiply(srcClavLocalQ).multiply(clavTransfer.srcBInv);
                  const clavDeltaKept = limitClavicleDepression(clavDeltaRaw, clavTransfer.restDir);
                  const clavTransferQ = clavDeltaKept.invert().multiply(clavDeltaRaw);
                  deltaQ.premultiply(clavTransferQ);
                }
              }
              if (fingerFrame) deltaQ.premultiply(fingerFrame.sourceToTarget).multiply(fingerFrame.targetToSource);
              // Align the segment in rest space and remove the parent's alignment from this local track.
              if (parentLimbInverse) deltaQ.premultiply(parentLimbInverse);
              if (limbAlignment) deltaQ.multiply(limbAlignment);
              const tgtAnimWorldQ = deltaQ.clone().multiply(B_tgt);
              const tgtLocalQ = P_tgt_inv.clone().multiply(tgtAnimWorldQ).normalize();

              // Enforce quaternion continuity with previous frame to prevent 360° hemisphere flips
              if (j > 0) {
                const prevX = clone.values[4*(j-1)];
                const prevY = clone.values[4*(j-1)+1];
                const prevZ = clone.values[4*(j-1)+2];
                const prevW = clone.values[4*(j-1)+3];
                const dot = prevX * tgtLocalQ.x + prevY * tgtLocalQ.y + prevZ * tgtLocalQ.z + prevW * tgtLocalQ.w;
                if (dot < 0) {
                  tgtLocalQ.x = -tgtLocalQ.x;
                  tgtLocalQ.y = -tgtLocalQ.y;
                  tgtLocalQ.z = -tgtLocalQ.z;
                  tgtLocalQ.w = -tgtLocalQ.w;
                }
              }

              clone.values[4*j]   = tgtLocalQ.x;
              clone.values[4*j+1] = tgtLocalQ.y;
              clone.values[4*j+2] = tgtLocalQ.z;
              clone.values[4*j+3] = tgtLocalQ.w;
            }
          } else {
            const parentRestWorldQ = (bone.parent && bone.parent.restWorldQuaternion)
              ? bone.parent.restWorldQuaternion
              : new THREE.Quaternion();
            const parentInv = parentRestWorldQ.clone().invert();
            const boneRestLocalQ = bone.restLocalQuaternion.clone();

            for (let i = 0; i < clone.values.length; i += 4) {
              const q = new THREE.Quaternion(clone.values[i], clone.values[i+1], clone.values[i+2], clone.values[i+3]);
              const resQ = parentInv.clone()
                .multiply(q)
                .multiply(parentRestWorldQ)
                .multiply(boneRestLocalQ).normalize();

              if (i >= 4) {
                const prevX = clone.values[i-4];
                const prevY = clone.values[i-3];
                const prevZ = clone.values[i-2];
                const prevW = clone.values[i-1];
                const dot = prevX * resQ.x + prevY * resQ.y + prevZ * resQ.z + prevW * resQ.w;
                if (dot < 0) {
                  resQ.x = -resQ.x;
                  resQ.y = -resQ.y;
                  resQ.z = -resQ.z;
                  resQ.w = -resQ.w;
                }
              }

              clone.values[i] = resQ.x;
              clone.values[i+1] = resQ.y;
              clone.values[i+2] = resQ.z;
              clone.values[i+3] = resQ.w;
            }
          }
        }
      }
    }

    tracks.push(clone);
  }

  synthesizeProceduralTwistTracks(targetInstance, tracks, sourceHairMap);

  const result = new THREE.AnimationClip(`${workingClip.name}_retargeted`, workingClip.duration, tracks);
  if (isSeatedInterXClip(rawClip.name)) {
    const hips = targetInstance.getObjectByName(resolveTargetBoneName(targetInstance, 'Hips')!)!;
    const feet = ['Left', 'Right'].map(side => targetInstance.getObjectByName(resolveTargetBoneName(targetInstance, `${side}${supportBone}`)!)!);
    const saved: Array<{ node: THREE.Object3D; position: THREE.Vector3; quaternion: THREE.Quaternion }> = [];
    targetInstance.traverse((node: any) => {
      saved.push({ node, position: node.position.clone(), quaternion: node.quaternion.clone() });
      if (node.defaultPosition) node.position.copy(node.defaultPosition);
      if (node.restLocalQuaternion) node.quaternion.copy(node.restLocalQuaternion);
    });
    targetInstance.updateMatrixWorld(true);
    const support = () => Math.min(...feet.map(foot => foot.getWorldPosition(new THREE.Vector3()).y));
    const restSupport = support();
    const mixer = new THREE.AnimationMixer(targetInstance);
    try {
      mixer.clipAction(result).play(); mixer.setTime(0); targetInstance.updateMatrixWorld(true);
      const correction = new THREE.Vector3(0, restSupport - support(), 0)
        .applyMatrix3(new THREE.Matrix3().setFromMatrix4(hips.parent!.matrixWorld).invert());
      const position = tracks.find(track => track.name === `${hips.name}.position`)!;
      for (let index = 0; index < position.values.length; index += 3) {
        new THREE.Vector3().fromArray(position.values, index).add(correction).toArray(position.values, index);
      }
    } finally {
      mixer.stopAllAction(); mixer.uncacheRoot(targetInstance);
      saved.forEach(({ node, position, quaternion }) => { node.position.copy(position); node.quaternion.copy(quaternion); });
      targetInstance.updateMatrixWorld(true);
    }
  }
  // H2 uses its constrained motors and mesh sole bounds, without humanoid toe joints.
  if (supportBone === 'ToeBase' && Object.prototype.hasOwnProperty.call(ANIMATION_WALK_SPEEDS, rawClip.name) && !rawClip.name.includes('run')) {
    return groundWalkClip(targetInstance, result);
  }
  return supportBone === 'ToeBase' && animScene?.userData.footContacts ? bakeFootContacts(targetInstance, result, animScene.userData.footContacts) : result;
}
