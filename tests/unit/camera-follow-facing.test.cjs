const { it } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { load } = require('../support/load-ts.cjs');

function loadIntro(cameraState) {
  const constants = load('src/features/scene/camera/cameraConstants.ts', {
    three: THREE,
    '../wallData': { ROOM_W: 316, ROOM_D: 405, WALL_H: 250 },
    '../tvData': { TV_POSITION: [288, 219.5, 50], TV_H: 41 },
    '../cameraState': { cameraState },
  });
  const intro = load('src/features/scene/camera/cameraIntroTransition.ts', {
    three: THREE,
    '../cameraState': { cameraState },
    './cameraConstants': constants,
    './cameraUrlParams': { getRaytracingPreset: () => null, parseUrlCameraSubject: () => null },
  });
  return { constants, intro };
}

it('place la pose follow d intro d un sujet devant son visage en 3/4 avant', () => {
  const forward = { x: Math.sin(0.6), y: 0, z: Math.cos(0.6) };
  const eyes = { x: 100, y: 150, z: 200 };
  const { constants, intro } = loadIntro({
    subjectTarget: 'dinatih',
    subjectViews: { dinatih: { eyes, forward, radius: 85 } },
  });
  assert.equal(constants.DEFAULT_FOLLOW_YAW_OFFSET, -3 * Math.PI / 4);
  const pose = intro.getIntroTargetPose('follow');
  const toCamera = pose.pos.clone().sub(pose.target).setY(0).normalize();
  const faceDot = toCamera.x * forward.x + toCamera.z * forward.z;
  assert.ok(Math.abs(faceDot - Math.SQRT1_2) < 1e-6, `dot attendu ~0.707, obtenu ${faceDot}`);
});

it('place la pose follow d intro du personnage classique devant son visage en 3/4 avant', () => {
  const yaw = 1.2;
  const forward = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  const { intro } = loadIntro({
    subjectTarget: null,
    subjectViews: {},
    activeHeadPos: { x: 100, y: 160, z: 200 },
    characterX: 100,
    characterZ: 200,
    characterYaw: yaw,
    characterHeight: 170,
  });
  const pose = intro.getIntroTargetPose('follow');
  const toCamera = pose.pos.clone().sub(pose.target).setY(0).normalize();
  const faceDot = toCamera.x * forward.x + toCamera.z * forward.z;
  assert.ok(Math.abs(faceDot - Math.SQRT1_2) < 1e-6, `dot attendu ~0.707, obtenu ${faceDot}`);
});
