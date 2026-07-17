#!/usr/bin/env python3
"""Convert OSM XML to colored OBJ + MTL for Blender."""

from __future__ import annotations

import colorsys
import hashlib
import math
import re
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

LEVEL_HEIGHT = 3.0
DEFAULT_BUILDING_HEIGHT = 9.0
ROAD_WIDTH = {
    "motorway": 14.0,
    "trunk": 12.0,
    "primary": 10.0,
    "secondary": 8.0,
    "tertiary": 7.0,
    "residential": 6.0,
    "unclassified": 5.5,
    "service": 4.0,
    "living_street": 5.0,
    "pedestrian": 3.5,
    "footway": 2.0,
    "path": 1.5,
    "cycleway": 2.5,
}
DEFAULT_ROAD_WIDTH = 5.0

# Base facade palettes by building type (RGB 0..1)
TYPE_COLORS: dict[str, tuple[float, float, float]] = {
    "apartments": (0.78, 0.62, 0.48),
    "residential": (0.86, 0.78, 0.68),
    "house": (0.90, 0.82, 0.70),
    "detached": (0.88, 0.80, 0.66),
    "terrace": (0.82, 0.70, 0.58),
    "commercial": (0.55, 0.62, 0.72),
    "retail": (0.72, 0.45, 0.42),
    "office": (0.62, 0.68, 0.76),
    "industrial": (0.55, 0.55, 0.52),
    "warehouse": (0.50, 0.52, 0.48),
    "university": (0.72, 0.58, 0.48),
    "school": (0.85, 0.72, 0.42),
    "kindergarten": (0.88, 0.70, 0.55),
    "hospital": (0.88, 0.88, 0.92),
    "clinic": (0.82, 0.86, 0.90),
    "government": (0.68, 0.66, 0.62),
    "public": (0.70, 0.68, 0.64),
    "hotel": (0.58, 0.48, 0.62),
    "church": (0.78, 0.74, 0.68),
    "mosque": (0.72, 0.76, 0.68),
    "cathedral": (0.76, 0.72, 0.66),
    "garage": (0.48, 0.48, 0.46),
    "garages": (0.48, 0.48, 0.46),
    "parking": (0.45, 0.45, 0.44),
    "construction": (0.72, 0.68, 0.52),
    "ruins": (0.58, 0.55, 0.50),
    "yes": (0.76, 0.72, 0.66),
}

# Extra facade variations for generic / hashed buildings
FACADE_PALETTE = [
    (0.86, 0.78, 0.68),  # cream
    (0.78, 0.62, 0.48),  # terracotta clay
    (0.70, 0.72, 0.74),  # cool grey
    (0.82, 0.70, 0.58),  # sand
    (0.62, 0.68, 0.76),  # blue-grey
    (0.76, 0.66, 0.56),  # warm beige
    (0.68, 0.58, 0.52),  # brown brick
    (0.88, 0.84, 0.78),  # white plaster
    (0.58, 0.62, 0.58),  # muted green
    (0.72, 0.58, 0.55),  # dusty rose
    (0.55, 0.55, 0.58),  # concrete
    (0.80, 0.74, 0.62),  # ochre
]

ROOF_PALETTE = [
    (0.42, 0.38, 0.36),  # dark asphalt
    (0.55, 0.32, 0.28),  # red tile
    (0.48, 0.45, 0.42),  # grey tile
    (0.38, 0.42, 0.48),  # metal blue-grey
    (0.50, 0.40, 0.32),  # brown tile
    (0.35, 0.35, 0.34),  # charcoal
]

NAMED_COLORS = {
    "white": (0.92, 0.92, 0.90),
    "black": (0.12, 0.12, 0.12),
    "grey": (0.55, 0.55, 0.55),
    "gray": (0.55, 0.55, 0.55),
    "lightgrey": (0.72, 0.72, 0.72),
    "lightgray": (0.72, 0.72, 0.72),
    "darkgrey": (0.35, 0.35, 0.35),
    "darkgray": (0.35, 0.35, 0.35),
    "red": (0.72, 0.28, 0.25),
    "brown": (0.55, 0.38, 0.28),
    "beige": (0.86, 0.80, 0.68),
    "cream": (0.92, 0.88, 0.78),
    "yellow": (0.88, 0.78, 0.35),
    "orange": (0.85, 0.52, 0.28),
    "green": (0.40, 0.58, 0.38),
    "blue": (0.35, 0.48, 0.72),
    "cyan": (0.35, 0.70, 0.72),
    "pink": (0.85, 0.55, 0.62),
    "purple": (0.55, 0.40, 0.65),
    "maroon": (0.55, 0.22, 0.25),
    "silver": (0.72, 0.72, 0.74),
    "sand": (0.82, 0.74, 0.58),
    "tan": (0.78, 0.66, 0.50),
}

