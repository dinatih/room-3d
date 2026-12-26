"""Build the realistic Cecotec ReadyWarm 5350 Power Box Ceramic Connected IR remote control GLB.

Reference: Official Cecotec manual Fig. 12 (Ref. 05822).
Dimensions (meters):
  Width:  0.042 m (4.2 cm)
  Length: 0.114 m (11.4 cm)
  Height: 0.010 m (1.0 cm)

Coordinate system in Blender (Z-up, exported with export_yup=True):
  X: width  [-0.021, +0.021] m
  Y: length [-0.057, +0.057] m (+Y = front IR emitter tip -> glTF -Z, -Y = cecotec logo bottom -> glTF +Z)
  Z: height [ 0.000, +0.010] m (lying flat on table/vanity, face up toward +Z -> glTF +Y)

Usage:
  blender -b -t 4 --python-exit-code 1 --python scripts/build_cecotec_readywarm_5350_remote.py -- --render-dir /tmp/cecotec5350_remote_renders
"""

import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(REPO_ROOT, "public/items/cecotec-readywarm-5350")
OUT_GLB = os.path.join(OUT_DIR, "cecotec-readywarm-5350-remote.glb")
TEX_DIR = "/tmp/cecotec5350_remote_tex"

RENDER_DIR = None
if "--" in sys.argv:
    args = sys.argv[sys.argv.index("--") + 1:]
    if "--render-dir" in args:
        idx = args.index("--render-dir")
        if idx + 1 < len(args):
            RENDER_DIR = args[idx + 1]

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)

W = 0.042
L = 0.114
H = 0.010
CORNER_R = 0.0065


