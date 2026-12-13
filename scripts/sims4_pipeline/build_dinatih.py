"""Model dinatih's original avatar and bind it to the comparison animation rig.

Run from the project root: blender -b -t 4 --python-exit-code 1 --python scripts/sims4_pipeline/build_dinatih.py
"""

from math import asin, cos, exp, pi, sin
from pathlib import Path
import json
import struct
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract_sims4_real_sim import GeomMesh, quat_to_mat4, write_real_sim_glb
from sims4_formats import RigBone, Sims4Rig

ROOT = Path(__file__).resolve().parents[2]
HEIGHT = 1.81
CROWN = 1.85
MATERIALS = {
    'Peau': ('96573d', 0.58),
    'Pavillon': ('854734', 0.66),
    'Barbe': ('352722', 0.93),
    'Sourcils': ('30231f', 0.84),
    'Orbites': ('794331', 0.72),
    'Lèvres': ('975346', 0.61),
    'Lèvre supérieure': ('7a3d34', 0.67),
    'Ombre': ('46261e', 0.73),
    'Sclérotique': ('ded3bf', 0.29),
    'Iris': ('5a3626', 0.35),
    'Pupilles': ('211613', 0.22),
    'Short bordeaux': ('9a354e', 0.92),
    'Bordures': ('76273b', 0.94),
    'Ceinture': ('e5c6b8', 0.91),
}
parts = []