BASE_MATERIALS: dict[str, tuple[float, float, float]] = {
    "road": (0.25, 0.25, 0.27),
    "footway": (0.45, 0.42, 0.38),
    "park": (0.35, 0.55, 0.32),
    "water": (0.25, 0.45, 0.70),
    "landuse": (0.55, 0.52, 0.45),
    "ground": (0.40, 0.42, 0.38),
}


def parse_height(tags: dict[str, str]) -> float:
    if "height" in tags:
        raw = tags["height"].lower().replace(",", ".")
        m = re.match(r"^\s*([\d.]+)\s*(m|meter|metres|meters)?\s*$", raw)
        if m:
            return max(2.0, float(m.group(1)))
        m = re.match(r"^\s*([\d.]+)\s*'", raw)
        if m:
            return max(2.0, float(m.group(1)) * 0.3048)
    levels = None
    for key in ("building:levels", "levels"):
        if key in tags:
            try:
                levels = float(tags[key].replace(",", "."))
                break
            except ValueError:
                pass
    if levels is not None and levels > 0:
        return max(2.0, levels * LEVEL_HEIGHT)
    return DEFAULT_BUILDING_HEIGHT


def parse_css_color(raw: str) -> tuple[float, float, float] | None:
    s = raw.strip().lower()
    if s in NAMED_COLORS:
        return NAMED_COLORS[s]
    if s.startswith("#") and len(s) in (4, 7):
        if len(s) == 4:
            r, g, b = (int(s[i] * 2, 16) / 255.0 for i in (1, 2, 3))
        else:
            r = int(s[1:3], 16) / 255.0
            g = int(s[3:5], 16) / 255.0
            b = int(s[5:7], 16) / 255.0
        return (r, g, b)
    m = re.match(r"rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)", s)
    if m:
        return tuple(int(m.group(i)) / 255.0 for i in (1, 2, 3))  # type: ignore[return-value]
    return None


def _hash_index(key: str, n: int) -> int:
    h = hashlib.md5(key.encode("utf-8")).hexdigest()
    return int(h[:8], 16) % n


def _vary_rgb(rgb: tuple[float, float, float], seed: str, amount: float = 0.08) -> tuple[float, float, float]:
    r, g, b = rgb
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    h = (h + (_hash_index(seed + "h", 1000) / 1000.0 - 0.5) * amount) % 1.0
    s = min(1.0, max(0.05, s + (_hash_index(seed + "s", 1000) / 1000.0 - 0.5) * amount))
    v = min(0.95, max(0.25, v + (_hash_index(seed + "v", 1000) / 1000.0 - 0.5) * amount))
    return colorsys.hsv_to_rgb(h, s, v)


def building_materials(tags: dict[str, str], oid: str) -> tuple[str, str, tuple[float, float, float], tuple[float, float, float]]:
    """Return (wall_mat_name, roof_mat_name, wall_rgb, roof_rgb)."""
    btype = (tags.get("building") or "yes").lower()
    wall = None
    for key in ("building:colour", "building:color", "colour", "color"):
        if key in tags:
            wall = parse_css_color(tags[key])
            if wall:
                break
    if wall is None:
        base = TYPE_COLORS.get(btype)
        if base is None:
            base = FACADE_PALETTE[_hash_index(oid + btype, len(FACADE_PALETTE))]
        wall = _vary_rgb(base, oid, 0.10)

    # taller buildings slightly cooler / greyer
    h = parse_height(tags)
    if h >= 36:
        wr, wg, wb = wall
        wall = (wr * 0.85 + 0.12, wg * 0.85 + 0.14, wb * 0.85 + 0.18)

    roof = None
    for key in ("roof:colour", "roof:color"):
        if key in tags:
            roof = parse_css_color(tags[key])
            if roof:
                break
    if roof is None:
        roof = ROOF_PALETTE[_hash_index(oid + "roof", len(ROOF_PALETTE))]

    wall_name = f"bldg_w_{_hash_index(oid + 'w' + str(wall), 64):02d}"
    roof_name = f"bldg_r_{_hash_index(oid + 'r' + str(roof), 24):02d}"
    return wall_name, roof_name, wall, roof


