// Q1: How do travel patterns differ between user types?  (analysis: Hồng Ngọc · integrated into the hub: Bảo)
// Charts: share bars, summary table, duration histogram/CDF, weekday x hour heatmaps, daily rhythm by group,
// group mix by month, and a box plot (a tab behind the histogram, which the team chose as the main duration chart).
// These charts COMPARE the values of one dimension, so they ignore that dimension's filter and fade the
// values the filter leaves out instead of hiding them.

import { D, cubeAgg, countDays, histograms, quantile, keyOf } from "../data.js";
import { DIMS, DIM_OPTIONS, SPLITS, MEASURES, measureOptions, colorOf, nameOf, seriesFor, fmt, hourLabel, hourRange, WD, WD_LONG, cssVar, monthShort, monthLong } from "../theme.js";
import { state, toggleDim } from "../state.js";
import { barList, barChart, lineChart, makeSvg, gridY, legend, tipHTML, showTip, hideTip, esc } from "../ui.js";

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
    const YMAX = +o.range, W = ctx.width, H = ctx.height, mg = { t: 24, r: 10, b: 30, l: 46 };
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
    // fill the card: maps side by side when wide enough, cell height from the space left after the legend
    const W = ctx.width, cols = facets.length > 1 && W >= 720 ? 2 : 1, pw = (W - (cols - 1) * 28) / cols, rowsOfMaps = Math.ceil(facets.length / cols);
    const lw = 36, top = 24, cw = (pw - lw) / 24;
    const ch = Math.max(14, Math.min(cw * 1.6, ((ctx.height - 48 - rowsOfMaps * (top + 24) - (rowsOfMaps - 1) * 18) / rowsOfMaps) / 7)), H = top + 7 * ch + 24;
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

