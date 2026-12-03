// Q1: How do travel patterns differ between user types?  (owner: Hồng Ngọc)
// Charts: share bars, duration box plot, summary table, weekday x hour heatmaps, duration distribution.
// These charts COMPARE the values of one dimension, so they ignore that dimension's filter and fade the
// values the filter leaves out instead of hiding them.

import { D, cubeAgg, countDays, histograms, quantile, keyOf } from "../data.js";
import { DIMS, DIM_OPTIONS, SPLITS, MEASURES, measureOptions, colorOf, nameOf, seriesFor, fmt, hourLabel, WD, WD_LONG, cssVar } from "../theme.js";
import { state, toggleDim } from "../state.js";
import { barList, makeSvg, gridY, legend, tipHTML, showTip, hideTip, esc } from "../ui.js";

const ignoreOwn = dim => ({ [dim]: true });
const isOut = (dim, v) => (dim === "month" ? !state.F.months.has(v) : state.F[DIMS[dim].filter] !== "all" && state.F[DIMS[dim].filter] !== v);
const valuesOf = dim => DIMS[dim].values;

// ---------------------------------------------------------------- share bars
export const share = {
  id: "share", name: "Compare groups", group: "Riders",
  controls: [
    { key: "dim", label: "Compare", options: DIM_OPTIONS },
    { key: "measure", label: "Show", options: measureOptions(["trips", "perday", "avgdur", "median"]) },
  ],
  defaults: { dim: "user", measure: "trips" },
  title: o => (o.measure === "trips" ? `Rides by ${DIMS[o.dim].label.toLowerCase()}` : `${MEASURES[o.measure].short} by ${DIMS[o.dim].label.toLowerCase()}`),
  sub: () => "Click a bar to filter the whole hub to that group",
  source: "hub/trips_cube.csv, hub/duration_bins.csv",
  render(body, o) {
    const F = state.F, M = MEASURES[o.measure], vals = valuesOf(o.dim);
    const agg = cubeAgg(F, () => "x", o.dim, ignoreOwn(o.dim)).get("x") || new Map();
    const total = d3.sum(vals, v => agg.get(v)?.n || 0);
    const hists = o.measure === "median" ? histograms(F, o.dim, ignoreOwn(o.dim)) : null;
    const v = k => {
      const a = agg.get(k); if (!a) return 0;
      if (o.measure === "trips") return a.n;
      if (o.measure === "perday") return a.n / countDays(F, o.dim === "day" ? { dt: k } : o.dim === "month" ? { m: k } : {}, ignoreOwn(o.dim));
      if (o.measure === "avgdur") return a.s / a.n;
      return quantile(hists.get(k) || [], 0.5);
    };
    barList(body, vals.map(k => ({ key: k, label: nameOf(o.dim, k), value: v(k), valueText: M.fmt(v(k)),
      extra: o.measure === "trips" ? fmt.pct((agg.get(k)?.n || 0) / total) : "", color: colorOf(o.dim, k), dim: isOut(o.dim, k),
      html: `<i class="sw" style="background:${colorOf(o.dim, k)}"></i>${esc(nameOf(o.dim, k))}` })),
      { max: o.measure === "trips" || o.measure === "perday" ? undefined : d3.max(vals, v) * 1.05, onClick: r => toggleDim(DIMS[o.dim].filter, r.key) });
  },
};

