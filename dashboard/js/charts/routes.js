// Q3: What are the most common travel routes between stations?  (first analysis: Long · hub version: Bảo)
// Charts: Leaflet map, top routes, selected route by hour, route by group, route summary, top stations.
// Routes are directed (A→B and B→A are different) and round trips (A→A) are left out of rankings.

import { D, topRoutes, routeTotals, routeHourly, stationTotals, stationName, cubeAgg } from "../data.js";
import { DIMS, DIM_OPTIONS, SPLITS, seriesFor, colorOf, nameOf, fmt, hourLabel, hourRange } from "../theme.js";
import { state, setSel, setTopN } from "../state.js";
import { barList, barChart, legend, empty, showTip, hideTip, tipHTML, esc } from "../ui.js";

const routeKey = r => r.s + ">" + r.e;
const parse = k => { const [s, e] = k.split(">"); return { s, e }; };
const shortName = id => stationName(id).replace(/ - .*$/, "");

/** The route the detail charts describe: the selected one, or the top route under the current filters. */
export function currentRoute() {
  if (state.sel.route) return parse(state.sel.route);
  const top = topRoutes(state.F, 1, state.sel.station)[0];
  return top ? { s: top.s, e: top.e } : null;
}
const routeTitle = r => `${shortName(r.s)} → ${shortName(r.e)}`;
const hoverRoute = key => dispatchEvent(new CustomEvent("cb:hover-route", { detail: key }));