def find_font(bold=False, size=24):
    candidates = (
        [
            "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/TTF/DejaVuSans.ttf",
            "/usr/share/fonts/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def draw_cecotec_logo(draw, cx, cy, height, color):
    r = height * 0.42
    stroke = max(3, int(round(height * 0.165)))
    gap = height * 0.14
    letters = ["c", "e", "c", "o", "t", "e", "c"]
    widths = [r * 1.95, r * 2.0, r * 1.95, r * 2.05, r * 1.4, r * 2.0, r * 1.95]
    total_w = sum(widths) + gap * (len(letters) - 1)
    x = cx - total_w / 2.0
    for ch, lw in zip(letters, widths):
        lcx = x + lw / 2.0
        bbox = (lcx - r, cy - r, lcx + r, cy + r)
        if ch == "c":
            draw.arc(bbox, start=42, end=318, fill=color, width=stroke)
        elif ch == "e":
            draw.arc(bbox, start=28, end=360, fill=color, width=stroke)
            draw.line((lcx - r + stroke * 0.4, cy - stroke * 0.05, lcx + r - stroke * 0.1, cy - stroke * 0.05), fill=color, width=stroke)
        elif ch == "o":
            draw.arc(bbox, start=-58, end=238, fill=color, width=stroke)
            draw.line((lcx, cy - r - height * 0.24, lcx, cy - r * 0.05), fill=color, width=stroke)
        elif ch == "t":
            stem_x = lcx - r * 0.22
            draw.line((stem_x, cy - r - height * 0.18, stem_x, cy + r * 0.35), fill=color, width=stroke)
            draw.arc((stem_x, cy - r * 0.35, stem_x + r * 1.15, cy + r), start=90, end=195, fill=color, width=stroke)
            draw.line((stem_x - stroke * 0.4, cy - r * 0.38, stem_x + r * 0.85, cy - r * 0.38), fill=color, width=stroke)
        x += lw + gap


def generate_face_texture():
    """Generate crisp 768x2048 face membrane matching official Cecotec Fig. 12."""
    tw, th = 768, 2080
    img = Image.new("RGB", (tw, th), (242, 244, 246))
    d = ImageDraw.Draw(img)

    # Subtle recessed perimeter bezel line
    d.rounded_rectangle((34, 34, tw - 34, th - 34), radius=92, outline=(218, 222, 226), width=5)

    dark = (34, 38, 44)
    mid = (72, 78, 86)
    f_label = find_font(bold=True, size=44)
    f_sm = find_font(bold=True, size=34)

    # Coordinate helper: normalized (nx in [0..1] left->right, ny in [0..1] top->bottom)
    def px(nx, ny):
        return nx * tw, ny * th

    # Soft embossed button halos for top grid
    def draw_soft_button(cx, cy, r=66):
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(247, 248, 250), outline=(212, 216, 222), width=4)

    # Row 1: Power (left) + 24H Timer (right)
    p_x, p_y = px(0.28, 0.14)
    t_x, t_y = px(0.72, 0.14)
    draw_soft_button(p_x, p_y, 70)
    draw_soft_button(t_x, t_y, 70)
    # Power icon
    r = 28
    d.arc((p_x - r, p_y - r, p_x + r, p_y + r), start=-52, end=232, fill=dark, width=7)
    d.line((p_x, p_y - r - 6, p_x, p_y + 2), fill=dark, width=7)
    # 24H icon
    d.text((t_x, t_y), "24H", fill=dark, font=f_label, anchor="mm")

    # Row 2: Modes (left) + Oscillation (center) + Child Lock (right)
    r2_y = 0.255
    m_x, m_y = px(0.24, r2_y)
    o_x, o_y = px(0.50, r2_y)
    l_x, l_y = px(0.76, r2_y)
    for bx, by in ((m_x, m_y), (o_x, o_y), (l_x, l_y)):
        draw_soft_button(bx, by, 64)
    # Mode lines (≡)
    for dy in (-18, 0, 18):
        d.line((m_x - 24, m_y + dy, m_x + 24, m_y + dy), fill=dark, width=7)
    # Oscillation icon (↻)
    ro = 26
    d.arc((o_x - ro, o_y - ro, o_x + ro, o_y + ro), start=-40, end=220, fill=dark, width=7)
    d.polygon([(o_x + 12, o_y - 26), (o_x + 30, o_y - 18), (o_x + 15, o_y - 4)], fill=dark)
    # Child lock padlock icon
    d.rounded_rectangle((l_x - 22, l_y - 6, l_x + 22, l_y + 26), radius=6, outline=dark, width=6)
    d.arc((l_x - 15, l_y - 30, l_x + 15, l_y + 6), start=180, end=360, fill=dark, width=6)

    # Row 3: AUTO (left) + Temperature/Clock setting (right)
    r3_y = 0.365
    a_x, a_y = px(0.28, r3_y)
    s_x, s_y = px(0.72, r3_y)
    draw_soft_button(a_x, a_y, 64)
    draw_soft_button(s_x, s_y, 64)
    d.text((a_x, a_y), "AUTO", fill=dark, font=f_sm, anchor="mm")
    # Clock/Temp dial icon
    rc = 28
    d.ellipse((s_x - rc, s_y - rc, s_x + rc, s_y + rc), outline=dark, width=6)
    d.line((s_x, s_y, s_x, s_y - 16), fill=dark, width=6)
    d.line((s_x, s_y, s_x + 14, s_y - 6), fill=dark, width=6)

    # Center D-pad circular ring (temp down ▽ / temp up △ / center OK)
    dx, dy = px(0.50, 0.60)
    d.ellipse((dx - 244, dy - 244, dx + 244, dy + 244), fill=(238, 240, 243), outline=(72, 76, 82), width=7)
    d.ellipse((dx - 118, dy - 118, dx + 118, dy + 118), fill=(246, 247, 249), outline=(72, 76, 82), width=6)
    d.text((dx, dy), "OK", fill=mid, font=f_sm, anchor="mm")
    # Left triangle (▽ decrease)
    d.polygon([(dx - 208, dy - 22), (dx - 156, dy - 22), (dx - 182, dy + 24)], outline=dark, width=6)
    # Right triangle (△ increase)
    d.polygon([(dx + 156, dy + 22), (dx + 208, dy + 22), (dx + 182, dy - 24)], outline=dark, width=6)

    # Bottom authentic 'cecotec' logo
    lx, ly = px(0.50, 0.865)
    draw_cecotec_logo(d, lx, ly, height=62, color=(30, 34, 40))

    path = os.path.join(TEX_DIR, "remote_face.png")
    img.save(path)
    return path


def generate_back_texture():
    """Subtle CR2025 battery compartment engraving on the rear face."""
    tw, th = 512, 1380
    img = Image.new("RGB", (tw, th), (236, 238, 240))
    d = ImageDraw.Draw(img)
    grey = (160, 165, 172)
    f_sm = find_font(bold=True, size=24)
    # Battery door seam
    d.rounded_rectangle((64, 720, tw - 64, 1280), radius=40, outline=grey, width=5)
    # Thumb grip ribs
    for ry in (800, 822, 844):
        d.line((tw // 2 - 48, ry, tw // 2 + 48, ry), fill=grey, width=5)
    d.text((tw // 2, 920), "OPEN ▼", fill=grey, font=f_sm, anchor="mm")
    d.text((tw // 2, 1080), "CR2025  3V", fill=grey, font=f_sm, anchor="mm")
    d.text((tw // 2, 1130), "+", fill=grey, font=find_font(bold=True, size=34), anchor="mm")
    path = os.path.join(TEX_DIR, "remote_back.png")
    img.save(path)
    return path


def rounded_rect_loop(w, l, r, segs=12):
    hw, hl = w / 2.0, l / 2.0
    corners = [
        (hw - r, hl - r, 0.0, math.pi * 0.5),
        (-hw + r, hl - r, math.pi * 0.5, math.pi),
        (-hw + r, -hl + r, math.pi, math.pi * 1.5),
        (hw - r, -hl + r, math.pi * 1.5, math.pi * 2.0),
    ]
    pts = []
    for cx, cy, a0, a1 in corners:
        for i in range(segs + 1):
            a = a0 + (a1 - a0) * (i / segs)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return pts


def make_object(name, mesh, mat):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def set_smooth(obj):
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    face_path = generate_face_texture()
    back_path = generate_back_texture()

    # Materials
    m_body = bpy.data.materials.new("Mat_Remote_Body")
    bsdf = m_body.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.91, 0.92, 0.93, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.34

    m_face = bpy.data.materials.new("Mat_Remote_Face")
    nt = m_face.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(face_path, check_existing=True)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.28

    m_back = bpy.data.materials.new("Mat_Remote_Back")
    nt = m_back.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex_b = nt.nodes.new("ShaderNodeTexImage")
    tex_b.image = bpy.data.images.load(back_path, check_existing=True)
    nt.links.new(tex_b.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.42

    m_ir = bpy.data.materials.new("Mat_Remote_IR")
    bsdf = m_ir.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.04, 0.02, 0.025, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.08

    m_ring = bpy.data.materials.new("Mat_Remote_DPad")
    bsdf = m_ring.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.94, 0.95, 0.96, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.30

    # 1. Slim rounded remote body shell
    segs = 14
    stations = [
        (0.0020, CORNER_R - 0.0018, 0.0000),
        (0.0005, CORNER_R - 0.0005, 0.0014),
        (0.0000, CORNER_R, 0.0030),
        (0.0000, CORNER_R, H - 0.0022),
        (0.0006, CORNER_R - 0.0005, H - 0.0006),
        (0.0016, CORNER_R - 0.0014, H),
    ]
    bm = bmesh.new()
    rings = []
    for inset, cr, zz in stations:
        pts = rounded_rect_loop(W - 2.0 * inset, L - 2.0 * inset, cr, segs=segs)
        rings.append([bm.verts.new((px, py, zz)) for (px, py) in pts])
    n = len(rings[0])
    for s in range(len(rings) - 1):
        r0, r1 = rings[s], rings[s + 1]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh_body = bpy.data.meshes.new("Remote_Body_Mesh")
    bm.to_mesh(mesh_body)
    bm.free()
    obj_body = make_object("Remote_Body", mesh_body, m_body)
    set_smooth(obj_body)

    # 2. Printed top face membrane plate (slightly inset)
    face_pts = rounded_rect_loop(W - 0.0036, L - 0.0036, CORNER_R - 0.0018, segs=segs)
    bm_f = bmesh.new()
    fverts = [bm_f.verts.new((px, py, H + 0.00015)) for (px, py) in face_pts]
    fface = bm_f.faces.new(fverts)
    uv_l = bm_f.loops.layers.uv.new("UVMap")
    fw, fl = W - 0.0036, L - 0.0036
    for loop in fface.loops:
        co = loop.vert.co
        # +Y is top of remote (row 1 Power/24H), -Y is bottom (cecotec logo)
        loop[uv_l].uv = ((co.x + fw / 2.0) / fw, (co.y + fl / 2.0) / fl)
    mesh_face = bpy.data.meshes.new("Remote_Face_Mesh")
    bm_f.to_mesh(mesh_face)
    bm_f.free()
    make_object("Remote_Face", mesh_face, m_face)

    # 3. Rear battery door engraving plate
    back_pts = rounded_rect_loop(W - 0.0044, L - 0.0044, CORNER_R - 0.0020, segs=segs)
    bm_b = bmesh.new()
    bverts = [bm_b.verts.new((px, py, -0.00015)) for (px, py) in reversed(back_pts)]
    bface = bm_b.faces.new(bverts)
    uv_b = bm_b.loops.layers.uv.new("UVMap")
    bw, bl = W - 0.0044, L - 0.0044
    for loop in bface.loops:
        co = loop.vert.co
        loop[uv_b].uv = (1.0 - (co.x + bw / 2.0) / bw, (co.y + bl / 2.0) / bl)
    mesh_back = bpy.data.meshes.new("Remote_Back_Mesh")
    bm_b.to_mesh(mesh_back)
    bm_b.free()
    make_object("Remote_Back", mesh_back, m_back)

    # 4. Dark glossy IR emitter window on the top front tip (+Y)
    bm_ir = bmesh.new()
    mat_ir = Matrix.Translation((0.0, L / 2.0 - 0.0002, H * 0.5)) @ Matrix.Diagonal((0.015, 0.0028, 0.0042, 1.0))
    bmesh.ops.create_cube(bm_ir, size=1.0, matrix=mat_ir)
    bmesh.ops.bevel(bm_ir, geom=bm_ir.edges, offset=0.0008, segments=2, affect="EDGES", clamp_overlap=True)
    mesh_ir = bpy.data.meshes.new("Remote_IR_Mesh")
    bm_ir.to_mesh(mesh_ir)
    bm_ir.free()
    obj_ir = make_object("Remote_IR", mesh_ir, m_ir)
    set_smooth(obj_ir)

    # 5. Subtle 3D raised circular D-pad rim ring
    dpad_y = (0.5 - 0.60) * (L - 0.0036)
    bm_ring = bmesh.new()
    segs_r = 40
    r_out, r_in = 0.0124, 0.0110
    z_bot, z_top = H, H + 0.0008
    outer_b, outer_t, inner_b, inner_t = [], [], [], []
    for i in range(segs_r):
        a = 2.0 * math.pi * i / segs_r
        ca, sa = math.cos(a), math.sin(a)
        outer_b.append(bm_ring.verts.new((ca * r_out, dpad_y + sa * r_out, z_bot)))
        outer_t.append(bm_ring.verts.new((ca * r_out, dpad_y + sa * r_out, z_top)))
        inner_b.append(bm_ring.verts.new((ca * r_in, dpad_y + sa * r_in, z_bot)))
        inner_t.append(bm_ring.verts.new((ca * r_in, dpad_y + sa * r_in, z_top)))
    for i in range(segs_r):
        j = (i + 1) % segs_r
        bm_ring.faces.new((outer_b[i], outer_b[j], outer_t[j], outer_t[i]))
        bm_ring.faces.new((outer_t[i], outer_t[j], inner_t[j], inner_t[i]))
        bm_ring.faces.new((inner_t[i], inner_t[j], inner_b[j], inner_b[i]))
    bmesh.ops.recalc_face_normals(bm_ring, faces=bm_ring.faces)
    mesh_ring = bpy.data.meshes.new("Remote_DPad_Mesh")
    bm_ring.to_mesh(mesh_ring)
    bm_ring.free()
    obj_ring = make_object("Remote_DPad", mesh_ring, m_ring)
    set_smooth(obj_ring)

    # Ground at Z=0, center X/Y
    bpy.context.view_layer.update()
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    shift = Vector((
        -(min(p.x for p in pts) + max(p.x for p in pts)) / 2.0,
        -(min(p.y for p in pts) + max(p.y for p in pts)) / 2.0,
        -min(p.z for p in pts),
    ))
    for o in objs:
        o.location += shift
    bpy.context.view_layer.update()

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        use_selection=False,
    )
    print(f"Exported: {OUT_GLB} ({os.path.getsize(OUT_GLB) / 1024.0:.1f} KiB)")

    if RENDER_DIR:
        os.makedirs(RENDER_DIR, exist_ok=True)
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 20
        scene.cycles.use_denoising = False
        scene.render.resolution_x = 800
        scene.render.resolution_y = 640
        scene.render.image_settings.file_format = "PNG"

        world = bpy.data.worlds.new("W")
        world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.76, 0.78, 0.82, 1.0)
        world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.75
        scene.world = world

        target = Vector((0.0, 0.0, H * 0.5))
        for name, loc, energy in [
            ("Key", (0.14, -0.10, 0.25), 3.2),
            ("Fill", (-0.18, 0.14, 0.20), 1.8),
            ("Bottom", (0.0, 0.0, -0.25), 1.6),
        ]:
            ld = bpy.data.lights.new(name, "AREA")
            ld.energy = energy
            ld.size = 0.22
            lo = bpy.data.objects.new(name, ld)
            scene.collection.objects.link(lo)
            lo.location = loc
            lo.rotation_euler = (target - lo.location).to_track_quat("-Z", "Y").to_euler()

        cd = bpy.data.cameras.new("Cam")
        cd.lens = 50
        cam = bpy.data.objects.new("Cam", cd)
        scene.collection.objects.link(cam)
        scene.camera = cam

        for fname, loc in [
            ("remote-front.png", (0.0, -0.005, 0.21)),
            ("remote-three-quarter.png", (0.11, -0.12, 0.13)),
            ("remote-back.png", (0.0, 0.005, -0.21)),
        ]:
            cam.location = loc
            cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = os.path.join(RENDER_DIR, fname)
            bpy.ops.render.render(write_still=True)
            print("Rendered:", scene.render.filepath)


if __name__ == "__main__":
    main()