// ---------------------------------------------------------------- box plot
export const box = {
  id: "box", name: "Duration box plot", group: "Riders",
  controls: [
    { key: "dim", label: "Compare", options: DIM_OPTIONS },
    { key: "range", label: "Range", options: [["30", "0–30 min"], ["60", "0–60 min"], ["180", "0–180 min"]] },
  ],
  defaults: { dim: "user", range: "30" },
  title: () => "Trip duration",
  sub: () => "Box = middle half of trips, line = median, whiskers reach 1.5 box-lengths. Dots beyond are outliers (bigger dot = more trips).",
  source: "hub/duration_bins.csv (1-minute bins)",
  render(body, o, ctx) {
    const F = state.F, vals = valuesOf(o.dim), hists = histograms(F, o.dim, ignoreOwn(o.dim));
    const YMAX = +o.range, W = ctx.width, H = 290, mg = { t: 24, r: 10, b: 30, l: 46 };
    const svg = makeSvg(body, W, H, "Trip duration box plot");
    const x = d3.scaleBand().domain(vals).range([mg.l, W - mg.r]).padding(0.35);
    const y = d3.scaleLinear().domain([0, YMAX]).range([H - mg.b, mg.t]);
    gridY(svg, y, mg.l, W - mg.r, d => d + (d === YMAX ? " min" : ""), 6);
    vals.forEach(k => {
      const h = hists.get(k) || new Float64Array(181), n = d3.sum(h);
      const g = svg.append("g").attr("class", isOut(o.dim, k) ? "dim" : null), cx = x(k) + x.bandwidth() / 2, bw = Math.min(70, x.bandwidth());
      g.append("text").attr("class", "lab-strong").attr("x", cx).attr("y", H - mg.b + 18).attr("text-anchor", "middle").text(nameOf(o.dim, k));
      if (!n) return;
      const q1 = quantile(h, .25), md = quantile(h, .5), q3 = quantile(h, .75), iqr = q3 - q1;
      const lo = Math.max(quantile(h, 0), q1 - 1.5 * iqr), hi = Math.min(quantile(h, 1), q3 + 1.5 * iqr);
      let outN = 0, over = 0;
      const rad = d3.scaleSqrt().domain([0, Math.max(1, d3.max(h.slice(Math.ceil(hi))))]).range([0.8, 4]);
      const step = Math.max(1, Math.ceil(5 / Math.abs(y(1) - y(0))));   // group minutes so dots don't overlap on long ranges
      for (let i = 0; i < h.length; i++) {
        if (!h[i]) continue;
        if (i + 1 > hi) outN += h[i];
        if (i >= YMAX) over += h[i];
      }
      for (let i = Math.ceil(hi); i < YMAX; i += step) {
        const n2 = d3.sum(h.slice(i, Math.min(i + step, YMAX)));
        if (n2) g.append("circle").attr("cx", cx).attr("cy", y(i + step / 2)).attr("r", rad(n2 / step))
          .style("fill", colorOf(o.dim, k)).style("fill-opacity", .45);
      }
      g.append("line").attr("x1", cx).attr("x2", cx).attr("y1", y(lo)).attr("y2", y(q1)).style("stroke", "var(--ink-2)");
      g.append("line").attr("x1", cx).attr("x2", cx).attr("y1", y(q3)).attr("y2", y(Math.min(hi, YMAX))).style("stroke", "var(--ink-2)");
      for (const w of [lo, hi]) if (w <= YMAX) g.append("line").attr("x1", cx - bw / 4).attr("x2", cx + bw / 4).attr("y1", y(w)).attr("y2", y(w)).style("stroke", "var(--ink-2)");
      g.append("rect").attr("x", cx - bw / 2).attr("width", bw).attr("y", y(q3)).attr("height", y(q1) - y(q3)).attr("rx", 4)
        .style("fill", colorOf(o.dim, k)).style("fill-opacity", .2).style("stroke", colorOf(o.dim, k)).attr("stroke-width", 1.5);
      g.append("line").attr("x1", cx - bw / 2).attr("x2", cx + bw / 2).attr("y1", y(md)).attr("y2", y(md)).style("stroke", colorOf(o.dim, k)).attr("stroke-width", 3);
      g.append("text").attr("class", "lab halo").attr("x", cx + bw / 2 + 6).attr("y", y(md) + 4).text(md.toFixed(1));
      if (over) g.append("text").attr("class", "lab").attr("x", cx).attr("y", mg.t - 4).attr("text-anchor", "middle").text(`+${fmt.int(over)} trips above ${YMAX} min`);
      g.append("rect").attr("class", "hit").attr("x", x(k)).attr("width", x.bandwidth()).attr("y", mg.t).attr("height", H - mg.t - mg.b)
        .on("pointermove", ev => showTip(ev, tipHTML(`${nameOf(o.dim, k)} · ${fmt.int(n)} trips`, [
          ["Upper whisker", fmt.min(hi)], ["75th percentile", fmt.min(q3)], ["Median", fmt.min(md), colorOf(o.dim, k)],
          ["25th percentile", fmt.min(q1)], ["Lower whisker", fmt.min(lo)], ["Outliers", fmt.int(outN) + " trips"]])))
        .on("pointerleave", hideTip);
    });
  },
};