def smoothstep(start, end, value):
    t = np.clip((value - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def mesh(name, verts, faces):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.select_set(False)
    return obj


def loft(name, rings, sides=48, caps=True):
    faces = [
        (r * sides + i, r * sides + (i + 1) % sides,
         (r + 1) * sides + (i + 1) % sides, (r + 1) * sides + i)
        for r in range(len(rings) - 1) for i in range(sides)
    ]
    if caps:
        faces.extend([tuple(reversed(range(sides))), tuple(range((len(rings)-1)*sides, len(rings)*sides))])
    return mesh(name, [v for ring in rings for v in ring], faces)


def vertical(name, profile, sides=48, relief=None, caps=True):
    rings = []
    for y, xc, zc, rx, rz in profile:
        ring = []
        for i in range(sides):
            a = i * 2 * pi / sides
            x, z = xc + rx * sin(a), zc + rz * cos(a)
            if relief:
                z += relief(x, y, a)
            ring.append((x, y, z))
        rings.append(ring)
    return loft(name, rings, sides, caps)


def tube(name, path, sides=28, up=(0, 0, 1)):
    """Elliptical cross sections along a bone chain or garment seam."""
    distance = 0
    profile = []
    for i, (center, width, depth) in enumerate(path):
        if i:
            distance += (Vector(center) - Vector(path[i-1][0])).length
        profile.append((distance, *center, width, depth))
    path = [(row[1:4], row[4], row[5]) for row in dense_profile(profile, step=.007)]
    rings = []
    for i, (center, width, depth) in enumerate(path):
        c = Vector(center)
        direction = Vector(path[min(i+1, len(path)-1)][0]) - Vector(path[max(i-1, 0)][0])
        across = direction.cross(Vector(up)).normalized()
        normal = across.cross(direction).normalized()
        rings.append([c + across * (width * cos(a * 2*pi / sides)) + normal * (depth * sin(a * 2*pi / sides))
                      for a in range(sides)])
    return loft(name, rings, sides)


def ellipsoid(name, center, radii, sides=32):
    return vertical(name, [(center[1] + radii[1] * sin(a), center[0], center[2],
                            radii[0] * cos(a), radii[2] * cos(a))
                           for a in np.linspace(-pi/2 + .003, pi/2 - .003, sides//2)], sides)


def join(name, objects, voxel):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    obj = objects[0]
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()
    obj.name = name
    obj.data.remesh_voxel_size = voxel
    bpy.ops.object.voxel_remesh()
    for modifier_type, settings in [
            ('SMOOTH', {'factor': 0.92, 'iterations': 13}),
            ('DECIMATE', {'ratio': 0.31})]:
        modifier = obj.modifiers.new(modifier_type, modifier_type)
        for key, value in settings.items():
            setattr(modifier, key, value)
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.select_set(False)
    return obj


def add(obj, material, weights):
    parts.append((obj, material, weights))


def load_rig():
    # Only the existing animation skeleton is read. All visible surfaces are built below.
    with (ROOT / 'public/models/sims4_real_sim.glb').open('rb') as asset:
        asset.seek(12)
        length, _ = struct.unpack('<I4s', asset.read(8))
        data = json.loads(asset.read(length))
    joint_ids = data['skins'][0]['joints']
    parents = {child: i for i in joint_ids for child in data['nodes'][i].get('children', [])}
    bones, positions, matrices = [], {}, {}
    for i in joint_ids:
        node = data['nodes'][i]
        name = node['name']
        parent = parents.get(i, -1)
        pos = node.get('translation', (0, 0, 0))
        quat = node.get('rotation', (0, 0, 0, 1))
        scale = node.get('scale', (1, 1, 1))
        bones.append(RigBone(i, name, parent, -1, 0, 0, pos, quat, scale))
        matrix = matrices.get(parent, np.eye(4)) @ quat_to_mat4(quat, pos, scale)
        matrices[i] = matrix
        positions[name.removeprefix('b__').removesuffix('__')] = matrix[:3, 3]
    return Sims4Rig(4, 0, bones), positions


rig, bone = load_rig()


def joint(name, weight=1):
    return f'b__{name}__', weight


def interpolate(a, b, t):
    return a * (1 - t) + b * t


def torso_weights(p):
    x, y, z = p
    if y > 1.49:
        neck = smoothstep(1.51, 1.62, y) * (1 - smoothstep(.057, .139, abs(x)))
        return [joint('Spine2', 1-neck), joint('Neck', neck)]
    if y > 1.29:
        t = smoothstep(1.30, 1.46, y)
        return [joint('Spine1', 1-t), joint('Spine2', t)]
    if y > 1.12:
        t = smoothstep(1.13, 1.29, y)
        return [joint('Spine0', 1-t), joint('Spine1', t)]
    t = smoothstep(1.02, 1.13, y)
    return [joint('Pelvis', 1-t), joint('Spine0', t)]


def upper_body_weights(p):
    x, y, _ = p
    side = 'L_' if x >= 0 else 'R_'
    shoulder, elbow, wrist = (bone[side + name] for name in ('UpperArm', 'Forearm', 'Hand'))
    axis = wrist - shoulder
    arm_t = (p - shoulder) @ axis / (axis @ axis)
    arm = smoothstep(.154, .246, abs(x)) * smoothstep(1.59, 1.51, y)
    if arm == 0:
        return torso_weights(p)
    elbow_t = (elbow - shoulder) @ axis / (axis @ axis)
    forearm = smoothstep(elbow_t - .12, elbow_t + .10, arm_t)
    hand = smoothstep(.91, 1.06, arm_t)
    return ([(name, weight * (1-arm)) for name, weight in torso_weights(p)]
            + [joint(side + 'UpperArm', (1-forearm)*arm),
               joint(side + 'Forearm', forearm*(1-hand)*arm), joint(side + 'Hand', hand*arm)])


def leg_weights(side, p):
    x, y, z = p
    foot = smoothstep(.19, .09, y)
    toe = smoothstep(.08, .15, z) * smoothstep(.085, .027, y)
    thigh = smoothstep(.45, .60, y)
    return [joint(side + 'Thigh', thigh), joint(side + 'Calf', (1-thigh)*(1-foot)),
            joint(side + 'Foot', foot*(1-toe)), joint(side + 'Toe', foot*toe)]


def shorts_weights(p):
    x, y, _ = p
    pelvis = smoothstep(.88, 1.057, y)
    left = smoothstep(-.037, .037, x)
    return [joint('Pelvis', pelvis), joint('L_Thigh', (1-pelvis)*left),
            joint('R_Thigh', (1-pelvis)*(1-left))]


def gaussian(value, center, width):
    return exp(-((value - center) / width)**2)


def torso_relief(x, y, angle):
    front = max(0, cos(angle))
    breast = .022 * gaussian(abs(x), .097, .063) * gaussian(y, 1.422, .046)
    sternum = -.004 * gaussian(x, 0, .039) * gaussian(y, 1.457, .064)
    abdomen = .008 * gaussian(x, 0, .077) * gaussian(y, 1.202, .13)
    navel = -.007 * gaussian(x, 0, .010) * gaussian(y, 1.142, .013)
    scapula = .009 * gaussian(abs(x), .104, .057) * gaussian(y, 1.44, .078)
    return (breast + sternum + abdomen + navel) * front - scapula * max(0, -cos(angle))


def dense_profile(profile, step=.009):
    """Cubic interpolation keeps the authored cross sections smooth."""
    ys = np.array([row[0] for row in profile])
    coords = np.array([row[1:] for row in profile])
    slopes = np.gradient(coords, ys, axis=0)
    result = []
    for i, size in enumerate(np.diff(ys)):
        for t in np.linspace(0, 1, max(2, round(size / step)), endpoint=False):
            row = ((2*t**3 - 3*t**2 + 1)*coords[i] + (t**3 - 2*t**2 + t)*size*slopes[i]
                   + (-2*t**3 + 3*t**2)*coords[i+1] + (t**3 - t**2)*size*slopes[i+1])
            result.append((ys[i] + size*t, *row))
    return [*result, profile[-1]]


def make_body():
    torso = vertical('Tronc', dense_profile([
        (1.008, 0, -.002, .137, .083), (1.077, 0, -.001, .153, .093),
        (1.146, 0, .000, .145, .095), (1.240, 0, -.004, .153, .092),
        (1.327, 0, -.006, .167, .099), (1.412, 0, -.008, .198, .111),
        (1.491, 0, -.017, .223, .102), (1.533, 0, -.029, .208, .083),
        (1.561, 0, -.032, .141, .071), (1.591, 0, -.031, .065, .064),
        (1.632, 0, -.022, .052, .052), (1.680, 0, -.015, .048, .045),
    ]), relief=torso_relief)
    upper = [torso]
    lower = []
    for side, sign in [('L_', 1), ('R_', -1)]:
        shoulder, elbow, wrist = (bone[side + name] for name in ('UpperArm', 'Forearm', 'Hand'))
        arm_profile = [
            ((sign*.118, 1.517, -.019), .031, .039),
            (interpolate(shoulder, elbow, .08), .057, .061),
            (interpolate(shoulder, elbow, .27), .063, .061),
            (interpolate(shoulder, elbow, .50), .059, .061),
            (interpolate(shoulder, elbow, .73), .049, .053),
            (elbow, .040, .040),
            (interpolate(elbow, wrist, .22), .047, .045),
            (interpolate(elbow, wrist, .46), .042, .039),
            (interpolate(elbow, wrist, .73), .030, .027),
            (wrist, .024, .024),
            (interpolate(wrist, bone[side + 'Mid0'], .35), .021, .028),
        ]
        upper.append(tube('Bras', arm_profile))
        knuckles = bone[side + 'Mid0']
        palm = tube('Paume', [(interpolate(wrist, knuckles, t), h, w) for t, h, w in [
            (-.13, .021, .021), (.24, .024, .034), (.67, .023, .043), (1.15, .017, .042)]])
        upper.append(palm)
        fingers = []
        for finger, width in [('Thumb', .0130), ('Index', .0109), ('Mid', .0112),
                              ('Ring', .0102), ('Pinky', .0087)]:
            chain = [bone[f'{side}{finger}{i}'] for i in range(3)]
            tip = interpolate(chain[1], chain[2], 1.49)
            fingers.append(tube(finger, [(interpolate(chain[1], chain[0], 1.28), width*.95, width),
                                        (chain[0], width, width), (chain[1], width*.87, width*.85),
                                        (chain[2], width*.73, width*.75), (tip, width*.27, width*.31)], 16))
        upper.extend(fingers)

        leg = vertical('Jambe', dense_profile([(y, sign*x, z, rx, rz) for y, x, z, rx, rz in [
            (.080, .101, -.006, .037, .040), (.129, .100, -.006, .038, .039),
            (.212, .099, -.012, .043, .048), (.328, .098, -.015, .060, .063),
            (.421, .089, -.011, .065, .069), (.522, .084, .013, .055, .061),
            (.591, .085, .011, .057, .063), (.688, .085, .003, .079, .079),
            (.796, .082, -.004, .088, .086), (.875, .084, -.010, .085, .083),
        ]]))
        foot = vertical('Pied', [(y, sign*x, z, rx, rz) for y, x, z, rx, rz in [
            (.003, .105, .055, .038, .097), (.013, .108, .060, .047, .109),
            (.030, .109, .057, .047, .112), (.047, .105, .049, .043, .097),
            (.071, .101, .025, .038, .074), (.093, .101, .008, .035, .051),
            (.123, .100, -.004, .031, .037),
        ]])
        toes = [ellipsoid('Orteil', (sign*x, height + .003, z), (width, height, depth), 20)
                for x, z, width, height, depth in [
                    (.071, .148, .017, .022, .041), (.101, .152, .014, .019, .032),
                    (.125, .142, .012, .016, .030), (.144, .128, .011, .014, .025),
                    (.157, .108, .010, .012, .024)]]
        lower.append((join('Jambe et pied', [leg, foot, *toes], .0035), side))

    add(join('Buste, bras et mains', upper, .0045), 'Peau', upper_body_weights)
    for obj, side in lower:
        add(obj, 'Peau', lambda p, side=side: leg_weights(side, p))


HEAD_PROFILE = dense_profile([
    (1.623, .001, .000, .021, .029), (1.634, .001, .010, .045, .052),
    (1.651, .000, .007, .063, .070), (1.674, .000, -.001, .074, .085),
    (1.704, .000, -.009, .083, .097), (1.732, .000, -.012, .083, .099),
    (1.760, .000, -.010, .082, .098), (1.789, .000, -.012, .079, .094),
], step=.0028) + [
    (1.789 + (CROWN-1.789)*sin(a), 0, -.012-.010*sin(a), .079*cos(a), .094*cos(a))
    for a in np.linspace(.035, pi/2-.014, 32)
]
HEAD_Y = [r[0] for r in HEAD_PROFILE]
HEAD_XR, HEAD_ZR, HEAD_ZC = ([r[i] for r in HEAD_PROFILE] for i in (3, 4, 2))


def face_relief(x, y, angle):
    front = max(0, cos(angle)) ** 1.5
    cheek = .014 * gaussian(abs(x), .054, .026) * gaussian(y, 1.712, .019)
    socket = -.016 * gaussian(abs(x), .0365, .020) * gaussian(y, 1.746, .012)
    brow = .010 * gaussian(abs(x), .034, .024) * gaussian(y, 1.764, .010)
    bridge = .025 * gaussian(x, 0, .015) * gaussian(y, 1.728, .028)
    tip = .037 * gaussian(x, 0, .016) * gaussian(y, 1.709, .013)
    alae = .027 * gaussian(abs(x), .019, .011) * gaussian(y, 1.699, .007)
    lips = .018 * gaussian(x, 0, .031) * gaussian(y, 1.676, .017)
    chin = .019 * gaussian(x, 0, .040) * gaussian(y, 1.646, .013)
    return front * (cheek + socket + brow + bridge + tip + alae + lips + chin)


def face_z(x, y):
    rx = np.interp(y, HEAD_Y, HEAD_XR)
    angle = asin(np.clip(x / rx, -.999, .999))
    return np.interp(y, HEAD_Y, HEAD_ZC) + np.interp(y, HEAD_Y, HEAD_ZR)*cos(angle) + face_relief(x, y, angle)


def patch(name, fn, u_steps=36, v_steps=12):
    verts = [fn(i/u_steps, j/v_steps) for j in range(v_steps+1) for i in range(u_steps+1)]
    stride = u_steps+1
    faces = [(j*stride+i, j*stride+i+1, (j+1)*stride+i+1, (j+1)*stride+i)
             for j in range(v_steps) for i in range(u_steps)]
    return mesh(name, verts, faces)


def make_head():
    def head_weights(_):
        return [joint('Head')]

    def feature(obj, material):
        add(obj, material, head_weights)

    feature(vertical('Crâne et reliefs du visage', HEAD_PROFILE, 154, face_relief), 'Peau')

    for sign in [-1, 1]:
        feature(ellipsoid('Oreille', (sign*.081, 1.719, -.006), (.018, .031, .016)), 'Peau')
        feature(ellipsoid('Conque', (sign*.090, 1.722, .007), (.0080, .018, .0045)), 'Pavillon')
        feature(ellipsoid('Tragus', (sign*.083, 1.717, .010), (.007, .010, .005)), 'Peau')

        eye_x, eye_y = .037, 1.744
        def eye_surface(u, v, width, height, proud):
            t = u*2-1
            x = sign*(eye_x + width*t)
            spread = max(.004, sin(pi*u)**.80)
            y = eye_y + .002*t + height*(v*2-1)*spread
            dome = max(0, (1-t*t)*(1-(v*2-1)**2))
            return x, y, face_z(x, y)+.0015+proud*dome

        feature(patch('Contour des paupières', lambda u,v: eye_surface(u,v,.020,.0080,.0068)), 'Orbites')
        feature(patch('Blanc des yeux', lambda u,v: eye_surface(u,v,.0186,.0065,.0078)), 'Sclérotique')

        def iris_surface(u, v, radius, raised):
            a = 2*pi*u
            x = sign*(eye_x + radius*v*cos(a))
            y = eye_y + min(radius, .0062)*v*sin(a)
            w = ((abs(x)-eye_x)/.0186+1)*.5
            spread = max(.004, sin(pi*w)**.8)
            t = .5 + (y-eye_y-.002*(w*2-1))/(2*.0065*spread)
            return x, y, eye_surface(w,np.clip(t,0,1),.0186,.0065,.0078)[2]+raised

        feature(patch('Iris', lambda u,v: iris_surface(u,v,.0066,.0006), 36, 8), 'Iris')
        feature(patch('Pupille', lambda u,v: iris_surface(u,v,.0031,.0010), 28, 6), 'Pupilles')

        def brow_surface(u, v):
            x = sign*(.012 + .051*u)
            y = 1.761 + .0075*sin(pi*(.19+.81*u)) + (v-.5)*.006*max(.05, sin(pi*u)**.58)
            return x, y, face_z(x,y)+.0013

        feature(patch('Sourcil', brow_surface), 'Sourcils')
        x, y = sign*.020, 1.6955
        feature(patch('Narines', lambda u,v: (
            x+.0057*v*cos(u*2*pi), y+.0024*v*sin(u*2*pi)+sign*.0015*v*cos(u*2*pi),
            face_z(x+.0057*v*cos(u*2*pi), y+.0024*v*sin(u*2*pi)+sign*.0015*v*cos(u*2*pi))+.0009
        ), 28, 5), 'Ombre')

    # The beard follows the jaw and rises to a defined line below each cheekbone.
    def beard_surface(u, v):
        angle = (2*u-1)*1.61
        top = np.interp(abs(angle), [0, .32, .53, .88, 1.13, 1.61],
                       [1.6672, 1.669, 1.681, 1.689, 1.703, 1.735])
        top += .00065*sin(104*angle)*sin(39*angle)
        bottom = 1.626 + .061*(abs(angle)/1.61)**2.1
        y = interpolate(bottom, top, v)
        rx, rz, zc = (np.interp(y, HEAD_Y, prop) for prop in (HEAD_XR, HEAD_ZR, HEAD_ZC))
        hair = .0008+.0016*sin(pi*v)**.38
        x = (rx+hair)*sin(angle)
        return x, y, zc + (rz+hair)*cos(angle) + face_relief(x,y,angle)
    feature(patch('Barbe courte', beard_surface, 128, 28), 'Barbe')

    def lip_surface(u, v, upper):
        x = (2*u-1)*.0345
        taper = max(.025, sin(pi*u)**.77)
        opening = 1.676 + .0034*abs(2*u-1)**1.4
        cupid = 1 - .25*gaussian(x, 0, .005) + .27*gaussian(abs(x), .010, .006)
        height = .0088*cupid if upper else -.010
        y = opening + taper*(height*v + (.0007 if upper else -.0007))
        z = face_z(x,y) + .0008 + .0042*sin(pi*v)*taper
        return x,y,z

    feature(patch('Lèvre supérieure', lambda u,v: lip_surface(u,v,True), 70), 'Lèvre supérieure')
    feature(patch('Lèvre inférieure', lambda u,v: lip_surface(u,v,False), 70), 'Lèvres')

    def mouth_line(u, v):
        x = (2*u-1)*.0344
        y = 1.676 + .0034*abs(2*u-1)**1.4 + (v-.5)*.0023*sin(pi*u)
        return x,y,face_z(x,y)+.0013

    feature(patch('Ligne des lèvres', mouth_line, 60, 4), 'Ombre')

    for sign in [-1, 1]:
        def moustache(u, v):
            x = sign*(.0028 + .034*u)
            y = 1.6878 - .0080*u**2 + (.0027*sin(pi*u)**.6)*(2*v-1)
            return x,y,face_z(x,y)+.0017
        feature(patch('Moustache', moustache, 44, 9), 'Barbe')


def make_shorts():
    sides, outer_steps = 64, 44
    split_y, hem_y = .948, .773
    hip_width, hip_depth = .174, .105
    vertices, faces = [], []

    # Each leg opens into one half of the hip ring. The inner arcs meet at the crotch.
    def hip_point(i, sign):
        if i <= outer_steps:
            a = pi*i/outer_steps
            return sign*hip_width*sin(a), split_y, -.009+hip_depth*cos(a)
        a = pi*(i-outer_steps)/(sides-outer_steps)
        return 0, split_y-.094*sin(a), -.009-hip_depth*cos(a)

    leg_rows = 25
    for sign in [1, -1]:
        offset = len(vertices)
        for row in range(leg_rows):
            t = row/(leg_rows-1)
            for i in range(sides):
                if i <= outer_steps:
                    a = -.25*pi + 1.5*pi*i/outer_steps
                else:
                    a = 1.25*pi + .5*pi*(i-outer_steps)/(sides-outer_steps)
                hx, hy, hz = hip_point(i, sign)
                ripple = sin(6*a+5*t)*.0019*sin(pi*t)
                x = sign*(.093 + (.091+ripple)*sin(a))
                z = -.003 + (.091+ripple)*cos(a)
                vertices.append((interpolate(x, hx, t), interpolate(hem_y, hy, t),
                                 interpolate(z, hz, t)))
        for j in range(leg_rows-1):
            for i in range(sides):
                a, b = offset+j*sides+i, offset+j*sides+(i+1)%sides
                faces.append((a, b, b+sides, a+sides))

    hips = dense_profile([
        (split_y, 0, -.009, hip_width, hip_depth), (1.007, 0, -.005, .164, .105),
        (1.060, 0, .001, .154, .099), (1.085, 0, .002, .154, .100),
        (1.091, 0, .002, .151, .097),
    ])
    offset = len(vertices)
    waist_sides = outer_steps*2
    for y, xc, zc, rx, rz in hips:
        for i in range(waist_sides):
            a = 2*pi*i/waist_sides
            vertices.append((xc+rx*sin(a), y, zc+rz*cos(a)))
    for j in range(len(hips)-1):
        for i in range(waist_sides):
            a, b = offset+j*waist_sides+i, offset+j*waist_sides+(i+1)%waist_sides
            faces.append((a, b, b+waist_sides, a+waist_sides))

    shorts = mesh('Short de sport', vertices, faces)
    shorts.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=.00005)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    shorts.select_set(False)
    add(shorts, 'Short bordeaux', shorts_weights)

    for sign in [-1, 1]:
        cuff = vertical('Ourlet', [(y,sign*.093,-.003,.091+extra,.091+extra)
                        for y,extra in [(.773, .0005), (.776, .0024), (.782, .0024), (.788, .0009)]],
                        caps=False)
        add(cuff, 'Bordures', shorts_weights)
    add(vertical('Ceinture tissée', [
        (1.066,0,.001,.155,.101), (1.068,0,.002,.157,.104),
        (1.080,0,.002,.157,.104), (1.083,0,.002,.1545,.101),
    ], caps=False), 'Ceinture', shorts_weights)


def export():
    specs = []
    material_ids = {}
    for i, (name, (color, roughness)) in enumerate(MATERIALS.items()):
        srgb = [int(color[j:j+2],16)/255 for j in (0,2,4)]
        rgb = [v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in srgb]
        specs.append({'name':name, 'doubleSided':True,
                      'pbrMetallicRoughness':{'baseColorFactor':[*rgb,1],
                                              'metallicFactor':0,'roughnessFactor':roughness}})
        material_ids[name] = i
    primitives = []
    for obj, material, get_weights in parts:
        data = obj.data
        data.calc_loop_triangles()
        p = np.array([v.co[:] for v in data.vertices], dtype=np.float32)
        normal = np.array([v.normal[:] for v in data.vertices], dtype=np.float32)
        indices = np.array([v for t in data.loop_triangles for v in t.vertices], dtype=np.uint32)
        joint_ids = np.zeros((len(p),4),dtype=np.uint16)
        weights = np.zeros((len(p),4),dtype=np.float32)
        for i, point in enumerate(p):
            influences = sorted(get_weights(point), key=lambda influence: influence[1], reverse=True)[:4]
            total = sum(weight for _,weight in influences)
            for k,(name,weight) in enumerate(influences):
                joint_ids[i,k] = rig.index_by_name[name]
                weights[i,k] = weight/total
        primitives.append((obj.name, GeomMesh(p,normal,np.zeros((len(p),2),dtype=np.float32),
                                              joint_ids,weights,indices), material_ids[material]))
    path = ROOT / 'public/models/dinatih.glb'
    size = write_real_sim_glb(path, rig, primitives, specs, [], rig_scale=HEIGHT/CROWN)
    print(f'{path} ({size / 1024:.0f} KiB)')



if __name__ == '__main__':
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    make_body()
    make_head()
    make_shorts()
    export()
