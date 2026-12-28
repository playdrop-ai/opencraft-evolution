"""Sculpts Hushling, Dimming and the coal of the Emberwisp: thin bodies under cloth that really fell on them.

Run by bake.mjs:  Blender -b --factory-startup -P sculpt.py -- <out folder> [kinds]
Everything here is in the game's own axes (x its left, y up, z ahead) and metres; only `to` and `fro` know Blender's.
"""
import bpy, bmesh, json, math, random, sys
from mathutils import Vector, noise

out, kinds = sys.argv[sys.argv.index("--") + 1], sys.argv[sys.argv.index("--") + 2:]
to = lambda p: Vector((p[0], -p[2], p[1]))
fro = lambda v: (v[0], v[2], -v[1])


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def thing(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def apply(o):
    """The mesh as its modifiers leave it."""
    got = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = bpy.data.meshes.new_from_object(got)
    o.modifiers.clear()
    o.data = me
    return o


def flesh(name, limbs, voxel, smooth=6, rough=0.0, grain=20.0, seed=0.0):
    """Limbs are chains of (point, radius). They melt into one skin."""
    bm = bmesh.new()
    for chain in limbs:
        for (a, ra), (b, rb) in zip(chain, chain[1:]):
            a, b = Vector(a), Vector(b)
            n = max(2, int((b - a).length / max(min(ra, rb) * 0.35, voxel * 0.8)))
            for i in range(n + 1):
                k = i / n
                m = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=max(ra + (rb - ra) * k, voxel * 0.8))
                bmesh.ops.translate(bm, verts=m["verts"], vec=to(a.lerp(b, k)))
    o = thing(name, bm)
    r = o.modifiers.new("skin", "REMESH")
    r.mode, r.voxel_size = "VOXEL", voxel
    if smooth:
        s = o.modifiers.new("smooth", "SMOOTH")
        s.factor, s.iterations = 0.5, smooth
    apply(o)
    if rough:
        me = o.data
        for v in me.vertices:
            p = v.co * grain
            v.co += v.normal * rough * (noise.noise(p + Vector((seed, 0, 0))) + 0.5 * noise.noise(p * 2.3 + Vector((0, seed, 0))))
        me.update()
    return o


