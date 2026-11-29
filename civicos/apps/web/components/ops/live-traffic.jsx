"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Clock, Gauge, RefreshCw, Route } from "lucide-react";
import { KpiCard } from "@/components/dashboard/panels";
import { apiConfigured, apiUrl, getApi } from "@/lib/api";
import { DEFAULT_STYLE } from "@/lib/map-style";
import { CONGESTION_COLOR } from "@/lib/ops";
import { supabase } from "@/lib/supabase/client";

const LEVEL_COLOR = { ...CONGESTION_COLOR, closed: "#7a1f1f" };
const KIND_COLOR = { "Traffic jam": "#ec835a", "Road closed": "#d03b3b", "Road works": "#fab219", Accident: "#ff3b6b", Flooding: "#2a78d6" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const n1 = (v) => (v == null ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 1 }));
const clock = (unix) => (unix ? new Date(unix * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

/** Live congestion on Mumbai's main corridors and current incidents, from TomTom via the API. */
export function LiveTraffic() {
  const [state, setState] = useState({ status: apiConfigured() ? "loading" : "off" });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!apiConfigured()) return;
    let active = true;
    getApi("/v1/traffic/live")
      .then((data) => active && setState({ status: "ready", data }))
      .catch((err) => active && setState({ status: "error", message: err.message }));
    const t = setTimeout(() => setTick((n) => n + 1), 20 * 60 * 1000); // the API refreshes every 20 minutes
    return () => { active = false; clearTimeout(t); };
  }, [tick]);

  if (state.status === "off") return null;

  return (
    <section className="space-y-4 rounded-xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full opacity-60" style={{ background: "var(--color-status-good)" }} />
            <span className="relative inline-flex size-2 rounded-full" style={{ background: "var(--color-status-good)" }} />
          </span>
          Live traffic: Mumbai
          {state.data ? <span className="text-xs font-normal text-muted">· updated {clock(state.data.updated_at)}</span> : null}
        </h2>
        <button type="button" onClick={() => { setState((s) => ({ ...s, refreshing: true })); setTick((n) => n + 1); }}
          className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink" disabled={state.status === "loading" || state.refreshing}>
          <RefreshCw className={`size-3 ${state.refreshing ? "animate-spin" : ""}`} aria-hidden="true" /> Refresh
        </button>
      </div>

      {state.status === "loading" ? (
        <p className="py-10 text-center text-sm text-muted">Loading live traffic… (up to a minute if the server is waking up)</p>
      ) : state.status === "error" ? (
        <p className="py-10 text-center text-sm text-muted">{state.message}</p>
      ) : (
        <Ready data={state.data} />
      )}
    </section>
  );
}

