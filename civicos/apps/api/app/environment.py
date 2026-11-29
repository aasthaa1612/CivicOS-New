"""Live weather and air quality for the city.

Sources, in order of preference:
  weather   OpenWeather (OPENWEATHER_API_KEY), else Open-Meteo (no key)
  AQI       WAQI station readings (WAQI_TOKEN) for the headline AQI and the station list,
            OpenWeather Air Pollution for pollutant concentrations, else Open-Meteo air quality (no key)

Results are cached in memory for CACHE_SECONDS so the free API quotas are not spent on every page view, and
locations are limited to the city's bounding box and snapped to a coarse grid, so the endpoints cannot be used to
drain the quotas with arbitrary coordinates.

AQI scales differ: WAQI reports the US EPA scale per station; `india_aqi` is the Indian National AQI (CPCB) computed
here from current concentrations. CPCB defines it on 24-hour (8-hour for O3/CO) averages, so it is indicative.
"""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Callable

import httpx

# Mumbai: city centre and a box around the 24 wards
CITY = {"name": "Mumbai", "lat": 19.0760, "lon": 72.8777}
BOUNDS = (18.85, 72.75, 19.30, 73.05)  # lat_min, lon_min, lat_max, lon_max
GRID = 0.05                              # ~5 km; nearby requests share a cache entry
CACHE_SECONDS = 600
TIMEOUT = 10.0

OPENWEATHER = "https://api.openweathermap.org/data/2.5"
WAQI = "https://api.waqi.info"
OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_AQ = "https://air-quality-api.open-meteo.com/v1/air-quality"


class EnvironmentError_(Exception):
    """No source could answer."""


# ---------------------------------------------------------------------------------------------------------------
# location and cache

def snap(lat: float | None, lon: float | None) -> tuple[float, float]:
    """Default to the city centre; reject points outside the city; snap to the grid."""
    if lat is None or lon is None:
        return CITY["lat"], CITY["lon"]
    lat_min, lon_min, lat_max, lon_max = BOUNDS
    if not (lat_min <= lat <= lat_max and lon_min <= lon <= lon_max):
        raise ValueError(f"Location must be within {CITY['name']}.")
    return round(round(lat / GRID) * GRID, 4), round(round(lon / GRID) * GRID, 4)


@dataclass
class _Entry:
    at: float
    value: Any


_cache: dict[str, _Entry] = {}
_lock = threading.Lock()


def cached(key: str, fetch: Callable[[], Any], ttl: int = CACHE_SECONDS) -> Any:
    now = time.monotonic()
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit.at < ttl:
            return hit.value
    value = fetch()
    with _lock:
        _cache[key] = _Entry(now, value)
    return value


def clear_cache() -> None:
    with _lock:
        _cache.clear()


# ---------------------------------------------------------------------------------------------------------------
# Indian National AQI (CPCB). (concentration low, high, index low, high) per band; CO in mg/m3, others in ug/m3.

_BANDS: dict[str, list[tuple[float, float, int, int]]] = {
    "pm2_5": [(0, 30, 0, 50), (31, 60, 51, 100), (61, 90, 101, 200), (91, 120, 201, 300), (121, 250, 301, 400), (251, 380, 401, 500)],
    "pm10":  [(0, 50, 0, 50), (51, 100, 51, 100), (101, 250, 101, 200), (251, 350, 201, 300), (351, 430, 301, 400), (431, 600, 401, 500)],
    "no2":   [(0, 40, 0, 50), (41, 80, 51, 100), (81, 180, 101, 200), (181, 280, 201, 300), (281, 400, 301, 400), (401, 800, 401, 500)],
    "o3":    [(0, 50, 0, 50), (51, 100, 51, 100), (101, 168, 101, 200), (169, 208, 201, 300), (209, 748, 301, 400), (749, 1000, 401, 500)],
    "co":    [(0, 1.0, 0, 50), (1.1, 2.0, 51, 100), (2.1, 10, 101, 200), (10.1, 17, 201, 300), (17.1, 34, 301, 400), (34.1, 50, 401, 500)],
    "so2":   [(0, 40, 0, 50), (41, 80, 51, 100), (81, 380, 101, 200), (381, 800, 201, 300), (801, 1600, 301, 400), (1601, 2400, 401, 500)],
    "nh3":   [(0, 200, 0, 50), (201, 400, 51, 100), (401, 800, 101, 200), (801, 1200, 201, 300), (1201, 1800, 301, 400), (1801, 2400, 401, 500)],
}
_CATEGORIES = [(50, "Good"), (100, "Satisfactory"), (200, "Moderate"), (300, "Poor"), (400, "Very Poor"), (500, "Severe")]


