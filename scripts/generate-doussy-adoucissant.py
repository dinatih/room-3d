"""Doussy Premium Adoucissant (floral sense, 1 L / 40 lavages) — Lidl Suisse 224501.
Photo-matched 3D reconstruction in Blender metres (+Z up, front -Y).
Run: blender -b -t 4 --python-exit-code 1 --python scripts/generate-doussy-adoucissant.py
"""
from collections import deque
from pathlib import Path
import math
import os
import bpy
from mathutils import Vector
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/items/doussy-premium-adoucissant'
SRC_IMAGE = OUT / 'product-1.jpg'

# Reference pixel geometry measured from the 680x510 Lidl packshot.
CX = 339.5
Y_BOT = 420.0
Y_TOP = 91.0
TOTAL_H = 0.255  # 25.5 cm for a 1 L softener bottle
SCALE = TOTAL_H / (Y_BOT - Y_TOP)  # ~0.000775 m/px
MAX_DEPTH = 0.068  # 6.8 cm oval thickness (~1 L volume)


def prepare_textures():
    """Build bleed-extended front label and seam-matched purple satin back texture."""
    arr = np.array(Image.open(OUT / 'front-label.png').convert('RGB'), dtype=np.uint8)
    # Sample actual left/right edge columns of the bottle from the bleed-extended front texture
    # so the back texture matches both side seams seamlessly.
    img_raw = np.array(Image.open(SRC_IMAGE).convert('RGB'), dtype=np.uint8)
    h, w, _ = img_raw.shape
    is_white = np.all(img_raw >= 235, axis=2)
    bg = np.zeros((h, w), dtype=bool)
    q = deque([(0, 0)])
    bg[0, 0] = True
    while q:
        y, x = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and is_white[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))
    fg = ~bg

    y_min_px, y_max_px = 152, 420
    rows_h = y_max_px - y_min_px + 1
    left_col = np.zeros((rows_h, 3), dtype=np.float32)
    right_col = np.zeros((rows_h, 3), dtype=np.float32)
    for idx, py in enumerate(range(y_min_px, y_max_px + 1)):
        xs = np.where(fg[py])[0]
        if len(xs) >= 6:
            lx = int(xs.min()) + 2
            rx = int(xs.max()) - 2
            left_col[idx] = arr[py, lx]
            right_col[idx] = arr[py, rx]
        elif idx > 0:
            left_col[idx] = left_col[idx - 1]
            right_col[idx] = right_col[idx - 1]
    # Smooth vertically to produce a silky satin sleeve gradient on the back
    k_half = 30
    kernel = np.ones(2 * k_half + 1) / (2 * k_half + 1)
    for c in range(3):
        left_col[:, c] = np.convolve(np.pad(left_col[:, c], k_half, mode='edge'), kernel, mode='valid')
        right_col[:, c] = np.convolve(np.pad(right_col[:, c], k_half, mode='edge'), kernel, mode='valid')

    back_w, back_h = 512, rows_h
    back = np.zeros((back_h, back_w, 3), dtype=np.uint8)
    u_grid = np.linspace(0.0, 1.0, back_w)[None, :, None]
    # Subtle soft cylindrical sheen in the middle of the back
    highlight = np.exp(-((u_grid - 0.5) / 0.28) ** 2) * 10.0
    grad = left_col[:, None, :] * (1.0 - u_grid) + right_col[:, None, :] * u_grid + highlight
    back[:] = np.clip(grad, 0, 255).astype(np.uint8)
    Image.fromarray(back).resize((512, 512), Image.Resampling.BILINEAR).save(OUT / 'back-label.png')
    return fg, w, h


def make_material(name, color, rough=0.28, metal=0.0, image_path=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1.0)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if image_path is not None:
        img = bpy.data.images.load(str(image_path))
        img.pack()
        tex = m.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = img
        tex.extension = 'EXTEND'
        m.node_tree.links.new(tex.outputs['Color'], p.inputs['Base Color'])
    return m


