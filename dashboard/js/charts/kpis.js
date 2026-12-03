// KPI tiles. Every number is computed from the hub tables under the current filters; nothing is typed in.

import { cubeAgg, countDays, histograms, quantile } from "../data.js";
import { fmt, hourLabel } from "../theme.js";
import { state } from "../state.js";
import { esc } from "../ui.js";

const ITEMS = {
  total(F) {
    const n = sum(cubeAgg(F, () => "x", "none")), days = countDays(F);
    return { l: "Total trips", v: fmt.int(n), s: `${fmt.int(Math.round(n / (days || 1)))} a day over ${days} days` };
  },
  perday(F) {
    const n = sum(cubeAgg(F, () => "x", "none")), days = countDays(F);
    return { l: "Trips per day", v: fmt.dec(n / (days || 1)), s: `Average over ${days} days` };
  },
  member(F) {
    const a = cubeAgg(F, () => "x", "user", { user: true }).get("x") || new Map();
    const m = a.get("member")?.n || 0, c = a.get("casual")?.n || 0;
    return { l: "Member share", v: fmt.pct(m / (m + c)), s: `${fmt.int(c)} casual trips · ignores User filter`,
      bar: [[m, "var(--c-member)"], [c, "var(--c-casual)"]] };
  },
  ebike(F) {
    const a = cubeAgg(F, () => "x", "bike", { bike: true }).get("x") || new Map();
    const e = a.get("electric")?.n || 0, c = a.get("classic")?.n || 0;
    return { l: "E-bike share", v: fmt.pct(e / (e + c)), s: `${fmt.int(c)} classic-bike trips · ignores Bike filter`,
      bar: [[c, "var(--c-classic)"], [e, "var(--c-electric)"]] };
  },
  median(F) {
    const h = histograms(F, "none").get("all") || [];
    return { l: "Median trip", v: fmt.min(quantile(h, .5)), s: `Half of trips are shorter; middle half ${quantile(h, .25).toFixed(0)}–${quantile(h, .75).toFixed(0)} min` };
  },
  avgdur(F) {
    const a = cubeAgg(F, () => "x", "none").get("x")?.get("all") || { n: 0, s: 0 };
    const med = quantile(histograms(F, "none").get("all") || [], .5), avg = a.s / a.n;
    return { l: "Average trip", v: fmt.min(avg), s: `${(avg - med).toFixed(1)} min above the median: long trips pull it up` };
  },
  peak(F) {
    const a = cubeAgg(F, r => r.h, "none"), h = d3.greatest(d3.range(24), h => a.get(h)?.get("all")?.n || 0);
    const n = a.get(h)?.get("all")?.n || 0;
    return { l: "Peak hour", v: n ? hourLabel(h) : "–", s: `${fmt.int(n)} trips started then (${fmt.pct(n / (sum(cubeAgg(F, () => "x", "none")) || 1))})` };
  },
  busiest(F) {
    const a = cubeAgg(F, r => r.date, "none");
    const d = d3.greatest([...a.keys()], k => a.get(k).get("all").n);
    return d ? { l: "Busiest day", v: d3.timeFormat("%a %b %-d")(new Date(d + "T00:00")), s: `${fmt.int(a.get(d).get("all").n)} trips` }
      : { l: "Busiest day", v: "–", s: "" };
  },
};
function sum(agg) { let n = 0; for (const row of agg.values()) for (const a of row.values()) n += a.n; return n; }

export const kpis = {
  id: "kpis", name: "KPI tiles", group: "Overview", bare: true,
  controls: [], defaults: { items: ["total", "member", "median", "peak"] },
  title: () => "", sub: () => "", source: "",
  render(body, o) {
    body.innerHTML = `<div class="kpis">${o.items.map(k => {
      const t = ITEMS[k](state.F);
      const bar = t.bar ? `<div class="bar2">${t.bar.map(([v, c]) => `<i style="flex:${v || 0.0001};background:${c}"></i>`).join("")}</div>` : "";
      return `<div class="kpi"><span class="l">${esc(t.l)}</span><span class="v">${esc(t.v)}</span>${bar}<span class="s">${esc(t.s)}</span></div>`;
    }).join("")}</div>`;
  },
};
