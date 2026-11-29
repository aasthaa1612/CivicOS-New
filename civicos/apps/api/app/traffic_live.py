"""Live traffic for the city from the TomTom Traffic API: congestion on the main corridors, incidents, and the traffic
map overlay.

Corridors. Each monitoring point below lies on the main carriageway of a major road (snapped to the OpenStreetMap
geometry and checked against TomTom's road class). TomTom answers for the whole continuous stretch of road around the
point, so points on the same stretch return the same reading; those are merged, and each stretch is reported once with
its geometry, current and free-flow speed and travel time, and the delay.

Quota. The free plan allows about 2,500 API calls a day. One refresh costs one call per point plus one for incidents
(24), and results are cached for CACHE_SECONDS, so even with the page open all day the API uses at most
24 * 24 * 3600 / CACHE_SECONDS calls (~1,730 at 20 minutes). Map tiles are proxied and cached so the key stays on the
server.
"""
from __future__ import annotations

import math
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any

import httpx

from .environment import BOUNDS, EnvironmentError_, cached

TOMTOM = "https://api.tomtom.com"
CACHE_SECONDS = 20 * 60
TIMEOUT = 15.0
MAX_INCIDENT_LINES = 150


@dataclass(frozen=True)
class Corridor:
    code: str
    name: str
    ward: str
    lat: float
    lon: float


CORRIDORS: tuple[Corridor, ...] = (
    Corridor("WEH-BKC", "Western Express Hwy · Bandra–Vile Parle", "H/E", 19.07134, 72.8468),
    Corridor("WEH-AND", "Western Express Hwy · Andheri", "K/E", 19.12021, 72.85586),
    Corridor("WEH-GOR", "Western Express Hwy · Goregaon", "P/S", 19.17024, 72.85905),
    Corridor("WEH-BOR", "Western Express Hwy · Borivali", "R/C", 19.23064, 72.86342),
    Corridor("EEH-SIO", "Eastern Express Hwy · Sion", "F/N", 19.03237, 72.85876),
    Corridor("EEH-GHA", "Eastern Express Hwy · Ghatkopar–Vikhroli", "N", 19.09787, 72.92773),
    Corridor("EEH-MUL", "Eastern Express Hwy · Mulund", "T", 19.16849, 72.9663),
    Corridor("LBS-KUR", "LBS Marg · Kurla", "L", 19.07931, 72.88007),
    Corridor("LBS-BHA", "LBS Marg · Bhandup", "S", 19.14489, 72.93496),
    Corridor("SVR-SAN", "SV Road · Santacruz", "H/W", 19.07991, 72.8378),
    Corridor("SVR-MAL", "SV Road · Malad", "P/N", 19.18497, 72.84671),
    Corridor("LNK-AND", "Link Road · Andheri–Oshiwara", "K/W", 19.14015, 72.83162),
    Corridor("JVL-POW", "JVLR · Powai", "S", 19.13035, 72.87655),
    Corridor("AKR-MAR", "Andheri–Kurla Road · Marol", "K/E", 19.11155, 72.86972),
    Corridor("SCL-KUR", "Santacruz–Chembur Link Road", "L", 19.07363, 72.88119),
    Corridor("SPH-CHE", "Sion–Panvel Highway · Chembur", "M/W", 19.04992, 72.90512),
    Corridor("EFW-WAD", "Eastern Freeway · Wadala", "F/N", 19.00858, 72.86069),
    Corridor("BWS-SEA", "Bandra–Worli Sea Link", "G/S", 19.03115, 72.81595),
    Corridor("CST-RD", "Coastal Road · Worli–Marine Drive", "D", 18.97677, 72.80464),
    Corridor("ABR-WOR", "Dr Annie Besant Road · Worli", "G/S", 19.00508, 72.81783),
    Corridor("AMB-DAD", "Dr Ambedkar Road · Dadar–Parel", "F/S", 19.01033, 72.84262),
    Corridor("MRD-CHU", "Marine Drive", "A", 18.94048, 72.82392),
    Corridor("ATL-SEW", "Atal Setu · Sewri", "F/S", 18.99563, 72.88152),
)

# TomTom incident icon categories
INCIDENT_KIND = {0: "Unknown", 1: "Accident", 2: "Fog", 3: "Dangerous conditions", 4: "Rain", 5: "Ice", 6: "Traffic jam",
                 7: "Lane closed", 8: "Road closed", 9: "Road works", 10: "Wind", 11: "Flooding", 14: "Broken-down vehicle"}
INCIDENT_SEVERITY = {0: "unknown", 1: "minor", 2: "moderate", 3: "major", 4: "undefined"}


def level(ratio: float | None, closed: bool = False) -> str | None:
    """Speed as a share of free-flow speed -> congestion level (same names as the traffic module)."""
    if closed:
        return "closed"
    if ratio is None:
        return None
    if ratio >= 0.85:
        return "free flow"
    if ratio >= 0.65:
        return "moderate"
    if ratio >= 0.4:
        return "heavy"
    return "severe"