def lonlat_to_local(lon: float, lat: float, origin_lon: float, origin_lat: float) -> tuple[float, float]:
    meters_per_deg_lat = 111320.0
    meters_per_deg_lon = 111320.0 * math.cos(math.radians(origin_lat))
    x = (lon - origin_lon) * meters_per_deg_lon
    y = (lat - origin_lat) * meters_per_deg_lat
    return x, y


def ring_area2(pts: list[tuple[float, float]]) -> float:
    a = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        a += x1 * y2 - x2 * y1
    return a


def ensure_ccw(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    if len(pts) < 3:
        return pts
    if ring_area2(pts) < 0:
        return list(reversed(pts))
    return pts


def dedupe_ring(pts: list[tuple[float, float]], eps: float = 0.05) -> list[tuple[float, float]]:
    if not pts:
        return pts
    out = [pts[0]]
    for p in pts[1:]:
        if abs(p[0] - out[-1][0]) > eps or abs(p[1] - out[-1][1]) > eps:
            out.append(p)
    if len(out) > 1 and abs(out[0][0] - out[-1][0]) <= eps and abs(out[0][1] - out[-1][1]) <= eps:
        out.pop()
    return out


def offset_polyline(pts: list[tuple[float, float]], half_w: float) -> list[tuple[float, float]] | None:
    if len(pts) < 2 or half_w <= 0:
        return None
    left: list[tuple[float, float]] = []
    right: list[tuple[float, float]] = []
    n = len(pts)
    for i in range(n):
        if i == 0:
            dx, dy = pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]
        elif i == n - 1:
            dx, dy = pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1]
        else:
            dx, dy = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1]
        length = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / length, dx / length
        x, y = pts[i]
        left.append((x + nx * half_w, y + ny * half_w))
        right.append((x - nx * half_w, y - ny * half_w))
    return dedupe_ring(left + list(reversed(right)))


class MeshBuilder:
    def __init__(self) -> None:
        self.vertices: list[tuple[float, float, float]] = []
        self.faces: list[tuple[list[int], str]] = []
        self.objects: list[tuple[str, int, int]] = []
        self.materials: dict[str, tuple[float, float, float]] = dict(BASE_MATERIALS)
        self._obj_face_start = 0
        self._obj_name = "default"

    def begin_object(self, name: str) -> None:
        if self.faces and self._obj_face_start < len(self.faces):
            self.objects.append((self._obj_name, self._obj_face_start, len(self.faces)))
        self._obj_name = re.sub(r"[^A-Za-z0-9_\-]", "_", name)[:80] or "obj"
        self._obj_face_start = len(self.faces)

    def finish(self) -> None:
        if self._obj_face_start < len(self.faces):
            self.objects.append((self._obj_name, self._obj_face_start, len(self.faces)))

    def ensure_material(self, name: str, rgb: tuple[float, float, float]) -> str:
        if name not in self.materials:
            self.materials[name] = rgb
        return name

    def add_vertex(self, x: float, y: float, z: float) -> int:
        self.vertices.append((x, y, z))
        return len(self.vertices)

    def add_face(self, idxs: list[int], material: str) -> None:
        if len(idxs) >= 3:
            self.faces.append((idxs, material))

    def extrude_building(
        self,
        ring: list[tuple[float, float]],
        height: float,
        wall_mat: str,
        roof_mat: str,
    ) -> None:
        ring = ensure_ccw(dedupe_ring(ring))
        if len(ring) < 3:
            return
        bot = [self.add_vertex(x, y, 0.0) for x, y in ring]
        top = [self.add_vertex(x, y, height) for x, y in ring]
        n = len(ring)
        self.add_face(list(reversed(top)), roof_mat)
        self.add_face(bot, wall_mat)
        for i in range(n):
            j = (i + 1) % n
            self.add_face([bot[i], bot[j], top[j], top[i]], wall_mat)

    def flat_polygon(self, ring: list[tuple[float, float]], z: float, material: str) -> None:
        ring = ensure_ccw(dedupe_ring(ring))
        if len(ring) < 3:
            return
        idxs = [self.add_vertex(x, y, z) for x, y in ring]
        self.add_face(idxs, material)

    def write_obj(self, obj_path: Path, mtl_name: str) -> None:
        self.finish()
        with obj_path.open("w", encoding="utf-8") as f:
            f.write("# OSM -> Blender OBJ (colored buildings)\n")
            f.write(f"mtllib {mtl_name}\n")
            for x, y, z in self.vertices:
                f.write(f"v {x:.4f} {z:.4f} {-y:.4f}\n")

            face_to_obj = {}
            for oname, start, end in self.objects:
                for fi in range(start, end):
                    face_to_obj[fi] = oname

            current_mat = None
            current_obj = None
            for fi, (idxs, mat) in enumerate(self.faces):
                oname = face_to_obj.get(fi, "Mesh")
                if oname != current_obj:
                    f.write(f"o {oname}\n")
                    current_obj = oname
                if mat != current_mat:
                    f.write(f"usemtl {mat}\n")
                    current_mat = mat
                f.write("f " + " ".join(str(i) for i in idxs) + "\n")

    def write_mtl(self, mtl_path: Path) -> None:
        with mtl_path.open("w", encoding="utf-8") as f:
            f.write("# OSM colored materials\n")
            for name, (r, g, b) in sorted(self.materials.items()):
                f.write(f"newmtl {name}\n")
                f.write(f"Kd {r:.4f} {g:.4f} {b:.4f}\n")
                f.write(f"Ka {r * 0.15:.4f} {g * 0.15:.4f} {b * 0.15:.4f}\n")
                f.write("Ks 0.05 0.05 0.05\n")
                f.write("Ns 10\n")
                f.write("d 1.0\n")
                f.write("illum 2\n\n")


