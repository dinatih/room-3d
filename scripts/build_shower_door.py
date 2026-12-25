"""
Build the realistic Kermi CADA white-framed pivot shower door GLB from user photos.

Output:
  public/items/shower-door/shower-door.glb

Coordinate system in Blender (Z-up, meters; converted by glTF export_yup=True):
  X : width [-0.355, +0.355] m (71.0 cm)
        -X = West wall (right when looking from bathroom; red towel & CADA sticker side)
        +X = East wall (left when looking from bathroom; Oral-B / hinge side)
  Y : depth centered at 0
        +Y = North / bathroom / OUTSIDE (-Z in Three.js)
        -Y = South / shower   / INSIDE  (+Z in Three.js)
  Z : height [0.000, 2.000] m (200.0 cm, sitting flush on top of shower tray rim)

Hierarchy exported to glTF:
  ShowerDoorFrame (Empty at origin)
    - Frame_* meshes (double-stepped wall jambs, top header rail, bottom sill,
      magnetic jamb seals, top/bottom pivot brackets, CADA sticker decal)
  ShowerDoorLeaf (Empty at hinge pivot (+0.268, 0.0, 0.0))
    - Leaf_* meshes (rounded hinge tube + caps, top/bottom rails with drip lip,
      extruded ribbed C-grip closing/handle profile + magnetic seal + screws,
      frosted pebbled glass panel)
"""

import io
import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix
from PIL import Image, ImageDraw, ImageFont, ImageFilter

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public/items/shower-door/shower-door.glb")
OUT_PREVIEW = os.path.join(REPO_ROOT, "public/items/shower-door/shower-door_3d_preview.png")

# Optional render output directory passed via `-- --render-dir <dir>`
RENDER_DIR = None
if "--" in sys.argv:
    args = sys.argv[sys.argv.index("--") + 1:]
    if "--render-dir" in args:
        idx = args.index("--render-dir")
        if idx + 1 < len(args):
            RENDER_DIR = args[idx + 1]

# ── Exact dimensions (meters; 1 m = 100 cm) ──────────────────────────────────
TOTAL_W = 0.710
HALF_W = TOTAL_W / 2.0            # 0.355
TOTAL_H = 2.000

OUTER_JAMB_W = 0.036              # Outer wall U-channel width
INNER_JAMB_W = 0.030              # Inner telescoping adjustment channel width
JAMB_W = OUTER_JAMB_W + INNER_JAMB_W  # 0.066 each side
OUTER_JAMB_D = 0.052              # Depth of outer wall channel (distinct 5 mm step)
INNER_JAMB_D = 0.042              # Depth of inner adjustment channel

INNER_OPEN_HALF_W = HALF_W - JAMB_W   # 0.289 (span between jamb inner faces = 0.578)

HEADER_H = 0.044
HEADER_D = 0.042
SILL_H = 0.028
SILL_D = 0.042

# Hinge pivot on East (+X) side, slightly inset from East jamb inner face (matches Photo 5)
PIVOT_X = 0.268
PIVOT_Y = 0.0065

# Door leaf bounds in world X when closed
LEAF_EAST_X = 0.284               # Hinge tube outer edge (0.5 cm gap to East jamb 0.289)
LEAF_WEST_X = -0.286              # Magnetic closing edge meeting West jamb (-0.289 + 0.003 seal)
LEAF_Z0 = 0.031                   # 3 mm clearance above sill
LEAF_Z1 = TOTAL_H - HEADER_H - 0.004  # 1.952 (4 mm clearance under header rail)
LEAF_H = LEAF_Z1 - LEAF_Z0

# Leaf rail profile
RAIL_H = 0.036
RAIL_D = 0.026
GLASS_T = 0.005

# Hinge vertical rounded tube
HINGE_TUBE_R = 0.0125
HINGE_TUBE_LOCAL_X = 0.0          # Centered directly on pivot axis!

