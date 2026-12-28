"""Runs inside Blender, started by geo.py: Blender -b --factory-startup -P blend.py -- <scene.npz> <out folder> [threads]
Draws a heap of triangles as seen from straight above, without light: colour and coverage, normals, then height, open sky and thinness.
The scene file holds v (n, 3) in metres, f (m, 3), uv (n, 2), col (n, 3), thin (n), mat (m) = number of the picture, -1 for none,
tex_<i> (h, w, 3) linear and row 0 at the top, view (w, h in metres, w, h in pixels), top, samples, reach (of the open sky, metres), back (factor for the far side of a leaf)."""
import sys
import os
import time
import bpy
import numpy as np

src, out, *rest = sys.argv[sys.argv.index("--") + 1:]
d = np.load(src)
sc = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.render.threads_mode = "FIXED"
sc.render.threads = int(rest[0]) if rest else 4
sc.cycles.use_denoising = False
sc.cycles.use_adaptive_sampling = False
sc.cycles.max_bounces = 0
sc.cycles.pixel_filter_type = "BOX"
sc.cycles.filter_width = 1.0
W, H, PW, PH = [float(x) for x in d["view"]]
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = int(PW), int(PH), 100
sc.render.film_transparent = True
sc.view_settings.view_transform = "Raw"
sc.render.image_settings.file_format = "OPEN_EXR"
sc.render.image_settings.color_mode = "RGBA"
sc.render.image_settings.color_depth = "32"

v, f, mat = d["v"].astype(np.float32), d["f"].astype(np.int32), d["mat"].astype(np.int32)
me = bpy.data.meshes.new("heap")
me.vertices.add(len(v)); me.vertices.foreach_set("co", v.ravel())
me.loops.add(f.size); me.loops.foreach_set("vertex_index", f.ravel())
me.polygons.add(len(f)); me.polygons.foreach_set("loop_start", np.arange(0, f.size, 3, dtype=np.int32))
me.polygons.foreach_set("material_index", (mat + 1).astype(np.int32))
me.polygons.foreach_set("use_smooth", np.ones(len(f), bool))
uv = me.uv_layers.new(name="uv"); uv.data.foreach_set("uv", d["uv"].astype(np.float32)[f.ravel()].ravel())
c = me.attributes.new("tone", "FLOAT_COLOR", "POINT")
c.data.foreach_set("color", np.concatenate([d["col"], d["thin"][:, None]], 1).astype(np.float32).ravel())
me.update(); me.validate()
heap = bpy.data.objects.new("heap", me); sc.collection.objects.link(heap)

cam = bpy.data.cameras.new("cam"); cam.type = "ORTHO"; cam.ortho_scale = max(W, H); cam.clip_start = 0.01; cam.clip_end = 100
co = bpy.data.objects.new("cam", cam); co.location = (W / 2, H / 2, 20); sc.collection.objects.link(co); sc.camera = co
if sc.world is None:
    sc.world = bpy.data.worlds.new("w")

pictures = []
for i in range(int(mat.max()) + 1):
    t = d[f"tex_{i}"].astype(np.float32)
    im = bpy.data.images.new(f"tex{i}", t.shape[1], t.shape[0], alpha=False, float_buffer=True, is_data=True)
    im.pixels.foreach_set(np.concatenate([t[::-1], np.ones(t.shape[:2] + (1,), np.float32)], -1).ravel()); im.update()
    pictures.append(im)


def material(i, kind):
    m = bpy.data.materials.new(f"m{i}{kind}")
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    e, o = n.new("ShaderNodeEmission"), n.new("ShaderNodeOutputMaterial")
    l.new(e.outputs[0], o.inputs[0])
    a = n.new("ShaderNodeAttribute"); a.attribute_name = "tone"
    g = n.new("ShaderNodeNewGeometry")

    def vec(op, x, y):
        q = n.new("ShaderNodeVectorMath"); q.operation = op
        for k, s in enumerate((x, y)):
            if isinstance(s, tuple): q.inputs[k].default_value = s
            else: l.new(s, q.inputs[k])
        return q.outputs[0]
    if kind == "colour":
        c = a.outputs["Color"]
        if i >= 0:
            t = n.new("ShaderNodeTexImage"); t.image = pictures[i]; t.extension = "REPEAT"; t.interpolation = "Linear"
            c = vec("MULTIPLY", c, t.outputs[0])
        x = n.new("ShaderNodeMix"); x.data_type = "VECTOR"
        l.new(g.outputs["Backfacing"], x.inputs[0]); x.inputs[4].default_value = (1, 1, 1); x.inputs[5].default_value = tuple(float(q) for q in d["back"])
        l.new(vec("MULTIPLY", c, x.outputs[1]), e.inputs[0])
    elif kind == "normal":
        l.new(vec("ADD", vec("MULTIPLY", g.outputs["Normal"], (0.5, 0.5, 0.5)), (0.5, 0.5, 0.5)), e.inputs[0])
    else:
        s = n.new("ShaderNodeSeparateXYZ"); l.new(g.outputs["Position"], s.inputs[0])
        k = n.new("ShaderNodeCombineXYZ")
        h = n.new("ShaderNodeMath"); h.operation = "ADD"; l.new(s.outputs[2], h.inputs[0]); h.inputs[1].default_value = 10.0
        l.new(h.outputs[0], k.inputs[0])
        q = n.new("ShaderNodeAmbientOcclusion"); q.samples = 1; q.inputs["Distance"].default_value = float(d["reach"])
        l.new(q.outputs["AO"], k.inputs[1]); l.new(a.outputs["Alpha"], k.inputs[2])
        l.new(k.outputs[0], e.inputs[0])
    return m


for kind in ("colour", "normal", "more"):
    me.materials.clear()
    for i in range(-1, len(pictures)):
        me.materials.append(material(i, kind))
    me.polygons.foreach_set("material_index", (mat + 1).astype(np.int32))
    me.update()
    sc.cycles.samples = int(d["samples"])
    sc.render.filepath = os.path.join(out, kind + ".exr")
    began = time.time()
    bpy.ops.render.render(write_still=True)
    print(f"DREW {kind} {time.time() - began:.1f} s", flush=True)
