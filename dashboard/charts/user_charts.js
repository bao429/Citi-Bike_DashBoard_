const C = { member: "#2563eb", casual: "#ea7a1c" };
const TYPES = ["member", "casual"];
const LABEL = { member: "Member", casual: "Casual" };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const NUM = new Set(["trips", "total_duration_min", "bin_start_min", "weekday", "hour", "n_days"]);
const fmt = d3.format(",");
const hh = h => String(h).padStart(2, "0") + ":00";

const tip = d3.select("body").append("div").attr("class", "tip");
const showTip = (e, html) => tip.html(html).style("opacity", 1).style("left", e.pageX + 12 + "px").style("top", e.pageY + 12 + "px");
const hideTip = () => tip.style("opacity", 0);

const okMonth = (s, d) => s.month === "all" || d.month === s.month;
const okDay = (s, d) => s.dayType === "all" || d.day_type === s.dayType;
const okWd = (s, wd) => s.dayType === "all" || (s.dayType === "weekend") === (wd >= 6);
const okBike = (s, d) => s.bikeType === "all" || d.rideable_type === s.bikeType;
const dim = (s, t) => (s.memberType === "all" || s.memberType === t ? 1 : 0.3);

function svgIn(sel, w, h) {
    const el = d3.select(sel);
    el.selectAll("*").remove();
    return el.append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("role", "img").style("width", "100%").style("height", "auto");
}

export async function loadUserData(base = "../data/processed/summary/") {
    const row = r => { for (const k in r) if (NUM.has(k)) r[k] = +r[k]; return r; };
    const [summary, hist, dowHour, wdays] = await Promise.all(
        ["user_type_summary", "duration_hist", "dow_hour", "weekday_counts"].map(n => d3.csv(`${base}${n}.csv`, row)));
    return { summary, hist, dowHour, wdays };
}

// quantile from a 1-minute histogram: bins = [[start, count]] sorted, linear inside the bin
function quantile(bins, n, p) {
    const target = p * n;
    let cum = 0;
    for (const [b, c] of bins) {
        if (cum + c >= target) return b + (c ? (target - cum) / c : 0);
        cum += c;
    }
  return bins.length ? bins.at(-1)[0] + 1 : 0;
}
  
function stats(data, s) {
  const out = {};
  for (const t of TYPES) {
    const base = d => d.member_type === t && okMonth(s, d) && okDay(s, d) && okBike(s, d);
    const sumRows = data.summary.filter(base);
    const trips = d3.sum(sumRows, d => d.trips), dur = d3.sum(sumRows, d => d.total_duration_min);
    const bins = [...d3.rollup(data.hist.filter(base), v => d3.sum(v, d => d.trips), d => d.bin_start_min)].sort((a, b) => a[0] - b[0]);
    const q = p => quantile(bins, trips, p);
    const q1 = q(0.25), q3 = q(0.75), p99 = q(0.99), fence = q3 + 1.5 * (q3 - q1);
    const byHour = d3.rollup(
      data.dowHour.filter(d => d.member_type === t && okMonth(s, d) && okWd(s, d.weekday)),
      v => d3.sum(v, d => d.trips), d => d.hour);
    const top = [...byHour].sort((a, b) => b[1] - a[1])[0];
    out[t] = {
      trips, mean: trips ? dur / trips : 0, med: q(0.5), q1, q3, p99,
      lo: Math.max(bins[0]?.[0] ?? 0, q1 - 1.5 * (q3 - q1)),
      hi: Math.min(fence, p99, (bins.at(-1)?.[0] ?? 0) + 1),
      beyond: trips ? d3.sum(bins.filter(b => b[0] >= fence), b => b[1]) / trips : 0,
      busiest: top ? hh(top[0]) : "–",
    };
  }
  return out;
}

// KPI + summary table
function renderKpi(st, s) {
  const sel = TYPES.filter(t => s.memberType === "all" || s.memberType === t);
  const trips = d3.sum(sel, t => st[t].trips), dur = d3.sum(sel, t => st[t].mean * st[t].trips);
  const all = d3.sum(TYPES, t => st[t].trips) || 1;
  d3.select("#kpi-trips").text(fmt(trips));
  d3.select("#kpi-avg").text(trips ? (dur / trips).toFixed(1) + " min" : "–");
  d3.select("#kpi-share").text((100 * st.member.trips / all).toFixed(1) + "%");
  d3.select("#summary-body").selectAll("tr").data(TYPES).join("tr")
    .style("opacity", t => dim(s, t))
    .html(t => `<td><span class="dot" style="background:${C[t]}"></span>${LABEL[t]}</td><td>${fmt(st[t].trips)}</td>` +
      `<td>${st[t].mean.toFixed(1)}</td><td>${st[t].med.toFixed(1)}</td><td>${st[t].busiest}</td>`);
}