// ---------------------------------------------------------------- map
// Basemap: Esri's light / dark grey canvas (no key needed, a real dark style instead of inverted light tiles) with
// its label layer on top. The grey base keeps the coloured stations and routes in front. Some networks can't reach
// one tile server (tile.openstreetmap.org doesn't resolve on some), so if Esri tiles fail we switch to OSM once.
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/";
const TILES = {
  esri: dark => [`${ESRI}World_${dark ? "Dark" : "Light"}_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
                 `${ESRI}World_${dark ? "Dark" : "Light"}_Gray_Reference/MapServer/tile/{z}/{y}/{x}`],
  osm: () => ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
};
const ATTR = {
  esri: 'Tiles &copy; <a href="https://www.esri.com">Esri</a> &mdash; Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  osm: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
};
let tileSource = "esri";
const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};

export const map = {
  id: "map", name: "Station & route map", group: "Routes", keep: true,
  controls: [
    { key: "size", label: "Circle size", options: [["dep", "Departures"], ["arr", "Arrivals"]] },
    { key: "stations", label: "Stations", options: [["all", "All stations"], ["route", "Only on top routes"]] },
  ],
  defaults: { size: "dep", stations: "all" },
  title: () => "Route map",
  sub: () => "Click a station to show only its routes. Click a line or a ranked route to select it.",
  source: "hub/station_activity.csv, hub/routes.csv, summary/stations.csv · basemap © Esri, © OpenStreetMap contributors",
  render(body, o) {
    let m = body._m;
    if (!m) {
      body.innerHTML = `<div class="map" role="application" aria-label="Map of stations and top routes"></div>
        <div class="map-legend"><span><svg width="26" height="14"><circle cx="5" cy="7" r="3" class="st-dot"/><circle cx="17" cy="7" r="6" class="st-dot"/></svg>Circle size = trips at the station</span>
        <span><svg width="34" height="10"><path d="M2 5H14" class="rt-line" stroke-width="1.5"/><path d="M18 5H32" class="rt-line" stroke-width="5"/></svg>Line width = trips on the route</span>
        <span><svg width="20" height="10"><path d="M2 5H12" class="rt-line" stroke-width="2"/><path d="M12 1L19 5L12 9Z" class="rt-arrow"/></svg>Arrow = direction</span></div>`;
      const el = body.querySelector(".map");
      const lmap = L.map(el, { scrollWheelZoom: false, zoomSnap: 0.25, attributionControl: true });
      const nj = [...D.st.values()].filter(s => /^(JC|HB)/.test(s.id) && isFinite(s.lat));
      lmap.fitBounds(L.latLngBounds(nj.map(s => [s.lat, s.lon])), { padding: [18, 18] });
      const lp = lmap.createPane("labels");   // street names above the basemap but below stations and routes
      lp.style.zIndex = 350; lp.style.pointerEvents = "none";
      m = body._m = { map: lmap, tiles: null, dark: null, st: L.layerGroup().addTo(lmap), rt: L.layerGroup().addTo(lmap), routes: [] };
      lmap.on("zoomend", () => drawRoutes(m));
      const onHover = e => { if (!el.isConnected) return removeEventListener("cb:hover-route", onHover); drawRoutes(m, e.detail); };
      addEventListener("cb:hover-route", onHover);
      lmap.getContainer().addEventListener("pointerleave", hideTip);
    }
    const dark = isDark();
    if (!m.tiles || m.dark !== dark || m.source !== tileSource) {   // (re)load the basemap when the theme or source changes
      if (m.tiles) m.map.removeLayer(m.tiles);
      let failed = 0;
      const [base, labels] = TILES[tileSource](dark);
      const layers = [L.tileLayer(base, { maxZoom: 19, maxNativeZoom: 16, attribution: ATTR[tileSource] })
        .on("tileerror", () => { if (++failed === 4 && tileSource === "esri") { tileSource = "osm"; map.render(body, o); } })];
      if (labels) layers.push(L.tileLayer(labels, { maxZoom: 19, maxNativeZoom: 16, pane: "labels", opacity: .8 }));
      m.tiles = L.layerGroup(layers).addTo(m.map);
      m.dark = dark; m.source = tileSource;
    }
    m.map.getContainer().classList.toggle("dark", dark && tileSource === "osm");
    m.map.invalidateSize();

    // routes first, so the station layer can be limited to the stations they touch
    const tot = stationTotals(state.F), focus = state.sel.station;
    m.routes = topRoutes(state.F, state.topN, focus).filter(rt => D.st.has(rt.s) && D.st.has(rt.e) && isFinite(D.st.get(rt.s).lat) && isFinite(D.st.get(rt.e).lat));
    m.pairs = new Set(m.routes.map(routeKey));
    const onRoute = new Set(m.routes.flatMap(rt => [rt.s, rt.e]));
    // stations: every JC/Hoboken station plus any NYC station with trips under the filters
    const valOf = id => (tot.get(id)?.[o.size] || 0);
    const stations = [...D.st.values()].filter(s => isFinite(s.lat) && (valOf(s.id) > 0 || /^(JC|HB)/.test(s.id))
      && (o.stations !== "route" || onRoute.has(s.id) || s.id === focus));
    const r = d3.scaleSqrt().domain([0, d3.max(stations, s => valOf(s.id)) || 1]).range([2, 13]);
    m.st.clearLayers();
    stations.sort((a, b) => valOf(b.id) - valOf(a.id)).forEach(s => {
      const c = L.circleMarker([s.lat, s.lon], { radius: r(valOf(s.id)), className: "st-dot" + (focus === s.id ? " on" : ""), weight: 1.5 });
      c.on("mousemove", e => showTip(e.originalEvent, tipHTML(s.name, [["Station ID", s.id], ["Departures", fmt.int(tot.get(s.id)?.dep || 0)], ["Arrivals", fmt.int(tot.get(s.id)?.arr || 0)]],
        null, focus === s.id ? "Click to show all routes again" : "Click to show this station's routes")));
      c.on("mouseout", hideTip);
      c.on("click", () => { hideTip(); setSel({ station: focus === s.id ? null : s.id, route: null }); });
      m.st.addLayer(c);
    });
    m.r = r; m.valOf = valOf;
    drawRoutes(m);
  },
};

function drawRoutes(m, hover = null) {
  if (!m.routes) return;
  m.rt.clearLayers();
  const lmap = m.map, sel = state.sel.route, active = hover || sel;
  const w = d3.scaleSqrt().domain([0, d3.max(m.routes, r => r.n) || 1]).range([1.2, 7]);
  for (const rt of [...m.routes].reverse()) {           // draw #1 last so it sits on top
    const a = D.st.get(rt.s), b = D.st.get(rt.e), k = routeKey(rt);
    const p0 = lmap.latLngToLayerPoint([a.lat, a.lon]), p1 = lmap.latLngToLayerPoint([b.lat, b.lon]);
    const dx = p1.x - p0.x, dy = p1.y - p0.y, len = Math.hypot(dx, dy) || 1;
    const bend = 0.18 * len, c = L.point((p0.x + p1.x) / 2 - dy / len * bend, (p0.y + p1.y) / 2 + dx / len * bend);  // bend right of travel
    const rEnd = m.r(m.valOf(rt.e)) + 2, weight = w(rt.n);
    const pts = d3.range(0, 1.0001, 1 / 24).map(t => L.point((1 - t) ** 2 * p0.x + 2 * (1 - t) * t * c.x + t * t * p1.x, (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * c.y + t * t * p1.y));
    while (pts.length > 2 && pts[pts.length - 1].distanceTo(p1) < rEnd + weight * 1.6) pts.pop();
    const tip = pts[pts.length - 1], prev = pts[pts.length - 2], ux = (tip.x - prev.x) / (tip.distanceTo(prev) || 1), uy = (tip.y - prev.y) / (tip.distanceTo(prev) || 1);
    const ah = 5 + weight * 1.2, aw = 3.5 + weight * 0.8;
    const arrow = [L.point(tip.x + ux * ah, tip.y + uy * ah), L.point(tip.x - uy * aw, tip.y + ux * aw), L.point(tip.x + uy * aw, tip.y - ux * aw)];
    const ll = p => lmap.layerPointToLatLng(p);
    const cls = active ? (active === k ? " sel" : " fade") : "";
    const line = L.polyline(pts.map(ll), { className: "rt-line" + cls, weight, interactive: true });
    const head = L.polygon(arrow.map(ll), { className: "rt-arrow" + cls, weight: 0, interactive: false });
    const mid = ll(L.point(.25 * p0.x + .5 * c.x + .25 * p1.x, .25 * p0.y + .5 * c.y + .25 * p1.y));
    const badge = L.marker(mid, { icon: L.divIcon({ className: "rk-badge" + cls, html: String(rt.rank), iconSize: [19, 19] }), keyboard: false });
    for (const lyr of [line, badge]) {
      lyr.on("mousemove", e => showTip(e.originalEvent, tipHTML(`#${rt.rank} ${stationName(rt.s)} → ${stationName(rt.e)}`,
        [["Trips", fmt.int(rt.n)], ["Avg duration", fmt.min(rt.dur / rt.n)], ...(m.pairs.has(rt.e + ">" + rt.s) ? [["Opposite direction", "also in this top list ⇄"]] : [])],
        null, sel === k ? "Click to clear the selection" : "Click to select this route")));
      lyr.on("mouseout", hideTip);
      lyr.on("click", () => { hideTip(); setSel({ route: sel === k ? null : k }); });
    }
    m.rt.addLayer(line); m.rt.addLayer(head); m.rt.addLayer(badge);
  }
}

