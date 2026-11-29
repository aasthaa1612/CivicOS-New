"""Live weather and air quality: source selection, fallbacks, the Indian AQI and the location guard. No network."""
import httpx
import pytest

from app import environment as env

OW_WEATHER = {"dt": 1, "main": {"temp": 31.2, "feels_like": 36.0, "humidity": 70, "pressure": 1008},
              "wind": {"speed": 4.1, "deg": 250}, "clouds": {"all": 40}, "visibility": 6000,
              "weather": [{"description": "haze", "icon": "50d"}], "sys": {"sunrise": 0, "sunset": 1}}
OW_FORECAST = {"list": [{"dt": 2, "main": {"temp": 30.0, "humidity": 75}, "wind": {"speed": 3.0}, "pop": 0.4,
                         "rain": {"3h": 1.2}, "weather": [{"description": "light rain", "icon": "10d"}]}]}
OW_AIR = {"list": [{"dt": 3, "components": {"pm2_5": 45.0, "pm10": 120.0, "no2": 30.0, "o3": 60.0,
                                            "co": 900.0, "so2": 10.0, "nh3": 5.0}}]}
WAQI_FEED = {"status": "ok", "data": {"aqi": 152, "dominentpol": "pm25", "time": {"v": 4},
                                      "city": {"name": "Bandra, Mumbai", "geo": [19.06, 72.84]},
                                      "iaqi": {"pm25": {"v": 152}, "t": {"v": 31}},
                                      "forecast": {"daily": {"pm25": [{"avg": 140, "day": "2026-11-30"}]}},
                                      "attributions": [{"name": "CPCB"}]}}
WAQI_BOUNDS = {"status": "ok", "data": [
    {"uid": 1, "lat": 19.1, "lon": 72.9, "aqi": "88", "station": {"name": "Powai", "time": "t"}},
    {"uid": 2, "lat": 19.0, "lon": 72.8, "aqi": "-", "station": {"name": "Offline", "time": "t"}},
    {"uid": 3, "lat": 19.2, "lon": 72.9, "aqi": "171", "station": {"name": "Borivali", "time": "t"}},
]}
OM_WEATHER = {"current": {"time": 5, "temperature_2m": 29.0, "apparent_temperature": 33.0, "relative_humidity_2m": 80,
                          "pressure_msl": 1009, "wind_speed_10m": 2.0, "wind_direction_10m": 200, "cloud_cover": 50,
                          "precipitation": 0.0},
              "hourly": {"time": list(range(6)), "temperature_2m": [29.0] * 6, "relative_humidity_2m": [80] * 6,
                         "precipitation": [0.0] * 6, "precipitation_probability": [20] * 6,
                         "wind_speed_10m": [2.0] * 6}}
OM_AIR = {"current": {"time": 6, "pm2_5": 20.0, "pm10": 40.0, "nitrogen_dioxide": 15.0, "ozone": 30.0,
                      "carbon_monoxide": 300.0, "sulphur_dioxide": 5.0, "ammonia": 2.0, "us_aqi": 70}}


