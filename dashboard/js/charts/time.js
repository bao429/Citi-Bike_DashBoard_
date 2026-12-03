// Q2: How does Citi Bike usage vary over time?  (analysis: Khai · integrated into the hub: Bảo)
// Charts: trend (per day), hourly, weekday, monthly.

import { D, cubeAgg, countDays, histograms, quantile } from "../data.js";
import { DIMS, SPLITS, MEASURES, colorOf, dashOf, measureOptions, seriesFor, fmt, hourLabel, hourRange, WD, WD_LONG, monthShort, monthLong } from "../theme.js";
import { state, toggleDim } from "../state.js";
import { barChart, lineChart, legend, tipHTML, empty, esc } from "../ui.js";

/** Value of a measure for one cell. denom = number of calendar days behind the cell (for per-day averages). */
function value(a, measure, denom) {
  if (!a || !a.n) return 0;
  if (measure === "trips") return a.n;
  if (measure === "perday") return denom ? a.n / denom : 0;
  return a.s / a.n;   // avgdur
}
/** Constraints a split adds to the day count (a weekend series only has weekend days, etc.). */
const splitDays = (split, key) => (split === "day" ? { dt: key } : split === "month" ? { m: key } : {});

// ---------------------------------------------------------------- trend
export const trend = {
  id: "trend", name: "Trips over time", group: "Time",
  controls: [
    { key: "view", label: "View", options: [["timeline", "Timeline"], ["compare", "Compare months"]] },
    { key: "measure", label: "Show", options: measureOptions(["trips", "avgdur"]) },
    { key: "split", label: "Split by", options: SPLITS.filter(s => ["none", "user", "bike"].includes(s[0])), when: o => o.view === "timeline" },
  ],
  defaults: { view: "timeline", measure: "trips", split: "user" },
  title: o => (o.measure === "avgdur" ? "Average trip duration per day" : "Trips per day"),
  sub: o => o.view === "compare" ? "One line per month, lined up by day of month" : "Selected months side by side; shaded columns are weekends",
  source: "hub/trips_cube.csv",
  render(body, o, ctx) {
    const F = state.F, M = MEASURES[o.measure];
    const months = D.months.filter(m => F.months.has(m));
    const dayOK = d => F.day === "all" || d.dt === F.day;
    if (o.view === "compare") {
      const agg = cubeAgg(F, r => r.date, "none", { day: true });
      const series = months.map(m => ({ key: m, label: monthShort(m), color: colorOf("month", m), dash: dashOf("month", m),
        points: D.calendar.filter(d => d.m === m).map(d => ({ x: d.day, y: dayOK(d) ? value(agg.get(d.date)?.get("all"), o.measure) : null, d })) }));
      legend(ctx.legend, series, "line");
      lineChart(body, { width: ctx.width, height: ctx.height, label: "Trips per day by month", xDomain: [1, 31], xValues: d3.range(1, 32), series,
        xTicks: [1, 5, 10, 15, 20, 25, 30].map(x => ({ x, label: x })), yFmt: M.axis,
        tip: xv => {
          const rows = series.map(s => { const p = s.points.find(q => q.x === xv); return p && p.y != null ? [`${s.label} ${xv} (${WD[p.d.wd]})`, M.fmt(p.y), s.color] : null; }).filter(Boolean);
          return rows.length ? tipHTML(`Day ${xv}`, rows) : null;
        } });
      return;
    }
    // timeline: months laid end to end with a small gap, so four separate months use the full width
    const series = seriesFor(o.split, F), agg = cubeAgg(F, r => r.date, o.split, { day: true });
    const pos = new Map(), ticks = [], shade = []; let i = 0;
    months.forEach((m, k) => {
      if (k) i += 3;
      D.calendar.filter(d => d.m === m).forEach(d => {
        pos.set(d.date, { x: i, d });
        if (d.day === 1) ticks.push({ x: i, label: monthShort(m), strong: true, anchor: "start" });
        if (d.day === 15) ticks.push({ x: i, label: "15" });
        if (d.dt === "weekend") shade.push(i);
        i++;
      });
    });
    const P = [...pos.values()];
    series.forEach(s => { s.points = P.map(({ x, d }) => ({ x, y: dayOK(d) ? value(agg.get(d.date)?.get(s.key), o.measure) : null, d })); });
    legend(ctx.legend, series, "line");
    const mk = state.mark?.d && P.find(p => p.d.date === state.mark.d);
    lineChart(body, { width: ctx.width, height: ctx.height, label: "Trips per day", xDomain: [0, Math.max(1, i - 1)], xValues: P.map(p => p.x),
      series, xTicks: ticks, shade, yFmt: M.axis, mark: mk ? { x: mk.x, label: d3.timeFormat("%a %b %-d")(new Date(mk.d.date + "T00:00")) } : null,
      tip: xv => {
        const p = P.find(q => q.x === xv); if (!p || !dayOK(p.d)) return null;
        const rows = series.map(s => [s.label, M.fmt(s.points.find(q => q.x === xv).y), series.length > 1 ? s.color : null]);
        const tot = o.measure === "trips" && series.length > 1 ? ["Total", fmt.int(d3.sum(series, s => s.points.find(q => q.x === xv).y || 0))] : null;
        return tipHTML(d3.timeFormat("%a %b %-d, %Y")(new Date(p.d.date + "T00:00")), rows, tot);
      } });
  },
};

