// Loads the hub tables written by preprocessing/hub_tables.py and answers every question the charts ask.
// Nothing here draws; nothing in the charts reads CSV files directly.

import { DIMS, monthShort } from "./theme.js";

const BASE = "../data/processed/";
export const D = {};

const REQUIRED = {
  "hub/trips_cube.csv": ["date", "hour", "member_type", "rideable_type", "trips", "duration_sum_min"],
  "hub/duration_bins.csv": ["month", "day_type", "member_type", "rideable_type", "minute", "trips"],
  "hub/station_activity.csv": ["station_id", "month", "day_type", "member_type", "rideable_type", "departures", "arrivals"],
  "hub/routes.csv": ["start_station_id", "end_station_id", "month", "day_type", "member_type", "rideable_type", "trips", "duration_sum_min"],
  "hub/route_hourly.csv": ["start_station_id", "end_station_id", "month", "day_type", "member_type", "rideable_type", "hour", "trips"],
  "hub/station_hourly.csv": ["station_id", "month", "day_type", "member_type", "rideable_type", "hour", "departures", "arrivals"],
  "summary/stations.csv": ["station_id", "name", "lat", "lon"],
};
const bike = v => (v === "electric_bike" ? "electric" : "classic");
const wdOf = date => (new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))).getUTCDay() + 6) % 7;

async function table(path, row) {
  let rows;
  try { rows = await d3.csv(BASE + path, row); }
  catch (e) { throw new Error(`Could not load ${BASE + path}. Run "python preprocessing/run_pipeline.py" and serve the repo root (see README).`); }
  const miss = REQUIRED[path].filter(c => !rows.columns.includes(c));
  if (miss.length) throw new Error(`${path} is missing columns: ${miss.join(", ")}. Re-run the pipeline.`);
  return rows;
}

export async function load() {
  const [cube, bins, act, routes, rh, sh, st, meta] = await Promise.all([
    table("hub/trips_cube.csv", r => {
      const wd = wdOf(r.date);
      return { date: r.date, m: r.date.slice(0, 7), day: +r.date.slice(8, 10), wd, dt: wd >= 5 ? "weekend" : "weekday",
               h: +r.hour, u: r.member_type, b: bike(r.rideable_type), n: +r.trips, s: +r.duration_sum_min };
    }),
    table("hub/duration_bins.csv", r => ({ m: r.month, dt: r.day_type, u: r.member_type, b: bike(r.rideable_type), min: +r.minute, n: +r.trips })),
    table("hub/station_activity.csv", r => ({ id: r.station_id, m: r.month, dt: r.day_type, u: r.member_type, b: bike(r.rideable_type), dep: +r.departures, arr: +r.arrivals })),
    table("hub/routes.csv", r => ({ s: r.start_station_id, e: r.end_station_id, m: r.month, dt: r.day_type, u: r.member_type, b: bike(r.rideable_type), n: +r.trips, dur: +r.duration_sum_min })),
    table("hub/route_hourly.csv", r => ({ s: r.start_station_id, e: r.end_station_id, m: r.month, dt: r.day_type, u: r.member_type, b: bike(r.rideable_type), h: +r.hour, n: +r.trips })),
    table("hub/station_hourly.csv", r => ({ id: r.station_id, m: r.month, dt: r.day_type, u: r.member_type, b: bike(r.rideable_type), h: +r.hour, dep: +r.departures, arr: +r.arrivals })),
    table("summary/stations.csv", r => ({ id: r.station_id, name: r.name, lat: r.lat === "" ? NaN : +r.lat, lon: r.lon === "" ? NaN : +r.lon })),
    d3.json(BASE + "hub/meta.json").catch(() => ({})),
  ]);
  Object.assign(D, { cube, bins, act, routes, rh, sh, meta });
  D.st = new Map(st.map(s => [s.id, s]));
  D.months = [...new Set(cube.map(r => r.m))].sort();
  DIMS.month.values = D.months;
  DIMS.month.names = Object.fromEntries(D.months.map(m => [m, monthShort(m)]));
  // Every calendar day of every month in the data, built from the month boundaries rather than from the
  // trips, so a day without any trips still counts in per-day averages (and is listed in meta.json).
  D.calendar = D.months.flatMap(m => {
    const n = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
    return d3.range(1, n + 1).map(day => {
      const date = `${m}-${String(day).padStart(2, "0")}`, wd = wdOf(date);
      return { date, m, day, wd, dt: wd >= 5 ? "weekend" : "weekday" };
    });
  });
  D.emptyDays = new Set(D.meta.days_without_trips || []);
  D.routeHourlyPairs = new Set(rh.map(r => r.s + ">" + r.e));
  return D;
}

/** Does a row pass the filters? `ign` lists dimensions whose filter this chart ignores (it shows them all instead). */
export function pass(r, F, ign = {}) {
  return (ign.month || F.months.has(r.m))
    && (ign.user || F.user === "all" || r.u === F.user)
    && (ign.bike || F.bike === "all" || r.b === F.bike)
    && (ign.day || F.day === "all" || r.dt === F.day);
}
export const keyOf = (r, dim) => (!dim || dim === "none" ? "all" : r[DIMS[dim].field]);

