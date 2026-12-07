"""Generate the original tabletop kit with Blender's headless Python runner."""

import math
from pathlib import Path
import struct
import tempfile
import zlib

import bpy


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "models" / "dungeon_kit.glb"
SWATCHES = {
    "obsidian": "212536",
    "ink": "333047",
    "slate": "48425D",
    "stone": "534C69",
    "vein": "767389",
    "light": "9996AD",
    "bronze": "9C7350",
    "gold": "EFC478",
    "pool": "275669",
    "aqua": "79D5DB",
    "hide": "B7A698",
    "steel": "DBD5CD",
    "bone": "FFF5E4",
    "visor": "482E38",
    "linen": "A49E96",
    "ember": "E9997C",
}
SWATCH_INDEX = {name: index for index, name in enumerate(SWATCHES)}


def write_palette(path):
    def chunk(name, data):
        return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))

    colors = [bytes.fromhex(color) for color in SWATCHES.values()]
    rows = bytearray()
    for y in range(256):
        rows += b"\x00"
        for x in range(256):
            rows += colors[(y // 64) * 4 + x // 64]
    header = struct.pack(">IIBBBBB", 256, 256, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
                     + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


class Piece:
    def __init__(self, name):
        self.name = name
        self.vertices = []
        self.faces = []
        self.swatches = []

    def face(self, indices, swatch):
        self.faces.append(indices)
        self.swatches.append(swatch)

    def extrusion(self, section, layers, center=(0, 0), angle=0):
        """Stack scaled convex sections from bottom to top, with a swatch per band."""
        offset = len(self.vertices)
        sides = len(section)
        cos, sin = math.cos(angle), math.sin(angle)
        for z, sx, sy, _ in layers:
            self.vertices.extend(
                (center[0] + x * sx * cos - y * sy * sin,
                 center[1] + x * sx * sin + y * sy * cos, z)
                for x, y in section
            )
        self.face(tuple(reversed(range(offset, offset + sides))), layers[0][3])
        for layer in range(len(layers) - 1):
            start = offset + layer * sides
            for i in range(sides):
                next_side = (i + 1) % sides
                self.face((start + i, start + next_side, start + next_side + sides,
                           start + i + sides), layers[layer][3])
        top = offset + (len(layers) - 1) * sides
        self.face(tuple(range(top, top + sides)), layers[-1][3])

    def slab(self, x, y, width, depth, base, height, bevel, side, top, angle=0):
        # A clipped-corner outline with an inset top edge catches the diorama light.
        section = [(-.82, -1), (.82, -1), (1, -.82), (1, .82),
                   (.82, 1), (-.82, 1), (-1, .82), (-1, -.82)]
        self.extrusion(section, [
            (base, width / 2, depth / 2, side),
            (base + height - bevel, width / 2, depth / 2, side),
            (base + height, width / 2 - bevel, depth / 2 - bevel, top),
        ], (x, y), angle)

    def round(self, sides, layers, center=(0, 0), angle=0):
        section = [(math.cos(i * math.tau / sides), math.sin(i * math.tau / sides))
                   for i in range(sides)]
        self.extrusion(section, [(z, radius, radius, color) for z, radius, color in layers],
                       center, angle)

    def finish(self, material):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        mesh.materials.append(material)
        uv = mesh.uv_layers.new(name="Swatches")
        for face, swatch in zip(mesh.polygons, self.swatches):
            index = SWATCH_INDEX[swatch]
            point = ((index % 4 + .5) / 4, 1 - (index // 4 + .5) / 4)
            for loop_index in face.loop_indices:
                uv.data[loop_index].uv = point
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj


def floor_tile():
    tile = Piece("Floor_Tile")
    tile.slab(0, 0, 2, 2, -.68, .58, .048, "obsidian", "ink")
    tile.slab(0, 0, 1.99, 1.99, -.37, .1, .025, "bronze", "ink")
    tile.slab(0, 0, 1.96, 1.96, -.2, .14, .035, "ink", "slate")
    for x, y, width, height, color in [
        (-.49, -.48, .89, .91, "stone"), (.46, -.58, .93, .71, "slate"),
        (.47, .37, .92, 1.09, "stone"), (-.48, .49, .90, .89, "slate"),
    ]:
        tile.slab(x, y, width, height, -.065, .065, .034, "ink", color)
    tile.slab(.45, .29, .20, .20, 0, .009, .004, "slate", "stone", math.pi / 4)
    return tile


def wall_segment():
    wall = Piece("Wall_Segment")
    wall.slab(0, 0, 1.99, .66, 0, .21, .055, "obsidian", "slate")
    for row in range(3):
        blocks = [(-.53, .9), (.45, 1.03)] if row % 2 == 0 else [(-.65, .60), (.01, .66), (.66, .61)]
        for col, (x, width) in enumerate(blocks):
            wall.slab(x, 0, width, .46 + .035 * ((row + col) % 2), .17 + row * .43,
                      .44, .047, "ink", ("slate", "stone", "vein")[(row + col) % 3])
    wall.slab(0, 0, 1.98, .62, 1.40, .15, .043, "slate", "vein")
    for x in (-.68, 0, .68):
        wall.slab(x, 0, .58, .54, 1.54, .24, .056, "stone", "light")
    wall.slab(0, -.258, .22, .10, .72, .22, .027, "bronze", "gold", math.pi / 4)
    return wall


def pillar():
    pillar = Piece("Pillar")
    # Keep the plinth aligned with the navigation obstacle radius.
    pillar.round(8, [(0, .52, "obsidian"), (.12, .52, "obsidian"), (.21, .48, "vein"),
                     (.29, .35, "obsidian"), (.36, .35, "ink"), (1.84, .26, "bronze"),
                     (1.92, .35, "vein"), (2.05, .43, "stone"), (2.22, .39, "ink")])
    for angle in range(4):
        theta = angle * math.pi / 2
        pillar.slab(.29 * math.cos(theta), .29 * math.sin(theta), .11, .13, .39,
                    1.22, .025, "ink", "vein", theta)
    pillar.round(6, [(2.13, .25, "stone"), (2.26, .28, "vein"), (2.40, .12, "light")])
    return pillar


def portal_stairs():
    portal = Piece("Portal_Stairs")
    portal.round(10, [(0, 1.92, "obsidian"), (.1, 1.92, "bronze"), (.21, 1.68, "stone"),
                      (.24, 1.55, "slate"), (.35, 1.55, "bronze"), (.40, 1.28, "ink")])
    for y, base, width in [(-1.5, 0, 2.48), (-1.20, .10, 2.18), (-.93, .20, 1.87)]:
        portal.slab(0, y, width, .58, base, .18, .04, "ink", "vein")
    portal.round(10, [(.405, 1.01, "bronze"), (.46, .96, "pool"), (.47, .8, "pool")])
    for x in (-.96, .96):
        portal.round(6, [(.37, .34, "ink"), (.57, .33, "stone"), (1.39, .21, "bronze"),
                         (1.63, .28, "vein"), (1.74, .19, "gold")], (x, .38))
    for i in range(7):
        angle = math.pi * i / 6
        x, z = math.cos(angle) * .98, 1.58 + math.sin(angle) * .86
        portal.slab(x, .38, .36, .42, z - .12, .34, .045, "stone", "bronze")
        portal.slab(x, .125, .22, .12, z - .02, .20, .026, "pool", "aqua")
    return portal


def hero():
    hero = Piece("Hero_Base")
    hero.round(12, [(0, .70, "obsidian"), (.06, .76, "obsidian"), (.10, .76, "bone"),
                    (.16, .72, "steel"), (.18, .62, "ink"), (.19, .57, "slate")])
    for x in (-.16, .16):
        hero.slab(x, -.035, .26, .36, .15, .27, .04, "ink", "steel")
    hero.round(6, [(.37, .22, "linen"), (.69, .36, "steel"), (.92, .31, "bone"),
                   (1.00, .21, "linen")], angle=math.pi / 6)
    for x in (-.34, .34):
        hero.slab(x, 0, .25, .37, .72, .25, .045, "steel", "bone")
        hero.slab(x, -.02, .16, .22, .58, .18, .028, "linen", "steel")
    hero.round(8, [(.95, .18, "linen"), (1.10, .24, "steel"), (1.31, .24, "bone"),
                   (1.43, .12, "bone")], angle=math.pi / 8)
    hero.slab(0, -.23, .29, .09, 1.19, .092, .023, "visor", "gold")
    hero.slab(0, -.30, .14, .07, .70, .20, .02, "bronze", "gold")
    return hero


def mob_melee():
    mob = Piece("Mob_Melee")
    mob.slab(0, 0, .90, .82, 0, .12, .033, "ink", "hide")
    for x in (-.16, .16):
        mob.slab(x, -.07, .25, .36, .10, .29, .03, "hide", "steel", x)
    mob.round(6, [(.24, .22, "linen"), (.57, .37, "steel"), (.72, .32, "bone"),
                  (.77, .23, "hide")], angle=math.pi / 6)
    for x in (-.35, .35):
        mob.slab(x, -.11, .22, .34, .46, .25, .036, "linen", "bone")
        mob.round(5, [(.67, .13, "steel"), (.86, .13, "bone"), (.99, .028, "bone")], (x, -.13))
    mob.slab(0, -.30, .41, .32, .62, .29, .046, "steel", "bone")
    for x in (-.095, .095):
        mob.slab(x, -.467, .10, .07, .76, .07, .022, "visor", "ember")
    return mob


def mob_ranged():
    mob = Piece("Mob_Ranged_Boss")
    mob.round(6, [(0, .40, "ink"), (.07, .44, "linen"), (.14, .37, "hide"),
                  (.21, .35, "linen"), (.67, .23, "steel"), (.82, .28, "bone"),
                  (.91, .19, "linen")], angle=math.pi / 6)
    mob.round(6, [(.72, .23, "linen"), (.94, .30, "steel"), (1.06, .25, "bone"),
                  (1.22, .06, "bone")], (0, -.05), math.pi / 6)
    mob.slab(0, -.28, .27, .10, .85, .13, .025, "visor", "ember")
    for x in (-.39, .39):
        mob.slab(x, 0, .16, .22, .53, .30, .04, "linen", "steel")
        mob.round(5, [(.75, .12, "hide"), (.96, .15, "steel"), (1.11, .029, "bone")], (x, 0))
    mob.round(6, [(.19, .053, "linen"), (1.17, .053, "steel"), (1.21, .12, "steel"),
                  (1.32, .16, "bone"), (1.46, .04, "bone")], (.46, -.19))
    return mob


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    material = bpy.data.materials.new("Swatch_Palette")
    material.use_nodes = True
    material.use_backface_culling = True
    nodes = material.node_tree.nodes
    surface = nodes.get("Principled BSDF")
    surface.inputs["Metallic"].default_value = 0.0
    surface.inputs["Roughness"].default_value = .83

    with tempfile.TemporaryDirectory() as temp_dir:
        palette_path = Path(temp_dir) / "dungeon_palette.png"
        write_palette(palette_path)
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = bpy.data.images.load(str(palette_path))
        texture.image.pack()
        texture.interpolation = "Closest"
        material.node_tree.links.new(texture.outputs["Color"], surface.inputs["Base Color"])

        # Keep local origins at the footprint so gameplay positions need no model-specific offsets.
        makers = [floor_tile, wall_segment, pillar, portal_stairs, hero, mob_melee, mob_ranged]
        for maker in makers:
            maker().finish(material)

        OUT.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.export_scene.gltf(
            filepath=str(OUT),
            export_format="GLB",
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=6,
            export_draco_position_quantization=14,
            export_draco_texcoord_quantization=10,
        )


if __name__ == "__main__":
    main()
