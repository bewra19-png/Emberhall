"""Renders the table backgrounds. Usage: python3 mats.py NAME WIDTH SAMPLES"""
import bpy, sys, math, random
from mathutils import Vector, noise

name, width, samples = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
W, H = 16.0, 10.0

def mat(label, build):
    m = bpy.data.materials.new(label); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    build(nt, bsdf)
    return m

def N(nt, kind, **kw):
    n = nt.nodes.new(kind)
    for k, v in kw.items(): setattr(n, k, v)
    return n
def noisetex(nt, vec, scale, detail=8, rough=0.6):
    n = N(nt, "ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = rough
    nt.links.new(vec, n.inputs["Vector"]); return n.outputs["Fac"]
def ramp(nt, src, stops):
    r = N(nt, "ShaderNodeValToRGB")
    el = r.color_ramp.elements
    while len(el) < len(stops): el.new(0.5)
    for e, (p, c) in zip(el, stops): e.position = p; e.color = (*c, 1)
    nt.links.new(src, r.inputs[0]); return r.outputs[0]
def pos(nt): return N(nt, "ShaderNodeNewGeometry").outputs["Position"]
def bump(nt, bsdf, height, strength, distance=0.1, under=None):
    b = N(nt, "ShaderNodeBump"); b.inputs["Strength"].default_value = strength; b.inputs["Distance"].default_value = distance
    nt.links.new(height, b.inputs["Height"])
    if under: nt.links.new(under, b.inputs["Normal"])
    nt.links.new(b.outputs[0], bsdf.inputs["Normal"]); return b.outputs[0]
def math_(nt, op, a, b):
    m = N(nt, "ShaderNodeMath", operation=op)
    for i, v in enumerate((a, b)):
        if isinstance(v, (int, float)): m.inputs[i].default_value = v
        else: nt.links.new(v, m.inputs[i])
    return m.outputs[0]

def mesh_obj(label, verts, faces, material, bevel=0, smooth=False):
    me = bpy.data.meshes.new(label); me.from_pydata(verts, [], faces); me.update()
    if smooth:
        for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(label, me); S.collection.objects.link(o); me.materials.append(material)
    if bevel:
        m = o.modifiers.new("b", "BEVEL"); m.width = bevel; m.segments = 3
    return o

def grid(nx, ny, w, h, zfn, material):
    verts = [(-w/2 + w*i/nx, -h/2 + h*j/ny, zfn(-w/2 + w*i/nx, -h/2 + h*j/ny)) for j in range(ny+1) for i in range(nx+1)]
    faces = [(j*(nx+1)+i, j*(nx+1)+i+1, (j+1)*(nx+1)+i+1, (j+1)*(nx+1)+i) for j in range(ny) for i in range(nx)]
    return mesh_obj("ground", verts, faces, material, smooth=False)

def light(kind, loc, energy, color, size=1.0, aim=(0, 0, 0)):
    l = bpy.data.lights.new("l", kind); l.energy = energy; l.color = color
    if kind == "AREA": l.size = size
    else: l.shadow_soft_size = size
    o = bpy.data.objects.new("l", l); S.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o

def box(x0, x1, y0, y1, z0, z1, material, bevel, jitter=0.0):
    j = lambda: random.uniform(-jitter, jitter)
    v = [(x+j(), y+j(), z) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    f = [(0,3,2,1), (4,5,6,7), (0,1,5,4), (1,2,6,5), (2,3,7,6), (3,0,4,7)]
    return mesh_obj("box", v, f, material, bevel)

def embers(count, strength):
    def glow(nt, b):
        b.inputs["Emission Color"].default_value = (1, 0.22, 0.02, 1); b.inputs["Emission Strength"].default_value = strength
    m = mat("ember", glow)
    for _ in range(count):
        # more of them towards the edges, where no cards lie
        while True:
            x, y = random.uniform(-8, 8), random.uniform(-5, 5)
            if random.random() < (abs(x)/8)**3 + (abs(y)/5)**3: break
        r = random.uniform(0.006, 0.028)
        box(x-r, x+r, y-r*.6, y+r*.6, 0.3, 0.3+r, m, 0)

def lava():
    """cooled black rock split by glowing cracks"""
    def height(x, y):
        d, pts = noise.voronoi(Vector((x*0.46 + noise.noise(Vector((x*.7, y*.7, 0)))*.55, y*0.46 + noise.noise(Vector((x*.7, y*.7, 5)))*.55, 0)))
        edge = d[1] - d[0]
        plate = min(1, edge/0.22) ** 0.6
        return plate*0.34 + noise.fractal(Vector((x*1.3, y*1.3, 2)), 0.8, 2.1, 7)*0.1
    def rock(nt, b):
        p = pos(nt); z = N(nt, "ShaderNodeSeparateXYZ"); nt.links.new(p, z.inputs[0])
        fine = noisetex(nt, p, 5, 12, 0.7)
        nt.links.new(ramp(nt, noisetex(nt, p, 1.4, 10), [(0.35, (0.006, 0.005, 0.005)), (0.7, (0.04, 0.032, 0.028))]), b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.52
        bump(nt, b, fine, 0.9, 0.09)
        low = ramp(nt, z.outputs["Z"], [(0.015, (1, 1, 1)), (0.13, (0, 0, 0))])
        patch = ramp(nt, noisetex(nt, p, 0.33, 3), [(0.47, (0, 0, 0)), (0.72, (1, 1, 1))])
        heat = math_(nt, "MULTIPLY", low, patch)
        nt.links.new(ramp(nt, heat, [(0.0, (0.5, 0.01, 0)), (0.5, (1, 0.13, 0.0)), (1.0, (1, 0.55, 0.06))]), b.inputs["Emission Color"])
        nt.links.new(math_(nt, "MULTIPLY", heat, 6), b.inputs["Emission Strength"])
    grid(720, 450, W+1, H+1, height, mat("rock", rock))
    light("AREA", (-7, 5, 5), 500, (0.65, 0.72, 1), 4)
    light("AREA", (8, -4, 3), 220, (1, 0.45, 0.2), 3)
    embers(55, 10)

def wood(nt, b, tint, seed):
    p = pos(nt)
    mp = N(nt, "ShaderNodeMapping"); nt.links.new(p, mp.inputs["Vector"])
    mp.inputs["Location"].default_value = (seed*3.1, seed*1.7, seed); mp.inputs["Scale"].default_value = (0.22, 3.2, 1)
    warp = noisetex(nt, mp.outputs[0], 1.1, 6)
    rings = math_(nt, "FRACT", math_(nt, "MULTIPLY", warp, 11), 0)
    fine = noisetex(nt, mp.outputs[0], 9, 10, 0.75)
    mix = math_(nt, "ADD", math_(nt, "MULTIPLY", rings, 0.55), math_(nt, "MULTIPLY", fine, 0.6))
    col = ramp(nt, mix, [(0.2, tuple(c*0.28 for c in tint)), (0.55, tint), (0.95, tuple(c*1.7 for c in tint))])
    nt.links.new(col, b.inputs["Base Color"])
    nt.links.new(ramp(nt, noisetex(nt, p, 0.9, 5), [(0.3, (0.28,)*3), (0.75, (0.6,)*3)]), b.inputs["Roughness"])
    bump(nt, b, mix, 0.35, 0.05)

def tavern():
    """an old oak table by candlelight"""
    y, i = -H/2 - 0.3, 0
    while y < H/2 + 0.3:
        h = random.uniform(1.15, 1.75)
        shade = random.uniform(0.8, 1.15)
        m = mat(f"plank{i}", lambda nt, b: wood(nt, b, (0.105*shade, 0.045*shade, 0.017*shade), i+1))
        cut = random.uniform(-6, 6)
        for a, c in ((-9, cut), (cut+0.025, 9)):
            box(a, c, y, y+h-0.035, -0.4, random.uniform(-0.012, 0.012), m, 0.025, 0.006)
            for x in (a+0.28, c-0.28):
                if abs(x) < 8: 
                    def iron(nt, bb):
                        bb.inputs["Base Color"].default_value = (0.03, 0.025, 0.022, 1); bb.inputs["Metallic"].default_value = 1; bb.inputs["Roughness"].default_value = 0.45
                    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.07, location=(x, y+h*0.3, -0.02)); o = bpy.context.object; o.scale.z = 0.5; o.data.materials.append(mat("nail", iron))
        y += h; i += 1
    light("POINT", (-7.6, 4.4, 1.5), 330, (1, 0.5, 0.17), 0.25)
    light("POINT", (7.7, 3.9, 1.7), 260, (1, 0.46, 0.14), 0.25)
    light("POINT", (7.2, -4.6, 2.2), 120, (1, 0.55, 0.22), 0.4)
    light("AREA", (-3, -2, 7), 190, (0.75, 0.8, 1), 5)

def stone():
    """worn flagstones with fire somewhere off to one side"""
    def slab(nt, b):
        p = pos(nt)
        big, fine = noisetex(nt, p, 0.8, 9, 0.65), noisetex(nt, p, 7, 12, 0.7)
        nt.links.new(ramp(nt, big, [(0.34, (0.022, 0.019, 0.018)), (0.55, (0.075, 0.062, 0.052)), (0.72, (0.13, 0.105, 0.08))]), b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.72
        vor = N(nt, "ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE"); vor.inputs["Scale"].default_value = 0.65
        nt.links.new(p, vor.inputs["Vector"])
        under = bump(nt, b, ramp(nt, vor.outputs["Distance"], [(0.0, (0,)*3), (0.012, (1,)*3)]), 0.5 , 0.03)
        pit = N(nt, "ShaderNodeBump"); pit.inputs["Strength"].default_value = 0.8; pit.inputs["Distance"].default_value = 0.08
        nt.links.new(math_(nt, "ADD", fine, big), pit.inputs["Height"]); nt.links.new(under, pit.inputs["Normal"]); nt.links.new(pit.outputs[0], b.inputs["Normal"])
    m = mat("slab", slab)
    def dirt(nt, b):
        b.inputs["Base Color"].default_value = (0.006, 0.004, 0.003, 1); b.inputs["Roughness"].default_value = 1
    box(-9, 9, -6, 6, -0.8, -0.16, mat("dirt", dirt), 0)
    y = -H/2 - 0.5
    while y < H/2 + 0.5:
        h, x = random.uniform(1.8, 2.7), -9 + random.uniform(-1, 0)
        while x < 8.5:
            w = random.uniform(2.0, 3.8)
            box(x+0.03, x+w-0.03, y+0.03, y+h-0.03, -0.4, random.uniform(-0.04, 0.03), m, 0.07, 0.035)
            x += w
        y += h
    light("AREA", (-9, -1, 2.2), 620, (1, 0.34, 0.07), 2.5)
    light("AREA", (8, 5, 5), 260, (0.45, 0.6, 1), 3)
    light("AREA", (0, -2, 8), 130, (1, 0.9, 0.8), 6)
    embers(60, 10)

def leather():
    """a stitched leather playmat on dark wood"""
    for i in range(9):
        y = -H/2 - 0.5 + i*1.25
        box(-9, 9, y, y+1.22, -0.6, -0.22, mat(f"w{i}", lambda nt, b: wood(nt, b, (0.05, 0.02, 0.008), i+20)), 0.02)
    def hide(nt, b):
        p = pos(nt)
        vor = N(nt, "ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE"); vor.inputs["Scale"].default_value = 11
        nt.links.new(p, vor.inputs["Vector"])
        grain = ramp(nt, vor.outputs["Distance"], [(0.0, (0,)*3), (0.16, (1,)*3)])
        wear = noisetex(nt, p, 0.55, 9, 0.68)
        nt.links.new(ramp(nt, wear, [(0.35, (0.035, 0.006, 0.004)), (0.55, (0.085, 0.016, 0.008)), (0.72, (0.15, 0.045, 0.018))]), b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.46
        under = bump(nt, b, grain, 0.45, 0.025)
        fold = N(nt, "ShaderNodeBump"); fold.inputs["Strength"].default_value = 0.5; fold.inputs["Distance"].default_value = 0.25
        nt.links.new(noisetex(nt, p, 0.9, 6), fold.inputs["Height"]); nt.links.new(under, fold.inputs["Normal"]); nt.links.new(fold.outputs[0], b.inputs["Normal"])
    box(-7.3, 7.3, -4.45, 4.45, -0.25, 0.0, mat("hide", hide), 0.12)
    def thread(nt, b):
        b.inputs["Base Color"].default_value = (0.42, 0.22, 0.06, 1); b.inputs["Roughness"].default_value = 0.6
    t = mat("thread", thread)
    for x in [i*0.3 for i in range(-23, 24)]:
        for y in (-4.15, 4.15): box(x, x+0.18, y-0.02, y+0.02, 0.0, 0.035, t, 0.012)
    for y in [i*0.3 for i in range(-13, 14)]:
        for x in (-7.0, 7.0): box(x-0.02, x+0.02, y, y+0.18, 0.0, 0.035, t, 0.012)
    light("AREA", (-6, 5, 4), 520, (1, 0.72, 0.45), 2.5)
    light("AREA", (7, -4, 3), 170, (1, 0.4, 0.15), 2)
    light("AREA", (2, 1, 8), 110, (0.8, 0.85, 1), 6)

{"lava": lava, "tavern": tavern, "stone": stone, "leather": leather}[name]()

cam = bpy.data.cameras.new("c"); cam.lens = 60
c = bpy.data.objects.new("c", cam); S.collection.objects.link(c); S.camera = c
dist = (W - 1.0) * cam.lens / cam.sensor_width
c.location = (0, -dist*math.sin(math.radians(14)), dist*math.cos(math.radians(14))); c.rotation_euler = (math.radians(14), 0, 0)
cam.dof.use_dof = True; cam.dof.focus_distance = dist; cam.dof.aperture_fstop = 0.5
world = bpy.data.worlds.new("w"); S.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.012, 0.008, 0.008, 1)
S.render.engine = "CYCLES"; S.cycles.samples = samples; S.cycles.use_denoising = True; S.cycles.max_bounces = 4
S.render.resolution_x, S.render.resolution_y = width, width*10//16
S.view_settings.view_transform = "AgX"; S.view_settings.look = "AgX - Medium High Contrast"
S.render.image_settings.file_format = "PNG"
S.render.filepath = f"out/{name}.png"
bpy.ops.render.render(write_still=True)
