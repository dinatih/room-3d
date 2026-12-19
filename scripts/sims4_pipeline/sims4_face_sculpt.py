"""Sculpt the CAS head with per-character proportions in bind pose."""

from dataclasses import dataclass, replace

import numpy as np

from extract_sims4_real_sim import quat_to_mat4


@dataclass(frozen=True)
class FaceSculpt:
    # Width and opening values are fractional changes. Height and depth are in cm.
    templeWidth: float = 0
    cheekWidth: float = 0
    cheekDepth: float = 0
    jawWidth: float = 0
    chinWidth: float = 0
    chinLength: float = 0
    browWidth: float = 0
    browHeight: float = 0
    eyeWidth: float = 0
    eyeOpening: float = 0
    eyeTilt: float = 0
    bridgeWidth: float = 0
    noseWidth: float = 0
    noseLength: float = 0
    noseDepth: float = 0
    mouthWidth: float = 0
    lipDepth: float = 0
    mouthHeight: float = 0
    lipFullness: float = 0
    lipBalance: float = 0
    smile: float = 0


def _falloff(distance, core, radius):
    t = np.clip((np.abs(distance) - core) / (radius - core), 0, 1)
    return 1 - t * t * (3 - 2 * t)


def sculpt_face(primitives, rig, settings):
    """Apply one displacement field to the face, mouth interior, hairline and jewelry."""
    shape = FaceSculpt(**settings)
    matrices = []
    landmarks = {}
    for bone in rig.bones:
        local = quat_to_mat4(bone.quat, bone.pos, bone.scale)
        world = matrices[bone.parent] @ local if bone.parent >= 0 else local
        matrices.append(world)
        landmarks[bone.name] = world[:3, 3] * 100

    eye_x, eye_y, eye_z = landmarks['b__CAS_L_EyeArea__']
    brow_x, brow_y, _ = landmarks['b__L_MidBrow__']
    _, bridge_y, _ = landmarks['b__CAS_NoseBridge__']
    _, nose_y, nose_z = landmarks['b__CAS_NoseTip__']
    _, mouth_y, mouth_z = landmarks['b__mouth_slot']
    corner_x, _, _ = landmarks['b__L_Mouth__']
    _, chin_y, chin_z = landmarks['b__CAS_Chin__']

    def deform(positions):
        x, y, z = positions.T
        side = np.sign(x)
        ax = np.abs(x)
        eye_dx, eye_dy = ax - eye_x, y - eye_y
        front = _falloff(np.maximum(chin_z - z, 0), 3.8, 8.5)
        rim = 1 - _falloff(ax, 2.8, 6.3)
        temple = _falloff(y - brow_y - 1.8, 0, 6.2) * front * rim
        cheek = _falloff(y - (eye_y + nose_y) / 2, .5, 5) * front * rim
        cheekbone = cheek * _falloff(ax - 5.2, .35, 4)
        jaw = _falloff(y - chin_y - 2.7, .45, 5.6) * front * rim
        chin = _falloff(y - chin_y + .8, .4, 3.8) * _falloff(ax, 2.7, 5.5) * front
        eye_front = _falloff(np.maximum(eye_z - z, 0), .35, 2)
        eye = _falloff(eye_dx, 1.45, 3.5) * _falloff(eye_dy, .65, 2.25) * eye_front
        brow = _falloff(ax - brow_x, 1.45, 3.8) * _falloff(y - brow_y, .45, 2) * front
        nose_front = _falloff(np.maximum(nose_z - z, 0), 1.75, 4)
        bridge = _falloff(ax, .6, 2.1) * _falloff(y - bridge_y, .45, 2.1) * nose_front
        nose = _falloff(ax, 1.25, 3.1) * _falloff(y - nose_y + .45, .6, 2.65) * nose_front
        mouth_dy = y - mouth_y
        mouth_front = _falloff(np.maximum(mouth_z - z, 0), 1.8, 5)
        mouth = _falloff(ax, corner_x, 5.1) * _falloff(mouth_dy, .85, 2.8) * mouth_front
        corners = _falloff(ax - corner_x, .2, 2.0) * _falloff(mouth_dy, .4, 2.2) * mouth_front

        return positions + np.stack((
            x * (shape.templeWidth * temple + shape.cheekWidth * cheek + shape.jawWidth * jaw
                 + shape.chinWidth * chin + shape.bridgeWidth * bridge + shape.noseWidth * nose + shape.mouthWidth * mouth)
            + side * shape.eyeWidth * eye_dx * eye + x * shape.browWidth * brow,
            (shape.eyeOpening * eye_dy + shape.eyeTilt * eye_dx) * eye + shape.browHeight * brow
            - shape.chinLength * chin - shape.noseLength * nose + shape.mouthHeight * mouth
            + (shape.lipFullness * mouth_dy + shape.lipBalance * np.abs(mouth_dy)) * mouth + shape.smile * corners,
            shape.cheekDepth * cheekbone + shape.noseDepth * nose
            + shape.lipDepth * mouth * _falloff(ax, 1, corner_x),
        ), axis=1)

    result = []
    for name, mesh, material in primitives:
        positions = mesh.positions * 100
        deformed = deform(positions)
        if np.array_equal(positions, deformed):
            result.append((name, mesh, material))
            continue

        # Transform the authored normals by the local inverse transpose, including at the UV seams.
        dx, dy, dz = [
            deform(positions + axis) - deformed
            for axis in np.eye(3, dtype=np.float32) * .005
        ]
        nx, ny, nz = mesh.normals.T
        normals = (
            np.cross(dy, dz) * nx[:, None]
            + np.cross(dz, dx) * ny[:, None]
            + np.cross(dx, dy) * nz[:, None]
        )
        normals /= np.linalg.norm(normals, axis=1, keepdims=True)
        result.append((name, replace(mesh, positions=deformed / 100, normals=normals), material))
    return result
