// Overview: a one-screen summary. One card per workspace (Demand, Riders, Rebalancing, Routes) and a Highlights card
// of plain-language findings. Every number and name here is a drill-down link (js/drill.js): clicking it opens the
// chart that shows it, with the same filters and the thing selected or marked. Everything follows the filters.

import { D, pass, cubeAgg, countDays, histograms, quantile, topRoutes, stationFlow, stationName, isLocal, stationTotals } from "../data.js";
import { fmt, hourLabel, monthShort, monthLong, BANDS, WD } from "../theme.js";
import { state } from "../state.js";
import { lineChart, tipHTML, empty, esc } from "../ui.js";
import { to, wireLinks } from "../drill.js";

const short = id => stationName(id).replace(/ - .*$/, "");
/** Short names, or the full name where two of the listed stations would read the same. */
const namer = ids => { const c = d3.rollup(ids, v => new Set(v).size, short); return id => (c.get(short(id)) > 1 ? stationName(id) : short(id)); };
const dayFmt = d => d3.timeFormat("%a %b %-d")(new Date(d + "T00:00"));
const one = d3.format(",.1f");
/** A clickable summary number: label, value, small print, and where it leads. */
const stat = (go, label, value, sub = "", title = "") =>
  `<button type="button" class="ov-stat" data-go="${esc(go)}" title="${esc(title || `Open the detail behind ${label.toLowerCase()}`)}">`
  + `<span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}<i aria-hidden="true">›</i></button>`;
const open = (go, label) => `<button type="button" class="ov-open" data-go="${esc(go)}">${esc(label)} ›</button>`;
/** An inline link inside a sentence. */
const link = (go, text, title) => `<button type="button" class="go" data-go="${esc(go)}" title="${esc(title)}">${esc(text)}</button>`;
const total = agg => { let n = 0; for (const row of agg.values()) for (const a of row.values()) n += a.n; return n; };

/** Shared numbers for the cards (computed once per draw of each card; the tables are small). */
function demandNumbers(F) {
  const days = countDays(F) || 1, n = total(cubeAgg(F, () => "x", "none"));
  const hours = cubeAgg(F, r => r.h, "none"), hv = h => hours.get(h)?.get("all")?.n || 0;
  const peak = d3.greatest(d3.range(24), hv);
  const byDay = cubeAgg(F, r => r.date, "none"), dv = d => byDay.get(d)?.get("all")?.n || 0, dates = [...byDay.keys()].sort();
  const busiest = d3.greatest(dates, dv);
  const mo = cubeAgg(F, r => r.m, "none"), months = D.months.filter(m => F.months.has(m) && countDays(F, { m }));
  const mv = m => (mo.get(m)?.get("all")?.n || 0) / countDays(F, { m });
  const dt = cubeAgg(F, r => r.dt, "none"), dtv = k => (dt.get(k)?.get("all")?.n || 0) / (countDays(F, { dt: k }) || 1);
  return { n, days, perDay: n / days, peak, peakPerDay: hv(peak) / days, peakShare: hv(peak) / (n || 1), dates, dv, busiest,
    months, mv, topMonth: d3.greatest(months, mv), lowMonth: d3.least(months, mv), wkday: dtv("weekday"), wkend: dtv("weekend") };
}
function riderNumbers(F) {
  const ign = { user: true }, tot = cubeAgg(F, () => "x", "user", ign).get("x") || new Map();
  const hists = histograms(F, "user", ign), wk = cubeAgg(F, r => r.dt, "user", ign);
  const bike = cubeAgg({ ...F, bike: "all" }, r => r.b, "user", { ...ign, bike: true });
  const hours = cubeAgg(F, r => r.h, "user", ign);
  const all = d3.sum(["member", "casual"], g => tot.get(g)?.n || 0) || 1;
  const g = k => {
    const a = tot.get(k) || { n: 0, s: 0 };
    const e = bike.get("electric")?.get(k)?.n || 0, c = bike.get("classic")?.get(k)?.n || 0;
    return { n: a.n, share: a.n / all, avg: a.s / (a.n || 1), med: quantile(hists.get(k) || [], .5),
      wk: (wk.get("weekend")?.get(k)?.n || 0) / (a.n || 1), ebike: e / ((e + c) || 1),
      peak: d3.greatest(d3.range(24), h => hours.get(h)?.get(k)?.n || 0) };
  };
  return { member: g("member"), casual: g("casual") };
}
const flowAt = (F, band) => [...stationFlow(F, BANDS[band].hours).entries()].filter(([id]) => isLocal(id) && D.st.has(id));