// rides by user type
// rides by user type - vertical bar chart
function renderBar(sel, st, s) {
  const W = 420, H = 300, m = { t: 30, r: 20, b: 0, l: 55 };
  const svg = svgIn(sel, W, H);

  const total = d3.sum(TYPES, t => st[t].trips) || 1;
  const maxTrips = d3.max(TYPES, t => st[t].trips) || 1;

  // X axis: user type
  const x = d3.scaleBand(TYPES, [m.l, W - m.r])
    .padding(0.35);

  // Y axis: number of rides
  const y = d3.scaleLinear(
    [0, maxTrips * 1.15],
    [H - m.b, m.t]
  ).nice(5);

  const pct = t => (100 * st[t].trips / total).toFixed(1);

  // X axis
  svg.append("g")
    .attr("transform", `translate(0,${H - m.b})`)
    .call(d3.axisBottom(x)
      .tickFormat(t => LABEL[t])
      .tickSize(0))
    .call(g => g.select(".domain").attr("stroke", "#ccc"));

  // Y axis
  svg.append("g")
    .attr("transform", `translate(${m.l},0)`)
    .call(d3.axisLeft(y).ticks(5, "~s"))
    .call(g => g.select(".domain").remove());

  // Horizontal grid lines
  svg.append("g")
    .attr("class", "grid-lines")
    .attr("transform", `translate(${m.l},0)`)
    .call(
      d3.axisLeft(y)
        .ticks(5)
        .tickSize(-(W - m.l - m.r))
        .tickFormat("")
    )
    .call(g => g.select(".domain").remove())
    .call(g => g.selectAll("line")
      .attr("stroke", "#e5e7eb")
      .attr("stroke-dasharray", "3,3"));

  // Bars
  const g = svg.selectAll(".bar")
    .data(TYPES)
    .join("g")
    .attr("opacity", t => dim(s, t));

  g.append("rect")
    .attr("x", t => x(t))
    .attr("y", t => y(st[t].trips))
    .attr("width", x.bandwidth())
    .attr("height", t => y(0) - y(st[t].trips))
    .attr("fill", t => C[t])
    .on("mousemove", (e, t) => showTip(e,
      `<b>${LABEL[t]}</b><br>${fmt(st[t].trips)} rides<br>${pct(t)}% of rides`))
    .on("mouseleave", hideTip);

  // Value labels
  g.append("text")
    .attr("x", t => x(t) + x.bandwidth() / 2)
    .attr("y", t => y(st[t].trips) - 7)
    .attr("text-anchor", "middle")
    .attr("font-size", 11)
    .attr("fill", "currentColor")
    .text(t => `${fmt(st[t].trips)} (${pct(t)}%)`);
}