def sub_index(pollutant: str, conc: float) -> int:
    bands = _BANDS[pollutant]
    for i, (c_lo, c_hi, i_lo, i_hi) in enumerate(bands):
        # bands are published with integer gaps (30 / 31); a value in a gap takes the top of the band below
        nxt = bands[i + 1][0] if i + 1 < len(bands) else float("inf")
        if conc <= c_hi or conc < nxt:
            c = max(conc, c_lo)
            return round(i_lo + (i_hi - i_lo) * min(c - c_lo, c_hi - c_lo) / (c_hi - c_lo))
    return 500


def category(aqi: int | float | None) -> str | None:
    if aqi is None:
        return None
    for top, name in _CATEGORIES:
        if aqi <= top:
            return name
    return "Severe"


def india_aqi(components: dict[str, float | None]) -> dict[str, Any] | None:
    """CPCB rule: at least three pollutants, one of them PM2.5 or PM10. Components in ug/m3 (CO too; converted)."""
    subs: dict[str, int] = {}
    for p in _BANDS:
        v = components.get(p)
        if v is None:
            continue
        subs[p] = sub_index(p, v / 1000 if p == "co" else v)
    if len(subs) < 3 or not ({"pm2_5", "pm10"} & subs.keys()):
        return None
    dominant = max(subs, key=subs.__getitem__)
    return {"value": subs[dominant], "category": category(subs[dominant]), "dominant": dominant,
            "sub_indices": subs, "note": "Indicative: computed from current concentrations, not 24-hour averages."}


# ---------------------------------------------------------------------------------------------------------------
# sources

def _get(client: httpx.Client, url: str, params: dict[str, Any]) -> Any:
    r = client.get(url, params=params, timeout=TIMEOUT)
    r.raise_for_status()
    return r.json()


def weather_openweather(client: httpx.Client, key: str, lat: float, lon: float) -> dict[str, Any]:
    p = {"lat": lat, "lon": lon, "appid": key, "units": "metric"}
    now = _get(client, f"{OPENWEATHER}/weather", p)
    fc = _get(client, f"{OPENWEATHER}/forecast", p)
    main, wind = now.get("main", {}), now.get("wind", {})
    desc = (now.get("weather") or [{}])[0]
    return {
        "source": "openweather",
        "current": {
            "time": now.get("dt"), "temperature_c": main.get("temp"), "feels_like_c": main.get("feels_like"),
            "humidity_pct": main.get("humidity"), "pressure_hpa": main.get("pressure"),
            "wind_speed_ms": wind.get("speed"), "wind_deg": wind.get("deg"),
            "clouds_pct": (now.get("clouds") or {}).get("all"), "visibility_m": now.get("visibility"),
            "rain_1h_mm": (now.get("rain") or {}).get("1h", 0.0),
            "description": desc.get("description"), "icon": desc.get("icon"),
            "sunrise": (now.get("sys") or {}).get("sunrise"), "sunset": (now.get("sys") or {}).get("sunset"),
        },
        "forecast": [{
            "time": f.get("dt"), "temperature_c": f.get("main", {}).get("temp"),
            "humidity_pct": f.get("main", {}).get("humidity"), "rain_mm": (f.get("rain") or {}).get("3h", 0.0),
            "rain_probability": f.get("pop"), "wind_speed_ms": f.get("wind", {}).get("speed"),
            "description": (f.get("weather") or [{}])[0].get("description"),
            "icon": (f.get("weather") or [{}])[0].get("icon"),
        } for f in fc.get("list", [])],
        "forecast_step_hours": 3,
    }