// ---------------------------------------------------------------- Demand
export const ovdemand = {
  id: "ovdemand", name: "Demand summary", group: "Overview", controls: [], defaults: {},
  title: () => "Demand", sub: () => "How busy the system is. Click any number or day for the detail",
  source: "hub/trips_cube.csv",
  render(body, o, ctx) {
    const F = state.F, d = demandNumbers(F);
    if (!d.n) return empty(body, "No trips match these filters.");
    const stats = [
      stat("demand", "Trips per day", fmt.dec(d.perDay), `${fmt.int(d.n)} trips over ${d.days} days`),
      stat(`hour|${d.peak}`, "Busiest hour", hourLabel(d.peak), `${fmt.pct(d.peakShare)} of trips start then`),
      stat(`day|${d.busiest}`, "Busiest day", dayFmt(d.busiest), `${fmt.int(d.dv(d.busiest))} trips`),
      d.months.length > 1 ? stat(`month|${d.topMonth}`, "Busiest month", monthShort(d.topMonth), `${fmt.dec(d.mv(d.topMonth))} trips a day`)
        : stat("weekday", "Weekday vs weekend", `${fmt.dec(d.wkday)} / ${fmt.dec(d.wkend)}`, "trips a day"),
    ];
    body.classList.add("ov-body");
    body.innerHTML = `<div class="ov-stats">${stats.join("")}</div><div class="ov-chart"></div>${open("demand", "Open Demand")}`;
    const chart = body.querySelector(".ov-chart");
    const h = ctx.height - body.querySelector(".ov-stats").offsetHeight - body.querySelector(".ov-open").offsetHeight - 14;
    if (h < 70) { chart.remove(); wireLinks(body); return; }   // too short for a readable line: the numbers are enough
    const xs = d.dates.map((_, i) => i), ticks = [];
    d.dates.forEach((dt, i) => { if (dt.endsWith("-01")) ticks.push({ x: i, label: monthShort(dt.slice(0, 7)), strong: true, anchor: "start" }); });
    lineChart(chart, { width: ctx.width, height: h, label: "Trips per day", xDomain: [0, Math.max(1, xs.length - 1)], xValues: xs, xTicks: ticks,
      series: [{ key: "all", label: "Trips", color: "var(--c-member)", points: d.dates.map((dt, i) => ({ x: i, y: d.dv(dt) })) }],
      yFmt: fmt.si, tip: i => tipHTML(dayFmt(d.dates[i]), [["Trips", fmt.int(d.dv(d.dates[i]))]], null, "Click to open this day in Demand"),
      onClick: i => to.day(d.dates[i]) });
    wireLinks(body);
  },
};

// ---------------------------------------------------------------- Riders
export const ovriders = {
  id: "ovriders", name: "Riders summary", group: "Overview", controls: [], defaults: {},
  title: () => "Riders", sub: () => "Members vs casual riders. Click a row for the chart behind it",
  source: "hub/trips_cube.csv, hub/duration_bins.csv",
  render(body) {
    const r = riderNumbers(state.F);
    if (!r.member.n && !r.casual.n) return empty(body, "No trips match these filters.");
    const rows = [
      ["share", "Share of trips", g => fmt.pct(g.share), "Mix by month (share of each group)"],
      ["length", "Median trip", g => fmt.min(g.med), "Trip length histogram"],
      ["length", "Average trip", g => fmt.min(g.avg), "Trip length histogram"],
      ["rhythm", "Busiest hour", g => (g.n ? hourLabel(g.peak) : "–"), "When each group rides, hour by hour"],
      ["week", "Weekend share", g => fmt.pct(g.wk), "Day × hour pattern of each group"],
      ["riders", "E-bike share", g => fmt.pct(g.ebike), "Trip length and summary by group"],
    ];
    const out = g => (state.F.user !== "all" && state.F.user !== g ? " dimmed" : "");
    body.classList.add("ov-body");
    body.innerHTML = `<table class="tbl ov-tbl"><thead><tr><th></th>`
      + `<th class="${out("member")}"><span class="ov-g"><i class="sw" style="background:var(--c-member)"></i>Member</span></th>`
      + `<th class="${out("casual")}"><span class="ov-g"><i class="sw" style="background:var(--c-casual)"></i>Casual</span></th><th></th></tr></thead><tbody>`
      + rows.map(([go, l, f, t]) => `<tr class="click" data-go="${go}" title="Open: ${esc(t)}"><td>${esc(l)}</td>`
        + `<td class="${out("member")}">${f(r.member)}</td><td class="${out("casual")}">${f(r.casual)}</td><td class="arrow">›</td></tr>`).join("")
      + `</tbody></table>${open("riders", "Open Riders")}`;
    wireLinks(body);
  },
};