def eval_profile(t):
    """Return (rx, ry) in metres for normalized body height t in [0, 1]."""
    # Measured half-widths from the photo (z=0 at y=420 up to z_collar ~ 0.193 at y=171)
    pts = [
        (0.00, 0.0365, 0.0210),
        (0.02, 0.0445, 0.0265),
        (0.07, 0.0505, 0.0305),
        (0.16, 0.0545, 0.0325),
        (0.30, 0.0572, 0.0340),
        (0.42, 0.0573, 0.0340),
        (0.54, 0.0556, 0.0330),
        (0.66, 0.0508, 0.0305),
        (0.77, 0.0435, 0.0272),
        (0.88, 0.0362, 0.0242),
        (0.95, 0.0365, 0.0242),
        (1.00, 0.0385, 0.0245),
    ]
    for (t0, rx0, ry0), (t1, rx1, ry1) in zip(pts, pts[1:]):
        if t <= t1:
            f = (t - t0) / (t1 - t0)
            return rx0 + (rx1 - rx0) * f, ry0 + (ry1 - ry0) * f
    return pts[-1][1], pts[-1][2]


def sleeve_top_z_and_flare(x_norm):
    """Asymmetrical top contour z(x) and outward flare of the Doussy collar."""
    # x_norm in [-1, 1] (-1 = left edge, +1 = right sweeping wing)
    if x_norm >= 0:
        # Sweeps smoothly up to the high right wing at y=152 (z=0.2075)
        w = math.sin(min(1.0, x_norm / 0.92) * math.pi / 2)
        z = 0.1845 + 0.0235 * (w ** 1.45) - 0.004 * max(0.0, x_norm - 0.85)
        flare_x = 0.0065 * (w ** 1.6)
    else:
        # Gentle dip in center-left, flower lip around x_norm = -0.55 (y=162 -> z=0.200)
        ax = -x_norm
        bump = math.exp(-((ax - 0.55) / 0.28) ** 2)
        z = 0.1845 + 0.0145 * bump + 0.004 * ax * (1.0 - ax)
        flare_x = 0.0020 * bump
    return z, flare_x