// ---------------------------------------------------------------- duration distribution (histogram / CDF)
// The main duration chart (the team replaced the box plot with a histogram). Each group is scaled to 100%,
// so a small group is as readable as a large one. Bins are 1 minute; trips beyond the range sit in one
// "N+ min" bucket at the right instead of being cut off.
export const durdist = {
  id: "durdist", name: "Duration histogram", group: "Riders",
  controls: [
    { key: "split", label: "Split by", options: SPLITS },
    { key: "view", label: "Show", options: [["hist", "Histogram"], ["cdf", "Cumulative %"]] },
    { key: "range", label: "Range", options: [["30", "0–30 min"], ["60", "0–60 min"]] },
  ],
  defaults: { split: "user", view: "hist", range: "30" },
  title: o => (o.view === "cdf" ? "Share of trips shorter than each length" : "How long trips last"),
  sub: o => (o.view === "cdf"
    ? "Read across from 50% to find each group's median; a curve further left means shorter trips"
    : "Share of each group's trips in each 1-minute bin; the last bar holds every longer trip"),
  source: "hub/duration_bins.csv (1-minute bins)",
  render(body, o, ctx) {
    const F = state.F, X = +o.range, cdf = o.view === "cdf";
    const series = seriesFor(o.split, F), hists = histograms(F, o.split), sums = cubeAgg(F, () => "x", o.split).get("x") || new Map();
    series.forEach(s => {
      const h = hists.get(s.key) || new Float64Array(181), n = d3.sum(h);
      s.n = n;
      s.p = d3.range(X).map(m => (n ? h[m] / n : 0));
      s.tail = n ? Math.max(0, 1 - d3.sum(s.p)) : 0;
      s.cum = Array.from(d3.cumsum(s.p));
      s.median = quantile(h, .5);
      const a = sums.get(s.key); s.mean = a?.n ? a.s / a.n : NaN;   // exact, from summed durations
      s.over30 = n ? d3.sum(h.slice(30)) / n : NaN;
    });
    const live = series.filter(s => s.n);
    legend(ctx.legend, series, cdf ? "line" : "sw");
    if (!live.length) { body.innerHTML = `<div class="empty">No trips match the filters.</div>`; return; }

    const W = ctx.width, H = Math.max(200, ctx.height - 40), mg = { t: 14, r: 12, b: 30, l: 46 };   // room for the note below
    const svg = makeSvg(body, W, H, cdf ? "Cumulative trip duration" : "Trip duration histogram");
    const x = d3.scaleLinear().domain([0, cdf ? X : X + 1.6]).range([mg.l, W - mg.r]);
    const yMax = cdf ? 1 : d3.max(live, s => Math.max(d3.max(s.p), s.tail)) * 1.08;
    const y = d3.scaleLinear().domain([0, yMax || .1]).nice().range([H - mg.b, mg.t]);
    gridY(svg, y, mg.l, W - mg.r, d3.format(".0%"), cdf ? 5 : 4);
    const ticks = d3.range(0, X + 1, X > 30 ? 10 : 5).filter(d => cdf || x(X + .8) - x(d) > 28);   // keep clear of the N+ label
    svg.append("g").selectAll("text").data(ticks).join("text").attr("class", "tick-lab")
      .attr("x", d => x(d)).attr("y", H - mg.b + 16).attr("text-anchor", "middle").text(d => d + (d === X && cdf ? " min" : ""));
    if (!cdf) svg.append("text").attr("class", "tick-lab").attr("x", x(X + .8)).attr("y", H - mg.b + 16).attr("text-anchor", "middle").text(`${X}+`);
    svg.append("text").attr("class", "tick-lab").attr("x", W - mg.r).attr("y", H - 2).attr("text-anchor", "end").text("Trip length (min)");
    svg.append("line").attr("class", "baseline").attr("x1", mg.l).attr("x2", W - mg.r).attr("y1", y(0) + .5).attr("y2", y(0) + .5);

    if (cdf) {
      svg.append("line").attr("x1", mg.l).attr("x2", W - mg.r).attr("y1", y(.5)).attr("y2", y(.5)).style("stroke", "var(--axis)").attr("stroke-dasharray", "4 3");
      svg.append("text").attr("class", "tick-lab").attr("x", W - mg.r).attr("y", y(.5) - 4).attr("text-anchor", "end").text("half of trips");
      const line = d3.line().curve(d3.curveStepAfter).x(q => x(q[0])).y(q => y(q[1]));
      live.forEach(s => {
        const pts = [[0, 0], ...s.cum.map((v, m) => [m + 1, v])];
        svg.append("path").attr("d", line(pts)).style("fill", "none").style("stroke", s.color).attr("stroke-width", 2.2).attr("stroke-dasharray", s.dash);
      });
    } else {
      const area = d3.area().curve(d3.curveStepAfter).x(q => x(q[0])).y0(y(0)).y1(q => y(q[1]));
      const line = d3.line().curve(d3.curveStepAfter).x(q => x(q[0])).y(q => y(q[1]));
      const bw = (x(X + 1.6) - x(X + .2)) / live.length;
      live.forEach((s, i) => {
        const pts = [...s.p.map((v, m) => [m, v]), [X, s.p[X - 1]]];
        svg.append("path").attr("d", area(pts)).style("fill", s.color).style("fill-opacity", live.length > 1 ? .12 : .25);
        svg.append("path").attr("d", line(pts)).style("fill", "none").style("stroke", s.color).attr("stroke-width", 1.8);
        svg.append("rect").attr("x", x(X + .2) + i * bw).attr("width", Math.max(1, bw - 1)).attr("y", y(s.tail)).attr("height", y(0) - y(s.tail))
          .style("fill", s.color).style("fill-opacity", .75);
      });
      live.forEach(s => {
        if (isFinite(s.median) && s.median < X) svg.append("line").attr("x1", x(s.median)).attr("x2", x(s.median)).attr("y1", mg.t).attr("y2", y(0))
          .style("stroke", s.color).attr("stroke-dasharray", "3 3");
      });
    }
    const focus = svg.append("line").attr("y1", mg.t).attr("y2", y(0)).style("stroke", "var(--axis)").style("display", "none");
    svg.append("rect").attr("x", mg.l).attr("y", mg.t).attr("width", W - mg.l - mg.r).attr("height", H - mg.t - mg.b).style("fill", "transparent")
      .on("pointermove", ev => {
        const m = Math.max(0, Math.min(X, Math.floor(x.invert(d3.pointer(ev)[0]))));
        const tail = m >= X;
        focus.style("display", null).attr("x1", x(cdf ? m + 1 : m + .5)).attr("x2", x(cdf ? m + 1 : m + .5));
        const title = cdf ? (tail ? `Up to ${X} min` : `Shorter than ${m + 1} min`) : tail ? `${X} min or longer` : `${m}–${m + 1} min`;
        const val = s => (cdf ? s.cum[Math.min(m, X - 1)] : tail ? s.tail : s.p[m]);
        showTip(ev, tipHTML(title, live.map(s => [s.label, d3.format(".1%")(val(s)), live.length > 1 ? s.color : null]), null,
          cdf ? "Share of the group's trips" : "Share of the group's trips · dashed lines mark medians"));
      })
      .on("pointerleave", () => { focus.style("display", "none"); hideTip(); });
    const note = document.createElement("p"); note.className = "note";
    note.textContent = live.map(s => `${s.label}: median ${fmt.min(s.median)}, average ${fmt.min(s.mean)}, ${fmt.pct(s.over30)} over 30 min`).join(" · ")
      + ". The average sits above the median because a few long trips pull it up.";
    body.appendChild(note);
  },
};