// ---------------------------------------------------------------- Rebalancing
export const ovrebal = {
  id: "ovrebal", name: "Rebalancing summary", group: "Overview", controls: [], defaults: {},
  title: () => "Rebalancing", sub: () => "Where bikes run out or pile up. Click a station to see its day",
  source: "hub/station_hourly.csv",
  render(body, o, ctx) {
    const F = state.F, all = flowAt(F, "all"), am = flowAt(F, "am"), k = Math.max(2, Math.min(8, Math.floor((ctx.height - 180) / 30)));
    if (!all.length) return empty(body, "No stations match these filters.");
    const drain = rows => d3.sum(rows, ([, a]) => Math.max(0, a.net));
    const lose = [...all].sort((a, b) => b[1].net - a[1].net).slice(0, k).filter(([, a]) => a.net > 0);   // as many as fit
    const gain = [...all].sort((a, b) => a[1].net - b[1].net).slice(0, k).filter(([, a]) => a.net < 0);
    const nm = namer([...lose, ...gain].map(([id]) => id));
    const row = ([id, a], gaining) => `<button type="button" class="ov-row" data-go="station|${esc(id)}|${gaining}" title="See how ${esc(nm(id))} changes through the day">`
      + `<span>${esc(nm(id))}</span><b class="${gaining ? "gain" : "lose"}">${gaining ? "+" : "−"}${one(Math.abs(a.net))}</b><i aria-hidden="true">›</i></button>`;
    body.classList.add("ov-body");
    body.innerHTML = `<div class="ov-stats">`
      + stat("rebalMap|all", "Bikes drained per day", one(drain(all)), `${all.filter(([, a]) => a.net >= 1).length} stations lose ≥1 a day`, "Open the net flow map, all day")
      + stat("rebalMap|am", "Drained 6–10 AM", one(drain(am)), `${am.filter(([, a]) => a.net >= 1).length} stations lose ≥1 a day`, "Open the net flow map for the morning peak")
      + `</div><div class="ov-cols"><div><h4>Losing most <small>bikes / day</small></h4>${lose.map(x => row(x, false)).join("") || `<p class="muted">None</p>`}</div>`
      + `<div><h4>Gaining most <small>bikes / day</small></h4>${gain.map(x => row(x, true)).join("") || `<p class="muted">None</p>`}</div></div>`
      + open("rebalMap|all", "Open Rebalancing");
    wireLinks(body);
  },
};

// ---------------------------------------------------------------- Routes
export const ovroutes = {
  id: "ovroutes", name: "Routes summary", group: "Overview", controls: [], defaults: {},
  title: () => "Routes", sub: () => "The busiest station-to-station trips. Click a route to see it on the map",
  source: "hub/routes.csv, hub/station_activity.csv",
  render(body, o, ctx) {
    const F = state.F, top = topRoutes(F, 10), top5 = top.slice(0, Math.max(3, Math.min(10, Math.floor((ctx.height - 140) / 31))));
    if (!top.length) return empty(body, "No routes match these filters.");
    const nm = namer(top5.flatMap(r => [r.s, r.e]));
    let n = 0; for (const r of D.routes) if (r.s !== r.e && pass(r, F)) n += r.n;
    const st = [...stationTotals(F).entries()].filter(([id]) => isLocal(id));
    const busiest = d3.greatest(st, ([, a]) => a.dep);
    body.classList.add("ov-body");
    body.innerHTML = `<div class="ov-stats">`
      + stat("routes", "Trips on the top 10 routes", fmt.pct(d3.sum(top, r => r.n) / (n || 1)), `of ${fmt.int(n)} station-to-station trips`, "Open the route map")
      + (busiest ? stat("topStations", "Busiest station", short(busiest[0]), `${fmt.int(busiest[1].dep)} departures`, "Open the busiest stations ranking") : "")
      + `</div><div class="ov-list">${top5.map((r, i) => `<button type="button" class="ov-row" data-go="route|${esc(r.key)}" title="Show this route on the map, with its trips by hour">`
        + `<span><em>${i + 1}</em>${esc(nm(r.s))} → ${esc(nm(r.e))}</span><b>${fmt.int(r.n)}</b><i aria-hidden="true">›</i></button>`).join("")}</div>`
      + open("routes", "Open Routes");
    wireLinks(body);
  },
};