def build_body(front_mat, back_mat, fg_mask, img_w, img_h):
    n_ang = 128
    n_rings = 40
    z_base = 0.0

    # Precompute foreground [lx, rx] per pixel row so front UVs stay strictly inside the crisp bottle print
    row_bounds = {}
    for py in range(img_h):
        xs = np.where(fg_mask[py])[0]
        if len(xs) >= 8:
            row_bounds[py] = (int(xs.min()) + 2, int(xs.max()) - 2)

    def front_uv(px, z):
        py_f = Y_BOT - z / SCALE
        py_i = max(152, min(int(Y_BOT), int(round(py_f))))
        px_f = CX + px / SCALE
        if py_i in row_bounds:
            lx, rx = row_bounds[py_i]
            px_f = max(float(lx), min(float(rx), px_f))
        return px_f / float(img_w), 1.0 - py_f / float(img_h)

    verts = []
    uvs = []
    # Ring 0..n_rings-1 along sculpted sleeve body
    for j in range(n_rings):
        t = j / (n_rings - 1)
        rx_base, ry_base = eval_profile(t)
        for i in range(n_ang):
            a = 2.0 * math.pi * i / n_ang
            # a=0 -> front (-Y), a=pi/2 -> right (+X), a=pi -> back (+Y), a=3pi/2 -> left (-X)
            x_norm = math.sin(a)
            y_norm = -math.cos(a)
            z_top, flare_x = sleeve_top_z_and_flare(x_norm)
            z = z_base + t * z_top
            # Apply asymmetrical flare gradually in the upper 20% of the sleeve
            upper = max(0.0, (t - 0.80) / 0.20) ** 1.5
            rx = rx_base + flare_x * upper
            ry = ry_base * (1.0 - 0.08 * upper)
            # Subtle superellipse fullness so front/back face isn't overly pointy
            px = rx * math.copysign(abs(x_norm) ** 0.92, x_norm)
            py = ry * math.copysign(abs(y_norm) ** 0.92, y_norm)
            verts.append((px, py, z))
            if y_norm <= 0.0:
                uvs.append(front_uv(px, z))
            else:
                # Back UV: horizontal 0..1 from -X to +X, vertical 0..1 from z=0 to z_top
                u = 0.5 + 0.5 * (px / max(rx, 1e-4))
                v = max(0.0, min(1.0, z / 0.208))
                uvs.append((u, v))

    # Inner collar bevel ring + bottom center cap
    rim_ring_start = len(verts)
    for i in range(n_ang):
        a = 2.0 * math.pi * i / n_ang
        x_norm = math.sin(a)
        y_norm = -math.cos(a)
        z_top, _ = sleeve_top_z_and_flare(x_norm)
        # Step inward to meet the inner lilac neck cleanly
        px = 0.0225 * x_norm
        py = 0.0205 * y_norm
        z = z_top - 0.004
        verts.append((px, py, z))
        if y_norm <= 0.0:
            uvs.append(front_uv(px, z))
        else:
            u = 0.5 + 0.5 * x_norm
            v = max(0.0, min(1.0, z / 0.208))
            uvs.append((u, v))

    bot_center_idx = len(verts)
    verts.append((0.0, 0.0, 0.0))
    uvs.append((CX / float(img_w), 1.0 - Y_BOT / float(img_h)))

    faces = []
    face_mats = []
    for j in range(n_rings - 1):
        for i in range(n_ang):
            ni = (i + 1) % n_ang
            a = j * n_ang + i
            b = j * n_ang + ni
            c = (j + 1) * n_ang + ni
            d = (j + 1) * n_ang + i
            faces.append((a, b, c, d))
            avg_y = 0.25 * (verts[a][1] + verts[b][1] + verts[c][1] + verts[d][1])
            face_mats.append(0 if avg_y <= 0.0001 else 1)

    # Top collar lip closing inward to the neck, matching sleeve front/back color
    top_start = (n_rings - 1) * n_ang
    for i in range(n_ang):
        ni = (i + 1) % n_ang
        a = top_start + i
        b = top_start + ni
        c = rim_ring_start + ni
        d = rim_ring_start + i
        faces.append((a, b, c, d))
        avg_y = 0.25 * (verts[a][1] + verts[b][1] + verts[c][1] + verts[d][1])
        face_mats.append(0 if avg_y <= 0.0001 else 1)

    # Bottom flat cap
    for i in range(n_ang):
        ni = (i + 1) % n_ang
        faces.append((bot_center_idx, ni, i))
        face_mats.append(1)

    mesh = bpy.data.meshes.new('Doussy body sleeve')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv_layer = mesh.uv_layers.new(name='BottleUV')
    for poly_idx, poly in enumerate(mesh.polygons):
        poly.material_index = face_mats[poly_idx]
        poly.use_smooth = True
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            uv_layer.data[loop_idx].uv = uvs[v_idx]

    obj = bpy.data.objects.new('Doussy bottle body', mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(front_mat)
    obj.data.materials.append(back_mat)
    return obj


def build_lathe(name, profile, material, n=96):
    verts, faces = [], []
    for z, rx, ry in profile:
        for i in range(n):
            a = 2.0 * math.pi * i / n
            verts.append((rx * math.sin(a), -ry * math.cos(a), z))
    for j in range(len(profile) - 1):
        for i in range(n):
            ni = (i + 1) % n
            a = j * n + i
            faces.append((a, j * n + ni, (j + 1) * n + ni, (j + 1) * n + i))
    faces.append(tuple(reversed(range(n))))
    faces.append(tuple((len(profile) - 1) * n + i for i in range(n)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    for p in mesh.polygons:
        p.use_smooth = len(p.vertices) == 4
    return obj


def build_crown_cap(gold_mat):
    """Build the sculpted gold crown collar + central rounded dosing dome."""
    n = 128
    # Outer skirt with 2 pointed side peaks at +-X (a=pi/2, 3pi/2)
    z_bot = 0.213
    n_z = 12
    verts = []
    faces = []
    for j in range(n_z):
        t = j / (n_z - 1)
        for i in range(n):
            a = 2.0 * math.pi * i / n
            peak = abs(math.sin(a)) ** 1.7
            z_rim = 0.2285 + 0.0085 * peak
            z = z_bot + t * (z_rim - z_bot)
            # Lower collar sits slightly inset, then flares gracefully out to the crown rim
            r = 0.0222 - 0.0004 * math.sin(min(1.0, t * 2.5) * math.pi) + 0.0028 * (t ** 1.7) * (0.7 + 0.55 * peak)
            verts.append((r * math.sin(a), -r * 0.94 * math.cos(a), z))
    # Inner wall of crown collar so it has real plastic wall thickness
    wall = 0.0020
    inner_start = len(verts)
    for j in range(n_z):
        t = 1.0 - j / (n_z - 1)
        for i in range(n):
            a = 2.0 * math.pi * i / n
            peak = abs(math.sin(a)) ** 1.7
            z_rim = 0.2285 + 0.0085 * peak
            z = 0.222 + t * (z_rim - 0.222)
            r = (0.0222 + 0.0028 * (t ** 1.7) * (0.7 + 0.55 * peak)) - wall
            verts.append((r * math.sin(a), -r * 0.94 * math.cos(a), z))

    total_rings = 2 * n_z
    for j in range(total_rings - 1):
        for i in range(n):
            ni = (i + 1) % n
            a = j * n + i
            faces.append((a, j * n + ni, (j + 1) * n + ni, (j + 1) * n + i))
    faces.append(tuple(reversed(range(n))))
    faces.append(tuple((total_rings - 1) * n + i for i in range(n)))

    mesh = bpy.data.meshes.new('Gold crown collar')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new('Gold crown collar', mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(gold_mat)
    for p in mesh.polygons:
        p.use_smooth = len(p.vertices) == 4

    # Central rounded dosing cap rising out of the crown collar
    dome_profile = [
        (0.221, 0.0150, 0.0142),
        (0.232, 0.0142, 0.0134),
        (0.242, 0.0128, 0.0120),
        (0.249, 0.0114, 0.0108),
        (0.2525, 0.0092, 0.0086),
        (0.2544, 0.0056, 0.0052),
        (0.2550, 0.0018, 0.0016),
    ]
    build_lathe('Gold dosing cap dome', dome_profile, gold_mat, n=96)


def main():
    fg_mask, img_w, img_h = prepare_textures()
    bpy.ops.wm.read_factory_settings(use_empty=True)

    front_mat = make_material('Doussy floral sense front', (1.0, 1.0, 1.0), rough=0.30, image_path=OUT / 'front-label.png')
    back_mat = make_material('Doussy floral sense back', (1.0, 1.0, 1.0), rough=0.30, image_path=OUT / 'back-label.png')
    lilac_mat = make_material('Pearlescent lilac bottle neck', (0.76, 0.60, 0.77), rough=0.25, metal=0.05)
    gold_mat = make_material('Satin gold crown cap', (0.72, 0.53, 0.14), rough=0.28, metal=0.26)

    build_body(front_mat, back_mat, fg_mask, img_w, img_h)
    build_lathe(
        'Inner lilac neck and shoulder',
        [
            (0.175, 0.0250, 0.0225),
            (0.194, 0.0240, 0.0218),
            (0.205, 0.0235, 0.0212),
            (0.211, 0.0218, 0.0202),
            (0.214, 0.0195, 0.0185),
        ],
        lilac_mat,
    )
    build_crown_cap(gold_mat)

    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    bpy.context.object.name = 'doussy-premium-adoucissant'

    glb_path = OUT / 'DoussyAdoucissant.glb'
    bpy.ops.export_scene.gltf(filepath=str(glb_path), export_format='GLB', use_selection=True)

    # Measure final dimensions in cm
    obj = bpy.context.object
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    dims = {k: round(v * 100, 2) for k, v in zip(('w', 'd', 'h'), hi - lo)}
    print('EXPORTED GLB:', glb_path, 'DIMS_CM:', dims, flush=True)

    # Three-view offline renders for visual verification
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16
    scene.render.resolution_x = 520
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (0.30, 0.30, 0.30)

    h = hi.z
    target = Vector((0, 0, h / 2))
    for direction, power in [((-1.5, -2.0, 2.8), 260), ((2.0, 1.2, 2.0), 180)]:
        bpy.ops.object.light_add(type='AREA', location=Vector(direction) * h)
        light = bpy.context.object
        light.data.energy = power * h * h
        light.data.size = h * 1.6
        light.rotation_euler = (target - light.location).to_track_quat('-Z', 'Y').to_euler()

    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.ortho_scale = h * 1.22

    for view, direction in [('front', (0, -3.0, 0.4)), ('three-quarter', (1.6, -2.8, 0.9)), ('back', (-1.0, 3.0, 0.8))]:
        scene.camera.location = target + Vector(direction) * h
        scene.camera.rotation_euler = (target - scene.camera.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(OUT / f'preview-{view}.png')
        bpy.ops.render.render(write_still=True)

    os._exit(0)


if __name__ == '__main__':
    main()
