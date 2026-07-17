# Blender 5.x: import colored OSM OBJ and save .blend
import bpy
from pathlib import Path

BASE = Path(r"D:\game\osm_blender")
OBJ = BASE / "map_blender.obj"
BLEND = BASE / "map_blender.blend"

bpy.ops.wm.read_factory_settings(use_empty=True)

bpy.ops.wm.obj_import(
    filepath=str(OBJ),
    forward_axis="NEGATIVE_Z",
    up_axis="Y",
)

bpy.context.scene.unit_settings.system = "METRIC"
bpy.context.scene.unit_settings.scale_length = 1.0

# Ensure materials use Principled BSDF with viewport display color
for mat in bpy.data.materials:
    mat.use_nodes = True
    nt = mat.node_tree
    principled = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if principled is None:
        continue
    # Prefer diffuse from imported MTL (already on Base Color for most imports)
    col = principled.inputs["Base Color"].default_value
    mat.diffuse_color = (col[0], col[1], col[2], 1.0)
    # Slight roughness difference for roofs vs walls
    name = mat.name.lower()
    if name.startswith("bldg_r_"):
        principled.inputs["Roughness"].default_value = 0.55
    elif name.startswith("bldg_w_"):
        principled.inputs["Roughness"].default_value = 0.75
    elif name in ("water",):
        principled.inputs["Roughness"].default_value = 0.15
        principled.inputs["Metallic"].default_value = 0.1
    elif name in ("road", "footway"):
        principled.inputs["Roughness"].default_value = 0.9

# World + sun
world = bpy.data.worlds.new("World")
bpy.context.scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.55, 0.68, 0.85, 1.0)
bg.inputs[1].default_value = 0.6

light_data = bpy.data.lights.new(name="Sun", type="SUN")
light_data.energy = 3.5
light_data.angle = 0.02
light_obj = bpy.data.objects.new(name="Sun", object_data=light_data)
bpy.context.collection.objects.link(light_obj)
light_obj.rotation_euler = (0.9, 0.15, 0.6)

cam_data = bpy.data.cameras.new("Camera")
cam_data.lens = 35
cam = bpy.data.objects.new("Camera", cam_data)
bpy.context.collection.objects.link(cam)
cam.location = (500, -550, 420)
cam.rotation_euler = (1.05, 0.0, 0.75)
bpy.context.scene.camera = cam

bpy.ops.wm.save_as_mainfile(filepath=str(BLEND))
print(f"Saved {BLEND}")
print(f"Objects: {len(bpy.data.objects)} Materials: {len(bpy.data.materials)}")
