// KPI tiles. Every number is computed from the hub tables under the current filters; nothing is typed in.

import { D, pass, cubeAgg, countDays, histograms, quantile, topRoutes, stationName, stationFlow, isLocal } from "../data.js";
import { fmt, hourLabel, BANDS } from "../theme.js";
import { state } from "../state.js";
import { esc } from "../ui.js";
import { wireLinks } from "../drill.js";

const ITEMS = {
  total(F) {
    const n = sum(cubeAgg(F, () => "x", "none")), days = countDays(F);
    return { l: "Total trips", v: fmt.int(n), s: `${fmt.int(Math.round(n / (days || 1)))} a day over ${days} days`, go: "demand" };
  },
  perday(F) {
    const n = sum(cubeAgg(F, () => "x", "none")), days = countDays(F);
    return { l: "Trips per day", v: fmt.dec(n / (days || 1)), s: `Average over ${days} days`, go: "demand" };
  },
  member(F) {
    const a = cubeAgg(F, () => "x", "user", { user: true }).get("x") || new Map();
    const m = a.get("member")?.n || 0, c = a.get("casual")?.n || 0;
    return { l: "Member share", v: fmt.pct(m / (m + c)), s: `${fmt.int(c)} casual trips · ignores User filter`,
      bar: [[m, "var(--c-member)"], [c, "var(--c-casual)"]], go: "share" };
  },
  ebike(F) {
    const a = cubeAgg(F, () => "x", "bike", { bike: true }).get("x") || new Map();
    const e = a.get("electric")?.n || 0, c = a.get("classic")?.n || 0;
    return { l: "E-bike share", v: fmt.pct(e / (e + c)), s: `${fmt.int(c)} classic-bike trips · ignores Bike filter`,
      bar: [[c, "var(--c-classic)"], [e, "var(--c-electric)"]], go: "riders" };
  },
  median(F) {
    const h = histograms(F, "none").get("all") || [];
    return { l: "Median trip", v: fmt.min(quantile(h, .5)), s: `Half of trips are shorter; middle half ${quantile(h, .25).toFixed(0)}–${quantile(h, .75).toFixed(0)} min`, go: "length" };
  },
  avgdur(F) {
    const a = cubeAgg(F, () => "x", "none").get("x")?.get("all") || { n: 0, s: 0 };
    const med = quantile(histograms(F, "none").get("all") || [], .5), avg = a.s / a.n;
    return { l: "Average trip", v: fmt.min(avg), s: `${(avg - med).toFixed(1)} min above the median: long trips pull it up`, go: "length" };
  },
  peak(F) {
    const a = cubeAgg(F, r => r.h, "none"), h = d3.greatest(d3.range(24), h => a.get(h)?.get("all")?.n || 0);
    const n = a.get(h)?.get("all")?.n || 0;
    return { l: "Peak hour", v: n ? hourLabel(h) : "–", s: `${fmt.int(n)} trips started then (${fmt.pct(n / (sum(cubeAgg(F, () => "x", "none")) || 1))})`, go: n ? `hour|${h}` : null };
  },
  // ---- routes (round trips, which end where they started, are left out as in the rankings)
  routetrips(F) {
    const r = routeStats(F);
    return { l: "Trips between two stations", v: fmt.int(r.n), s: `${fmt.pct(r.n / (r.n + r.round || 1))} of trips with an end station; ${fmt.int(r.round)} round trips left out` };
  },
  pairs(F) {
    const r = routeStats(F);
    return { l: "Directed station pairs used", v: fmt.int(r.pairs), s: "A→B and B→A count separately" };
  },
  topshare(F) {
    const r = routeStats(F), top = d3.sum(topRoutes(F, state.topN), x => x.n);
    return { l: `Share on the top ${state.topN} routes`, v: fmt.pct(top / (r.n || 1)), s: `${fmt.int(top)} trips: most trips are spread over many pairs` };
  },
  toproute(F) {
    const t = topRoutes(F, 1)[0];
    const short = id => stationName(id).replace(/ - .*$/, "");
    return t ? { l: "Most common route", v: `${short(t.s)} → ${short(t.e)}`, s: `${fmt.int(t.n)} trips`, small: true } : { l: "Most common route", v: "–", s: "" };
  },
  // ---- rebalancing (time-of-day band from state.band)
  drain(F) {
    const f = flowRows(F), n = d3.sum(f, ([, a]) => Math.max(0, a.net));
    return { l: `Bikes drained per day · ${BANDS[state.band].short}`, v: fmt.dec(n), s: "Sum over stations that lose bikes: roughly the restocking needed to keep up" };
  },
  losing(F) {
    const f = flowRows(F), n = f.filter(([, a]) => a.net >= 1).length, g = f.filter(([, a]) => a.net <= -1).length;
    return { l: "Stations out of balance", v: `${n} losing · ${g} gaining`, s: "By at least 1 bike per day in the chosen hours", small: true };
  },
  worst(F) {
    const t = d3.greatest(flowRows(F), ([, a]) => a.net);
    return t && t[1].net > 0 ? { l: "Loses most bikes", v: stationName(t[0]).replace(/ - .*$/, ""), s: `−${d3.format(",.1f")(t[1].net)} bikes per day`, small: true } : { l: "Loses most bikes", v: "–", s: "" };
  },
  worstgain(F) {
    const t = d3.least(flowRows(F), ([, a]) => a.net);
    return t && t[1].net < 0 ? { l: "Gains most bikes", v: stationName(t[0]).replace(/ - .*$/, ""), s: `+${d3.format(",.1f")(-t[1].net)} bikes per day`, small: true } : { l: "Gains most bikes", v: "–", s: "" };
  },
  busiest(F) {
    const a = cubeAgg(F, r => r.date, "none");
    const d = d3.greatest([...a.keys()], k => a.get(k).get("all").n);
    return d ? { l: "Busiest day", v: d3.timeFormat("%a %b %-d")(new Date(d + "T00:00")), s: `${fmt.int(a.get(d).get("all").n)} trips` }
      : { l: "Busiest day", v: "–", s: "" };
  },
};
const flowRows = F => [...stationFlow(F, BANDS[state.band].hours).entries()].filter(([id]) => isLocal(id));
function routeStats(F) {
  let n = 0, round = 0; const pairs = new Set();
  for (const r of D.routes) {
    if (!pass(r, F)) continue;
    if (r.s === r.e) { round += r.n; continue; }
    n += r.n; pairs.add(r.s + ">" + r.e);
  }
  return { n, round, pairs: pairs.size };
}
function sum(agg) { let n = 0; for (const row of agg.values()) for (const a of row.values()) n += a.n; return n; }

export const kpis = {
  id: "kpis", name: "KPI tiles", group: "Overview", bare: true,
  controls: [], defaults: { items: ["total", "member", "median", "peak"] },
  title: () => "", sub: () => "", source: "",
  render(body, o) {
    body.innerHTML = `<div class="kpis">${o.items.map(k => {
      const t = ITEMS[k](state.F);
      const bar = t.bar ? `<div class="bar2">${t.bar.map(([v, c]) => `<i style="flex:${v || 0.0001};background:${c}"></i>`).join("")}</div>` : "";
      const inner = `<span class="l">${esc(t.l)}</span><span class="v${t.small ? " sm" : ""}">${esc(t.v)}</span>${bar}<span class="s">${esc(t.s)}</span>`;
      // on the Overview each tile opens the chart behind its number
      return o.links && t.go ? `<button type="button" class="kpi link" data-go="${esc(t.go)}" title="Open the detail behind ${esc(t.l.toLowerCase())}">${inner}</button>`
        : `<div class="kpi">${inner}</div>`;
    }).join("")}</div>`;
    if (o.links) wireLinks(body);
  },
};