def weather_open_meteo(client: httpx.Client, lat: float, lon: float) -> dict[str, Any]:
    d = _get(client, OPEN_METEO, {
        "latitude": lat, "longitude": lon, "timezone": "UTC", "timeformat": "unixtime", "wind_speed_unit": "ms",
        "current": "temperature_2m,apparent_temperature,relative_humidity_2m,pressure_msl,wind_speed_10m,"
                   "wind_direction_10m,cloud_cover,precipitation",
        "hourly": "temperature_2m,relative_humidity_2m,precipitation,precipitation_probability,wind_speed_10m",
        "forecast_days": 5,
    })
    c, h = d.get("current", {}), d.get("hourly", {})
    times = h.get("time", [])
    return {
        "source": "open-meteo",
        "current": {
            "time": c.get("time"), "temperature_c": c.get("temperature_2m"),
            "feels_like_c": c.get("apparent_temperature"), "humidity_pct": c.get("relative_humidity_2m"),
            "pressure_hpa": c.get("pressure_msl"), "wind_speed_ms": c.get("wind_speed_10m"),
            "wind_deg": c.get("wind_direction_10m"), "clouds_pct": c.get("cloud_cover"),
            "rain_1h_mm": c.get("precipitation"), "description": None, "icon": None,
        },
        "forecast": [{
            "time": t, "temperature_c": h["temperature_2m"][i], "humidity_pct": h["relative_humidity_2m"][i],
            "rain_mm": h["precipitation"][i],
            "rain_probability": (h["precipitation_probability"][i] or 0) / 100
            if h.get("precipitation_probability") and h["precipitation_probability"][i] is not None else None,
            "wind_speed_ms": h["wind_speed_10m"][i], "description": None, "icon": None,
        } for i, t in enumerate(times) if i % 3 == 0],
        "forecast_step_hours": 3,
    }


_OW_KEYS = {"pm2_5": "pm2_5", "pm10": "pm10", "no2": "no2", "o3": "o3", "co": "co", "so2": "so2", "nh3": "nh3"}


def pollutants_openweather(client: httpx.Client, key: str, lat: float, lon: float) -> dict[str, Any]:
    d = _get(client, f"{OPENWEATHER}/air_pollution", {"lat": lat, "lon": lon, "appid": key})
    item = (d.get("list") or [{}])[0]
    comp = item.get("components", {})
    return {"source": "openweather", "time": item.get("dt"),
            "components": {k: comp.get(v) for k, v in _OW_KEYS.items()}}


def pollutants_open_meteo(client: httpx.Client, lat: float, lon: float) -> dict[str, Any]:
    d = _get(client, OPEN_METEO_AQ, {
        "latitude": lat, "longitude": lon, "timeformat": "unixtime",
        "current": "pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide,sulphur_dioxide,ammonia,us_aqi",
    })
    c = d.get("current", {})
    return {"source": "open-meteo", "time": c.get("time"), "us_aqi": c.get("us_aqi"), "components": {
        "pm2_5": c.get("pm2_5"), "pm10": c.get("pm10"), "no2": c.get("nitrogen_dioxide"), "o3": c.get("ozone"),
        "co": c.get("carbon_monoxide"), "so2": c.get("sulphur_dioxide"), "nh3": c.get("ammonia")}}


def _num(v: Any) -> int | None:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None   # WAQI uses "-" when a station has no current reading


def waqi_nearest(client: httpx.Client, token: str, lat: float, lon: float) -> dict[str, Any] | None:
    d = _get(client, f"{WAQI}/feed/geo:{lat};{lon}/", {"token": token})
    if d.get("status") != "ok":
        raise httpx.HTTPError(f"WAQI: {d.get('data')}")
    x = d["data"]
    aqi = _num(x.get("aqi"))
    if aqi is None:
        return None
    city = x.get("city") or {}
    geo = city.get("geo") or [None, None]
    daily = (x.get("forecast") or {}).get("daily") or {}
    return {
        "aqi": aqi, "dominant": x.get("dominentpol"), "station": city.get("name"), "lat": geo[0], "lon": geo[1],
        "time": (x.get("time") or {}).get("v"),
        "readings": {k: v.get("v") for k, v in (x.get("iaqi") or {}).items() if isinstance(v, dict)},
        "forecast": {p: daily[p] for p in ("pm25", "pm10", "o3") if p in daily},
        "attribution": [a.get("name") for a in x.get("attributions") or [] if a.get("name")],
    }