// ---------------------------------------------------------------- top routes
export const toproutes = {
  id: "toproutes", name: "Top routes", group: "Routes",
  controls: [{ key: "n", label: "Show top", options: [["5", "5"], ["10", "10"], ["20", "20"], ["30", "30"]], get: () => String(state.topN), set: v => setTopN(+v) }],
  defaults: {},
  title: () => `Top ${state.topN} routes`,
  sub: () => (state.sel.station ? "Routes that start or end at the selected station" : "Directed station pairs by trips, round trips left out"),
  source: "hub/routes.csv",
  render(body) {
    const st = state.sel.station;
    if (st) {
      const bar = document.createElement("div"); bar.className = "focus-bar";
      bar.innerHTML = `<span>Station: <b>${esc(stationName(st))}</b></span>`;
      const x = document.createElement("button"); x.className = "link-btn"; x.type = "button"; x.textContent = "Show all routes";
      x.onclick = () => setSel({ station: null, route: null }); bar.appendChild(x); body.appendChild(bar);
    }
    const rows = topRoutes(state.F, state.topN, st);
    if (!rows.length) return empty(body, "No routes match these filters.");
    const sel = state.sel.route || routeKey(rows[0]), keys = new Set(rows.map(routeKey));
    // ⇄ = the opposite direction is in the list too: a two-way corridor rather than a one-way flow
    const both = r => keys.has(r.e + ">" + r.s);
    barList(body, rows.map(r => ({ key: routeKey(r), rank: r.rank, value: r.n, valueText: fmt.int(r.n), color: "var(--c-route)",
      html: `${esc(shortName(r.s))} <i>→</i> ${esc(shortName(r.e))}${both(r) ? ` <span class="both" title="The opposite direction is also in this list">⇄</span>` : ""}`,
      extra: `${(r.dur / r.n).toFixed(1)} min` })),
      { selected: sel, onClick: r => setSel({ route: state.sel.route === r.key ? null : r.key }),
        onEnter: r => hoverRoute(r.key), onLeave: () => hoverRoute(null) });
    const nb = rows.filter(both).length;
    if (nb) { const p = document.createElement("p"); p.className = "note"; p.textContent = `⇄ ${nb} of these ${rows.length} routes also appear in the opposite direction.`; body.appendChild(p); }
  },
};

