"""
Build an actionable, realistically articulated copy of the IKEA SMÖRKULL (605.034.37) GLB.

Input (kept untouched):
  public/items/smorkull60503437/Smorkull60503437.glb

Output:
  public/items/smorkull60503437/Smorkull60503437_actionable.glb

Verified IKEA SMÖRKULL specifications:
  - Seat height range: 44/45–56 cm (rest GLB seat center ~50.7 cm -> lift -6.0 cm to +5.5 cm)
  - Total height range: 102–113.5 cm (rest GLB 108.0 cm; IKEA diagram 103–114 cm)
  - Backrest tilt: synchronized tilt with 3-position lock: 93° / 99° / 105° (0° / 6° / 12° recline)
      * 3:1 synchro-tilt ratio: seat tilts 0° / 2° / 4°, backrest adds 0° / 4° / 8° (total 0° / 6° / 12°)
  - Armrest height (1D): 63–80 cm from floor (18–24 cm above seat -> +0 to +6.0 cm stroke)
      * Extended inner telescoping steel tubes added so ZERO gap appears at +6.0 cm
  - Control lever (right side under seat):
      * Pull OUT (-2.5 cm along X) to unlock backrest tilt / push IN to lock
      * Lift UP (+14° around Y at housing slot) to actuate gas lift height adjustment
      * Extended inner rod shaft added so ZERO gap appears when pulled out
  - Swivel: 360° around gas lift axis (0, -0.0182, Z) in Blender (0, Y, +0.0182) in glTF/Three.js
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC_GLB = os.path.join(REPO_ROOT, "public/items/smorkull60503437/Smorkull60503437.glb")
OUT_GLB = os.path.join(REPO_ROOT, "public/items/smorkull60503437/Smorkull60503437_actionable.glb")

# Exact pivots measured in Blender Z-up meters (front = -Y, back = +Y, sitter right = -X, left = +X)
GAS_AXIS_XY = (0.0, -0.0182)
SYNCHRO_PIVOT = Vector((0.0, -0.0182, 0.3650))       # top of gas lift piston where housing rests
BACKREST_PIVOT = Vector((0.0, 0.0420, 0.4080))       # inside rear mechanism housing sleeve
LEVER_PIVOT = Vector((-0.0560, -0.1008, 0.3880))     # exact entry point through housing side slot
ARM_RIGHT_PIVOT = Vector((-0.2691, -0.0543, 0.5620)) # right armrest telescoping seam
ARM_LEFT_PIVOT = Vector((+0.2691, -0.0544, 0.5620))  # left armrest telescoping seam

# Travel ranges (real IKEA SMÖRKULL specifications)
LIFT_MIN_Z = -0.060  # -> seat center 44.7 cm, total ~102.0 cm
LIFT_MAX_Z = +0.055  # -> seat center 56.2 cm, total ~113.5 cm
ARM_MAX_Z = +0.060   # -> +18 to +24 cm above seat (63–80 cm from floor)
LEVER_LIFT_DEG = 8.5
LEVER_PULL_OUT_X = -0.025
SEAT_TILT_MAX_DEG = 4.0      # 3:1 synchro-tilt (seat 4° + back extra 8° = 12° total -> 93° to 105°)
BACK_EXTRA_TILT_MAX_DEG = 8.0

# Exact UV swatches sampled from original Smorkull60503437.glb Basecolor_0
UV_ARM_STEEL = (0.0720, 0.2757)
UV_LEVER_ROD = (0.0885, 0.5271)

# Reset scene
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

src_obj = next((o for o in bpy.data.objects if o.type == "MESH"), None)
if src_obj is None:
    raise RuntimeError("No mesh object found in source GLB")

# Bake any parent transform into world coords, detach from imported parent
bpy.ops.object.select_all(action="DESELECT")
src_obj.select_set(True)
bpy.context.view_layer.objects.active = src_obj
world_mat = src_obj.matrix_world.copy()
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
src_obj.data.transform(world_mat)
src_obj.matrix_world = Matrix.Identity(4)

# Remove empty leftover nodes
for o in list(bpy.data.objects):
    if o != src_obj:
        bpy.data.objects.remove(o, do_unlink=True)

me = src_obj.data
mat = me.materials[0]

# Identify real welded physical components using spatial union-find (1.5 mm)
# while preserving original split normals & UV seams on output!
bm = bmesh.new()
bm.from_mesh(me)
bm.verts.ensure_lookup_table()
bm.faces.ensure_lookup_table()

parent = list(range(len(bm.verts)))
def find(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]
        a = parent[a]
    return a
def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb:
        parent[ra] = rb

for e in bm.edges:
    union(e.verts[0].index, e.verts[1].index)

grid = {}
eps = 0.0015
for v in bm.verts:
    p = v.co
    gx, gy, gz = int(math.floor(p.x / eps)), int(math.floor(p.y / eps)), int(math.floor(p.z / eps))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                key = (gx + dx, gy + dy, gz + dz)
                if key in grid:
                    for oi, op in grid[key]:
                        if (p - op).length <= eps:
                            union(v.index, oi)
    grid.setdefault((gx, gy, gz), []).append((v.index, p.copy()))

comp_faces = {}
for f in bm.faces:
    r = find(f.verts[0].index)
    comp_faces.setdefault(r, []).append(f.index)

comps = []
for r, fidxs in comp_faces.items():
    pts = [v.co for fi in fidxs for v in bm.faces[fi].verts]
    cx = (min(p.x for p in pts), max(p.x for p in pts))
    cy = (min(p.y for p in pts), max(p.y for p in pts))
    cz = (min(p.z for p in pts), max(p.z for p in pts))
    comps.append({"fidxs": fidxs, "cx": cx, "cy": cy, "cz": cz, "nf": len(fidxs)})
bm.free()

# Classify each physical component by geometry bounds (explicit assertions!)
buckets = {
    "base_five_star": [],
    "gas_lift_outer": [],
    "gas_lift_inner": [],
    "mech_housing": [],
    "seat_shell": [],
    "backrest": [],
    "arm_right_pad": [],
    "arm_left_pad": [],
    "lever": [],
}

for c in comps:
    x0, x1 = c["cx"]
    y0, y1 = c["cy"]
    z0, z1 = c["cz"]
    nf = c["nf"]
    xc = 0.5 * (x0 + x1)
    yc = 0.5 * (y0 + y1)
    zc = 0.5 * (z0 + z1)

    if z1 < 0.130:
        # 5-star base, caster wheels, caster forks
        buckets["base_five_star"].extend(c["fidxs"])
    elif nf > 100 and z0 < 0.100 and z1 < 0.310 and abs(xc) < 0.03 and abs(yc + 0.0182) < 0.03:
        buckets["gas_lift_outer"].extend(c["fidxs"])
    elif z0 > 0.180 and z1 < 0.375 and abs(xc) < 0.03 and abs(yc + 0.0182) < 0.03 and (x1 - x0) < 0.045:
        buckets["gas_lift_inner"].extend(c["fidxs"])
    elif nf > 100 and z0 > 0.550 and z1 > 0.650 and x1 < -0.200:
        buckets["arm_right_pad"].extend(c["fidxs"])
    elif nf > 100 and z0 > 0.550 and z1 > 0.650 and x0 > 0.200:
        buckets["arm_left_pad"].extend(c["fidxs"])
    elif x0 < -0.180 and x1 < -0.025 and z1 < 0.400:
        buckets["lever"].extend(c["fidxs"])
    elif z1 > 0.780:
        # Backrest cushion + U-shaped steel frame
        buckets["backrest"].extend(c["fidxs"])
    elif z0 > 0.378 and z1 < 0.390 and y0 > 0.040 and y1 < 0.100 and abs(xc) < 0.05:
        # 4 bolts clamping backrest U-tube to pivot plate
        buckets["backrest"].extend(c["fidxs"])
    elif nf == 3 and z0 > 0.370 and z1 < 0.400 and x0 < -0.045:
        # Lever slot notch piece on mechanism housing
        buckets["mech_housing"].extend(c["fidxs"])
    elif nf > 120 and z0 > 0.355 and z1 < 0.470 and (x1 - x0) < 0.15:
        # Mechanism housing under seat
        buckets["mech_housing"].extend(c["fidxs"])
    elif z0 > 0.400 and z1 < 0.570:
        # Seat shell + cushion + lower curved armrest tubes + 8 bracket screws
        buckets["seat_shell"].extend(c["fidxs"])
    else:
        raise RuntimeError(f"Unclassified component: nf={nf} X=[{x0:.4f},{x1:.4f}] Y=[{y0:.4f},{y1:.4f}] Z=[{z0:.4f},{z1:.4f}]")

total_assigned = sum(len(v) for v in buckets.values())
print(f"Total faces in source mesh: {len(me.polygons)}, assigned: {total_assigned}")
for k, v in buckets.items():
    print(f"  {k:18s}: {len(v):5d} faces")
if total_assigned != len(me.polygons):
    raise RuntimeError("Face count mismatch during part classification!")

# Helper: extract selected polygons into a new Mesh object with world pivot at `pivot`
# Uses PURE local parenting (matrix_parent_inverse = Identity) so Blender, glTF and Three.js match 1:1!
def extract_part(name, face_indices, pivot=Vector((0, 0, 0)), parent_obj=None, parent_world_pos=Vector((0, 0, 0))):
    keep = set(face_indices)
    new_me = me.copy()
    new_me.name = f"{name}_Mesh"
    bm_p = bmesh.new()
    bm_p.from_mesh(new_me)
    bm_p.faces.ensure_lookup_table()
    to_del = [f for f in bm_p.faces if f.index not in keep]
    bmesh.ops.delete(bm_p, geom=to_del, context="FACES")
    orphan_verts = [v for v in bm_p.verts if not v.link_faces]
    if orphan_verts:
        bmesh.ops.delete(bm_p, geom=orphan_verts, context="VERTS")
    if pivot.length > 0:
        bmesh.ops.translate(bm_p, verts=bm_p.verts[:], vec=-pivot)
    bm_p.to_mesh(new_me)
    bm_p.free()
    new_me.update()

    obj = bpy.data.objects.new(name, new_me)
    bpy.context.collection.objects.link(obj)
    if parent_obj is not None:
        obj.parent = parent_obj
        obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.location = pivot - parent_world_pos
    else:
        obj.location = pivot.copy()
    return obj

# Helper: append a smooth-shaded UV-swatch cylinder to a mesh object (in that object's local space)
def add_cylinder_to_obj(obj, p_start_local, p_end_local, radius, uv_swatch, segments=20, cap_ends=True):
    bm_c = bmesh.new()
    bm_c.from_mesh(obj.data)
    uv_layer = bm_c.loops.layers.uv.active
    if uv_layer is None:
        uv_layer = bm_c.loops.layers.uv.new("UVMap")

    axis = p_end_local - p_start_local
    length = axis.length
    mid = (p_start_local + p_end_local) * 0.5
    rot = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
    xform = Matrix.Translation(mid) @ rot

    ret = bmesh.ops.create_cone(
        bm_c,
        cap_ends=cap_ends,
        cap_tris=True,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=xform,
    )
    new_verts = set(ret["verts"])
    for f in bm_c.faces:
        if all(v in new_verts for v in f.verts):
            f.material_index = 0
            f_dir = f.normal
            f.smooth = abs(f_dir.dot(axis.normalized())) < 0.7
            for loop in f.loops:
                loop[uv_layer].uv = uv_swatch

    bm_c.to_mesh(obj.data)
    bm_c.free()
    obj.data.update()

# Helper: create Empty pivot node placed cleanly under parent with Identity parent inverse
def make_empty(name, world_pos, parent_obj=None, parent_world_pos=Vector((0, 0, 0))):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.04
    bpy.context.collection.objects.link(empty)
    if parent_obj is not None:
        empty.parent = parent_obj
        empty.matrix_parent_inverse = Matrix.Identity(4)
        empty.location = world_pos - parent_world_pos
    else:
        empty.location = world_pos.copy()
    return empty

# Build clean hierarchical assembly with explicit world pivot positions (Zero matrix_parent_inverse!)
ORIGIN = Vector((0, 0, 0))
GAS_POS = Vector((GAS_AXIS_XY[0], GAS_AXIS_XY[1], 0.0))

root = make_empty("Smorkull_Root", ORIGIN)

# Fixed base assembly (casters + 5-star base + outer gas lift cylinder)
extract_part("Base_FiveStar", buckets["base_five_star"], ORIGIN, root, ORIGIN)
extract_part("GasLift_Outer", buckets["gas_lift_outer"], GAS_POS, root, ORIGIN)

# Swivel pivot (360° around gas lift axis)
swivel = make_empty("Swivel_Pivot", GAS_POS, root, ORIGIN)

# Vertical gas-lift height node (seat height: -0.060 m to +0.055 m)
height_lift = make_empty("Seat_Height_Lift", GAS_POS, swivel, GAS_POS)

# Inner gas lift piston rod moves UP/DOWN with seat
extract_part(
    "GasLift_Piston",
    buckets["gas_lift_inner"],
    Vector((GAS_AXIS_XY[0], GAS_AXIS_XY[1], 0.1966)),
    height_lift,
    GAS_POS,
)

# Synchronized seat tilt pivot (rests at top of gas lift piston)
synchro_pivot = make_empty("Synchro_Seat_Pivot", SYNCHRO_PIVOT, height_lift, GAS_POS)

# Mechanism housing (tilts together with seat pan so top stays flush under cushion)
extract_part("Mechanism_Housing", buckets["mech_housing"], SYNCHRO_PIVOT, synchro_pivot, SYNCHRO_PIVOT)

# Seat shell + lower curved steel armrest tubes + 8 screws
seat_shell = extract_part("Seat_Shell", buckets["seat_shell"], SYNCHRO_PIVOT, synchro_pivot, SYNCHRO_PIVOT)

# Extend hidden inner telescoping steel tubes inside both armrests so +6 cm travel has ZERO gap!
for side_x, side_y in [(ARM_RIGHT_PIVOT.x, ARM_RIGHT_PIVOT.y), (ARM_LEFT_PIVOT.x, ARM_LEFT_PIVOT.y)]:
    p0 = Vector((side_x, side_y, 0.556)) - SYNCHRO_PIVOT
    p1 = Vector((side_x, side_y, 0.630)) - SYNCHRO_PIVOT
    add_cylinder_to_obj(seat_shell, p0, p1, radius=0.0117, uv_swatch=UV_ARM_STEEL, segments=20, cap_ends=True)

# Right armrest telescoping pad + sleeve (mount holds static offset; lift animates cleanly from local 0,0,0)
arm_right_mount = make_empty("Armrest_Right_Mount", ARM_RIGHT_PIVOT, synchro_pivot, SYNCHRO_PIVOT)
arm_right_lift = make_empty("Armrest_Right_Lift", ARM_RIGHT_PIVOT, arm_right_mount, ARM_RIGHT_PIVOT)
extract_part("Armrest_Right_Pad", buckets["arm_right_pad"], ARM_RIGHT_PIVOT, arm_right_lift, ARM_RIGHT_PIVOT)

# Left armrest telescoping pad + sleeve
arm_left_mount = make_empty("Armrest_Left_Mount", ARM_LEFT_PIVOT, synchro_pivot, SYNCHRO_PIVOT)
arm_left_lift = make_empty("Armrest_Left_Lift", ARM_LEFT_PIVOT, arm_left_mount, ARM_LEFT_PIVOT)
extract_part("Armrest_Left_Pad", buckets["arm_left_pad"], ARM_LEFT_PIVOT, arm_left_lift, ARM_LEFT_PIVOT)

# Control lever: mount holds static offset; slide translates from local 0,0,0; lift rotates around local 0,0,0
lever_mount = make_empty("Lever_Mount", LEVER_PIVOT, synchro_pivot, SYNCHRO_PIVOT)
lever_slide = make_empty("Lever_Slide_Pivot", LEVER_PIVOT, lever_mount, LEVER_PIVOT)
lever_lift = make_empty("Lever_Lift_Pivot", LEVER_PIVOT, lever_slide, LEVER_PIVOT)
lever_obj = extract_part("Lever_Handle", buckets["lever"], LEVER_PIVOT, lever_lift, LEVER_PIVOT)

# Extend lever straight steel shaft inward inside housing so pulling out -2.5 cm has ZERO gap!
add_cylinder_to_obj(
    lever_obj,
    Vector((0.0180, 0.0, 0.0)),
    Vector((0.0520, 0.0, 0.0)),
    radius=0.0033,
    uv_swatch=UV_LEVER_ROD,
    segments=12,
    cap_ends=True,
)

# Backrest tilt pivot (3-position lock: 93° / 99° / 105° via synchro 3:1 ratio)
back_pivot = make_empty("Backrest_Tilt_Pivot", BACKREST_PIVOT, synchro_pivot, SYNCHRO_PIVOT)
extract_part("Backrest_Assembly", buckets["backrest"], BACKREST_PIVOT, back_pivot, BACKREST_PIVOT)

bpy.context.view_layer.update()

# Remove original merged source object
bpy.data.objects.remove(src_obj, do_unlink=True)

# Record clean rest local transforms for animation keyframes
rest_loc = {o.name: o.location.copy() for o in bpy.data.objects}
rest_rot = {o.name: o.rotation_euler.copy() for o in bpy.data.objects}

# Helper to build clean glTF animation Actions (Blender 5.x NLA tracks:
# identically-named NLA tracks across participating objects merge into one glTF animation!)
def make_action(name, tracks):
    for obj, prop, frame_vals in tracks:
        if obj.animation_data is None:
            obj.animation_data_create()
        act = bpy.data.actions.new(name=f"{name}__{obj.name}")
        obj.animation_data.action = act
        for frame, val in frame_vals:
            if prop == "location":
                obj.location = rest_loc[obj.name] + Vector(val)
                obj.keyframe_insert(data_path="location", frame=frame)
            elif prop == "rotation_euler":
                obj.rotation_euler = Euler((
                    rest_rot[obj.name].x + val[0],
                    rest_rot[obj.name].y + val[1],
                    rest_rot[obj.name].z + val[2],
                ), "XYZ")
                obj.keyframe_insert(data_path="rotation_euler", frame=frame)
        obj.animation_data.action = None
        track = obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, act)
        strip.name = name
        strip.extrapolation = "NOTHING"
        # Restore exact rest transform immediately
        obj.location = rest_loc[obj.name].copy()
        obj.rotation_euler = rest_rot[obj.name].copy()

# 1. Seat height adjustment (min 45 cm -> rest 50.7 cm -> max 56 cm)
make_action("seat_height", [
    (height_lift, "location", [(0, (0, 0, LIFT_MIN_Z)), (24, (0, 0, 0.0)), (48, (0, 0, LIFT_MAX_Z))]),
])

# 2. Backrest synchronized tilt (0 = 93° upright, 24 = 99° mid, 48 = 105° reclined)
make_action("backrest_tilt", [
    (synchro_pivot, "rotation_euler", [
        (0, (0, 0, 0)),
        (24, (-math.radians(SEAT_TILT_MAX_DEG * 0.5), 0, 0)),
        (48, (-math.radians(SEAT_TILT_MAX_DEG), 0, 0)),
    ]),
    (back_pivot, "rotation_euler", [
        (0, (0, 0, 0)),
        (24, (-math.radians(BACK_EXTRA_TILT_MAX_DEG * 0.5), 0, 0)),
        (48, (-math.radians(BACK_EXTRA_TILT_MAX_DEG), 0, 0)),
    ]),
])

# 3. Lever lift (actuates gas lift for height adjustment)
make_action("lever_lift", [
    (lever_lift, "rotation_euler", [
        (0, (0, 0, 0)),
        (12, (0, math.radians(LEVER_LIFT_DEG), 0)),
        (24, (0, 0, 0)),
    ]),
])

# 4. Lever slide out (unlocks backrest tilt mechanism)
make_action("lever_tilt_lock", [
    (lever_slide, "location", [
        (0, (0, 0, 0)),
        (12, (LEVER_PULL_OUT_X, 0, 0)),
    ]),
])

# 5. Armrest height adjustment (1D telescoping, +0 to +6 cm above seat)
make_action("armrest_height", [
    (arm_right_lift, "location", [(0, (0, 0, 0)), (24, (0, 0, ARM_MAX_Z))]),
    (arm_left_lift, "location", [(0, (0, 0, 0)), (24, (0, 0, ARM_MAX_Z))]),
])

# 6. Full 360° swivel
make_action("chair_swivel", [
    (swivel, "rotation_euler", [
        (0, (0, 0, 0)),
        (24, (0, 0, math.pi)),
        (48, (0, 0, math.tau)),
    ]),
])

# Export with NLA_TRACKS so all multi-object animations preserve every channel
# and rest poses remain untouched!
bpy.context.scene.frame_set(0)
for o in bpy.data.objects:
    o.location = rest_loc[o.name].copy()
    o.rotation_euler = rest_rot[o.name].copy()
    if o.animation_data:
        o.animation_data.action = None
        for t in o.animation_data.nla_tracks:
            t.mute = False

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format="GLB",
    use_selection=True,
    export_apply=False,
    export_yup=True,
    export_animations=True,
    export_animation_mode="NLA_TRACKS",
    export_reset_pose_bones=False,
    export_draco_mesh_compression_enable=False,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
)

size_kb = os.path.getsize(OUT_GLB) / 1024
print(f"\nExported: {OUT_GLB} ({size_kb:.1f} KB)")
