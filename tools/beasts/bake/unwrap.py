"""Blender, headless: lays the skin of an animal flat. blender -b -P unwrap.py -- in.json out.bin
The picture is painted from the sculpture itself afterwards, so where the seams run does not matter, only that little space is lost."""
import array, json, math, sys
import bpy

src, out = sys.argv[sys.argv.index("--") + 1:][:2]
with open(src) as f:
    d = json.load(f)
bpy.ops.wm.read_factory_settings(use_empty=True)
mesh = bpy.data.meshes.new("skin")
p, t = d["position"], d["index"]
mesh.from_pydata([p[i:i + 3] for i in range(0, len(p), 3)], [], [t[i:i + 3] for i in range(0, len(t), 3)])
ob = bpy.data.objects.new("skin", mesh)
bpy.context.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, area_weight=0.4, correct_aspect=False, scale_to_bounds=False)
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode="OBJECT")
# A tile that is twice as wide as high gets its islands squeezed before they are packed into the unit square.
uv = mesh.uv_layers.active.data
for l in uv:
    l.uv[0] /= d["aspect"]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=d["aspect"] == 1, scale=True, margin_method="FRACTION", margin=d["margin"])
bpy.ops.object.mode_set(mode="OBJECT")
uv = mesh.uv_layers.active.data
# from_pydata may drop a triangle that names a point twice; the order of the others stays.
assert len(mesh.polygons) * 3 == len(t), "Blender dropped triangles"
a = array.array("f")
for poly in mesh.polygons:
    for li in poly.loop_indices:
        a.extend(uv[li].uv)
with open(out, "wb") as f:
    a.tofile(f)