// ---------------------------------------------------------------- selected route by hour
export const routehour = {
  id: "routehour", name: "Selected route by hour", group: "Routes",
  controls: [{ key: "split", label: "Split by", options: SPLITS.filter(s => s[0] !== "month") }],
  defaults: { split: "user" },
  title: () => { const r = currentRoute(); return r ? `Selected route: ${routeTitle(r)}` : "Selected route"; },
  sub: () => (state.sel.route ? "Trips by the hour they started" : "Showing the top route; pick another in the list or on the map"),
  source: "hub/route_hourly.csv",
  render(body, o, ctx) {
    const r = currentRoute();
    if (!r) return empty(body, "No routes match these filters.");
    if (!D.routeHourlyPairs.has(r.s + ">" + r.e)) return empty(body, "Hourly detail is only stored for routes that reach the top 30 under some filter.");
    const hrs = routeHourly(state.F, r.s, r.e, o.split), series = seriesFor(o.split, state.F);
    legend(ctx.legend, series);
    barChart(body, { width: ctx.width, height: 230, label: "Selected route trips by hour", cats: d3.range(24), catLabel: hourLabel, tickEvery: ctx.width < 520 ? 6 : 3,
      series, value: (h, k) => hrs[h].get(k) || 0, mode: "stack", yFmt: fmt.si, valueFmt: fmt.int, tipTitle: hourRange, annotate: h => `Peak ${hourLabel(h)}` });
  },
};

// ---------------------------------------------------------------- selected route by group
export const routegroup = {
  id: "routegroup", name: "Selected route by group", group: "Routes",
  controls: [{ key: "dim", label: "Compare", options: DIM_OPTIONS }],
  defaults: { dim: "user" },
  title: o => `Selected route by ${DIMS[o.dim].label.toLowerCase()}`,
  sub: () => "Who rides the selected route",
  source: "hub/routes.csv",
  render(body, o) {
    const r = currentRoute(); if (!r) return empty(body, "No routes match these filters.");
    const t = routeTotals(state.F, r.s, r.e, o.dim, { [o.dim]: true }), vals = DIMS[o.dim].values;
    const all = d3.sum(vals, v => t.get(v)?.n || 0);
    const out = v => (o.dim === "month" ? !state.F.months.has(v) : state.F[DIMS[o.dim].filter] !== "all" && state.F[DIMS[o.dim].filter] !== v);
    barList(body, vals.map(v => ({ key: v, value: t.get(v)?.n || 0, valueText: fmt.int(t.get(v)?.n || 0), extra: fmt.pct((t.get(v)?.n || 0) / (all || 1)),
      color: colorOf(o.dim, v), dim: out(v), html: `<i class="sw" style="background:${colorOf(o.dim, v)}"></i>${esc(nameOf(o.dim, v))}` })));
  },
};