def drape(name, form, size, start, slit, rags, cells, frames, thick, back=0.0, dome=0.1, seed=1, pin=0.05, stiff=0.6, wind=0.0):
    """A round cloth falls on a form. `slit` = (where it opens from the middle, half its angle) in front; `rags` = how deep the hem is torn."""
    rings, around = cells
    rnd = random.Random(seed)
    bm = bmesh.new()
    flat = bm.verts.layers.float_vector.new("flat")
    grid, reach = [], []
    for j in range(around + 1):
        a = slit[1] + (2 * math.pi - 2 * slit[1]) * j / around
        # Torn tongues: a few deep cuts between long points, and small ones between those.
        q = noise.noise(Vector((math.sin(a) * 2.2 + seed, math.cos(a) * 2.2, 3.1))) * 0.5 + 0.5
        w = abs(noise.noise(Vector((a * 4.3 + seed, 7.7, 0)))) * 1.6
        reach.append((1 - rags * (0.45 * q + 0.75 * min(1, w))) * (1 + back * (0.5 - 0.5 * math.cos(a))))
    for i in range(rings + 1):
        row = []
        for j in range(around + 1):
            a = slit[1] + (2 * math.pi - 2 * slit[1]) * j / around
            if i * size / rings < slit[0]:
                a = 2 * math.pi * j / around if i * size / rings < slit[0] * 0.6 else a
            r = size * i / rings * (1 + back * (0.5 - 0.5 * math.cos(a)))
            v = bm.verts.new(to((start[0] + math.sin(a) * r, start[1] - (r * r / (2 * dome) if r < dome else r - dome / 2) * (1 if r < dome else 0.35) - (0 if r < dome else dome * 0.325), start[2] + math.cos(a) * r)))
            v[flat] = (a * size * 0.5, r, 0)
            row.append(v)
        grid.append(row)
    for i in range(rings):
        for j in range(around):
            mid = (i + 0.5) / rings
            if mid > min(reach[j], reach[j + 1]) / (1 + back * (0.5 - 0.5 * math.cos(2 * math.pi * j / around))):
                continue
            hole = noise.noise(Vector((j / around * 23 + seed * 3, mid * 9, 1.7)))
            if mid > 0.5 and hole > 0.62 - mid * 0.12:
                continue
            quad = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]]
            bm.faces.new(quad)
    # The rows before the slit close on themselves.
    bmesh.ops.remove_doubles(bm, verts=[v for row in grid[: int(slit[0] * 0.6 * rings / size) + 1] for v in row if v.is_valid], dist=size / rings * 0.08)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    # Crumbs that hang on nothing.
    seen, parts = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        heap, part = [v], []
        seen.add(v)
        while heap:
            x = heap.pop()
            part.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y not in seen:
                    seen.add(y)
                    heap.append(y)
        parts.append(part)
    parts.sort(key=len)
    for part in parts[:-1]:
        bmesh.ops.delete(bm, geom=part, context="VERTS")
    bm.normal_update()
    o = thing(name, bm)
    top = to(start)
    held = o.vertex_groups.new(name="pin")
    held.add([v.index for v in o.data.vertices if (v.co - top).length < pin], 1.0, "REPLACE")
    for f in form:
        if not any(m.type == "COLLISION" for m in f.modifiers):
            f.modifiers.new("solid", "COLLISION")
        f.collision.thickness_outer = 0.006 * size
        f.collision.cloth_friction = 12
    c = o.modifiers.new("cloth", "CLOTH")
    s = c.settings
    s.quality, s.mass, s.air_damping = 7, 0.35, 1.4
    s.tension_stiffness = s.compression_stiffness = 18
    s.shear_stiffness, s.bending_stiffness = 6, stiff
    s.vertex_group_mass, s.pin_stiffness = "pin", 1
    c.collision_settings.distance_min = 0.004 * size
    c.collision_settings.collision_quality = 3
    c.point_cache.frame_start, c.point_cache.frame_end = 1, frames
    if wind:
        bpy.ops.object.effector_add(type="WIND", location=to((0, 1, 3)))
        w = bpy.context.object
        w.rotation_euler = to((0, 0, -1)).to_track_quat("Z", "Y").to_euler()
        w.field.strength, w.field.noise = wind, 2.0
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    apply(o)
    sm = o.modifiers.new("ease", "SMOOTH")
    sm.factor, sm.iterations = 0.5, 2
    apply(o)
    # How far every point is from a torn edge, along the cloth.
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    far = [1e9] * len(bm.verts)
    edge = [v for v in bm.verts if v.is_boundary]
    for v in edge:
        far[v.index] = 0
    heap = edge
    while heap:
        nxt = []
        for v in heap:
            for e in v.link_edges:
                y = e.other_vert(v)
                d = far[v.index] + e.calc_length()
                if d < far[y.index] - 1e-6:
                    far[y.index] = d
                    nxt.append(y)
        heap = nxt
    flat = bm.verts.layers.float_vector["flat"]
    lay = [tuple(v[flat]) for v in bm.verts]
    n = len(bm.verts)
    bm.free()
    so = o.modifiers.new("thick", "SOLIDIFY")
    so.thickness, so.offset = thick, 0
    apply(o)
    return o, [(lay[i % n][0], lay[i % n][1], far[i % n], 1 if i >= n else 0) for i in range(len(o.data.vertices))]


def write(kind, parts):
    data = []
    if PEEK:
        peek(kind, parts)
    for name, o, own in parts:
        me = o.data
        me.calc_loop_triangles()
        data.append({"name": name, "position": [round(c, 5) for v in me.vertices for c in fro(v.co)],
                     "index": [i for t in me.loop_triangles for i in t.vertices], "cloth": [round(c, 4) for q in own for c in q] if own else None})
        print(f"  {kind} {name}: {len(me.vertices)} points, {len(me.loop_triangles)} triangles", flush=True)
    with open(f"{out}/{kind}.sculpt.json", "w") as f:
        json.dump(data, f)


