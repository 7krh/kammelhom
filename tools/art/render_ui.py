"""Renders Kammelhom's 3D UI art. Run inside Blender:
   blender -b --factory-startup -P tools/art/render_ui.py -- <out_dir> <ui|rug>
Then run tools/art/pack_ui.py to crop and export the WebP files the client loads."""
import bpy, math, sys
from mathutils import Vector

OUT, MODE = sys.argv[-2].rstrip('/') + '/', sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA', 'HIP'):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        sc.cycles.device = 'GPU'
        break
    except Exception:
        pass
for d in prefs.devices:
    d.use = d.type != 'CPU'
sc.cycles.samples = 96
sc.cycles.use_denoising = True
sc.render.film_transparent = True
sc.view_settings.view_transform = 'Standard'
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (.9, .93, 1, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = .3


def mat(name, col, rough=.3, metal=0.0, **extra):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    for k, v in extra.items():
        b.inputs[k.replace('_', ' ')].default_value = v
    return m


def slab(sx, sy, h, z, r, bev, m):
    cu = bpy.data.curves.new('slab', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    pts = []
    for cx, cy, a0 in [(sx-r, sy-r, 0), (-sx+r, sy-r, 90), (-sx+r, -sy+r, 180), (sx-r, -sy+r, 270)]:
        for i in range(25):
            a = math.radians(a0 + i * 90 / 24)
            p = (cx + r*math.cos(a), cy + r*math.sin(a))
            if not pts or math.dist(p, pts[-1]) > 1e-4 and math.dist(p, pts[0]) > 1e-4:
                pts.append(p)   # repeated points break the bevel offset
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for p, (x, y) in zip(sp.points, pts):
        p.co = (x, y, 0, 1)
    sp.use_cyclic_u = True
    cu.extrude = h / 2; cu.bevel_depth = bev; cu.bevel_resolution = 8; cu.offset = -bev
    cu.materials.append(m)
    o = bpy.data.objects.new('slab', cu); o.location.z = z; sc.collection.objects.link(o)


def area(loc, size, power, col=(1, 1, 1), gloss=True):
    l = bpy.data.lights.new('a', 'AREA'); l.size = size; l.energy = power; l.color = col
    o = bpy.data.objects.new('a', l); o.location = loc; o.visible_glossy = gloss
    o.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(o)


cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam)
sc.collection.objects.link(co); sc.camera = co


def render(name):
    sc.render.filepath = OUT + name + '.png'
    bpy.ops.render.render(write_still=True)


if MODE == 'ui':
    cam.type = 'ORTHO'; cam.ortho_scale = 3.4
    co.location = (0, -4.2, 10); co.rotation_euler = (math.atan2(4.2, 10), 0, 0)
    sc.render.resolution_x = 680; sc.render.resolution_y = 360
    area((-1.5, 4, 6), 4, 330, (1, .98, .95), gloss=False)
    area((2, -5, 5), 4, 110, (1, .9, .8), gloss=False)
    area((0, 7, 2.0), 7, 300)          # long soft reflection on the top bevel
    area((-6, -1, 2), 3, 60); area((6, 0, 2), 3, 45)
    keep = list(sc.collection.objects)
    steel = dict(col=(.62, .64, .68), rough=.24, metal=1.0)
    brass = dict(col=(.95, .64, .24), rough=.22, metal=1.0)
    # name: (cap colour, rim)
    sets = {
        'silver': ((.74, .76, .80), steel), 'dark': ((.075, .082, .098), steel),
        'gold': ((.93, .42, .03), brass), 'emerald': ((.006, .27, .08), brass),
        'green': ((.11, .42, .012), steel),
    }

    def clear():
        for o in list(sc.collection.objects):
            if o not in keep:
                bpy.data.objects.remove(o)

    for shape in ('btn', 'round'):
        sx, sy, r = (1.5, .68, .34) if shape == 'btn' else (.74, .74, .74)
        for name, (cap, rim) in sets.items():
            if shape == 'round' and name != 'silver':
                continue
            for state in ('up', 'down'):
                clear()
                slab(sx, sy, .16, 0, r, .07, mat('rim', **rim))
                cm = mat('cap', cap, .32, 0.0, Coat_Weight=1.0, Coat_Roughness=.12)
                g = .105
                if state == 'up':
                    slab(sx-g, sy-g, .24, .17, r-g if shape == 'round' else r-g*.7, .10, cm)
                else:
                    slab(sx-g, sy-g, .06, .12, r-g if shape == 'round' else r-g*.7, .04, cm)
                render(f'{shape}-{name}-{state}')
    clear()   # opponent nameplate: brushed bronze frame with an inset cream face
    slab(1.5, .68, .18, 0, .30, .08, mat('rim', **brass))
    slab(1.39, .57, .10, .08, .22, .05, mat('face', (.66, .45, .22), .42, .35, Coat_Weight=.6))
    render('plate')
    clear()   # dealer chip
    for i in range(3):
        red = mat('red', (.55, .02, .03), .35, 0, Coat_Weight=.8)
        slab(.72, .72, .10, i*.2, .72, .05, red)
        for k in range(8):
            a = k * math.pi / 4
            bpy.ops.mesh.primitive_cube_add(size=1, location=(.66*math.cos(a), .66*math.sin(a), i*.2), rotation=(0, 0, a))
            o = bpy.context.object; o.scale = (.14, .17, .205); o.data.materials.append(mat('w', (.9, .86, .76), .4))
    slab(.50, .50, .06, .51, .50, .03, mat('g', **brass))
    bpy.ops.mesh.primitive_cube_add(size=.42, location=(0, 0, .56), rotation=(0, 0, math.pi/4))
    bpy.context.object.scale.z = .12; bpy.context.object.data.materials.append(mat('d', (.55, .02, .03), .3))
    render('chip')
else:
    W, D = 10.0, 8.6
    sc.render.resolution_x = 2200; sc.render.resolution_y = 1200
    cam.lens = 50
    co.location = (0, -15.6, 13.4)
    co.rotation_euler = (Vector((0, -.35, 0)) - co.location).to_track_quat('-Z', 'Y').to_euler()
    img = bpy.data.images.load(OUT + 'rug-flat.png')
    m = mat('rug', (1, 1, 1), .95, 0, Sheen_Weight=.12, Sheen_Roughness=.5)
    nt = m.node_tree; t = nt.nodes.new('ShaderNodeTexImage'); t.image = img
    nt.links.new(t.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color'])
    h = nt.nodes.new('ShaderNodeTexImage'); h.image = bpy.data.images.load(OUT + 'rug-height.png')
    h.image.colorspace_settings.name = 'Non-Color'
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .75; bp.inputs['Distance'].default_value = .035
    nt.links.new(h.outputs[0], bp.inputs['Height'])
    nt.links.new(bp.outputs[0], nt.nodes['Principled BSDF'].inputs['Normal'])
    n = 160; v = []; f = []
    for j in range(n + 1):
        for i in range(n + 1):
            x, y = (i/n - .5)*W, (j/n - .5)*D
            v.append((x, y, .10 + .022*math.sin(x*1.1 + y*.5) + .018*math.sin(y*1.7 - x*.4)))
    for j in range(n):
        for i in range(n):
            a = j*(n+1) + i; f.append((a, a+1, a+n+2, a+n+1))
    me = bpy.data.meshes.new('rug'); me.from_pydata(v, [], f); uv = me.uv_layers.new()
    for l in me.loops:
        x, y, _ = v[l.vertex_index]; uv.data[l.index].uv = (x/W + .5, y/D + .5)
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(m); o = bpy.data.objects.new('rug', me); sc.collection.objects.link(o)
    s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .09
    import random
    random.seed(7)
    yarn = mat('yarn', (.80, .68, .46), .95)
    cu = bpy.data.curves.new('fringe', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .018; cu.materials.append(yarn)
    for side in (-1, 1):
        for i in range(112):
            x = (i + .5)/112*W*.992 - W*.496
            sp = cu.splines.new('BEZIER'); sp.bezier_points.add(1)
            a, b = sp.bezier_points
            a.co = (x, side*D/2, .07); b.co = (x + random.uniform(-.06, .06), side*(D/2 + random.uniform(.33, .42)), .025)
            for q in (a, b):
                q.handle_left_type = q.handle_right_type = 'AUTO'
    sc.collection.objects.link(bpy.data.objects.new('fringe', cu))
    bpy.ops.mesh.primitive_plane_add(size=60); bpy.context.object.is_shadow_catcher = True
    area((-5, 7, 11), 5, 1500, (1, .93, .82)); area((7, -4, 9), 7, 650, (1, .9, .78))
    render('rug')