// ---------------------------------------------------------------- route summary
export const routesummary = {
  id: "routesummary", name: "Route summary", group: "Routes",
  controls: [], defaults: {},
  title: () => "Route summary",
  sub: () => { const r = currentRoute(); return r ? routeTitle(r) : ""; },
  source: "hub/routes.csv, hub/route_hourly.csv",
  render(body) {
    const r = currentRoute(); if (!r) return empty(body, "No routes match these filters.");
    const t = routeTotals(state.F, r.s, r.e).get("all") || { n: 0, dur: 0 };
    const back = routeTotals(state.F, r.e, r.s).get("all") || { n: 0 };
    const allTrips = d3.sum([...(cubeAgg(state.F, () => "x", "none").get("x")?.values() || [])], a => a.n);
    const ranked = topRoutes(state.F, 500);
    const rank = ranked.findIndex(x => x.s === r.s && x.e === r.e) + 1;
    let busiest = "–";
    if (D.routeHourlyPairs.has(r.s + ">" + r.e)) {
      const hrs = routeHourly(state.F, r.s, r.e, "none"), h = d3.maxIndex(hrs, m => m.get("all") || 0);
      if (hrs[h].get("all")) busiest = hourRange(h);
    }
    const facts = [
      ["From", stationName(r.s)], ["To", stationName(r.e)], ["Trips", fmt.int(t.n)], ["Rank", rank ? `#${rank}` : "below #500"],
      ["Share of all trips", fmt.pct(t.n / (allTrips || 1))], ["Avg duration", fmt.min(t.dur / t.n)], ["Busiest hour", busiest], ["Opposite direction", `${fmt.int(back.n)} trips`],
    ];
    body.innerHTML = `<div class="facts">${facts.map(([k, v]) => `<div class="fact"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>`;
  },
};

// ---------------------------------------------------------------- top stations
export const topstations = {
  id: "topstations", name: "Top stations", group: "Routes",
  controls: [
    { key: "measure", label: "Rank by", options: [["dep", "Departures"], ["arr", "Arrivals"], ["net", "Net outflow"], ["netin", "Net inflow"]] },
    { key: "n", label: "Show", options: [["10", "10"], ["15", "15"], ["20", "20"]] },
  ],
  defaults: { measure: "dep", n: "10" },
  title: o => ({ dep: "Busiest stations by departures", arr: "Busiest stations by arrivals", net: "Stations losing bikes", netin: "Stations gaining bikes" })[o.measure],
  sub: o => (o.measure.startsWith("net") ? "Departures minus arrivals: where bikes pile up or run out" : "Click a station to show its routes"),
  source: "hub/station_activity.csv",
  render(body, o) {
    const tot = stationTotals(state.F);
    const val = a => (o.measure === "dep" ? a.dep : o.measure === "arr" ? a.arr : o.measure === "net" ? a.dep - a.arr : a.arr - a.dep);
    const rows = [...tot.entries()].filter(([id]) => /^(JC|HB)/.test(id)).map(([id, a]) => ({ id, v: val(a), a }))
      .sort((x, y) => y.v - x.v).slice(0, +o.n).filter(x => x.v > 0);
    if (!rows.length) return empty(body, "No stations match these filters.");
    barList(body, rows.map((x, i) => ({ key: x.id, rank: i + 1, value: x.v, valueText: (o.measure.startsWith("net") ? "+" : "") + fmt.int(x.v), color: "var(--c-total)",
      label: stationName(x.id), sub: `${fmt.int(x.a.dep)} departures · ${fmt.int(x.a.arr)} arrivals` })),
      { selected: state.sel.station, onClick: r => setSel({ station: state.sel.station === r.key ? null : r.key, route: null }) });
  },
};