// trip duration distribution (histogram / cumulative)
function renderDist(sel, data, st, s) {
  const W = 420, H = 300, m = { t: 14, r: 14, b: 40, l: 46 }, cdf = s.distMode === "cdf", X = cdf ? 60 : 30;
  const svg = svgIn(sel, W, H), pr = {};
  for (const t of TYPES) {
    const rows = data.hist.filter(d => d.member_type === t && okMonth(s, d) && okDay(s, d) && okBike(s, d));
    const n = d3.sum(rows, d => d.trips), by = d3.rollup(rows, v => d3.sum(v, d => d.trips), d => d.bin_start_min);
    const p = d3.range(X).map(k => (n ? 100 * (by.get(k) ?? 0) / n : 0));
    pr[t] = { n, p, cum: d3.cumsum(p), tail: n ? Math.max(0, 100 - d3.sum(p)) : 0,
      over30: n ? 100 * d3.sum(rows.filter(d => d.bin_start_min >= 30), d => d.trips) / n : 0 };
  }
  const x = d3.scaleLinear([0, cdf ? X : X + 1], [m.l, W - m.r]);
  const yMax = cdf ? 100 : d3.max(TYPES, t => Math.max(d3.max(pr[t].p) ?? 0, pr[t].tail)) * 1.1 || 10;
  const y = d3.scaleLinear([0, yMax], [H - m.b, m.t]);
  svg.append("g").attr("transform", `translate(0,${H - m.b})`)
    .call(d3.axisBottom(x).tickValues(d3.range(0, X + 1, cdf ? 10 : 5)).tickFormat(k => (!cdf && k === X ? X + "+" : k)));
  svg.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(v => v + "%"));
  svg.append("text").attr("x", (m.l + W - m.r) / 2).attr("y", H - 6).attr("text-anchor", "middle").text("Trip duration (min)");
  svg.append("text").attr("transform", "rotate(-90)").attr("x", -H / 2).attr("y", 12).attr("text-anchor", "middle")
    .text(cdf ? "% of rides shorter than x" : "% of the group's rides");
  TYPES.forEach((t, i) => {
    const d = pr[t];
    if (!d.n) return;
    const g = svg.append("g").attr("opacity", dim(s, t));
    if (cdf) {
      const points = [
        [0, 0],
        ...Array.from(d.cum, (v, k) => [k + 1, v]),
        [X, 100]
      ];

      g.append("path")
        .datum(points)
        .attr("fill", "none")
        .attr("stroke", C[t])
        .attr("stroke-width", 2.5)
        .attr("d", d3.line()
          .curve(d3.curveStepAfter)
          .x(q => x(q[0]))
          .y(q => y(q[1]))
        );
    } else {
      const pts = d3.range(X + 1).map(k => [k, d.p[Math.min(k, X - 1)]]);
      g.append("path").datum(pts).attr("fill", C[t]).attr("fill-opacity", 0.22)
        .attr("d", d3.area().curve(d3.curveStepAfter).x(q => x(q[0])).y0(y(0)).y1(q => y(q[1])));
      g.append("path").datum(pts).attr("fill", "none").attr("stroke", C[t]).attr("stroke-width", 2)
        .attr("d", d3.line().curve(d3.curveStepAfter).x(q => x(q[0])).y(q => y(q[1])));
      const bw = (x(X + 1) - x(X)) / 2;   // "30+" bucket, one half-width bar per group
      g.append("rect").attr("x", x(X) + i * bw).attr("y", y(d.tail)).attr("width", bw).attr("height", y(0) - y(d.tail))
        .attr("fill", C[t]).attr("fill-opacity", 0.6);
    }
    const mx = x(Math.min(st[t].med, X));
    g.append("line").attr("x1", mx).attr("x2", mx).attr("y1", m.t).attr("y2", H - m.b).attr("stroke", C[t]).attr("stroke-dasharray", "4 3");
    g.append("text").attr("x", mx + 4).attr("y", m.t + 10 + i * 12).text(`median ${st[t].med.toFixed(1)} min`);
  });
  const pct = v => (v == null ? "–" : v.toFixed(1) + "%");
  svg.append("rect").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r).attr("height", H - m.t - m.b).attr("fill", "transparent")
    .on("mousemove", e => {
      const k = Math.max(0, Math.min(
        cdf ? X : X,
        Math.floor(x.invert(d3.pointer(e, svg.node())[0]))
      ));

      const v = t => {
        if (!pr[t].n) return null;

        if (cdf) {
          return k >= X ? 100 : pr[t].cum[k];
        }

        return k < X ? pr[t].p[k] : pr[t].tail;
      };
      showTip(e, `<b>${cdf
        ? (k >= X ? X + "+ min" : "under " + (k + 1) + " min")
        : k < X ? k + "–" + (k + 1) + " min" : X + "+ min"
      }</b>` +
        `<br>Member ${pct(v("member"))} · Casual ${pct(v("casual"))}`);
    }).on("mouseleave", hideTip);
  d3.select("#dist-note").text(TYPES.map(t => `${LABEL[t]}: median ${st[t].med.toFixed(1)} min, mean ${st[t].mean.toFixed(1)} min, ` +
    `${pr[t].over30.toFixed(1)}% of rides over 30 min`).join(" · ") + ". Each group is scaled to 100%, so groups of different size can be compared.");
}