def waqi_stations(client: httpx.Client, token: str) -> list[dict[str, Any]]:
    lat_min, lon_min, lat_max, lon_max = BOUNDS
    d = _get(client, f"{WAQI}/v2/map/bounds", {
        "latlng": f"{lat_min},{lon_min},{lat_max},{lon_max}", "networks": "all", "token": token})
    if d.get("status") != "ok":
        raise httpx.HTTPError(f"WAQI: {d.get('data')}")
    out = []
    for s in d.get("data", []):
        aqi = _num(s.get("aqi"))
        if aqi is None:
            continue
        st = s.get("station") or {}
        out.append({"uid": s.get("uid"), "name": st.get("name"), "lat": s.get("lat"), "lon": s.get("lon"),
                    "aqi": aqi, "time": st.get("time")})
    return sorted(out, key=lambda s: -s["aqi"])


# ---------------------------------------------------------------------------------------------------------------
# public functions used by the endpoints

def get_weather(client: httpx.Client, openweather_key: str | None, lat: float, lon: float) -> dict[str, Any]:
    errors = []
    if openweather_key:
        try:
            return {"location": {"lat": lat, "lon": lon}, **weather_openweather(client, openweather_key, lat, lon)}
        except (httpx.HTTPError, KeyError, ValueError, TypeError) as e:
            errors.append(f"openweather: {type(e).__name__}")
    try:
        out = weather_open_meteo(client, lat, lon)
    except (httpx.HTTPError, KeyError, ValueError, TypeError, IndexError) as e:
        errors.append(f"open-meteo: {type(e).__name__}")
        raise EnvironmentError_("; ".join(errors)) from e
    return {"location": {"lat": lat, "lon": lon}, **out, **({"fallback_reason": errors} if errors else {})}


# ---------------------------------------------------------------------------------------------------------------
# Official Indian AQI per station: CPCB's real-time feed on data.gov.in, served as JSON by India API (api.dharun.dev).
# Its per-pollutant min/avg/max are CPCB sub-indices (the AQI is the largest), not concentrations.

CPCB_AQI_URL = "https://api.dharun.dev/v1/air-quality"
CPCB_STALE_HOURS = 6
_CPCB_POLLUTANT = {"PM2.5": "pm2_5", "PM10": "pm10", "NO2": "no2", "SO2": "so2", "CO": "co", "OZONE": "o3", "NH3": "nh3"}


def _parse_ist(text):
    try:
        return datetime.strptime(str(text), "%Y-%m-%d %H:%M")
    except (TypeError, ValueError):
        return None


def cpcb_stations(client: httpx.Client, url: str = CPCB_AQI_URL, key: str | None = None) -> dict[str, Any]:
    """Every CPCB station in the city with its official AQI; stations far behind the newest reading are flagged stale."""
    headers = {"authorization": f"Bearer {key}"} if key else {}
    r = client.get(url, params={"city": CITY["name"]}, headers=headers, timeout=TIMEOUT)
    r.raise_for_status()
    body = r.json()
    rows = body.get("data") or []
    stamps = [t for t in (_parse_ist(x.get("updated")) for x in rows) if t]
    newest = max(stamps) if stamps else None
    out = []
    for x in rows:
        aqi = _num(x.get("aqi"))
        if aqi is None or x.get("latitude") is None:
            continue
        t = _parse_ist(x.get("updated"))
        out.append({
            "name": x.get("station"), "lat": x["latitude"], "lon": x["longitude"], "aqi": aqi,
            "category": x.get("category") or category(aqi),
            "dominant": _CPCB_POLLUTANT.get(x.get("main_pollutant"), x.get("main_pollutant")),
            "updated": x.get("updated"),
            "stale": bool(newest and t and (newest - t).total_seconds() > CPCB_STALE_HOURS * 3600),
            "sub_indices": {_CPCB_POLLUTANT.get(k, k.lower()): v.get("avg")
                            for k, v in (x.get("pollutants") or {}).items() if isinstance(v, dict)},
        })
    if not out:
        raise EnvironmentError_("no CPCB stations reported")
    source = (body.get("meta") or {}).get("source") or {}
    return {"stations": out, "attribution": source.get("attribution") or "CPCB via data.gov.in (GODL-India)"}


