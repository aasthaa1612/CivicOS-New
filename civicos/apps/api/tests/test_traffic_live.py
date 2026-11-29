"""Live traffic: stretch merging, congestion levels, incidents, tile limits and quota guards. No network."""
import math

import httpx
import pytest

from app import environment as env
from app import traffic_live as t


def stretch(start, end, cur, free, tt, ftt, closed=False, frc="FRC1"):
    return {"flowSegmentData": {"frc": frc, "currentSpeed": cur, "freeFlowSpeed": free, "currentTravelTime": tt,
                                "freeFlowTravelTime": ftt, "confidence": 1, "roadClosure": closed,
                                "coordinates": {"coordinate": [{"latitude": start[0], "longitude": start[1]},
                                                               {"latitude": end[0], "longitude": end[1]}]}}}


A = stretch((19.07, 72.84), (19.12, 72.85), 30, 60, 1200, 600)        # heavy: half of free flow, 10 min delay
B = stretch((19.00, 72.86), (19.02, 72.87), 50, 52, 300, 290)          # free flow
INCIDENTS = {"incidents": [
    {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[72.85, 19.1], [72.86, 19.11], [72.87, 19.12]]},
     "properties": {"id": "i1", "iconCategory": 6, "magnitudeOfDelay": 3, "events": [{"description": "Stationary traffic"}],
                    "from": "Kalanagar", "to": "Andheri", "delay": 1752, "length": 2400}},
    {"type": "Feature", "geometry": {"type": "Point", "coordinates": [72.9, 19.05]},
     "properties": {"id": "i2", "iconCategory": 9, "magnitudeOfDelay": 1, "events": [{"description": "Road works"}]}},
]}


def client(flow_for, calls=None, incidents=INCIDENTS):
    """flow_for(lat, lon) -> JSON body or an int status."""
    def handle(req: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(req.url.path)
        if "flowSegmentData" in req.url.path:
            lat, lon = map(float, req.url.params["point"].split(","))
            body = flow_for(lat, lon)
            return httpx.Response(body, json={}) if isinstance(body, int) else httpx.Response(200, json=body)
        if "incidentDetails" in req.url.path:
            return httpx.Response(200, json=incidents) if isinstance(incidents, dict) else httpx.Response(incidents)
        if "/tile/flow/" in req.url.path:
            return httpx.Response(200, content=b"\x89PNG-tile")
        return httpx.Response(404)
    return httpx.Client(transport=httpx.MockTransport(handle))


@pytest.fixture(autouse=True)
def fresh():
    env.clear_cache()
    t._tiles.clear()
    yield
    env.clear_cache()


@pytest.mark.parametrize("ratio,closed,expected", [
    (1.0, False, "free flow"), (0.85, False, "free flow"), (0.7, False, "moderate"), (0.5, False, "heavy"),
    (0.2, False, "severe"), (0.9, True, "closed"), (None, False, None)])
def test_levels(ratio, closed, expected):
    assert t.level(ratio, closed) == expected


def test_points_on_the_same_stretch_are_merged_and_sorted_by_delay():
    # points north of 19.05 sit on stretch A, the rest on B
    cors = t.corridors(client(lambda lat, lon: A if lat > 19.05 else B), "k")
    assert len(cors) == 2
    a = cors[0]
    assert a["level"] == "heavy" and a["speed_ratio"] == 0.5 and a["delay_min"] == 10.0 and a["travel_min"] == 20.0
    assert len(a["codes"]) > 1 and a["code"] == a["codes"][0]
    assert cors[1]["level"] == "free flow" and cors[1]["delay_min"] == pytest.approx(0.2)
    assert a["geometry"]["type"] == "LineString" and 5 < a["length_km"] < 7


def test_points_without_data_are_skipped_but_all_missing_is_an_error():
    cors = t.corridors(client(lambda lat, lon: B if lat < 19.0 else 404), "k")
    assert len(cors) == 1
    with pytest.raises(env.EnvironmentError_):
        t.corridors(client(lambda lat, lon: 403), "bad-key")


def test_incidents_are_parsed_ranked_and_get_a_point():
    incs = t.incidents(client(lambda *_: B), "k")
    assert [i["id"] for i in incs] == ["i1", "i2"]                    # major before minor
    major, works = incs
    assert major["kind"] == "Traffic jam" and major["severity"] == "major" and major["delay_min"] == 29.2
    assert major["point"] == [72.86, 19.11] and major["geometry"]["type"] == "LineString"
    assert works["kind"] == "Road works" and works["geometry"] is None and works["point"] == [72.9, 19.05]


def test_live_combines_summary_and_survives_an_incident_failure():
    d = t.get_live(client(lambda lat, lon: A if lat > 19.05 else B, incidents=500), "k")
    s = d["summary"]
    assert s["corridors"] == 2 and s["congested"] == 1 and s["incidents"] == 0
    assert s["worst"]["delay_min"] == 10.0 and d["errors"] == ["incidents: HTTPStatusError"]


def test_live_is_cached_so_the_quota_is_not_spent_per_view():
    calls: list[str] = []
    c = client(lambda *_: B, calls)
    t.get_live(c, "k")
    first = len(calls)
    t.get_live(c, "k")
    assert first == len(t.CORRIDORS) + 1 and len(calls) == first      # one call per point + incidents, then cached
    assert len(t.CORRIDORS) * 24 * 3600 / t.CACHE_SECONDS < 2500        # stays inside the free daily quota


def test_needs_key():
    with pytest.raises(env.EnvironmentError_):
        t.get_live(client(lambda *_: B), None)


def _tile(lat, lon, z):
    n, r = 2 ** z, math.radians(lat)
    return int((lon + 180) / 360 * n), int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)


def test_tiles_only_over_the_city_and_at_sensible_zooms():
    assert t.tile_allowed(13, *_tile(19.07, 72.87, 13))
    assert not t.tile_allowed(13, *_tile(28.6, 77.2, 13))      # Delhi
    assert not t.tile_allowed(5, *_tile(19.07, 72.87, 5))      # too far out
    assert not t.tile_allowed(19, *_tile(19.07, 72.87, 19))    # too far in


def test_tiles_are_cached():
    calls: list[str] = []
    c = client(lambda *_: B, calls)
    assert t.flow_tile(c, "k", 13, 5754, 3653) == t.flow_tile(c, "k", 13, 5754, 3653) == b"\x89PNG-tile"
    assert len(calls) == 1