function Ready({ data }) {
  const s = data.summary;
  const corridors = data.corridors;
  const incidents = data.incidents;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard icon={Gauge} label="Average speed vs free flow" value={s.avg_speed_ratio != null ? String(Math.round(s.avg_speed_ratio * 100)) : "—"} unit="%" note={`${s.corridors} main corridors`} />
        <KpiCard icon={Route} label="Corridors heavy or worse" value={String(s.congested)} note="Below 65% of free-flow speed" />
        <KpiCard icon={Clock} label="Total delay on corridors" value={n1(s.total_delay_min)} unit="min" note={s.worst ? `Worst: ${s.worst.name} (+${n1(s.worst.delay_min)} min)` : "No delays"} />
        <KpiCard icon={AlertTriangle} label="Incidents now" value={String(s.incidents)} note={s.incidents_by_kind.slice(0, 3).map((k) => `${k.count} ${k.kind.toLowerCase()}`).join(" · ")} />
      </div>

      <LiveMap key={data.updated_at} corridors={corridors} incidents={incidents} />

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-medium text-muted">Corridors, most delayed first</h3>
          <ul className="divide-y divide-line text-sm">
            {corridors.map((c) => (
              <li key={c.code} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0">
                  <span className="block truncate text-ink">{c.name}</span>
                  <span className="block text-xs text-faint">{n1(c.speed_kmh)} of {n1(c.free_flow_kmh)} km/h · {n1(c.length_km)} km · {n1(c.travel_min)} min to cross</span>
                </span>
                <span className="shrink-0 text-right text-xs">
                  <span className="font-medium" style={{ color: LEVEL_COLOR[c.level] }}>{c.level ?? "—"}</span>
                  <span className="block text-faint">{c.delay_min ? `+${n1(c.delay_min)} min` : "no delay"}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-medium text-muted">Biggest incidents now</h3>
          <ul className="divide-y divide-line text-sm">
            {incidents.slice(0, 10).map((i) => (
              <li key={i.id ?? `${i.point}`} className="flex items-start justify-between gap-3 py-1.5">
                <span className="min-w-0">
                  <span className="block truncate text-ink">{i.from && i.to && i.from !== i.to ? `${i.from} → ${i.to}` : i.from ?? i.description ?? i.kind}</span>
                  <span className="block text-xs text-faint">{i.description ?? i.kind}{i.length_m ? ` · ${n1(i.length_m / 1000)} km` : ""}</span>
                </span>
                <span className="shrink-0 text-right text-xs">
                  <span className="font-medium" style={{ color: KIND_COLOR[i.kind] ?? "var(--color-muted)" }}>{i.kind}</span>
                  <span className="block text-faint">{i.delay_min ? `+${n1(i.delay_min)} min` : i.severity}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="text-[11px] text-faint">
        Live from TomTom Traffic, refreshed every 20 minutes. Speeds and delays are for the whole continuous stretch of each corridor.
        The map overlay colours every road by its current speed against free flow.
      </p>
    </>
  );
}

function LiveMap({ corridors, incidents }) {
  const container = useRef(null);
  const token = useRef(null);
  const [failed, setFailed] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let map = null;
    let cancelled = false;
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => { token.current = session?.access_token ?? null; });
    (async () => {
      token.current = (await supabase.auth.getSession()).data.session?.access_token ?? null;
      const ml = await import("maplibre-gl");
      if (cancelled || !container.current) return;
      const tiles = apiUrl("/v1/traffic/tiles/{z}/{x}/{y}.png");
      const api = apiUrl("");
      map = new ml.Map({
        container: container.current,
        style: process.env.NEXT_PUBLIC_MAP_STYLE_URL || DEFAULT_STYLE,
        center: [72.87, 19.07],
        zoom: 10.6,
        attributionControl: { compact: true },
        // overlay tiles come from our API, which needs the signed-in user's token
        transformRequest: (url) => (api && url.startsWith(api) && token.current
          ? { url, headers: { Authorization: `Bearer ${token.current}` } } : undefined),
      });
      map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      map.on("error", (e) => { if (!("sourceId" in e || "tile" in e)) setFailed(e.error?.message ?? "The map could not load."); });
      map.on("load", () => {
        map.addSource("flow", { type: "raster", tiles: [tiles], tileSize: 256, minzoom: 9, maxzoom: 17,
          attribution: "Traffic © TomTom" });
        map.addLayer({ id: "flow", type: "raster", source: "flow", paint: { "raster-opacity": 0.85 } });

        map.addSource("corridors", { type: "geojson", data: { type: "FeatureCollection", features: corridors.map((c) => ({
          type: "Feature", geometry: c.geometry, properties: { name: c.name, level: c.level ?? "", speed: c.speed_kmh,
            free: c.free_flow_kmh, delay: c.delay_min, travel: c.travel_min } })) } });
        map.addLayer({ id: "corridors", type: "line", source: "corridors", layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-width": 5, "line-opacity": 0.9,
            "line-color": ["match", ["get", "level"], ...Object.entries(LEVEL_COLOR).flat(), "#b8c0cc"] } });

        map.addSource("incidents", { type: "geojson", data: { type: "FeatureCollection", features: incidents.map((i) => ({
          type: "Feature", geometry: { type: "Point", coordinates: i.point }, properties: { kind: i.kind, severity: i.severity,
            text: i.description ?? "", from: i.from ?? "", to: i.to ?? "", delay: i.delay_min } })) } });
        map.addLayer({ id: "incidents", type: "circle", source: "incidents", paint: {
          "circle-radius": ["match", ["get", "severity"], "major", 5, "moderate", 4, 3],
          "circle-color": ["match", ["get", "kind"], ...Object.entries(KIND_COLOR).flat(), "#8BA3C5"],
          "circle-stroke-color": "#ffffff", "circle-stroke-width": 1, "circle-opacity": 0.9 } });

        const popup = (html) => (e) => new ml.Popup({ maxWidth: "300px" }).setLngLat(e.lngLat).setHTML(html(e.features[0].properties)).addTo(map);
        map.on("click", "corridors", popup((p) => `<div style="font-weight:600">${esc(p.name)}</div>
          <div>${esc(p.level)} · ${esc(p.speed)} of ${esc(p.free)} km/h</div><div>${esc(p.travel)} min to cross${p.delay > 0 ? `, +${esc(p.delay)} min delay` : ""}</div>`));
        map.on("click", "incidents", popup((p) => `<div style="font-weight:600">${esc(p.kind)} (${esc(p.severity)})</div>
          <div>${esc(p.text)}</div><div style="color:#5b6577">${esc(p.from)}${p.to && p.to !== p.from ? ` → ${esc(p.to)}` : ""}</div>
          ${p.delay ? `<div>Delay +${esc(p.delay)} min</div>` : ""}`));
        for (const id of ["corridors", "incidents"]) {
          map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", id, () => (map.getCanvas().style.cursor = ""));
        }
        setReady(true);
      });
    })().catch((err) => setFailed(err instanceof Error ? err.message : "The map could not load."));
    return () => { cancelled = true; sub.subscription.unsubscribe(); map?.remove(); };
    // drawn once per load of the live data (the parent remounts it on refresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative h-[480px] overflow-hidden rounded-xl border border-line bg-base">
      <div ref={container} className="h-full w-full" role="application" aria-label="Live traffic map" />
      {!ready && !failed ? <p className="absolute inset-0 flex items-center justify-center text-sm text-muted">Loading map…</p> : null}
      {failed ? <p className="absolute inset-x-6 top-6 rounded-lg border border-danger/40 bg-base/90 p-3 text-sm text-danger">Map failed to load: {failed}</p> : null}
      <ul className="absolute bottom-3 left-3 space-y-1 rounded-lg border border-line bg-base/90 px-3 py-2 text-xs text-ink">
        {Object.entries(LEVEL_COLOR).map(([label, color]) => (
          <li key={label} className="flex items-center gap-2"><span className="inline-block h-1 w-4 rounded" style={{ background: color }} />{label}</li>
        ))}
        <li className="flex items-center gap-2 pt-1"><span className="inline-block size-2.5 rounded-full" style={{ background: KIND_COLOR["Traffic jam"] }} />incident</li>
      </ul>
    </div>
  );
}