def _nearest(stations: list[dict[str, Any]], lat: float, lon: float) -> dict[str, Any] | None:
    fresh = [s for s in stations if not s["stale"]] or stations
    return min(fresh, key=lambda s: (s["lat"] - lat) ** 2 + ((s["lon"] - lon) * 0.946) ** 2, default=None)


def get_air_quality(client: httpx.Client, openweather_key: str | None, waqi_token: str | None,
                    lat: float, lon: float, cpcb_url: str | None = CPCB_AQI_URL,
                    cpcb_key: str | None = None) -> dict[str, Any]:
    errors: list[str] = []

    # 1. official Indian AQI from the nearest CPCB station
    official = None
    if cpcb_url:
        try:
            feed = cached("cpcb:stations", lambda: cpcb_stations(client, cpcb_url, cpcb_key))
            st = _nearest(feed["stations"], lat, lon)
            if st:
                official = {"value": st["aqi"], "category": st["category"], "dominant": st["dominant"],
                            "sub_indices": st["sub_indices"], "station": st["name"], "updated": st["updated"],
                            "source": "cpcb", "attribution": feed["attribution"],
                            "note": "Official CPCB AQI at the nearest station."}
        except (httpx.HTTPError, KeyError, ValueError, TypeError, EnvironmentError_) as e:
            errors.append(f"cpcb: {type(e).__name__}")

    # 2. US-scale AQI from the nearest WAQI station
    station = None
    if waqi_token:
        try:
            station = waqi_nearest(client, waqi_token, lat, lon)
        except (httpx.HTTPError, KeyError, ValueError, TypeError) as e:
            errors.append(f"waqi: {type(e).__name__}")

    # 3. pollutant concentrations (ug/m3) at the point
    pollutants = None
    if openweather_key:
        try:
            pollutants = pollutants_openweather(client, openweather_key, lat, lon)
        except (httpx.HTTPError, KeyError, ValueError, TypeError) as e:
            errors.append(f"openweather: {type(e).__name__}")
    if pollutants is None:
        try:
            pollutants = pollutants_open_meteo(client, lat, lon)
        except (httpx.HTTPError, KeyError, ValueError, TypeError) as e:
            errors.append(f"open-meteo: {type(e).__name__}")

    if official is None and station is None and pollutants is None:
        raise EnvironmentError_("; ".join(errors) or "no air-quality source available")

    computed = india_aqi(pollutants["components"]) if pollutants else None
    if computed:
        computed["source"] = "computed"
    us = station["aqi"] if station else (pollutants or {}).get("us_aqi")
    return {
        "location": {"lat": lat, "lon": lon},
        # the official station figure when CPCB answers; otherwise computed from concentrations (indicative)
        "india_aqi": official or computed,
        "us_aqi": {"value": us, "source": "waqi" if station else (pollutants or {}).get("source")} if us is not None else None,
        "pollutants": pollutants,
        "nearest_station": station,
        **({"errors": errors} if errors else {}),
    }


def get_stations(client: httpx.Client, waqi_token: str | None, cpcb_url: str | None = CPCB_AQI_URL,
                 cpcb_key: str | None = None) -> dict[str, Any]:
    """Stations worst first: CPCB with the Indian AQI when available, else WAQI on the US scale."""
    errors = []
    if cpcb_url:
        try:
            feed = cached("cpcb:stations", lambda: cpcb_stations(client, cpcb_url, cpcb_key))
            live = sorted((s for s in feed["stations"] if not s["stale"]), key=lambda s: -s["aqi"])
            return {"city": CITY["name"], "source": "cpcb", "scale": "India AQI", "count": len(live),
                    "stations": [{"uid": s["name"], **s} for s in live], "attribution": feed["attribution"]}
        except (httpx.HTTPError, KeyError, ValueError, TypeError, EnvironmentError_) as e:
            errors.append(f"cpcb: {type(e).__name__}")
    if not waqi_token:
        raise EnvironmentError_("; ".join(errors + ["station readings need WAQI_TOKEN"]))
    try:
        stations = waqi_stations(client, waqi_token)
    except (httpx.HTTPError, KeyError, ValueError, TypeError) as e:
        raise EnvironmentError_("; ".join(errors + [f"waqi: {type(e).__name__}"])) from e
    return {"city": CITY["name"], "source": "waqi", "scale": "US EPA AQI", "count": len(stations),
            "stations": stations, **({"errors": errors} if errors else {})}