def client(routes: dict[str, object], calls: list[str] | None = None) -> httpx.Client:
    """routes: URL path suffix -> JSON body, or an int status code to fail with."""
    def handle(req: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(req.url.host + req.url.path)
        for suffix, body in routes.items():
            if req.url.path.endswith(suffix):
                return httpx.Response(body, json={}) if isinstance(body, int) else httpx.Response(200, json=body)
        return httpx.Response(404, json={})
    return httpx.Client(transport=httpx.MockTransport(handle))


@pytest.fixture(autouse=True)
def fresh_cache():
    env.clear_cache()
    yield
    env.clear_cache()


# --- location guard ------------------------------------------------------------------------------------------
def test_location_defaults_to_city_and_snaps_to_grid():
    assert env.snap(None, None) == (env.CITY["lat"], env.CITY["lon"])
    assert env.snap(19.071, 72.873) == env.snap(19.069, 72.862) == (19.05, 72.85)


@pytest.mark.parametrize("lat,lon", [(28.6, 77.2), (19.0, 80.0), (0, 0)])
def test_location_outside_city_rejected(lat, lon):
    with pytest.raises(ValueError):
        env.snap(lat, lon)


# --- Indian AQI ----------------------------------------------------------------------------------------------
@pytest.mark.parametrize("pollutant,conc,expected", [
    ("pm2_5", 0, 0), ("pm2_5", 30, 50), ("pm2_5", 60, 100), ("pm2_5", 90, 200), ("pm2_5", 1000, 500),
    ("pm10", 100, 100), ("pm10", 250, 200), ("pm10", 175, 150), ("co", 2.0, 100), ("pm2_5", 30.5, 50),
])
def test_sub_index_follows_cpcb_breakpoints(pollutant, conc, expected):
    assert env.sub_index(pollutant, conc) == expected


def test_india_aqi_takes_worst_pollutant_and_needs_pm_plus_three():
    out = env.india_aqi(OW_AIR["list"][0]["components"])
    assert out["dominant"] == "pm10" and out["value"] == 114 and out["category"] == "Moderate"
    assert out["sub_indices"]["co"] == 45          # 900 ug/m3 -> 0.9 mg/m3
    assert env.india_aqi({"no2": 10, "o3": 10, "so2": 10}) is None     # no particulate matter
    assert env.india_aqi({"pm2_5": 10, "no2": 10}) is None              # fewer than three


@pytest.mark.parametrize("aqi,name", [(0, "Good"), (51, "Satisfactory"), (150, "Moderate"), (301, "Very Poor"), (999, "Severe")])
def test_categories(aqi, name):
    assert env.category(aqi) == name


# --- weather -------------------------------------------------------------------------------------------------
def test_weather_uses_openweather_when_key_set():
    out = env.get_weather(client({"/weather": OW_WEATHER, "/forecast": OW_FORECAST}), "k", 19.05, 72.85)
    assert out["source"] == "openweather" and out["current"]["temperature_c"] == 31.2
    assert out["forecast"][0]["rain_mm"] == 1.2 and "fallback_reason" not in out


def test_weather_falls_back_to_open_meteo():
    out = env.get_weather(client({"/weather": 401, "/v1/forecast": OM_WEATHER}), "bad-key", 19.05, 72.85)
    assert out["source"] == "open-meteo" and out["fallback_reason"] == ["openweather: HTTPStatusError"]
    assert len(out["forecast"]) == 2 and out["forecast"][0]["rain_probability"] == 0.2   # every 3rd hour


def test_weather_without_key_never_calls_openweather():
    calls: list[str] = []
    out = env.get_weather(client({"/v1/forecast": OM_WEATHER}, calls), None, 19.05, 72.85)
    assert out["source"] == "open-meteo" and not any("openweathermap" in c for c in calls)


def test_weather_all_sources_down():
    with pytest.raises(env.EnvironmentError_):
        env.get_weather(client({}), "k", 19.05, 72.85)


# --- air quality ---------------------------------------------------------------------------------------------
def test_aqi_combines_waqi_station_and_openweather_pollutants():
    out = env.get_air_quality(client({"/feed/geo:19.05;72.85/": WAQI_FEED, "/air_pollution": OW_AIR}),
                              "k", "t", 19.05, 72.85)
    assert out["us_aqi"] == {"value": 152, "source": "waqi"}
    assert out["nearest_station"]["station"] == "Bandra, Mumbai" and out["nearest_station"]["attribution"] == ["CPCB"]
    assert out["india_aqi"]["value"] == 114 and out["pollutants"]["source"] == "openweather"
    assert "errors" not in out


def test_aqi_without_keys_uses_open_meteo():
    out = env.get_air_quality(client({"/v1/air-quality": OM_AIR}), None, None, 19.05, 72.85)
    assert out["us_aqi"] == {"value": 70, "source": "open-meteo"} and out["nearest_station"] is None
    assert out["india_aqi"]["category"] == "Good"


def test_aqi_waqi_error_still_answers():
    bad = {"status": "error", "data": "Invalid key"}
    out = env.get_air_quality(client({"/feed/geo:19.05;72.85/": bad, "/air_pollution": OW_AIR}),
                              "k", "t", 19.05, 72.85)
    assert out["nearest_station"] is None and out["us_aqi"] is None and out["india_aqi"]["value"] == 114
    assert out["errors"] == ["waqi: HTTPError"]


def test_stations_skip_offline_and_sort_worst_first():
    out = env.get_stations(client({"/v2/map/bounds": WAQI_BOUNDS}), "t")
    assert [s["name"] for s in out["stations"]] == ["Borivali", "Powai"] and out["count"] == 2


def test_stations_need_token():
    with pytest.raises(env.EnvironmentError_):
        env.get_stations(client({}), None)


# --- cache ---------------------------------------------------------------------------------------------------
def test_cache_reuses_result_within_ttl():
    n = {"calls": 0}

    def fetch():
        n["calls"] += 1
        return n["calls"]
    assert env.cached("k", fetch) == env.cached("k", fetch) == 1
    assert env.cached("k", fetch, ttl=0) == 2