def _length_m(coords: list[list[float]]) -> float:
    """Approximate length of a [lon, lat] line in metres (equirectangular; fine at city scale)."""
    total = 0.0
    for (x1, y1), (x2, y2) in zip(coords, coords[1:]):
        k = math.cos(math.radians((y1 + y2) / 2))
        total += math.hypot((x2 - x1) * k, y2 - y1) * 111_320
    return total


def _thin(coords: list[list[float]], max_points: int) -> list[list[float]]:
    if len(coords) <= max_points:
        return coords
    step = (len(coords) - 1) / (max_points - 1)
    return [coords[round(i * step)] for i in range(max_points)]


# ---------------------------------------------------------------------------------------------------------------
def flow_at(client: httpx.Client, key: str, c: Corridor) -> dict[str, Any] | None:
    r = client.get(f"{TOMTOM}/traffic/services/4/flowSegmentData/absolute/12/json",
                   params={"point": f"{c.lat},{c.lon}", "unit": "KMPH", "key": key}, timeout=TIMEOUT)
    if r.status_code in (400, 404):  # no data for that point
        return None
    r.raise_for_status()
    return r.json().get("flowSegmentData")


def corridors(client: httpx.Client, key: str) -> list[dict[str, Any]]:
    with ThreadPoolExecutor(max_workers=6) as pool:
        readings = list(pool.map(lambda c: (c, _safe_flow(client, key, c)), CORRIDORS))
    if all(f is None for _, f in readings):
        raise EnvironmentError_("TomTom returned no traffic flow (check TOMTOM_API_KEY).")

    stretches: dict[tuple, dict[str, Any]] = {}
    for c, f in readings:
        if not f:
            continue
        pts = [[p["longitude"], p["latitude"]] for p in (f.get("coordinates") or {}).get("coordinate", [])]
        if len(pts) < 2:
            continue
        # the same stretch comes back for every point on it: identify it by its ends and travel time
        sig = (round(pts[0][0], 4), round(pts[0][1], 4), round(pts[-1][0], 4), round(pts[-1][1], 4),
               f.get("freeFlowTravelTime"))
        if sig in stretches:
            stretches[sig]["codes"].append(c.code)
            stretches[sig]["wards"] = sorted({*stretches[sig]["wards"], c.ward})
            continue
        cur, free = f.get("currentSpeed"), f.get("freeFlowSpeed")
        ratio = round(cur / free, 3) if cur is not None and free else None
        closed = bool(f.get("roadClosure"))
        tt, ftt = f.get("currentTravelTime"), f.get("freeFlowTravelTime")
        stretches[sig] = {
            "code": c.code, "name": c.name, "codes": [c.code], "wards": [c.ward],
            "road_class": f.get("frc"), "speed_kmh": cur, "free_flow_kmh": free, "speed_ratio": ratio,
            "congestion": round(1 - ratio, 3) if ratio is not None else None, "level": level(ratio, closed),
            "closed": closed, "travel_min": round(tt / 60, 1) if tt else None,
            "free_flow_min": round(ftt / 60, 1) if ftt else None,
            "delay_min": round(max(0, (tt or 0) - (ftt or 0)) / 60, 1) if tt and ftt else None,
            "length_km": round(_length_m(pts) / 1000, 1), "confidence": f.get("confidence"),
            "geometry": {"type": "LineString", "coordinates": [[round(a, 5), round(b, 5)] for a, b in _thin(pts, 120)]},
        }
    return sorted(stretches.values(), key=lambda s: -(s["delay_min"] or 0))


def _safe_flow(client: httpx.Client, key: str, c: Corridor) -> dict[str, Any] | None:
    try:
        return flow_at(client, key, c)
    except (httpx.HTTPError, ValueError):
        return None