// ---------------------------------------------------------------- Highlights
export const ovhighlights = {
  id: "ovhighlights", name: "Highlights", group: "Overview", controls: [], defaults: {},
  title: () => "Highlights", sub: () => "What stands out in the current selection. Underlined parts open the detail",
  source: "all hub tables",
  render(body) {
    const F = state.F, d = demandNumbers(F);
    if (!d.n) return empty(body, "No trips match these filters.");
    const out = [];
    out.push(`Trips peak at ${link(`hour|${d.peak}`, hourLabel(d.peak), "Open trips by hour of day")}: ${fmt.dec(d.peakPerDay)} trips start in that hour on an average day.`);
    if (F.day === "all" && d.wkday && d.wkend)
      out.push(`${link("weekday", d.wkday >= d.wkend ? "Weekdays" : "Weekends", "Open trips by day of week")} are busier: ${fmt.dec(d.wkday)} trips a day on weekdays vs ${fmt.dec(d.wkend)} on weekends.`);
    if (d.months.length > 1)
      out.push(`${link(`month|${d.topMonth}`, monthLong(d.topMonth), "Open trips by month")} is the busiest month (${fmt.dec(d.mv(d.topMonth))} trips a day); ${link(`month|${d.lowMonth}`, monthLong(d.lowMonth), "Open trips by month")} the quietest (${fmt.dec(d.mv(d.lowMonth))}).`);
    const r = riderNumbers(F);
    if (r.member.n && r.casual.n) {
      out.push(`Casual riders make ${link("share", fmt.pct(r.casual.share) + " of trips", "Open the group mix by month")}, and their trips are longer: median ${link("length", `${fmt.min(r.casual.med)} vs ${fmt.min(r.member.med)}`, "Open the trip length histogram")} for members.`);
      if (Math.abs(r.casual.wk - r.member.wk) > .05)
        out.push(`${fmt.pct(r.casual.wk)} of casual trips are on weekends, against ${fmt.pct(r.member.wk)} for members (${link("week", "day × hour pattern", "Open the day × hour heatmaps")}).`);
    }
    const am = flowAt(F, "am"), gain = d3.least(am, ([, a]) => a.net), lose = d3.greatest(am, ([, a]) => a.net);
    if (gain && lose && gain[1].net < -1 && lose[1].net > 1)
      out.push(`In the morning peak (6–10 AM) ${link(`station|${gain[0]}|true|am`, short(gain[0]), "See this station through the day")} gains ${one(-gain[1].net)} bikes a day and ${link(`station|${lose[0]}|false|am`, short(lose[0]), "See this station through the day")} loses ${one(lose[1].net)}.`);
    const top = topRoutes(F, 10);
    if (top.length) {
      const hub = d3.greatest(d3.rollups(top.flatMap(t => [t.s, t.e]), v => v.length, x => x), ([, c]) => c);
      out.push(`The most common route is ${link(`route|${top[0].key}`, `${short(top[0].s)} → ${short(top[0].e)}`, "Show it on the route map")} (${fmt.int(top[0].n)} trips)`
        + (hub && hub[1] >= 3 ? `; ${hub[1]} of the top ${top.length} routes start or end at ${esc(short(hub[0]))}.` : "."));
    }
    body.classList.add("ov-body");
    body.innerHTML = `<ul class="ov-hl">${out.map(t => `<li>${t}</li>`).join("")}</ul>`;
    wireLinks(body);
  },
};