// ---------------------------------------------------------------- shared bar renderer for hour / weekday / month
function timeBars(body, o, ctx, { cats, xOf, catLabel, tickEvery, dayC, tipTitle, label, onClick, annotate, isDim, group, mark = null }) {
  const F = state.F, M = MEASURES[o.measure], series = seriesFor(o.split, F);
  legend(ctx.legend, series);
  let value2;
  if (o.measure === "median") {
    const hists = new Map(cats.map(c => [c, histograms(F, o.split, {}, r => xOf(r) === c)]));
    value2 = (c, k) => quantile(hists.get(c).get(k) || [], 0.5) || 0;
  } else {
    const agg = cubeAgg(F, xOf, o.split);
    value2 = (c, k) => value(agg.get(c)?.get(k), o.measure, countDays(F, { ...dayC(c), ...splitDays(o.split, k) }));
  }
  barChart(body, { width: ctx.width, height: ctx.height || 260, label, cats, catLabel, tickEvery, series, value: value2, mark,
    // per-day averages of different months or day types don't add up, so those sit side by side
    mode: M.additive && !group && !(o.measure === "perday" && (o.split === "month" || o.split === "day")) ? "stack" : "group", yFmt: M.axis, valueFmt: M.fmt, tipTitle, onClick, isDim,
    annotate: annotate && M.additive ? annotate : null,
    hint: o.measure === "perday" ? "Average over the matching days in the selection" : "" });
}

export const hourly = {
  id: "hourly", name: "Hour of day", group: "Time",
  controls: [
    { key: "measure", label: "Show", options: measureOptions(["trips", "perday", "avgdur"]) },
    { key: "split", label: "Split by", options: SPLITS },
  ],
  defaults: { measure: "trips", split: "user" },
  title: o => (o.measure === "avgdur" ? "Average trip duration by hour of day" : "Trips by hour of day"),
  sub: o => (o.measure === "perday" ? "Average trips started in each hour on one day" : "By the hour the trip started"),
  source: "hub/trips_cube.csv",
  render(body, o, ctx) {
    timeBars(body, o, ctx, { cats: d3.range(24), xOf: r => r.h, catLabel: hourLabel, tickEvery: ctx.width < 520 ? 6 : 3, dayC: () => ({}),
      tipTitle: hourRange, label: "Trips by hour of day", annotate: h => `Peak ${hourLabel(h)}`, mark: state.mark?.h ?? null });
  },
};

export const weekday = {
  id: "weekday", name: "Day of week", group: "Time",
  controls: [
    { key: "measure", label: "Show", options: measureOptions(["perday", "trips", "avgdur"]) },
    { key: "split", label: "Split by", options: SPLITS.filter(s => s[0] !== "day") },
  ],
  defaults: { measure: "perday", split: "user" },
  title: o => (o.measure === "avgdur" ? "Average trip duration by day of week" : "Trips by day of week"),
  sub: o => (o.measure === "perday" ? "Average per day, so a month with five Mondays doesn't look busier" : "Totals depend on how many of each weekday the months have"),
  source: "hub/trips_cube.csv",
  render(body, o, ctx) {
    timeBars(body, o, ctx, { cats: d3.range(7), xOf: r => r.wd, catLabel: w => WD[w], dayC: wd => ({ wd }),
      tipTitle: w => `${WD_LONG[w]}s (${countDays(state.F, { wd: w })} in selection)`, label: "Trips by day of week",
      isDim: w => state.F.day !== "all" && (w >= 5 ? "weekend" : "weekday") !== state.F.day,
      onClick: w => toggleDim("day", w >= 5 ? "weekend" : "weekday"), mark: state.mark?.wd ?? null });
  },
};