PEEK = "--peek" in kinds
kinds = [k for k in kinds if k != "--peek"]


def peek(kind, parts):
    """A plain picture from ahead and from the side, to judge the shape before anything is built on it."""
    scene, keep = bpy.context.scene, [o for _, o, _ in parts]
    for o in bpy.data.objects:
        o.hide_render = o not in keep
    pts = [fro(v.co) for o in keep for v in o.data.vertices]
    lo, hi = [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]
    mid, tall = [(a + b) / 2 for a, b in zip(lo, hi)], max(b - a for a, b in zip(lo, hi))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.collection.objects.link(cam)
    cam.data.type, cam.data.ortho_scale, scene.camera = "ORTHO", tall * 1.08, cam
    scene.render.engine, scene.render.resolution_x, scene.render.resolution_y = "BLENDER_WORKBENCH", 700, 700
    scene.display.shading.show_cavity = True
    for name, way in (("front", (0.45, 0.12, 1)), ("side", (1, 0.05, 0.05)), ("back", (-0.6, 0.3, -1))):
        d = Vector(way).normalized()
        cam.location = to(Vector(mid) + d * tall * 3)
        cam.rotation_euler = (-to(d)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = f"{out}/{kind}-{name}.png"
        bpy.ops.render.render(write_still=True)


both = lambda chain: [chain, [((-p[0], p[1], p[2]), r) for p, r in chain]]


def hand(wrist, way, down, size, fingers=4, long=1.0, s=1):
    """A thin hand: palm, long fingers with knuckles, points instead of nails. `way` is where it reaches, `down` where the palm looks."""
    way, down = Vector(way).normalized(), Vector(down).normalized()
    side = way.cross(down).normalized() * s
    w = Vector(wrist)
    chains = [[(w, 0.17 * size), (w + way * 0.5 * size, 0.2 * size)]]
    for f in range(fingers):
        k = f - (fingers - 1) / 2
        base = w + way * 0.62 * size + side * k * 0.2 * size
        out_ = (way + side * k * 0.17).normalized()
        a = [0.62, 0.52, 0.5][0:3]
        q = [base]
        for i, l in enumerate(a):
            dip = down * (0.1 + 0.42 * i)
            q.append(q[-1] + (out_ + dip).normalized() * l * size * long * (1 - abs(k) * 0.09))
        r = 0.075 * size
        chains.append([(w + way * 0.15 * size + side * k * 0.1 * size, r * 1.3), (base, r * 1.35), (base.lerp(q[1], 0.5), r * 0.8), (q[1], r * 1.18), (q[1].lerp(q[2], 0.5), r * 0.7), (q[2], r * 0.98), (q[3], r * 0.16)])
    t = w + way * 0.22 * size - side * 0.2 * size
    chains.append([(w, r * 1.4), (t, r * 1.3), (t + (way * 0.7 - side * 0.7 + down * 0.3).normalized() * 0.5 * size, r), (t + (way * 1.0 - side * 0.65 + down * 0.8).normalized() * 0.95 * size, r * 0.16)])
    return chains


def hushling():
    clear()
    # What the cloth lies on: never seen but for its darkness.
    head = [((0, 1.5, 0.03), 0.105), ((0, 1.44, 0.09), 0.09)]
    spine = [((0, 1.42, 0.0), 0.06), ((0, 1.28, -0.04), 0.1), ((0, 1.0, -0.03), 0.1), ((0, 0.72, -0.05), 0.07), ((0, 0.5, -0.09), 0.03)]
    arm = [((0.05, 1.27, -0.03), 0.07), ((0.16, 1.25, 0.0), 0.06), ((0.25, 1.05, 0.12), 0.042), ((0.24, 1.0, 0.38), 0.032)]
    form = flesh("form", [head, spine, *both(arm)], 0.018, 4)
    cloth, own = drape("shroud", [form], 1.62, (0, 1.625, 0.03), (0.17, 0.42), 0.42, (78, 230), 70, 0.007, back=0.16, dome=0.13, seed=4, pin=0.06, stiff=0.35, wind=60)
    inner = flesh("inner", [[(p, r * 0.8) for p, r in c] for c in ([head[0]], [spine[i] for i in range(5)]) if len(c) > 1] + [[(head[0][0], 0.075), (head[1][0], 0.03)]] + [[(p, r * 0.75) for p, r in c] for c in both(arm)], 0.016, 3)
    hands = flesh("hands", [q for s in (1, -1) for q in hand((0.24 * s, 0.995, 0.37), (0.05 * s, -0.12, 1), (0, -1, -0.15), 0.115, 4, 1.25, s)], 0.0042, 5, 0.0012, 60)
    write("hushling", [("shroud", cloth, own), ("inner", inner, None), ("hands", hands, None)])


def mask():
    """A long pale face: narrow chin, broad brow, a ridge down the middle, four slits that fan out."""
    bm = bmesh.new()
    nu, nv = 90, 130
    wide = [0.05, 0.16, 0.235, 0.285, 0.32, 0.335, 0.3, 0.2, 0.05]
    def ramp(keys, t):
        f = max(0, min(1, t)) * (len(keys) - 1)
        i = min(len(keys) - 2, int(f))
        k = f - i
        k = k * k * (3 - 2 * k)
        return keys[i] + (keys[i + 1] - keys[i]) * k
    slits = [(-18.5, 0.36, 0.86), (-6, 0.26, 0.98), (6, 0.26, 0.98), (18.5, 0.36, 0.86)]
    rows = []
    for j in range(nv + 1):
        v = j / nv
        row = []
        for i in range(nu + 1):
            u = (i / nu - 0.5) * 2
            x, y = u * ramp(wide, v), (v - 0.42) * 1.12
            e = min(1, abs(u))
            z = 0.2 * math.sqrt(max(0, 1 - e ** 2.4)) * (0.55 + 0.6 * math.sin(math.pi * min(1, v * 0.9 + 0.12)))
            z += 0.045 * math.exp(-(x / 0.035) ** 2) * (1 - abs(v - 0.45) * 1.5) + 0.03 * math.exp(-((v - 0.66) / 0.05) ** 2) * (1 - e * e)
            # Hollow cheeks and the slits.
            z -= 0.05 * math.exp(-((abs(x) - 0.17) / 0.06) ** 2 - ((v - 0.33) / 0.14) ** 2)
            deep = 0
            for deg, a, b in slits:
                an = math.radians(deg)
                px, py = x, y + 0.62
                along, off = px * math.sin(an) + py * math.cos(an), px * math.cos(an) - py * math.sin(an)
                k = (along - a - 0.22) / (b - a - 0.2)
                if 0 < k < 1:
                    w = 0.031 * math.sin(math.pi * k) ** 0.6
                    deep = max(deep, 1 - min(1, max(0, (abs(off) - w * 0.55) / (w * 0.6 + 1e-4))))
            z -= 0.1 * deep
            z += 0.0016 * noise.noise(Vector((x * 30, y * 30, 0)))
            row.append(bm.verts.new(to((x, y, z))))
        rows.append(row)
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    o = thing("mask", bm)
    s = o.modifiers.new("thick", "SOLIDIFY")
    s.thickness, s.offset = 0.02, -1
    return apply(o)


def feeler(path, wide, barbs):
    """A moth's feather: a quill with fine barbs on both sides."""
    bm = bmesh.new()
    pts = [Vector(p) for p in path]
    def at(t):
        f = max(0, min(len(pts) - 1 - 1e-6, t * (len(pts) - 1)))
        i = int(f)
        k = f - i
        p = lambda j: pts[max(0, min(len(pts) - 1, j))]
        a, b, c, d = p(i - 1), p(i), p(i + 1), p(i + 2)
        return 0.5 * (2 * b + (c - a) * k + (2 * a - 5 * b + 4 * c - d) * k * k + (3 * b - a - 3 * c + d) * k ** 3)
    def rod(a, b, ra, rb, up):
        d = (b - a).normalized()
        n = d.cross(up).normalized()
        m = d.cross(n)
        ring = [[bm.verts.new(to(q + (n * math.cos(w) + m * math.sin(w)) * r)) for w in (0, 2.0944, 4.18879)] for q, r in ((a, ra), (b, rb))]
        for i in range(3):
            j = (i + 1) % 3
            bm.faces.new((ring[0][i], ring[0][j], ring[1][j], ring[1][i]))
    n = 16
    for i in range(n):
        rod(at(i / n), at((i + 1) / n), 0.017 * (1 - i / n) + 0.004, 0.017 * (1 - (i + 1) / n) + 0.004, Vector((0.3, 1, 0.2)))
    for i in range(barbs):
        t = 0.1 + 0.88 * i / barbs
        p, q = at(t), at(min(1, t + 0.02))
        d = (q - p).normalized()
        out_ = d.cross(Vector((0.1, 0.3, 1))).normalized()
        l = wide * math.sin(math.pi * min(1, 0.12 + t * 0.9)) ** 0.8
        for s in (1, -1):
            mid = p + (out_ * s * 0.8 + d * 0.5).normalized() * l * 0.55
            rod(p, mid, 0.0048, 0.0036, d)
            rod(mid, mid + (out_ * s * 0.55 + d * 0.85).normalized() * l * 0.5, 0.0036, 0.001, d)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return thing("feeler", bm)


def dimming():
    clear()
    skull = [((0, 3.62, 0.3), 0.27), ((0, 3.4, 0.5), 0.24)]
    spine = [((0, 3.45, 0.2), 0.17), ((0, 3.2, -0.08), 0.3), ((0, 2.7, -0.2), 0.36), ((0, 2.0, -0.12), 0.3), ((0, 1.3, -0.12), 0.24), ((0, 0.8, -0.2), 0.1)]
    upper = [((0.15, 3.12, -0.05), 0.24), ((0.62, 3.08, 0.02), 0.2), ((0.95, 2.45, 0.05), 0.1)]
    form = flesh("form", [skull, spine, *both(upper)], 0.05, 4)
    cloth, own = drape("shroud", [form], 4.0, (0, 3.92, 0.27), (0.42, 0.34), 0.4, (84, 260), 75, 0.018, back=0.1, dome=0.36, seed=11, pin=0.16, stiff=1.6, wind=150)
    inner = flesh("inner", [[(p, r * 0.78) for p, r in c] for c in (skull, spine, *both(upper))], 0.045, 3)
    # Long arms come out of the rags: dry, stringy, more bone than flesh.
    arm = [((0.95, 2.45, 0.05), 0.085), ((1.0, 2.3, 0.12), 0.1), ((1.08, 1.92, 0.2), 0.062), ((1.13, 1.72, 0.27), 0.088), ((1.13, 1.45, 0.52), 0.058), ((1.1, 1.18, 0.82), 0.05), ((1.09, 1.12, 0.9), 0.058)]
    cord = [((1.1, 1.75, 0.3), 0.03), ((1.09, 1.42, 0.62), 0.028), ((1.07, 1.15, 0.88), 0.02)]
    limbs = [*both(arm), *both(cord)]
    for s in (1, -1):
        limbs += hand((1.09 * s, 1.1, 0.92), (0.02 * s, -0.62, 0.75), (0, -0.75, -0.62), 0.32, 4, 1.3, s)
    arms = flesh("arms", limbs, 0.0125, 5, 0.006, 17)
    face = mask()
    face.data.transform(__import__("mathutils").Matrix.Translation(to((0, 3.46, 0.65))) @ __import__("mathutils").Matrix.Rotation(math.radians(14), 4, "X") @ __import__("mathutils").Matrix.Scale(0.92, 4))
    parts = [("shroud", cloth, own), ("inner", inner, None), ("arms", arms, None), ("mask", face, None)]
    for s in (1, -1):
        parts.append((f"feeler{'L' if s > 0 else 'R'}", feeler([(0.12 * s, 3.8, 0.62), (0.4 * s, 4.2, 0.9), (0.86 * s, 4.46, 0.84), (1.3 * s, 4.42, 0.5)], 0.2, 34), None))
    write("dimming", parts)


def emberwisp():
    clear()
    rnd = random.Random(3)
    # Burnt lumps pressed into one, with deep joints where the heat shows.
    bm = bmesh.new()
    lumps = [((0, 0.29, 0.0), 0.085), ((0.055, 0.32, 0.03), 0.06), ((-0.055, 0.325, 0.025), 0.06), ((0.045, 0.24, 0.035), 0.058), ((-0.05, 0.245, 0.03), 0.055), ((0.0, 0.36, -0.02), 0.058), ((0.05, 0.28, -0.055), 0.06), ((-0.05, 0.3, -0.055), 0.058), ((0, 0.215, -0.01), 0.05)]
    for p, r in lumps:
        m = bmesh.ops.create_icosphere(bm, subdivisions=5, radius=1)
        shift = Vector((rnd.random() * 50, rnd.random() * 50, 0))
        for v in m["verts"]:
            q = v.co.copy()
            cut = noise.voronoi(q * 1.4 + shift)[0]
            v.co = to(p) + q * r * (0.82 + 0.3 * min(0.6, cut[1] - cut[0]) + 0.1 * noise.noise(q * 5 + shift))
    o = thing("coal", bm)
    r = o.modifiers.new("skin", "REMESH")
    r.mode, r.voxel_size = "VOXEL", 0.0045
    apply(o)
    # Two eyes: hollows that look into the glow.
    for v in o.data.vertices:
        x, y, z = fro(v.co)
        for s in (1, -1):
            d = math.hypot((x - 0.036 * s) / 0.024, (y - 0.305 - 0.25 * (x - 0.036 * s) * s) / 0.0155)
            if z > 0 and d < 1.25:
                z -= 0.03 * (1 - (d / 1.25) ** 4)
        v.co = to((x, y, z))
    # Flames as bodies, for the looks that draw no air: tongues that rise beside and behind the coal and lean as they go.
    def tongue(foot, tall, fat, lean, bend, voxel=0.0075):
        chain = []
        for i in range(13):
            k = i / 12
            r = fat * (math.sin(math.pi * min(1, k * 1.25 + 0.2)) ** 0.8 if k < 0.24 else (1 - (k - 0.24) / 0.76) ** 0.8)
            chain.append(((foot[0] + lean[0] * k * k + bend * math.sin(k * 5.2) * k * 0.6, foot[1] + tall * k, foot[2] + lean[1] * k * k), max(r, 0.006)))
        return chain
    outer = {"tongue0": [((0, 0.24, -0.07), 0.62, 0.105, (0.05, -0.03), 0.07)], "tongue1": [((0.085, 0.2, -0.03), 0.44, 0.078, (0.09, -0.02), -0.06), ((0.1, 0.17, 0.02), 0.24, 0.05, (0.06, 0.02), 0.03)],
             "tongue2": [((-0.085, 0.2, -0.03), 0.5, 0.08, (-0.07, -0.02), 0.06), ((-0.105, 0.17, 0.02), 0.27, 0.05, (-0.06, 0.02), -0.03)], "tongue3": [((0.0, 0.2, -0.12), 0.4, 0.085, (-0.03, -0.09), -0.05)]}
    parts = [("coal", o, None)]
    for name, list_ in outer.items():
        parts.append((name, flesh(name, [tongue(*q) for q in list_], 0.0085, 3), None))
        parts.append((f"heart{name[-1]}", flesh(f"heart{name[-1]}", [tongue((q[0][0] * 0.9, q[0][1], q[0][2] + 0.035), q[1] * 0.58, q[2] * 0.72, q[3], q[4] * 0.8) for q in list_], 0.0085, 3), None))
    write("emberwisp", parts)


for kind in kinds or ("emberwisp", "hushling", "dimming"):
    globals()[kind]()