def way_coords(way, nodes, origin_lon, origin_lat) -> list[tuple[float, float]]:
    pts = []
    for nd in way.findall("nd"):
        nid = nd.get("ref")
        if nid in nodes:
            lon, lat = nodes[nid]
            pts.append(lonlat_to_local(lon, lat, origin_lon, origin_lat))
    return pts


def tags_of(el) -> dict[str, str]:
    return {t.get("k"): t.get("v") for t in el.findall("tag") if t.get("k")}


def add_building(mesh: MeshBuilder, pts, tags, oid: str, stats) -> None:
    if len(pts) < 3:
        return
    h = parse_height(tags)
    wall_name, roof_name, wall_rgb, roof_rgb = building_materials(tags, oid)
    mesh.ensure_material(wall_name, wall_rgb)
    mesh.ensure_material(roof_name, roof_rgb)
    mesh.begin_object(f"building_{oid}")
    mesh.extrude_building(pts, h, wall_name, roof_name)
    stats["buildings"] += 1
    stats[f"type_{(tags.get('building') or 'yes')}"] += 1


def main() -> None:
    src = Path(__file__).resolve().parent / "map.osm"
    out_dir = Path(__file__).resolve().parent
    obj_path = out_dir / "map_blender.obj"
    mtl_path = out_dir / "map_blender.mtl"

    print(f"Parsing {src} ...")
    tree = ET.parse(src)
    root = tree.getroot()

    bounds = root.find("bounds")
    if bounds is not None:
        minlat = float(bounds.get("minlat"))
        maxlat = float(bounds.get("maxlat"))
        minlon = float(bounds.get("minlon"))
        maxlon = float(bounds.get("maxlon"))
    else:
        minlat = maxlat = minlon = maxlon = None

    nodes: dict[str, tuple[float, float]] = {}
    for node in root.findall("node"):
        nodes[node.get("id")] = (float(node.get("lon")), float(node.get("lat")))

    if minlat is None:
        lons = [p[0] for p in nodes.values()]
        lats = [p[1] for p in nodes.values()]
        minlon, maxlon = min(lons), max(lons)
        minlat, maxlat = min(lats), max(lats)

    origin_lon = (minlon + maxlon) / 2.0
    origin_lat = (minlat + maxlat) / 2.0
    sw = lonlat_to_local(minlon, minlat, origin_lon, origin_lat)
    ne = lonlat_to_local(maxlon, maxlat, origin_lon, origin_lat)

    mesh = MeshBuilder()
    mesh.begin_object("Ground")
    mesh.flat_polygon(
        [(sw[0], sw[1]), (ne[0], sw[1]), (ne[0], ne[1]), (sw[0], ne[1])],
        z=-0.05,
        material="ground",
    )

    stats: dict[str, int] = defaultdict(int)
    ways_by_id = {w.get("id"): w for w in root.findall("way")}

    for way in root.findall("way"):
        tags = tags_of(way)
        pts = way_coords(way, nodes, origin_lon, origin_lat)
        if len(pts) < 2:
            continue
        wid = way.get("id")

        if "building" in tags:
            add_building(mesh, pts, tags, wid, stats)
            continue

        if tags.get("natural") == "water" or tags.get("waterway") == "riverbank" or tags.get("landuse") == "basin":
            if len(pts) >= 3 and abs(pts[0][0] - pts[-1][0]) < 1 and abs(pts[0][1] - pts[-1][1]) < 1:
                mesh.begin_object(f"water_{wid}")
                mesh.flat_polygon(pts, z=0.02, material="water")
                stats["water"] += 1
            continue

        if tags.get("leisure") in ("park", "garden") or tags.get("landuse") in (
            "grass",
            "forest",
            "meadow",
            "recreation_ground",
        ):
            if len(pts) >= 3:
                mesh.begin_object(f"park_{wid}")
                mesh.flat_polygon(pts, z=0.03, material="park")
                stats["parks"] += 1
            continue

        if tags.get("landuse") and len(pts) >= 3:
            mesh.begin_object(f"landuse_{wid}")
            mesh.flat_polygon(pts, z=0.01, material="landuse")
            stats["landuse"] += 1
            continue

        hwy = tags.get("highway")
        if hwy:
            width = ROAD_WIDTH.get(hwy, DEFAULT_ROAD_WIDTH)
            if "width" in tags:
                try:
                    width = float(re.sub(r"[^\d.]", "", tags["width"].replace(",", ".")) or width)
                except ValueError:
                    pass
            mat = "footway" if hwy in ("footway", "path", "steps", "pedestrian", "cycleway") else "road"
            poly = offset_polyline(pts, width / 2.0)
            if poly and len(poly) >= 3:
                mesh.begin_object(f"road_{wid}")
                mesh.flat_polygon(poly, z=0.05, material=mat)
                stats["roads"] += 1

    for rel in root.findall("relation"):
        tags = tags_of(rel)
        if tags.get("type") != "multipolygon" or "building" not in tags:
            continue
        outers = []
        for member in rel.findall("member"):
            if member.get("type") == "way" and member.get("role") in ("outer", ""):
                w = ways_by_id.get(member.get("ref"))
                if w is None or "building" in tags_of(w):
                    continue
                pts = way_coords(w, nodes, origin_lon, origin_lat)
                if len(pts) >= 3:
                    outers.append(pts)
        for i, pts in enumerate(outers):
            add_building(mesh, pts, tags, f"{rel.get('id')}_{i}", stats)

    print("Writing OBJ/MTL ...")
    mesh.write_mtl(mtl_path)
    mesh.write_obj(obj_path, mtl_path.name)

    meta = out_dir / "map_meta.txt"
    type_lines = [f"{k}={v}" for k, v in sorted(stats.items()) if k.startswith("type_")]
    meta.write_text(
        "\n".join(
            [
                f"origin_lon={origin_lon}",
                f"origin_lat={origin_lat}",
                f"minlon={minlon}",
                f"minlat={minlat}",
                f"maxlon={maxlon}",
                f"maxlat={maxlat}",
                f"vertices={len(mesh.vertices)}",
                f"faces={len(mesh.faces)}",
                f"materials={len(mesh.materials)}",
                f"buildings={stats['buildings']}",
                f"roads={stats['roads']}",
                f"parks={stats['parks']}",
                f"water={stats['water']}",
                f"landuse={stats['landuse']}",
                f"size_m_x={ne[0] - sw[0]:.1f}",
                f"size_m_y={ne[1] - sw[1]:.1f}",
                *type_lines,
            ]
        ),
        encoding="utf-8",
    )

    print(f"Done: {obj_path}")
    print(f"  vertices={len(mesh.vertices)} faces={len(mesh.faces)} materials={len(mesh.materials)}")
    print({k: v for k, v in stats.items() if not k.startswith("type_")})
    print(f"  area ~ {(ne[0]-sw[0]):.0f}m x {(ne[1]-sw[1]):.0f}m")


if __name__ == "__main__":
    main()