// ---------------------------------------------------------------- summary table
export const summary = {
  id: "summary", name: "Summary table", group: "Riders",
  controls: [{ key: "dim", label: "Compare", options: DIM_OPTIONS }],
  defaults: { dim: "user" },
  title: () => "Summary",
  sub: () => "Click a column heading to filter to that group",
  source: "hub/trips_cube.csv, hub/duration_bins.csv",
  render(body, o) {
    const F = state.F, ign = ignoreOwn(o.dim), vals = valuesOf(o.dim);
    const tot = cubeAgg(F, () => "x", o.dim, ign).get("x") || new Map();
    const hours = cubeAgg(F, r => r.h, o.dim, ign);
    const wkend = cubeAgg(F, r => r.dt, o.dim, ign);
    const other = o.dim === "bike" ? "user" : "bike", otherVal = o.dim === "bike" ? "member" : "electric";
    const otherAgg = cubeAgg({ ...F, [DIMS[other].filter]: "all" }, r => keyOf(r, other), o.dim, { ...ign, [other]: true });
    const hists = histograms(F, o.dim, ign);
    const all = d3.sum(vals, v => tot.get(v)?.n || 0);
    const rows = vals.map(v => {
      const a = tot.get(v) || { n: 0, s: 0 };
      const peak = d3.greatest(d3.range(24), h => hours.get(h)?.get(v)?.n || 0);
      const otherAll = d3.sum(DIMS[other].values, ov => otherAgg.get(ov)?.get(v)?.n || 0);
      return { v, n: a.n, share: a.n / all, avg: a.s / a.n, med: quantile(hists.get(v) || [], .5), peak,
        wk: (wkend.get("weekend")?.get(v)?.n || 0) / a.n, oth: (otherAgg.get(otherVal)?.get(v)?.n || 0) / otherAll };
    });
    const othLabel = o.dim === "bike" ? "Member share" : "E-bike share";
    const metrics = [["Trips", r => fmt.int(r.n)], ["Share of trips", r => fmt.pct(r.share)], ["Avg duration", r => fmt.min(r.avg)],
      ["Median duration", r => fmt.min(r.med)], ["Busiest hour", r => (r.n ? hourLabel(r.peak) : "–")],
      ...(o.dim === "day" ? [] : [["Weekend share", r => fmt.pct(r.wk)]]), [othLabel, r => fmt.pct(r.oth)]];
    const head = r => `<th class="click${isOut(o.dim, r.v) ? " dimmed" : ""}" data-k="${esc(r.v)}" tabindex="0" title="Filter to ${esc(nameOf(o.dim, r.v))}">`
      + `<span style="display:inline-flex;gap:6px;align-items:center"><i class="sw" style="background:${colorOf(o.dim, r.v)}"></i>${esc(nameOf(o.dim, r.v))}</span></th>`;
    body.innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th></th>${rows.map(head).join("")}</tr></thead><tbody>`
      + metrics.map(([l, f]) => `<tr><td>${esc(l)}</td>${rows.map(r => `<td class="${isOut(o.dim, r.v) ? "dimmed" : ""}">${f(r)}</td>`).join("")}</tr>`).join("")
      + `</tbody></table></div>`;
    body.querySelectorAll("th.click").forEach(th => {
      const go = () => toggleDim(DIMS[o.dim].filter, th.dataset.k);
      th.onclick = go; th.onkeydown = e => { if (e.key === "Enter") go(); };
    });
  },
};

// ---------------------------------------------------------------- weekday x hour heatmaps
export const heatmap = {
  id: "heatmap", name: "Weekday × hour heatmap", group: "Riders",
  controls: [
    { key: "facet", label: "One map per", options: [["user", "User type"], ["bike", "Bike type"], ["none", "None"]] },
    { key: "metric", label: "Colour", options: [["perday", "Avg trips per day"], ["share", "% of group's trips"], ["total", "Total trips"]] },
  ],
  defaults: { facet: "user", metric: "perday" },
  title: () => "Travel pattern by day and hour",
  sub: o => o.metric === "share"
    ? "Each map adds up to 100%, so the shape is comparable even when one group is much smaller"
    : o.metric === "perday" ? "Average trips started per hour on that weekday; all maps share one colour scale" : "Trips started; all maps share one colour scale",
  source: "hub/trips_cube.csv",
  render(body, o, ctx) {
    const F = state.F, facets = o.facet === "none" ? ["all"] : valuesOf(o.facet), ign = o.facet === "none" ? {} : ignoreOwn(o.facet);
    const agg = cubeAgg(F, r => r.wd * 24 + r.h, o.facet, ign);
    const ndays = d3.range(7).map(wd => countDays(F, { wd }));
    const vals = facets.map(f => {
      const tot = d3.sum(d3.range(168), i => agg.get(i)?.get(f)?.n || 0);
      return d3.range(168).map(i => {
        const n = agg.get(i)?.get(f)?.n || 0;
        return o.metric === "perday" ? (ndays[Math.floor(i / 24)] ? n / ndays[Math.floor(i / 24)] : 0) : o.metric === "share" ? (tot ? n / tot : 0) : n;
      });
    });
    const vmax = d3.max(vals.flat()) || 1;
    const color = d3.scaleSequentialSqrt(d3.interpolateRgbBasis([cssVar("--heat-0"), cssVar("--heat-1"), cssVar("--heat-2")])).domain([0, vmax]);
    const vf = o.metric === "share" ? d3.format(".2%") : o.metric === "perday" ? fmt.dec : fmt.int;
    const W = ctx.width, cols = facets.length > 1 && W >= 720 ? 2 : 1, pw = (W - (cols - 1) * 28) / cols;
    const lw = 36, ch = 22, top = 24, cw = (pw - lw) / 24, H = top + 7 * ch + 24;
    const wrap = d3.select(body).append("div").style("display", "grid").style("gap", "18px 28px").style("grid-template-columns", `repeat(${cols}, minmax(0,1fr))`);
    facets.forEach((f, fi) => {
      const svg = makeSvg(wrap.node(), pw, H, `${nameOf(o.facet, f)} trips by weekday and hour`);
      if (f !== "all") svg.append("circle").attr("cx", 5).attr("cy", 9).attr("r", 5).style("fill", colorOf(o.facet, f));
      svg.append("text").attr("class", "lab-strong").attr("x", f !== "all" ? 16 : 0).attr("y", 13).text(nameOf(o.facet, f) + (f !== "all" && isOut(o.facet, f) ? " (filtered out)" : ""));
      WD.forEach((d, wd) => svg.append("text").attr("class", "tick-lab").attr("x", lw - 6).attr("y", top + wd * ch + ch / 2 + 4).attr("text-anchor", "end")
        .style("opacity", F.day === "all" || (wd >= 5 ? "weekend" : "weekday") === F.day ? 1 : .35).text(d));
      [0, 6, 12, 18].forEach(h => svg.append("text").attr("class", "tick-lab").attr("x", lw + h * cw).attr("y", H - 6).text(hourLabel(h)));
      const g = svg.append("g").attr("transform", `translate(${lw},${top})`).attr("class", f !== "all" && isOut(o.facet, f) ? "dim" : null);
      g.selectAll("rect").data(vals[fi].map((v, i) => ({ v, wd: Math.floor(i / 24), h: i % 24 }))).join("rect")
        .attr("x", d => d.h * cw).attr("y", d => d.wd * ch).attr("width", Math.max(1, cw - 1.5)).attr("height", ch - 1.5).attr("rx", 2)
        .style("fill", d => color(d.v)).style("opacity", d => (F.day === "all" || (d.wd >= 5 ? "weekend" : "weekday") === F.day ? 1 : 0.15))
        .on("pointermove", (ev, d) => showTip(ev, tipHTML(`${WD_LONG[d.wd]}, ${hourLabel(d.h)}`, [[nameOf(o.facet, f), vf(d.v), f !== "all" ? colorOf(o.facet, f) : null]], null,
          o.metric === "perday" ? `Average over ${ndays[d.wd]} ${WD_LONG[d.wd]}s` : o.metric === "share" ? `Share of all ${nameOf(o.facet, f).toLowerCase()} trips in the selection` : "")))
        .on("pointerleave", hideTip);
    });
    // colour legend
    const lgW = Math.min(300, W), lg = makeSvg(body, lgW, 40, "Colour scale");
    const id = "hg" + Math.random().toString(36).slice(2, 8), grad = lg.append("defs").append("linearGradient").attr("id", id);
    d3.range(11).forEach(i => grad.append("stop").attr("offset", i * 10 + "%").attr("stop-color", color(vmax * (i / 10) ** 2)));
    const lx = d3.scaleSqrt().domain([0, vmax]).range([0, lgW - 20]);
    lg.append("rect").attr("x", 0).attr("y", 6).attr("width", lgW - 20).attr("height", 10).attr("rx", 3).attr("fill", `url(#${id})`);
    lg.append("g").selectAll("text").data(lx.ticks(4)).join("text").attr("class", "tick-lab").attr("x", d => lx(d)).attr("y", 32).attr("text-anchor", "middle")
      .text(o.metric === "share" ? d3.format(".1%") : fmt.si);
  },
};

// ---------------------------------------------------------------- duration distribution
export const durdist = {
  id: "durdist", name: "Duration distribution", group: "Riders",
  controls: [{ key: "split", label: "Split by", options: SPLITS }],
  defaults: { split: "user" },
  title: () => "How long trips last",
  sub: () => "Share of each group's trips at each trip length, so groups of different size compare fairly",
  source: "hub/duration_bins.csv",
  render(body, o, ctx) {
    const F = state.F, series = seriesFor(o.split, F), hists = histograms(F, o.split);
    series.forEach(s => {
      const h = hists.get(s.key) || new Float64Array(181), n = d3.sum(h) || 1;
      s.points = d3.range(0, 61).map(m => ({ x: m, y: h[m] / n }));
      s.median = quantile(h, .5);
    });
    legend(ctx.legend, series, "line");
    const W = ctx.width, H = 240, mg = { t: 14, r: 12, b: 28, l: 46 };
    const svg = makeSvg(body, W, H, "Trip duration distribution");
    const x = d3.scaleLinear().domain([0, 60]).range([mg.l, W - mg.r]);
    const y = d3.scaleLinear().domain([0, d3.max(series, s => d3.max(s.points, p => p.y)) || .1]).nice().range([H - mg.b, mg.t]);
    gridY(svg, y, mg.l, W - mg.r, d3.format(".0%"), 4);
    svg.append("g").selectAll("text").data([0, 10, 20, 30, 40, 50, 60]).join("text").attr("class", "tick-lab")
      .attr("x", d => x(d)).attr("y", H - mg.b + 16).attr("text-anchor", "middle").text(d => d + (d === 60 ? " min" : ""));
    const area = d3.area().x(p => x(p.x + .5)).y0(y(0)).y1(p => y(p.y)).curve(d3.curveMonotoneX);
    const line = d3.line().x(p => x(p.x + .5)).y(p => y(p.y)).curve(d3.curveMonotoneX);
    series.forEach(s => {
      svg.append("path").attr("d", area(s.points)).style("fill", s.color).style("fill-opacity", .08);
      svg.append("path").attr("d", line(s.points)).style("fill", "none").style("stroke", s.color).attr("stroke-width", 2).attr("stroke-dasharray", s.dash);
      if (isFinite(s.median)) svg.append("line").attr("x1", x(s.median)).attr("x2", x(s.median)).attr("y1", mg.t).attr("y2", y(0))
        .style("stroke", s.color).attr("stroke-dasharray", "3 3").style("stroke-opacity", .8);
    });
    const focus = svg.append("line").attr("y1", mg.t).attr("y2", y(0)).style("stroke", "var(--axis)").style("display", "none");
    svg.append("rect").attr("x", mg.l).attr("y", mg.t).attr("width", W - mg.l - mg.r).attr("height", H - mg.t - mg.b).style("fill", "transparent")
      .on("pointermove", ev => {
        const m = Math.max(0, Math.min(60, Math.floor(x.invert(d3.pointer(ev)[0]))));
        focus.style("display", null).attr("x1", x(m + .5)).attr("x2", x(m + .5));
        showTip(ev, tipHTML(`${m}–${m + 1} min`, series.map(s => [s.label, d3.format(".1%")(s.points[m].y), series.length > 1 ? s.color : null]), null, "Dashed lines mark each group's median"));
      })
      .on("pointerleave", () => { focus.style("display", "none"); hideTip(); });
  },
};