// share of each group's rides by start hour
function renderHours(sel, data, s) {
  const W = 420, H = 300, m = { t: 14, r: 14, b: 40, l: 46 };
  const svg = svgIn(sel, W, H), sh = {};
  for (const t of TYPES) {
    const r = data.dowHour.filter(d => d.member_type === t && okMonth(s, d) && okWd(s, d.weekday) && okBike(s, d));
    const n = d3.sum(r, d => d.trips), by = d3.rollup(r, v => d3.sum(v, d => d.trips), d => d.hour);
    sh[t] = d3.range(24).map(h => (n ? 100 * (by.get(h) ?? 0) / n : null));
  }
  const x = d3.scaleLinear([0, 23], [m.l, W - m.r]);
  const y = d3.scaleLinear([0, d3.max(TYPES, t => d3.max(sh[t])) * 1.1 || 10], [H - m.b, m.t]);
  svg.append("g").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues(d3.range(0, 24, 3)).tickFormat(hh));
  svg.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(v => v + "%"));
  svg.append("text").attr("x", (m.l + W - m.r) / 2).attr("y", H - 6).attr("text-anchor", "middle").text("Start hour");
  svg.append("text").attr("transform", "rotate(-90)").attr("x", -H / 2).attr("y", 12).attr("text-anchor", "middle").text("% of the group's rides");
  for (const t of TYPES) {
    svg.append("path").datum(sh[t]).attr("fill", "none").attr("stroke", C[t]).attr("stroke-width", 2.5).attr("opacity", dim(s, t))
      .attr("d", d3.line().defined(v => v != null).x((v, h) => x(h)).y(v => y(v)));
  }
  const pct = v => (v == null ? "–" : v.toFixed(1) + "%");
  svg.append("rect").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r).attr("height", H - m.t - m.b).attr("fill", "transparent")
    .on("mousemove", e => {
      const h = Math.max(0, Math.min(23, Math.round(x.invert(d3.pointer(e, svg.node())[0]))));
      showTip(e, `<b>${hh(h)}</b><br>Member ${pct(sh.member[h])} · Casual ${pct(sh.casual[h])}`);
    }).on("mouseleave", hideTip);
}