// ---------------------------------------------------------------- share of each group's trips by start hour
export const hourshare = {
  id: "hourshare", name: "Daily rhythm by group", group: "Riders",
  controls: [{ key: "dim", label: "Compare", options: DIM_OPTIONS.filter(d => d[0] !== "month") }],
  defaults: { dim: "user" },
  title: () => "When each group rides",
  sub: () => "Share of each group's own trips that start in each hour, so a small group's daily rhythm is as visible as a large one's",
  source: "hub/trips_cube.csv",
  render(body, o, ctx) {
    const F = state.F, vals = valuesOf(o.dim), agg = cubeAgg(F, r => r.h, o.dim, ignoreOwn(o.dim));
    const series = vals.map(v => {
      const tot = d3.sum(d3.range(24), h => agg.get(h)?.get(v)?.n || 0);
      return { key: v, label: nameOf(o.dim, v), color: colorOf(o.dim, v), faded: isOut(o.dim, v), tot,
        points: d3.range(24).map(h => ({ x: h, y: tot ? (agg.get(h)?.get(v)?.n || 0) / tot : null })) };
    });
    legend(ctx.legend, series, "line");
    lineChart(body, { width: ctx.width, height: ctx.height, label: "Share of trips by start hour", xDomain: [0, 23], xValues: d3.range(24), series,
      xTicks: [0, 3, 6, 9, 12, 15, 18, 21].map(h => ({ x: h, label: hourLabel(h) })), yFmt: d3.format(".0%"),
      tip: h => tipHTML(hourRange(h), series.map(s => [s.label, s.tot ? d3.format(".1%")(s.points[h].y) : "–", s.color]), null, "Share of the group's trips in the selection") });
  },
};

// ---------------------------------------------------------------- group mix per month (100% stacked)
export const monthmix = {
  id: "monthmix", name: "Group mix by month", group: "Riders",
  controls: [{ key: "dim", label: "Compare", options: DIM_OPTIONS.filter(d => d[0] !== "month") }],
  defaults: { dim: "user" },
  title: o => `${DIMS[o.dim].label} mix by month`,
  sub: () => "Each bar is 100% of that month's trips. Click a month to show only that month",
  source: "hub/trips_cube.csv",
  render(body, o, ctx) {
    const F = state.F, vals = valuesOf(o.dim), ign = { ...ignoreOwn(o.dim), month: true };
    const agg = cubeAgg(F, r => r.m, o.dim, ign), counts = new Map();
    const series = vals.map(v => ({ key: v, label: nameOf(o.dim, v), color: colorOf(o.dim, v) }));
    legend(ctx.legend, series);
    D.months.forEach(m => counts.set(m, d3.sum(vals, v => agg.get(m)?.get(v)?.n || 0)));
    barChart(body, { width: ctx.width, height: ctx.height, label: "Group mix by month", cats: D.months, catLabel: monthShort, series, mode: "stack",
      value: (m, v) => (counts.get(m) ? (agg.get(m)?.get(v)?.n || 0) / counts.get(m) : 0),
      yFmt: d3.format(".0%"), valueFmt: d3.format(".1%"), tipTitle: m => `${monthLong(m)} · ${fmt.int(counts.get(m))} trips`,
      isDim: m => !F.months.has(m), onClick: m => toggleDim("months", m) });
  },
};