# Textures directory inside scratch (packed into GLB, no loose files in repo)
TEX_TMP = "/tmp/shower_door_tex"
os.makedirs(TEX_TMP, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def generate_cada_sticker_png(path: str):
    """Create crisp CADA brand label texture matching Photos 2 & 8."""
    w, h = 512, 256
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded cream-white sticker background
    pad = 12
    draw.rounded_rectangle(
        [pad, pad, w - pad, h - pad],
        radius=36,
        fill=(238, 234, 224, 255),
        outline=(210, 204, 192, 255),
        width=4,
    )

    font = None
    for candidate in (
        "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/noto/NotoSans-Bold.ttf",
    ):
        if os.path.exists(candidate):
            font = ImageFont.truetype(candidate, 132)
            break
    if font is None:
        font = ImageFont.load_default()

    text = "CADA"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (w - tw) / 2 - bbox[0]
    ty = (h - th) / 2 - bbox[1] - 4
    draw.text((tx, ty), text, fill=(0, 0, 0, 255), font=font, stroke_width=3, stroke_fill=(0, 0, 0, 255))

    img.save(path)


def generate_frosted_glass_maps(normal_path: str, rough_path: str, color_path: str):
    """Generate subtle pebbled/frosted + faint water-streak maps matching Photos 1 & 2."""
    rng = np.random.default_rng(42)
    w, h = 512, 1024

    # Base fine frosted grain (high frequency)
    fine = rng.normal(0.0, 1.0, (h, w)).astype(np.float32)
    fine_img = Image.fromarray(np.clip((fine * 0.25 + 0.5) * 255, 0, 255).astype(np.uint8))
    fine_blur = np.asarray(fine_img.filter(ImageFilter.GaussianBlur(radius=1.1)), dtype=np.float32) / 255.0

    # Medium pebbled/mottled condensation haze (low frequency)
    coarse = rng.normal(0.0, 1.0, (h // 8, w // 8)).astype(np.float32)
    coarse_img = Image.fromarray(np.clip((coarse * 0.35 + 0.5) * 255, 0, 255).astype(np.uint8))
    coarse_up = np.asarray(
        coarse_img.resize((w, h), resample=Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(radius=6.0)),
        dtype=np.float32,
    ) / 255.0

    # Subtle vertical water-streak pattern
    streak_1d = rng.normal(0.0, 1.0, (1, w // 2)).astype(np.float32)
    streak_img = Image.fromarray(np.clip((streak_1d * 0.35 + 0.5) * 255, 0, 255).astype(np.uint8))
    streak = np.asarray(
        streak_img.resize((w, h), resample=Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(radius=2.5)),
        dtype=np.float32,
    ) / 255.0

    height = fine_blur * 0.55 + coarse_up * 0.30 + streak * 0.15

    # Compute tangent-space normal map from height field
    gy, gx = np.gradient(height)
    strength = 2.6
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(nx)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack(
        [
            (nx / norm * 0.5 + 0.5) * 255.0,
            (ny / norm * 0.5 + 0.5) * 255.0,
            (nz / norm * 0.5 + 0.5) * 255.0,
        ],
        axis=-1,
    ).clip(0, 255).astype(np.uint8)
    Image.fromarray(rgb, mode="RGB").save(normal_path)

    # Roughness map: warm frosted glass around 0.32–0.54 (matte hazy look, Photos 1 & 2)
    rough = np.clip(0.32 + 0.16 * coarse_up + 0.08 * fine_blur, 0.25, 0.60)
    Image.fromarray((rough * 255.0).astype(np.uint8), mode="L").save(rough_path)

    # Base color RGBA map: warm greyish-beige frosted translucent glass (matches Photos 1 & 2)
    r = np.clip(198 + (coarse_up - 0.5) * 20 + (streak - 0.5) * 12, 174, 222)
    g = np.clip(194 + (coarse_up - 0.5) * 20 + (streak - 0.5) * 12, 170, 218)
    b = np.clip(182 + (coarse_up - 0.5) * 18 + (streak - 0.5) * 10, 158, 206)
    a = np.clip(104 + (coarse_up - 0.5) * 32 + (streak - 0.5) * 16, 76, 138)
    rgba = np.stack([r, g, b, a], axis=-1).astype(np.uint8)
    Image.fromarray(rgba, mode="RGBA").save(color_path)


def make_image_node(nodes, path: str, colorspace: str):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = colorspace
    img.pack()
    node = nodes.new("ShaderNodeTexImage")
    node.image = img
    return node


def build_materials():
    mats = {}

    def make_simple_mat(name, color, roughness, metallic=0.0, coat=0.0):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
        return mat

    # Warm satin-white powder-coated aluminum/PVC (matches Photos 1, 2, 4, 8)
    mats["frame"] = make_simple_mat("CadaWhiteFrame", (0.86, 0.84, 0.78), roughness=0.28, metallic=0.08, coat=0.18)
    # Slightly warmer satin molded end-caps & pivot blocks
    mats["cap"] = make_simple_mat("CadaWhiteCap", (0.83, 0.80, 0.73), roughness=0.36, metallic=0.0, coat=0.08)
    # Dark brown-black matte rubber magnetic seal strips (Photos 3, 4, 7)
    mats["seal"] = make_simple_mat("CadaMagneticSeal", (0.022, 0.017, 0.014), roughness=0.86, metallic=0.0)
    # Phillips screw head (dark stainless steel, Photo 3)
    mats["screw"] = make_simple_mat("CadaScrewMetal", (0.28, 0.29, 0.30), roughness=0.32, metallic=0.92)
    # Subtle dark groove recess inside hollow extrusion top/bottom (Photo 3 & 7)
    mats["cavity"] = make_simple_mat("CadaInnerCavity", (0.14, 0.12, 0.10), roughness=0.78, metallic=0.05)

    # CADA sticker decal material
    sticker_path = os.path.join(TEX_TMP, "cada_sticker.png")
    generate_cada_sticker_png(sticker_path)
    mat_sticker = bpy.data.materials.new("CadaSticker")
    mat_sticker.use_nodes = True
    nt = mat_sticker.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = make_image_node(nt.nodes, sticker_path, "sRGB")
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.58
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.22
    mat_sticker.blend_method = "CLIP" if hasattr(mat_sticker, "blend_method") else "HASHED"
    mats["sticker"] = mat_sticker

    # Frosted/pebbled warm translucent glass panel (Photos 1 & 2)
    normal_path = os.path.join(TEX_TMP, "frosted_normal.png")
    rough_path = os.path.join(TEX_TMP, "frosted_rough.png")
    color_path = os.path.join(TEX_TMP, "frosted_color.png")
    generate_frosted_glass_maps(normal_path, rough_path, color_path)

    mat_glass = bpy.data.materials.new("CadaFrostedGlass")
    mat_glass.use_nodes = True
    nt = mat_glass.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    c_node = make_image_node(nt.nodes, color_path, "sRGB")
    r_node = make_image_node(nt.nodes, rough_path, "Non-Color")
    n_node = make_image_node(nt.nodes, normal_path, "Non-Color")
    normal_map = nt.nodes.new("ShaderNodeNormalMap")
    normal_map.inputs["Strength"].default_value = 0.45

    nt.links.new(c_node.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(c_node.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(r_node.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(n_node.outputs["Color"], normal_map.inputs["Color"])
    nt.links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Metallic"].default_value = 0.02
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = 1.49
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.55
    if hasattr(mat_glass, "blend_method"):
        mat_glass.blend_method = "BLEND"
    mat_glass.use_backface_culling = False
    mats["glass"] = mat_glass

    return mats


def create_empty(name: str, location=(0.0, 0.0, 0.0), parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    if parent is not None:
        obj.parent = parent
    return obj


def make_beveled_box(name: str, size, center, mat, bevel_width=0.0018, segments=2, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)))
    if bevel_width > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_width,
            offset_type="OFFSET",
            segments=segments,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_extruded_profile(name: str, points_xy, z0: float, z1: float, mat, parent=None, smooth=True):
    """Extrude a closed 2D polygon in XY cleanly from z0 to z1 with end caps."""
    bm = bmesh.new()
    bottom_verts = [bm.verts.new((x, y, z0)) for (x, y) in points_xy]
    top_verts = [bm.verts.new((x, y, z1)) for (x, y) in points_xy]
    n = len(points_xy)

    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bottom_verts[i], bottom_verts[j], top_verts[j], top_verts[i]))

    bm.faces.new(list(reversed(bottom_verts)))
    bm.faces.new(top_verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_uv_plane(name: str, width: float, height: float, center, normal_axis: str, mat, parent=None):
    """Create a UV-mapped quad facing +Y (outside/bathroom) or -Y (inside)."""
    hw, hh = width / 2.0, height / 2.0
    bm = bmesh.new()
    if normal_axis == "+Y":
        # Facing bathroom (+Y in Blender, -Z in Three.js). Viewed from +Y looking toward -Y,
        # left on screen is +X and right on screen is -X.
        v0 = bm.verts.new((+hw, 0.0, -hh))
        v1 = bm.verts.new((-hw, 0.0, -hh))
        v2 = bm.verts.new((-hw, 0.0, +hh))
        v3 = bm.verts.new((+hw, 0.0, +hh))
    else:
        v0 = bm.verts.new((-hw, 0.0, -hh))
        v1 = bm.verts.new((+hw, 0.0, -hh))
        v2 = bm.verts.new((+hw, 0.0, +hh))
        v3 = bm.verts.new((-hw, 0.0, +hh))
    face = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.verify()
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_cylinder(name: str, radius: float, height: float, center, mat, segments=28, axis="Z", parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=height,
    )
    if axis == "Y":
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"))
    elif axis == "X":
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "Y"))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_box_uv_glass(name: str, width: float, depth: float, height: float, center, mat, parent=None):
    """Create thin glass pane with clean [0..1] planar UVs on front and back faces."""
    hw, hd, hh = width / 2.0, depth / 2.0, height / 2.0
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((width, depth, height, 1.0)))
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            u = (co.x + hw) / width
            v = (co.z + hh) / height
            loop[uv_layer].uv = (u, v)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def build_frame(frame_root, mats):
    """Build fixed double-stepped CADA jambs, top header rail, bottom sill, seals, brackets & sticker."""
    # West (-X, CADA / red towel side) double-stepped jamb
    west_outer_x = -HALF_W + OUTER_JAMB_W / 2.0
    west_inner_x = -HALF_W + OUTER_JAMB_W + INNER_JAMB_W / 2.0
    make_beveled_box(
        "Frame_JambWestOuter",
        (OUTER_JAMB_W, OUTER_JAMB_D, TOTAL_H),
        (west_outer_x, 0.0, TOTAL_H / 2.0),
        mats["frame"],
        bevel_width=0.0018,
        parent=frame_root,
    )
    make_beveled_box(
        "Frame_JambWestInner",
        (INNER_JAMB_W, INNER_JAMB_D, TOTAL_H - 0.002),
        (west_inner_x, 0.0, TOTAL_H / 2.0),
        mats["frame"],
        bevel_width=0.0016,
        parent=frame_root,
    )

    # East (+X, Oral-B / hinge side) double-stepped jamb
    east_outer_x = HALF_W - OUTER_JAMB_W / 2.0
    east_inner_x = HALF_W - OUTER_JAMB_W - INNER_JAMB_W / 2.0
    make_beveled_box(
        "Frame_JambEastOuter",
        (OUTER_JAMB_W, OUTER_JAMB_D, TOTAL_H),
        (east_outer_x, 0.0, TOTAL_H / 2.0),
        mats["frame"],
        bevel_width=0.0018,
        parent=frame_root,
    )
    make_beveled_box(
        "Frame_JambEastInner",
        (INNER_JAMB_W, INNER_JAMB_D, TOTAL_H - 0.002),
        (east_inner_x, 0.0, TOTAL_H / 2.0),
        mats["frame"],
        bevel_width=0.0016,
        parent=frame_root,
    )

    # Dark rubber magnetic/wiper seal strip recessed along inner face of West closing jamb
    make_beveled_box(
        "Frame_SealWest",
        (0.0085, 0.013, LEAF_H - 0.002),
        (-INNER_OPEN_HALF_W + 0.0025, PIVOT_Y, (LEAF_Z0 + LEAF_Z1) / 2.0),
        mats["seal"],
        bevel_width=0.001,
        segments=1,
        parent=frame_root,
    )
    # Matching dark vertical seal strip along inner face of East hinge jamb (matches Photo 4)
    make_beveled_box(
        "Frame_SealEast",
        (0.0075, 0.012, LEAF_H - 0.002),
        (INNER_OPEN_HALF_W - 0.0020, PIVOT_Y, (LEAF_Z0 + LEAF_Z1) / 2.0),
        mats["seal"],
        bevel_width=0.001,
        segments=1,
        parent=frame_root,
    )

    # Top horizontal header rail spanning between inner faces of the two jambs (Photo 2 & Photo 8)
    span_w = INNER_OPEN_HALF_W * 2.0 + 0.004
    make_beveled_box(
        "Frame_HeaderRail",
        (span_w, HEADER_D, HEADER_H),
        (0.0, 0.0, TOTAL_H - HEADER_H / 2.0),
        mats["frame"],
        bevel_width=0.0020,
        parent=frame_root,
    )
    # Subtle outer top ridge on header rail
    make_beveled_box(
        "Frame_HeaderLip",
        (span_w - 0.002, 0.006, 0.009),
        (0.0, HEADER_D / 2.0 - 0.003, TOTAL_H - HEADER_H + 0.0045),
        mats["frame"],
        bevel_width=0.0008,
        segments=1,
        parent=frame_root,
    )

    # Bottom horizontal sill / drip threshold (Photo 1)
    make_beveled_box(
        "Frame_BottomSill",
        (span_w, SILL_D, SILL_H),
        (0.0, 0.0, SILL_H / 2.0),
        mats["frame"],
        bevel_width=0.0018,
        parent=frame_root,
    )
    # Stepped inside drip lip on the sill
    make_beveled_box(
        "Frame_BottomDripLip",
        (span_w - 0.004, 0.010, 0.012),
        (0.0, -SILL_D / 2.0 + 0.005, SILL_H + 0.004),
        mats["frame"],
        bevel_width=0.0012,
        segments=1,
        parent=frame_root,
    )

    # Top & bottom pivot bracket blocks mounted at hinge axis under header / on sill (Photo 5)
    make_beveled_box(
        "Frame_TopPivotBracket",
        (0.028, 0.028, 0.008),
        (PIVOT_X, PIVOT_Y, TOTAL_H - HEADER_H - 0.002),
        mats["cap"],
        bevel_width=0.0012,
        parent=frame_root,
    )
    make_cylinder(
        "Frame_TopPivotPin",
        radius=0.007,
        height=0.014,
        center=(PIVOT_X, PIVOT_Y, TOTAL_H - HEADER_H - 0.005),
        mat=mats["cap"],
        parent=frame_root,
    )
    make_beveled_box(
        "Frame_BottomPivotBracket",
        (0.028, 0.028, 0.009),
        (PIVOT_X, PIVOT_Y, SILL_H + 0.001),
        mats["cap"],
        bevel_width=0.0012,
        parent=frame_root,
    )

    # Subtle stopper tab near West end under header rail (visible in Photo 2 top-right!)
    make_beveled_box(
        "Frame_TopStopper",
        (0.024, 0.018, 0.007),
        (-0.228, 0.0, TOTAL_H - HEADER_H - 0.0025),
        mats["cap"],
        bevel_width=0.0010,
        parent=frame_root,
    )

    # CADA brand sticker decal on outer face (+Y Blender = -Z Three) of West outer jamb (Photo 2 & 8)
    make_uv_plane(
        "Frame_CadaSticker",
        width=0.032,
        height=0.016,
        center=(west_outer_x + 0.001, OUTER_JAMB_D / 2.0 + 0.0005, TOTAL_H - 0.044),
        normal_axis="+Y",
        mat=mats["sticker"],
        parent=frame_root,
    )


def closing_handle_profile_xy(origin_x: float):
    """
    2D cross-section of the extruded white closing/handle edge profile (Photos 3 & 7).
    Coordinates relative to door leaf local space (pivot at X=0; door runs toward -X).
    - Flat structural core holding the glass
    - Curved symmetric C-shaped vertical pull-handle grip lips on BOTH faces (+Y out, -Y in)
    - Outer closing flange at -X holding the dark vertical magnetic seal strip
    """
    # x0 is the rightmost (glass-side) edge of the handle profile; closes toward -X
    x_g = origin_x
    pts = [
        # Glass-side inner face (shower side -Y to bathroom side +Y)
        (x_g + 0.012, -0.0115),
        (x_g - 0.006, -0.0115),
        # Shower-side (-Y) curved C-grip lip (Photo 3 & 7)
        (x_g - 0.010, -0.0155),
        (x_g - 0.014, -0.0215),
        (x_g - 0.018, -0.0245),
        (x_g - 0.021, -0.0240),
        (x_g - 0.021, -0.0210),
        (x_g - 0.017, -0.0185),
        (x_g - 0.015, -0.0125),
        # Closing channel seat for magnetic seal
        (x_g - 0.017, -0.0085),
        (x_g - 0.023, -0.0085),
        (x_g - 0.023, -0.0060),
        (x_g - 0.018, -0.0060),
        (x_g - 0.018, +0.0060),
        (x_g - 0.023, +0.0060),
        (x_g - 0.023, +0.0085),
        (x_g - 0.017, +0.0085),
        # Bathroom-side (+Y) curved C-grip lip (prominent vertical ergonomic pull handle)
        (x_g - 0.015, +0.0135),
        (x_g - 0.018, +0.0195),
        (x_g - 0.022, +0.0225),
        (x_g - 0.024, +0.0255),
        (x_g - 0.021, +0.0272),
        (x_g - 0.016, +0.0265),
        (x_g - 0.011, +0.0225),
        (x_g - 0.006, +0.0150),
        (x_g - 0.003, +0.0115),
        (x_g + 0.012, +0.0115),
    ]
    return pts


def build_leaf(leaf_root, mats):
    """Build movable door leaf in local space relative to hinge pivot (PIVOT_X, PIVOT_Y, 0)."""
    # Local X coordinates (0 = pivot axis at East side, extending toward -X to closing edge)
    west_local_x = LEAF_WEST_X - PIVOT_X          # -0.551
    east_edge_local_x = LEAF_EAST_X - PIVOT_X     # +0.016

    # Handle / closing profile core reference X
    handle_ref_x = west_local_x + 0.024           # -0.527
    glass_east_x = -HINGE_TUBE_R - 0.004          # -0.0165
    glass_west_x = handle_ref_x + 0.008           # -0.519
    glass_w = glass_east_x - glass_west_x         # ~0.5025
    glass_cx = (glass_east_x + glass_west_x) / 2.0

    # 1. Full-height rounded vertical white hinge/pivot tube (Photo 2 left, Photo 6)
    # Centered on pivot axis (0, 0) so rotation stays strictly coaxial with zero wobble.
    tube_y = 0.0
    make_cylinder(
        "Leaf_HingeTube",
        radius=HINGE_TUBE_R,
        height=LEAF_H,
        center=(HINGE_TUBE_LOCAL_X, tube_y, (LEAF_Z0 + LEAF_Z1) / 2.0),
        mat=mats["frame"],
        segments=28,
        parent=leaf_root,
    )
    # Molded connector flange between hinge tube and rails/glass stile
    make_beveled_box(
        "Leaf_HingeFlange",
        (0.022, 0.022, LEAF_H),
        (-0.014, 0.0, (LEAF_Z0 + LEAF_Z1) / 2.0),
        mats["frame"],
        bevel_width=0.0014,
        parent=leaf_root,
    )
    # Flat-topped rounded white plastic end cap sitting proudly on top of hinge tube (Photo 6!)
    make_cylinder(
        "Leaf_HingeTopCap",
        radius=HINGE_TUBE_R + 0.0022,
        height=0.0095,
        center=(HINGE_TUBE_LOCAL_X, tube_y, LEAF_Z1 + 0.0035),
        mat=mats["cap"],
        segments=28,
        parent=leaf_root,
    )
    make_cylinder(
        "Leaf_HingeBottomCap",
        radius=HINGE_TUBE_R + 0.0020,
        height=0.007,
        center=(HINGE_TUBE_LOCAL_X, tube_y, LEAF_Z0 - 0.002),
        mat=mats["cap"],
        segments=28,
        parent=leaf_root,
    )
    # Subtle outer hinge-corner shoulder bridge matching Photo 6
    make_beveled_box(
        "Leaf_HingeTopShoulder",
        (0.024, 0.016, 0.010),
        (-0.013, 0.003, LEAF_Z1 - 0.005),
        mats["cap"],
        bevel_width=0.0010,
        parent=leaf_root,
    )

    # 2. Top and bottom extruded white door rails (Photo 2, 5, 6)
    rail_east_x = -HINGE_TUBE_R - 0.001
    rail_west_x = handle_ref_x + 0.002
    rail_w = rail_east_x - rail_west_x
    rail_cx = (rail_east_x + rail_west_x) / 2.0
    make_beveled_box(
        "Leaf_TopRail",
        (rail_w, RAIL_D, RAIL_H),
        (rail_cx, 0.0, LEAF_Z1 - RAIL_H / 2.0),
        mats["frame"],
        bevel_width=0.0016,
        parent=leaf_root,
    )
    # Raised outer lip along top rail stopping cleanly at hinge tube (visible in Photo 6 & Photo 5!)
    make_beveled_box(
        "Leaf_TopRailOuterLip",
        (rail_w + 0.002, 0.006, 0.007),
        (rail_cx, RAIL_D / 2.0 + 0.001, LEAF_Z1 - 0.0035),
        mats["frame"],
        bevel_width=0.0010,
        segments=1,
        parent=leaf_root,
    )
    make_beveled_box(
        "Leaf_TopRailInnerLip",
        (rail_w + 0.002, 0.005, 0.006),
        (rail_cx, -RAIL_D / 2.0 - 0.0005, LEAF_Z1 - 0.003),
        mats["frame"],
        bevel_width=0.0008,
        segments=1,
        parent=leaf_root,
    )

    make_beveled_box(
        "Leaf_BottomRail",
        (rail_w, RAIL_D, RAIL_H),
        (rail_cx, 0.0, LEAF_Z0 + RAIL_H / 2.0),
        mats["frame"],
        bevel_width=0.0016,
        parent=leaf_root,
    )
    make_beveled_box(
        "Leaf_BottomRailOuterLip",
        (rail_w + 0.002, 0.006, 0.007),
        (rail_cx, RAIL_D / 2.0 + 0.001, LEAF_Z0 + 0.0035),
        mats["frame"],
        bevel_width=0.0010,
        segments=1,
        parent=leaf_root,
    )

    # 3. Extruded C-grip closing / full-height vertical handle profile (Photos 3 & 7)
    handle_pts = closing_handle_profile_xy(handle_ref_x)
    make_extruded_profile(
        "Leaf_ClosingHandleProfile",
        handle_pts,
        LEAF_Z0,
        LEAF_Z1,
        mats["frame"],
        parent=leaf_root,
        smooth=True,
    )
    # 3 subtle dark hollow rib slots visible on top cross-section (Photos 3 & 7)
    for k in (-1, 0, 1):
        make_beveled_box(
            f"Leaf_HandleTopRib_{k+1}",
            (0.0085, 0.0022, 0.0025),
            (handle_ref_x - 0.009, k * 0.0042, LEAF_Z1 - 0.0005),
            mats["cavity"],
            bevel_width=0.0002,
            segments=1,
            parent=leaf_root,
        )

    # Dark brown/black magnetic seal strip embedded in closing edge (Photos 3 & 7)
    make_beveled_box(
        "Leaf_MagneticSeal",
        (0.0080, 0.0112, LEAF_H - 0.004),
        (handle_ref_x - 0.0225, 0.0, (LEAF_Z0 + LEAF_Z1) / 2.0),
        mats["seal"],
        bevel_width=0.0009,
        segments=1,
        parent=leaf_root,
    )

    # Recessed metallic Phillips screw heads sitting cleanly flush on outer handle face (Photo 3)
    for label, sz in (("Top", LEAF_Z1 - 0.016), ("Bottom", LEAF_Z0 + 0.016)):
        sx = handle_ref_x - 0.0185
        sy = 0.0268
        make_cylinder(
            f"Leaf_ClosingScrew_{label}",
            radius=0.0036,
            height=0.0020,
            center=(sx, sy, sz),
            mat=mats["screw"],
            segments=18,
            axis="Y",
            parent=leaf_root,
        )
        # Subtle Phillips cross slots
        make_beveled_box(
            f"Leaf_ClosingScrewSlotH_{label}",
            (0.0046, 0.0012, 0.0011),
            (sx, sy + 0.0008, sz),
            mats["seal"],
            bevel_width=0.0001,
            segments=1,
            parent=leaf_root,
        )
        make_beveled_box(
            f"Leaf_ClosingScrewSlotV_{label}",
            (0.0011, 0.0012, 0.0046),
            (sx, sy + 0.0008, sz),
            mats["seal"],
            bevel_width=0.0001,
            segments=1,
            parent=leaf_root,
        )

    # 4. Frosted / pebbled warm translucent glass panel (Photos 1 & 2)
    glass_z0 = LEAF_Z0 + RAIL_H - 0.004
    glass_z1 = LEAF_Z1 - RAIL_H + 0.004
    make_box_uv_glass(
        "Leaf_FrostedGlass",
        width=glass_w + 0.008,
        depth=GLASS_T,
        height=glass_z1 - glass_z0,
        center=(glass_cx, 0.0, (glass_z0 + glass_z1) / 2.0),
        mat=mats["glass"],
        parent=leaf_root,
    )


def export_glb(path: str):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,       # Preserve ShowerDoorLeaf pivot transform!
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_draco_mesh_compression_enable=False,
    )


def render_verification_views(render_dir: str, leaf_root):
    """Fast Cycles/EEVEE multi-angle inspection renders (front closed, 3/4 open, handle/profile closeup, CADA closeup)."""
    os.makedirs(render_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 1100
    scene.render.image_settings.file_format = "PNG"
    scene.eevee.taa_render_samples = 16

    # Neutral warm bathroom-like world background
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.76, 0.72, 0.64, 1.0)
    bg.inputs[1].default_value = 0.8

    # Soft studio lighting
    def add_area(name, loc, target, energy, size, color=(1.0, 0.96, 0.90)):
        data = bpy.data.lights.new(name, type="AREA")
        data.energy = energy
        data.size = size
        data.color = color
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        obj.location = loc
        direction = Vector(target) - Vector(loc)
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return obj

    add_area("Key", (0.6, 2.2, 2.3), (0.0, 0.0, 1.0), 120, 1.8)
    add_area("Fill", (-1.1, 1.8, 1.4), (0.0, 0.0, 1.0), 55, 1.6, (0.94, 0.96, 1.0))
    add_area("Rim", (0.0, -1.6, 2.0), (0.0, 0.0, 1.0), 80, 1.4, (1.0, 0.93, 0.82))

    # Subtle mock tiled alcove behind shower door so frosted glass translucency reads clearly
    tile_mat = bpy.data.materials.new("MockWall")
    tile_mat.use_nodes = True
    bsdf = tile_mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.78, 0.73, 0.64, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.55
    mock_back = make_beveled_box("Mock_BackWall", (0.71, 0.02, 2.15), (0.0, -0.71, 1.075), tile_mat, bevel_width=0)
    mock_west = make_beveled_box("Mock_WestWall", (0.04, 0.76, 2.15), (-0.375, -0.35, 1.075), tile_mat, bevel_width=0)
    mock_east = make_beveled_box("Mock_EastWall", (0.04, 0.76, 2.15), (0.375, -0.35, 1.075), tile_mat, bevel_width=0)

    # Mock darker vertical bar inside shower to show translucency & frosting clearly
    bar_mat = bpy.data.materials.new("MockBar")
    bar_mat.use_nodes = True
    bar_mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (0.38, 0.38, 0.40, 1.0)
    bar_mat.node_tree.nodes.get("Principled BSDF").inputs["Metallic"].default_value = 0.9
    bar_mat.node_tree.nodes.get("Principled BSDF").inputs["Roughness"].default_value = 0.25
    mock_bar = make_cylinder("Mock_ShowerBar", 0.016, 0.75, (0.0, -0.64, 1.40), bar_mat)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    def shoot(filename, loc, target, lens=42, leaf_angle_deg=0.0):
        leaf_root.rotation_euler = (0.0, 0.0, math.radians(leaf_angle_deg))
        cam.location = loc
        cam_data.lens = lens
        direction = Vector(target) - Vector(loc)
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(render_dir, filename)
        bpy.ops.render.render(write_still=True)

    # 1. Front closed (compare directly with Photo 2)
    shoot("01_front_closed.png", (0.0, 2.9, 1.02), (0.0, 0.0, 1.00), lens=50, leaf_angle_deg=0.0)
    # 2. 3/4 Open outward (positive Z rotation swings (-X) leaf toward (+Y) bathroom!)
    shoot("02_three_quarter_open.png", (-0.85, 2.35, 1.25), (0.0, 0.12, 1.05), lens=40, leaf_angle_deg=-68.0)
    # 3. Close-up closing/handle edge open (compare with Photos 3 & 7)
    shoot("03_closeup_handle_open.png", (-0.18, 0.92, 2.08), (0.08, 0.44, 1.92), lens=52, leaf_angle_deg=-68.0)
    # 4. Close-up top-right CADA sticker & hinge tube (compare with Photos 2, 6, 8)
    shoot("04_closeup_cada_sticker.png", (-0.29, 0.42, 1.96), (-0.33, 0.02, 1.955), lens=65, leaf_angle_deg=0.0)
    # 5. Close-up top-left hinge tube cap (compare with Photo 6)
    shoot("05_closeup_hinge_cap.png", (0.20, 0.36, 1.97), (0.26, 0.0, 1.945), lens=55, leaf_angle_deg=0.0)

    # Restore neutral state & remove mock walls
    leaf_root.rotation_euler = (0.0, 0.0, 0.0)
    for o in (mock_back, mock_west, mock_east, mock_bar):
        bpy.data.objects.remove(o, do_unlink=True)

    # Clean dark-studio 3/4 preview for public/items/shower-door/shower-door_3d_preview.png
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    bg.inputs[0].default_value = (0.14, 0.14, 0.15, 1.0)
    bg.inputs[1].default_value = 0.65
    leaf_root.rotation_euler = (0.0, 0.0, math.radians(-22.0))
    cam.location = (-1.15, 2.55, 1.32)
    cam_data.lens = 38
    direction = Vector((0.0, 0.08, 1.00)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = OUT_PREVIEW
    bpy.ops.render.render(write_still=True)

    leaf_root.rotation_euler = (0.0, 0.0, 0.0)
    bpy.data.objects.remove(cam, do_unlink=True)


def main():
    clear_scene()
    mats = build_materials()
    frame_root = create_empty("ShowerDoorFrame", (0.0, 0.0, 0.0))
    leaf_root = create_empty("ShowerDoorLeaf", (PIVOT_X, PIVOT_Y, 0.0))

    build_frame(frame_root, mats)
    build_leaf(leaf_root, mats)

    # Export clean GLB with exact pivot hierarchy (NO mock walls!)
    export_glb(OUT_GLB)
    print(f"Exported {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")

    # Print bounding summary for verification
    bpy.context.view_layer.update()
    all_min = Vector((1e9, 1e9, 1e9))
    all_max = Vector((-1e9, -1e9, -1e9))
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            for c in obj.bound_box:
                wc = obj.matrix_world @ Vector(c)
                for i in range(3):
                    all_min[i] = min(all_min[i], wc[i])
                    all_max[i] = max(all_max[i], wc[i])
    print("Total bounds Blender (m):", [round(v, 4) for v in all_min], "->", [round(v, 4) for v in all_max])
    print("Leaf pivot Blender (m):", [round(v, 4) for v in leaf_root.location])

    if RENDER_DIR:
        render_verification_views(RENDER_DIR, leaf_root)
        print(f"Rendered inspection views to {RENDER_DIR}")


if __name__ == "__main__":
    main()