// Member / Casual share by month (click a month to filter)
function renderMonthly(sel, data, s) {
  const W = 420, H = 300, m = { t: 14, r: 14, b: 40, l: 46 };
  const svg = svgIn(sel, W, H);
  const months = [...new Set(data.summary.map(d => d.month))].sort();
  const name = (mo, o) => new Date(+mo.slice(0, 4), +mo.slice(5) - 1).toLocaleString("en", o);
  const tr = (mo, t) => d3.sum(data.summary.filter(d => d.month === mo && d.member_type === t && okDay(s, d) && okBike(s, d)), d => d.trips);
  const x = d3.scaleBand(months, [m.l, W - m.r]).padding(0.3), y = d3.scaleLinear([0, 100], [H - m.b, m.t]);
  svg.append("g").attr("transform", `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickFormat(mo => name(mo, { month: "short" })).tickSize(0));
  svg.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(v => v + "%"));
  svg.append("text").attr("transform", "rotate(-90)").attr("x", -H / 2).attr("y", 12).attr("text-anchor", "middle").text("% of the month's rides");
  svg.selectAll(".mo").data(months).join("g").style("cursor", "pointer")
    .attr("opacity", mo => (s.month === "all" || s.month === mo ? 1 : 0.35))
    .on("click", (e, mo) => window.dispatchEvent(new CustomEvent("userfilter", { detail: { month: s.month === mo ? "all" : mo } })))
    .on("mousemove", (e, mo) => {
      const a = tr(mo, "member"), b = tr(mo, "casual"), tot = a + b || 1;
      showTip(e, `<b>${name(mo, { month: "long", year: "numeric" })}</b><br>Member ${fmt(a)} (${(100 * a / tot).toFixed(1)}%)<br>Casual ${fmt(b)} (${(100 * b / tot).toFixed(1)}%)`);
    }).on("mouseleave", hideTip)
    .each(function (mo) {
      const a = tr(mo, "member"), b = tr(mo, "casual"), c = 100 * b / ((a + b) || 1), g = d3.select(this);
      g.append("rect").attr("x", x(mo)).attr("width", x.bandwidth()).attr("y", y(100 - c)).attr("height", y(0) - y(100 - c)).attr("fill", C.member);
      g.append("rect").attr("x", x(mo)).attr("width", x.bandwidth()).attr("y", y(100)).attr("height", y(100 - c) - y(100)).attr("fill", C.casual);
      if (c > 6) g.append("text").attr("x", x(mo) + x.bandwidth() / 2).attr("y", (y(100) + y(100 - c)) / 2).attr("dy", "0.35em")
        .attr("text-anchor", "middle").style("fill", "#fff").text(c.toFixed(0) + "%");
    });
}


// weekday x hour heatmaps
function renderHeat(data, s) {
  const rows = data.dowHour.filter(d => okMonth(s, d) && okWd(s, d.weekday));
  const nDays = wd => d3.sum(data.wdays.filter(d => d.weekday === wd && okMonth(s, d)), d => d.n_days) || 1;
  const days = d3.range(1, 8).map(nDays);
  const cell = {};
  for (const t of TYPES) {
    const r = rows.filter(d => d.member_type === t), tot = d3.sum(r, d => d.trips) || 1;
    const m = d3.rollup(r, v => d3.sum(v, d => d.trips), d => d.weekday, d => d.hour);
    cell[t] = d3.cross(d3.range(1, 8), d3.range(24)).map(([wd, h]) => {
      const n = m.get(wd)?.get(h) ?? 0, nd = days[wd - 1];
      return { wd, h, n, nd, share: 100 * n / tot, v: !okWd(s, wd) ? null : s.heatMode === "avg" ? n / nd : 100 * n / tot };
    });
  }
  const max = d3.max(TYPES, t => d3.max(cell[t], d => d.v)) || 1;       // one scale for both heatmaps
  const color = d3.scaleSequential(d3.interpolateYlGnBu).domain([0, max]);
  const W = 520, H = 240, m = { t: 8, r: 8, b: 32, l: 38 };
  for (const t of TYPES) {
    const svg = svgIn(`#heat-${t}`, W, H);
    const x = d3.scaleBand(d3.range(24), [m.l, W - m.r]).padding(0.05);
    const y = d3.scaleBand(d3.range(1, 8), [m.t, H - m.b]).padding(0.05);
    svg.append("g").attr("transform", `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).tickValues(d3.range(0, 24, 3)).tickFormat(hh).tickSize(0));
    svg.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).tickFormat(wd => DAYS[wd - 1]).tickSize(0));
    svg.selectAll("rect").data(cell[t]).join("rect")
      .attr("x", d => x(d.h)).attr("y", d => y(d.wd)).attr("width", x.bandwidth()).attr("height", y.bandwidth())
      .attr("fill", d => (d.v == null ? "var(--na)" : color(d.v)))
      .on("mousemove", (e, d) => showTip(e, `<b>${LABEL[t]} · ${DAYS[d.wd - 1]} ${hh(d.h)}</b><br>${fmt(d.n)} rides over ${d.nd} days<br>` +
        `avg ${(d.n / d.nd).toFixed(1)} rides/day<br>${d.share.toFixed(2)}% of ${LABEL[t].toLowerCase()} rides`))
      .on("mouseleave", hideTip);
    d3.select(`#heat-wrap-${t}`).style("opacity", dim(s, t));
  }
  // shared legend
  const LW = 320, lg = svgIn("#heat-legend", LW, 48);
  const grad = lg.append("defs").append("linearGradient").attr("id", "heat-grad");
  d3.range(0, 1.01, 0.1).forEach(p => grad.append("stop").attr("offset", p * 100 + "%").attr("stop-color", color(p * max)));
  lg.append("rect").attr("x", 10).attr("y", 4).attr("width", LW - 20).attr("height", 10).attr("fill", "url(#heat-grad)");
  lg.append("g").attr("transform", "translate(0,14)").call(d3.axisBottom(d3.scaleLinear([0, max], [10, LW - 10])).ticks(5).tickSize(3));
  lg.append("text").attr("x", LW / 2).attr("y", 46).attr("text-anchor", "middle")
    .text(s.heatMode === "avg" ? "average rides per day (same scale for both groups)" : "% of the group's rides (same scale for both groups)");
}

// entry point
// state = { memberType: "all"|"member"|"casual", month: "all"|"2025-01"..., dayType: "all"|"weekday"|"weekend", heatMode: "avg"|"pct" }
export function renderUserCharts(data, state) {
  const st = stats(data, state);
  renderKpi(st, state);
  renderBar("#bar", st, state);
  renderDist("#dist", data, st, state);
  renderHours("#hours", data, state);
  renderMonthly("#monthly", data, state);
  renderHeat(data, state);
}