export const monthly = {
  id: "monthly", name: "By month", group: "Time",
  controls: [
    { key: "measure", label: "Show", options: measureOptions(["trips", "perday", "avgdur", "median"]) },
    { key: "split", label: "Split by", options: SPLITS.filter(s => s[0] !== "month") },
  ],
  defaults: { measure: "trips", split: "user" },
  title: o => `${MEASURES[o.measure].short} by month`,
  sub: () => "Click a month to show only that month",
  source: "hub/trips_cube.csv, hub/duration_bins.csv",
  render(body, o, ctx) {
    const cats = D.months.filter(m => state.F.months.has(m));
    if (!cats.length) return empty(body, "No months selected.");
    timeBars(body, o, ctx, { cats, xOf: r => r.m, catLabel: monthShort, dayC: m => ({ m }),
      tipTitle: m => monthLong(m), label: "Trips by month", group: true, onClick: m => toggleDim("months", m), mark: state.mark?.m ?? null });
  },
};

// ---------------------------------------------------------------- key facts (side panel of the Demand view)
export const demandfacts = {
  id: "demandfacts", name: "Key facts", group: "Time",
  controls: [], defaults: {},
  title: () => "Key facts",
  sub: () => "Averages per day under the current filters",
  source: "hub/trips_cube.csv",
  render(body) {
    const F = state.F, perDay = (n, d) => (d ? n / d : 0);
    const hours = cubeAgg(F, r => r.h, "none"), nAll = countDays(F);
    const hv = h => perDay(hours.get(h)?.get("all")?.n || 0, nAll);
    const peak = d3.greatest(d3.range(24), hv);
    const quiet = d3.least(d3.range(6, 22), hv);   // quietest daytime hour: a window for field work
    const wd = cubeAgg(F, r => r.wd, "none"), wdv = w => perDay(wd.get(w)?.get("all")?.n || 0, countDays(F, { wd: w }));
    const dows = d3.range(7).filter(w => countDays(F, { wd: w }));
    const dt = cubeAgg(F, r => r.dt, "none"), dtv = k => perDay(dt.get(k)?.get("all")?.n || 0, countDays(F, { dt: k }));
    const days = cubeAgg(F, r => r.date, "none"), dayList = [...days.keys()];
    const dv = k => days.get(k)?.get("all")?.n || 0, dfmt = k => d3.timeFormat("%a %b %-d")(new Date(k + "T00:00"));
    const mo = cubeAgg(F, r => r.m, "none"), months = D.months.filter(m => F.months.has(m) && countDays(F, { m }));
    const mv = m => perDay(mo.get(m)?.get("all")?.n || 0, countDays(F, { m }));
    if (!dayList.length) return empty(body, "No trips match these filters.");
    const facts = [
      ["Trips per day", fmt.dec(perDay(d3.sum(dayList, dv), nAll))],
      ["Busiest hour", `${hourRange(peak)} · ${fmt.dec(hv(peak))} trips`],
      ["Quietest daytime hour", `${hourRange(quiet)} · ${fmt.dec(hv(quiet))} trips`],
      ...(F.day === "all" ? [["Weekday vs weekend", `${fmt.dec(dtv("weekday"))} vs ${fmt.dec(dtv("weekend"))} a day`]] : []),
      ...(dows.length > 1 ? [["Busiest / quietest weekday", `${WD[d3.greatest(dows, wdv)]} ${fmt.dec(wdv(d3.greatest(dows, wdv)))} · ${WD[d3.least(dows, wdv)]} ${fmt.dec(wdv(d3.least(dows, wdv)))}`]] : []),
      ["Busiest day", `${dfmt(d3.greatest(dayList, dv))} · ${fmt.int(dv(d3.greatest(dayList, dv)))}`],
      ["Quietest day", `${dfmt(d3.least(dayList, dv))} · ${fmt.int(dv(d3.least(dayList, dv)))}`],
      ...(months.length > 1 ? [["Busiest / quietest month", `${monthShort(d3.greatest(months, mv))} ${fmt.dec(mv(d3.greatest(months, mv)))} · ${monthShort(d3.least(months, mv))} ${fmt.dec(mv(d3.least(months, mv)))} a day`]] : []),
    ];
    body.innerHTML = `<div class="facts">${facts.map(([k, v]) => `<div class="fact"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>`;
  },
};
