"use client";
import { useEffect, useState } from "react";
import { CloudRain, Droplets, RefreshCw, Thermometer, Wind } from "lucide-react";
import { apiConfigured, publicApi } from "@/lib/api";

const CATEGORY_COLOR = {
  Good: "var(--color-status-good)",
  Satisfactory: "#9acd32",
  Moderate: "var(--color-status-warning)",
  Poor: "var(--color-status-serious)",
  "Very Poor": "var(--color-status-critical)",
  Severe: "#a3333d",
};

const catColor = (name) => {
  const key = Object.keys(CATEGORY_COLOR).find((k) => k.toLowerCase() === String(name ?? "").toLowerCase());
  return key ? CATEGORY_COLOR[key] : "var(--color-muted)";
};

const POLLUTANT_LABEL = { pm2_5: "PM2.5", pm10: "PM10", no2: "NO₂", o3: "O₃", co: "CO", so2: "SO₂", nh3: "NH₃" };

const num = (v, digits = 0) => (v == null || Number.isNaN(Number(v)) ? "—" : Number(v).toFixed(digits));
const time = (unix) => (unix ? new Date(unix * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
const hour = (unix) => (unix ? new Date(unix * 1000).toLocaleTimeString([], { hour: "numeric" }) : "");

/** Live weather and air quality from the API (OpenWeather, WAQI station readings, Open-Meteo as backup). */
export function LiveConditions({ city }) {
  const [state, setState] = useState({ status: "loading" });
  const [tick, setTick] = useState(0);
  const supported = apiConfigured() && /mumbai/i.test(city ?? "");

  useEffect(() => {
    if (!supported) return;
    let active = true;
    Promise.allSettled([
      publicApi("GET", "/v1/environment/aqi"),
      publicApi("GET", "/v1/environment/weather"),
      publicApi("GET", "/v1/environment/stations"),
    ]).then(([aqi, weather, stations]) => {
      if (!active) return;
      if (aqi.status === "rejected" && weather.status === "rejected") {
        setState({ status: "error", message: aqi.reason?.message ?? "Live data is unavailable." });
        return;
      }
      setState({
        status: "ready",
        aqi: aqi.status === "fulfilled" ? aqi.value : null,
        weather: weather.status === "fulfilled" ? weather.value : null,
        stations: stations.status === "fulfilled" ? stations.value : null,
      });
    });
    const t = setTimeout(() => setTick((n) => n + 1), 10 * 60 * 1000); // the API refreshes every 10 minutes
    return () => { active = false; clearTimeout(t); };
  }, [supported, tick]);

  if (!supported) return null;

  return (
    <section className="space-y-3 rounded-xl border border-line bg-panel p-4" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full opacity-60" style={{ background: "var(--color-status-good)" }} />
            <span className="relative inline-flex size-2 rounded-full" style={{ background: "var(--color-status-good)" }} />
          </span>
          Live conditions: {city}
        </h2>
        <button
          type="button"
          onClick={() => {
            setState((s) => (s.status === "ready" ? { ...s, refreshing: true } : { status: "loading" }));
            setTick((n) => n + 1);
          }}
          className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
          disabled={state.status === "loading" || state.refreshing}
        >
          <RefreshCw className={`size-3 ${state.refreshing ? "animate-spin" : ""}`} aria-hidden="true" /> Refresh
        </button>
      </div>

      {state.status === "loading" ? (
        <p className="py-6 text-center text-sm text-muted">
          Loading live weather and air quality… (up to a minute if the server is waking up)
        </p>
      ) : state.status === "error" ? (
        <p className="py-6 text-center text-sm text-muted">{state.message}</p>
      ) : (
        <Ready aqi={state.aqi} weather={state.weather} stations={state.stations} />
      )}
    </section>
  );
}

const cleanStation = (name) => name?.replace(/, Mumbai(, India)?( - (IITM|MPCB|BMC))?$/, "");
const usColor = (v) => (v > 200 ? "var(--color-status-critical)" : v > 150 ? "var(--color-status-serious)" : v > 100 ? "var(--color-status-warning)" : "var(--color-status-good)");

function Ready({ aqi, weather, stations: feed }) {
  const india = aqi?.india_aqi;
  const official = india?.source === "cpcb";
  const stations = feed?.stations ?? [];
  const indiaScale = feed?.source === "cpcb";
  const color = catColor(india?.category);
  const c = weather?.current;
  const comps = aqi?.pollutants?.components ?? {};
  const next = (weather?.forecast ?? []).slice(0, 6);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {/* Air quality */}
      <div className="rounded-lg border border-line p-4">
        <p className="text-xs font-medium text-muted">Air Quality Index (India)</p>
        {india ? (
          <>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="text-[34px] font-semibold leading-none tabular-nums" style={{ color }}>{india.value}</span>
              <span className="rounded-md px-2 py-0.5 text-xs font-semibold" style={{ color, background: `color-mix(in srgb, ${color} 15%, transparent)` }}>
                {india.category}
              </span>
            </p>
            <p className="mt-1 text-xs text-faint">
              Main pollutant: {POLLUTANT_LABEL[india.dominant] ?? india.dominant}
              {official ? <> · CPCB, {cleanStation(india.station)}{india.updated ? `, ${india.updated.slice(11)}` : ""}</> : null}
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">Not enough pollutant data.</p>
        )}
        {aqi?.us_aqi ? (
          <p className="mt-3 text-xs text-muted">
            US AQI <span className="font-semibold text-ink tabular-nums">{aqi.us_aqi.value}</span>
            {aqi.nearest_station ? <> · {cleanStation(aqi.nearest_station.station)}</> : null}
          </p>
        ) : null}
        <dl className="mt-3 grid grid-cols-4 gap-2 border-t border-line pt-3">
          {["pm2_5", "pm10", "no2", "o3"].map((k) => (
            <div key={k}>
              <dt className="text-[11px] text-faint">{POLLUTANT_LABEL[k]}</dt>
              <dd className="text-sm font-medium tabular-nums">{num(comps[k])}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[11px] text-faint">
          Concentrations in µg/m³ at the city centre. {official ? "AQI: official CPCB figure at the nearest station." : india?.note}
        </p>
      </div>

      {/* Weather */}
      <div className="rounded-lg border border-line p-4">
        <p className="text-xs font-medium text-muted">Weather{c?.time ? ` · ${time(c.time)}` : ""}</p>
        {c ? (
          <>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="text-[34px] font-semibold leading-none tabular-nums">{num(c.temperature_c)}°</span>
              <span className="text-sm capitalize text-muted">{c.description ?? ""}</span>
            </p>
            <p className="mt-1 text-xs text-faint">Feels like {num(c.feels_like_c)}°C</p>
            <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-sm">
              <div><dt className="flex items-center gap-1 text-[11px] text-faint"><Droplets className="size-3" aria-hidden="true" />Humidity</dt><dd className="font-medium tabular-nums">{num(c.humidity_pct)}%</dd></div>
              <div><dt className="flex items-center gap-1 text-[11px] text-faint"><Wind className="size-3" aria-hidden="true" />Wind</dt><dd className="font-medium tabular-nums">{num((c.wind_speed_ms ?? 0) * 3.6)} km/h</dd></div>
              <div><dt className="flex items-center gap-1 text-[11px] text-faint"><CloudRain className="size-3" aria-hidden="true" />Rain 1h</dt><dd className="font-medium tabular-nums">{num(c.rain_1h_mm, 1)} mm</dd></div>
            </dl>
            {next.length ? (
              <ol className="mt-3 grid grid-cols-6 gap-1 border-t border-line pt-3 text-center">
                {next.map((f) => (
                  <li key={f.time}>
                    <p className="text-[10px] text-faint">{hour(f.time)}</p>
                    <p className="text-xs font-medium tabular-nums">{num(f.temperature_c)}°</p>
                    <p className="text-[10px] text-muted tabular-nums">{f.rain_probability == null ? "" : `${Math.round(f.rain_probability * 100)}%`}</p>
                  </li>
                ))}
              </ol>
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">Weather is unavailable right now.</p>
        )}
      </div>

      {/* Stations */}
      <div className="rounded-lg border border-line p-4">
        <p className="flex items-center gap-1 text-xs font-medium text-muted">
          <Thermometer className="size-3" aria-hidden="true" /> Worst monitoring stations now ({indiaScale ? "India AQI" : "US AQI"})
        </p>
        {stations.length ? (
          <ol className="mt-2 space-y-1.5">
            {stations.slice(0, 6).map((s) => (
              <li key={s.uid} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{cleanStation(s.name)}</span>
                <span className="shrink-0 font-semibold tabular-nums" style={{ color: indiaScale ? catColor(s.category) : usColor(s.aqi) }}>
                  {s.aqi}{indiaScale ? <span className="ml-1 text-[11px] font-normal">{s.category}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-muted">Station readings are unavailable.</p>
        )}
        <p className="mt-3 text-[11px] text-faint">
          {feed?.count ? `${feed.count} stations reporting. ` : ""}
          Air quality: {indiaScale || official ? "CPCB monitoring stations via data.gov.in (Government Open Data License – India)" : "CPCB/MPCB stations via WAQI"};
          weather: {weather?.source === "open-meteo" ? "Open-Meteo" : "OpenWeather"}. Updates every 10 minutes.
        </p>
      </div>
    </div>
  );
}