/** Calendar days that match the month and day-type filters, plus extra constraints ({m, wd, dt}). */
export function countDays(F, c = {}, ign = {}) {
  let n = 0;
  for (const d of D.calendar) {
    if (!ign.month && !F.months.has(d.m)) continue;
    if (!ign.day && F.day !== "all" && d.dt !== F.day) continue;
    if (c.m != null && d.m !== c.m) continue;
    if (c.wd != null && d.wd !== c.wd) continue;
    if (c.dt != null && d.dt !== c.dt) continue;
    n++;
  }
  return n;
}

/** Sum trips and minutes from the cube into a two-level map: xKey -> seriesKey -> {n, s}. */
export function cubeAgg(F, xOf, split, ign = {}) {
  const out = new Map();
  for (const r of D.cube) {
    if (!pass(r, F, ign)) continue;
    const x = xOf(r), k = keyOf(r, split);
    let row = out.get(x); if (!row) out.set(x, row = new Map());
    const a = row.get(k); if (a) { a.n += r.n; a.s += r.s; } else row.set(k, { n: r.n, s: r.s });
  }
  return out;
}

/** 1-minute duration histograms per series key (index = minute). Filters on month, day, user, bike. */
export function histograms(F, split, ign = {}, extra = () => true) {
  const out = new Map();
  for (const r of D.bins) {
    if (!pass(r, F, ign) || !extra(r)) continue;
    const k = keyOf(r, split);
    let h = out.get(k); if (!h) out.set(k, h = new Float64Array(181));
    h[r.min] += r.n;
  }
  return out;
}
export function quantile(h, p) {
  const n = d3.sum(h); if (!n) return NaN;
  const target = p * n; let c = 0;
  for (let i = 0; i < h.length; i++) { if (c + h[i] >= target) return i + (h[i] ? (target - c) / h[i] : 0); c += h[i]; }
  return h.length;
}

/** Top routes (round trips left out). With a station, only routes that start or end there. */
export function topRoutes(F, n, station = null) {
  const agg = new Map();
  for (const r of D.routes) {
    if (r.s === r.e || !pass(r, F)) continue;
    if (station && r.s !== station && r.e !== station) continue;
    const k = r.s + ">" + r.e;
    const a = agg.get(k); if (a) { a.n += r.n; a.dur += r.dur; } else agg.set(k, { key: k, s: r.s, e: r.e, n: r.n, dur: r.dur });
  }
  return [...agg.values()].sort((a, b) => b.n - a.n || d3.ascending(a.key, b.key)).slice(0, n).map((r, i) => ({ ...r, rank: i + 1 }));
}
/** Trips and minutes for one directed pair, split by a dimension. */
export function routeTotals(F, s, e, split = "none", ign = {}) {
  const out = new Map();
  for (const r of D.routes) {
    if (r.s !== s || r.e !== e || !pass(r, F, ign)) continue;
    const k = keyOf(r, split), a = out.get(k);
    if (a) { a.n += r.n; a.dur += r.dur; } else out.set(k, { n: r.n, dur: r.dur });
  }
  return out;
}
export function routeHourly(F, s, e, split) {
  const out = d3.range(24).map(() => new Map());
  for (const r of D.rh) {
    if (r.s !== s || r.e !== e || !pass(r, F)) continue;
    const k = keyOf(r, split); out[r.h].set(k, (out[r.h].get(k) || 0) + r.n);
  }
  return out;
}
/** Departures and arrivals per station under the filters. */
export function stationTotals(F) {
  const out = new Map();
  for (const r of D.act) {
    if (!pass(r, F)) continue;
    const a = out.get(r.id); if (a) { a.dep += r.dep; a.arr += r.arr; } else out.set(r.id, { dep: r.dep, arr: r.arr });
  }
  return out;
}
export const stationName = id => D.st.get(id)?.name ?? id;
export const isLocal = id => /^(JC|HB)/.test(id);   // Jersey City / Hoboken stations (NYC ones only receive trips)

/**
 * Bike flow per station, per day, under the filters: departures by start hour and arrivals by end hour.
 * net > 0: the station loses bikes (more leave than arrive) and may run empty;
 * net < 0: it gains bikes and may run out of free docks. `hours` limits both to a time-of-day band.
 * Returns Map id -> { dep, arr, net, byHour: [{dep, arr}] x 24 } in bikes per day.
 */
export function stationFlow(F, hours = null) {
  const days = countDays(F) || 1, inBand = hours ? new Set(hours) : null, out = new Map();
  for (const r of D.sh) {
    if (!pass(r, F)) continue;
    let a = out.get(r.id);
    if (!a) out.set(r.id, a = { dep: 0, arr: 0, byHour: Array.from({ length: 24 }, () => ({ dep: 0, arr: 0 })) });
    a.byHour[r.h].dep += r.dep / days; a.byHour[r.h].arr += r.arr / days;
    if (!inBand || inBand.has(r.h)) { a.dep += r.dep / days; a.arr += r.arr / days; }
  }
  for (const a of out.values()) a.net = a.dep - a.arr;
  return out;
}