def incidents(client: httpx.Client, key: str) -> list[dict[str, Any]]:
    lat_min, lon_min, lat_max, lon_max = BOUNDS
    fields = ("{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description},"
              "startTime,endTime,from,to,length,delay,roadNumbers}}}")
    r = client.get(f"{TOMTOM}/traffic/services/5/incidentDetails", params={
        "bbox": f"{lon_min},{lat_min},{lon_max},{lat_max}", "fields": fields, "language": "en-GB",
        "timeValidityFilter": "present", "key": key}, timeout=TIMEOUT)
    r.raise_for_status()
    out = []
    for x in r.json().get("incidents", []):
        p, g = x.get("properties") or {}, x.get("geometry") or {}
        coords = g.get("coordinates") or []
        line = coords if g.get("type") == "LineString" else [coords] if coords else []
        if not line:
            continue
        cat = p.get("iconCategory", 0)
        out.append({
            "id": p.get("id"), "kind": INCIDENT_KIND.get(cat, "Other"), "category": cat,
            "severity": INCIDENT_SEVERITY.get(p.get("magnitudeOfDelay", 0), "unknown"),
            "description": ((p.get("events") or [{}])[0] or {}).get("description"),
            "from": p.get("from"), "to": p.get("to"), "roads": p.get("roadNumbers") or [],
            "delay_min": round(p["delay"] / 60, 1) if p.get("delay") else None,
            "length_m": round(p["length"]) if p.get("length") else None,
            "start": p.get("startTime"), "end": p.get("endTime"),
            "point": [round(v, 5) for v in line[len(line) // 2]],
            # the line itself only for the incidents that matter most, to keep the response small
            "geometry": {"type": "LineString", "coordinates": [[round(a, 5), round(b, 5)] for a, b in _thin(line, 12)]}
            if len(line) > 1 and p.get("magnitudeOfDelay") in (2, 3, 4) else None,
        })
    rank = {"major": 0, "moderate": 1, "undefined": 2, "minor": 3, "unknown": 4}
    out.sort(key=lambda i: (rank.get(i["severity"], 5), -(i["delay_min"] or 0)))
    for i in out[MAX_INCIDENT_LINES:]:
        i["geometry"] = None  # the rest are drawn as points
    return out


def summary(cors: list[dict[str, Any]], incs: list[dict[str, Any]]) -> dict[str, Any]:
    rated = [c for c in cors if c["speed_ratio"] is not None]
    by_kind: dict[str, int] = {}
    for i in incs:
        by_kind[i["kind"]] = by_kind.get(i["kind"], 0) + 1
    worst = max(rated, key=lambda c: c["delay_min"] or 0, default=None)
    return {
        "corridors": len(cors),
        "avg_speed_ratio": round(sum(c["speed_ratio"] for c in rated) / len(rated), 3) if rated else None,
        "congested": sum(1 for c in rated if c["level"] in ("heavy", "severe", "closed")),
        "total_delay_min": round(sum(c["delay_min"] or 0 for c in cors), 1),
        "worst": {"name": worst["name"], "delay_min": worst["delay_min"]} if worst and worst["delay_min"] else None,
        "incidents": len(incs),
        "incidents_by_kind": sorted(({"kind": k, "count": n} for k, n in by_kind.items()), key=lambda x: -x["count"]),
        "major_incidents": sum(1 for i in incs if i["severity"] == "major"),
    }


def get_live(client: httpx.Client, key: str | None) -> dict[str, Any]:
    if not key:
        raise EnvironmentError_("live traffic needs TOMTOM_API_KEY")

    def fetch() -> dict[str, Any]:
        cors = corridors(client, key)
        try:
            incs = incidents(client, key)
            inc_error = None
        except (httpx.HTTPError, ValueError) as e:
            incs, inc_error = [], f"incidents: {type(e).__name__}"
        return {"source": "tomtom", "updated_at": int(time.time()), "refresh_seconds": CACHE_SECONDS,
                "summary": summary(cors, incs), "corridors": cors, "incidents": incs,
                **({"errors": [inc_error]} if inc_error else {})}

    return cached("traffic:live", fetch, ttl=CACHE_SECONDS)


# ---------------------------------------------------------------------------------------------------------------
# map overlay tiles, proxied so the key stays on the server; only tiles over the city, and cached
TILE_TTL = 5 * 60
TILE_ZOOM = (9, 17)
_tiles: OrderedDict[tuple[int, int, int], tuple[float, bytes]] = OrderedDict()
_tiles_lock = threading.Lock()
_TILE_CACHE_MAX = 3000


def _tile_range(z: int) -> tuple[int, int, int, int]:
    lat_min, lon_min, lat_max, lon_max = BOUNDS
    n = 2 ** z

    def x(lon: float) -> int:
        return int((lon + 180) / 360 * n)

    def y(lat: float) -> int:
        r = math.radians(lat)
        return int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)

    return x(lon_min), x(lon_max), y(lat_max), y(lat_min)


def tile_allowed(z: int, x: int, y: int) -> bool:
    if not TILE_ZOOM[0] <= z <= TILE_ZOOM[1]:
        return False
    x0, x1, y0, y1 = _tile_range(z)
    return x0 - 1 <= x <= x1 + 1 and y0 - 1 <= y <= y1 + 1


def flow_tile(client: httpx.Client, key: str | None, z: int, x: int, y: int) -> bytes:
    if not key:
        raise EnvironmentError_("live traffic needs TOMTOM_API_KEY")
    k, now = (z, x, y), time.monotonic()
    with _tiles_lock:
        hit = _tiles.get(k)
        if hit and now - hit[0] < TILE_TTL:
            _tiles.move_to_end(k)
            return hit[1]
    try:
        r = client.get(f"{TOMTOM}/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png",
                       params={"key": key, "tileSize": 256}, timeout=TIMEOUT)
        r.raise_for_status()
    except httpx.HTTPError as e:
        raise EnvironmentError_(f"tile: {type(e).__name__}") from e
    with _tiles_lock:
        _tiles[k] = (now, r.content)
        while len(_tiles) > _TILE_CACHE_MAX:
            _tiles.popitem(last=False)
    return r.content
