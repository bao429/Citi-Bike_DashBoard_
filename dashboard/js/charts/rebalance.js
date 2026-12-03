// Rebalancing: where and when stations lose or gain bikes. Built on hub/station_hourly.csv.
// net = departures - arrivals per day. net > 0: the station drains (risk of no bikes);
// net < 0: it fills up (risk of no free docks). The time-of-day band (state.band) limits both to some hours.

import { D, stationFlow, stationName, isLocal } from "../data.js";
import { BANDS, BAND_OPTIONS, fmt, hourLabel, hourRange, cssVar } from "../theme.js";
import { state, setSel, setBand, setView } from "../state.js";
import { barList, makeSvg, gridY, showTip, hideTip, tipHTML, empty, esc } from "../ui.js";
import { ensureMap, SOURCE_NOTE } from "../basemap.js";

const bandCtl = { key: "band", label: "Time of day", options: BAND_OPTIONS, get: () => state.band, set: v => setBand(v) };
const bandHours = o => BANDS[o?.fixedBand || state.band].hours;
const bandName = o => BANDS[o?.fixedBand || state.band];
const one = d3.format(",.1f");
const signed = v => (v > 0 ? "+" : v < 0 ? "−" : "") + one(Math.abs(v));
const short = id => stationName(id).replace(/ - .*$/, "");
/** Short names, falling back to the full name where two stations would read the same. */
const labels = ids => { const c = d3.rollup(ids, v => v.length, short); return new Map(ids.map(id => [id, c.get(short(id)) > 1 ? stationName(id) : short(id)])); };
/** Pick a station. From the Overview (fixed "all day" panels) this opens it on the Rebalancing tab. */
const pick = (id, o) => {
  if (o?.fixedBand && id) { setSel({ station: id, route: null }); setView("rebalancing"); }
  else setSel({ station: state.sel.station === id ? null : id, route: null });
};
const local = flow => [...flow.entries()].filter(([id]) => isLocal(id) && D.st.has(id));
/** Diverging colour: red = losing bikes, blue = gaining bikes, neutral in between. */
export function netColor(max) {
  const ip = d3.interpolateRgbBasis([cssVar("--c-lose") || "#d03b3b", cssVar("--div-mid") || "#eeeeec", cssVar("--c-gain") || "#2f6fb0"]);
  return d3.scaleDiverging(ip).domain([max, 0, -max]).clamp(true);
}
/** The station the detail charts describe: the selected one, or the one losing most bikes in the band. */
export function focusStation(flow) {
  if (state.sel.station && flow.has(state.sel.station)) return state.sel.station;
  const top = d3.greatest(local(flow), ([, a]) => a.net);
  return top ? top[0] : null;
}
const focusId = () => focusStation(stationFlow(state.F, bandHours()));   // same default station in every panel
/** Bikes on hand at a station through the day, relative to midnight (arrivals - departures, cumulative). */
const balance = a => { let c = 0; return a.byHour.map(h => (c += h.arr - h.dep)); };

// ---------------------------------------------------------------- net-flow map
export const netmap = {
  id: "netmap", name: "Net flow map", group: "Rebalancing", keep: true,
  controls: [{ ...bandCtl, when: o => !o.fixedBand }], defaults: {},
  title: o => `Where bikes drain and pile up · ${bandName(o).short}`,
  sub: o => `Red stations lose bikes (more trips leave than arrive), blue ones fill up. Circle size = trips. Click a station ${o.fixedBand ? "to open it in Rebalancing" : "for its detail"}`,
  source: `hub/station_hourly.csv, summary/stations.csv · ${SOURCE_NOTE}`,
  render(body, o) {
    const m = ensureMap(body, { label: "Map of station net flow", redraw: () => netmap.render(body, o),
      legendHTML: `<span class="div-legend"><b>Losing bikes</b><i></i><b>Gaining bikes</b></span><span class="lg-scale"></span><span>Circle size = departures + arrivals per day</span>`,
      onCreate: m => { m.st = L.layerGroup().addTo(m.map); } });
    const flow = stationFlow(state.F, bandHours(o)), rows = local(flow);
    const max = d3.quantile(rows.map(([, a]) => Math.abs(a.net)).sort(d3.ascending), .95) || 1;
    const color = netColor(max), size = d3.scaleSqrt().domain([0, d3.max(rows, ([, a]) => a.dep + a.arr) || 1]).range([3, 16]);
    body.querySelector(".lg-scale").textContent = `colour saturates at ±${one(max)} bikes/day`;
    const focus = state.sel.station;
    m.st.clearLayers();
    rows.sort((a, b) => Math.abs(a[1].net) - Math.abs(b[1].net)).forEach(([id, a]) => {
      const s = D.st.get(id);
      if (!isFinite(s.lat)) return;
      const c = L.circleMarker([s.lat, s.lon], { radius: size(a.dep + a.arr), weight: focus === id ? 3 : 1, className: "nf-dot" + (focus === id ? " on" : ""),
        fillColor: color(a.net), fillOpacity: .9 });
      c.on("mousemove", e => showTip(e.originalEvent, tipHTML(s.name, [["Departures / day", fmt.dec(a.dep)], ["Arrivals / day", fmt.dec(a.arr)],
        [a.net > 0 ? "Bikes lost / day" : "Bikes gained / day", fmt.dec(Math.abs(a.net)), color(a.net)]], null,
        `${bandName(o).label} · ${focus === id ? "click to clear" : "click for the station detail"}`)));
      c.on("mouseout", hideTip);
      c.on("click", () => { hideTip(); pick(id, o); });
      m.st.addLayer(c);
    });
  },
};

// ---------------------------------------------------------------- ranked stations
export const netlist = {
  id: "netlist", name: "Stations losing / gaining bikes", group: "Rebalancing",
  controls: [{ key: "n", label: "Show", options: [["10", "10"], ["20", "20"], ["40", "40"]] }],
  defaults: { dir: "losing", n: "20" },
  title: o => (o.dir === "losing" ? "Stations losing bikes" : "Stations gaining bikes"),
  sub: o => `${bandName(o).label}: change in bikes per day (arrivals − departures)${o.fixedBand ? " · click to open in Rebalancing" : ""}`,
  source: "hub/station_hourly.csv",
  render(body, o) {
    const flow = stationFlow(state.F, bandHours(o)), sign = o.dir === "losing" ? 1 : -1;
    const rows = local(flow).map(([id, a]) => ({ id, a, v: sign * a.net })).filter(x => x.v > 0.05)
      .sort((x, y) => y.v - x.v).slice(0, +o.n);
    if (!rows.length) return empty(body, "No station is clearly " + o.dir + " bikes under these filters.");
    barList(body, rows.map((x, i) => ({ key: x.id, rank: i + 1, value: x.v, valueText: (sign > 0 ? "−" : "+") + one(x.v),
      color: sign > 0 ? "var(--c-lose)" : "var(--c-gain)", label: stationName(x.id),
      sub: `${one(x.a.dep)} leave · ${one(x.a.arr)} arrive per day` })),
      { selected: state.sel.station, onClick: r => pick(r.key, o) });
  },
};

// ---------------------------------------------------------------- one station through the day
export const stationprofile = {
  id: "stationprofile", name: "Station through the day", group: "Rebalancing",
  controls: [bandCtl], defaults: {},
  title: () => { const id = focusId(); return id ? `${short(id)} through the day` : "Station through the day"; },
  sub: () => (state.sel.station ? "Bikes leaving (up) and arriving (down) per hour, and the running balance since midnight"
    : "Showing the station losing most bikes; click one on the map or in the list"),
  source: "hub/station_hourly.csv",
  render(body, o, ctx) {
    const flow = stationFlow(state.F), id = focusId();
    if (!id || !flow.has(id)) return empty(body, "No stations match these filters.");
    const a = flow.get(id), bal = balance(a), inBand = new Set(bandHours(o));
    const W = ctx.width, H = Math.max(260, ctx.height), mg = { t: 14, r: 12, b: 26, l: 50 }, gap = 34;
    const h1 = (H - mg.t - mg.b - gap) * .62, y1top = mg.t, y2top = mg.t + h1 + gap, h2 = H - mg.b - y2top;
    const svg = makeSvg(body, W, H, "Station departures and arrivals by hour");
    const x = d3.scaleBand().domain(d3.range(24)).range([mg.l, W - mg.r]).padding(.18);
    const ym = d3.max(a.byHour, d => Math.max(d.dep, d.arr)) || 1;
    const y = d3.scaleLinear().domain([-ym, ym]).nice().range([y1top + h1, y1top]);
    svg.append("g").selectAll("rect").data(d3.range(24).filter(h => state.band !== "all" && inBand.has(h))).join("rect")
      .attr("x", h => x(h) - x.step() * x.padding() / 2).attr("width", x.step()).attr("y", mg.t).attr("height", H - mg.t - mg.b).style("fill", "var(--shade)");
    gridY(svg, y, mg.l, W - mg.r, v => d3.format("~g")(Math.abs(v)), 4);
    svg.append("line").attr("class", "baseline").attr("x1", mg.l).attr("x2", W - mg.r).attr("y1", y(0)).attr("y2", y(0));
    svg.append("text").attr("class", "lab-strong").attr("x", mg.l).attr("y", y1top + 10).text("▲ leaving");
    svg.append("text").attr("class", "lab-strong").attr("x", mg.l).attr("y", y1top + h1 - 2).text("▼ arriving");
    const g = svg.append("g");
    a.byHour.forEach((d, h) => {
      g.append("rect").attr("x", x(h)).attr("width", x.bandwidth()).attr("y", y(d.dep)).attr("height", y(0) - y(d.dep)).style("fill", "var(--c-lose)");
      g.append("rect").attr("x", x(h)).attr("width", x.bandwidth()).attr("y", y(0)).attr("height", y(-d.arr) - y(0)).style("fill", "var(--c-gain)");
    });
    // running balance
    const [b0, b1] = d3.extent([0, ...bal]), pad = (b1 - b0 || 1) * .18;   // room for the low / high labels
    const yb = d3.scaleLinear().domain([b0 - pad, b1 + pad]).nice().range([y2top + h2, y2top]);
    gridY(svg, yb, mg.l, W - mg.r, signed, 3);
    svg.append("line").attr("class", "baseline").attr("x1", mg.l).attr("x2", W - mg.r).attr("y1", yb(0)).attr("y2", yb(0));
    svg.append("text").attr("class", "lab-strong").attr("x", mg.l).attr("y", y2top - 8).text("Bikes on hand vs midnight");
    const line = d3.line().x((v, h) => x(h) + x.bandwidth()).y(v => yb(v)).curve(d3.curveMonotoneX);
    svg.append("path").attr("d", line(bal)).style("fill", "none").style("stroke", "var(--ink)").attr("stroke-width", 2);
    const lo = d3.minIndex(bal), hi = d3.maxIndex(bal);
    for (const [i, txt] of [[lo, `lowest ${signed(bal[lo])} after ${hourLabel((lo + 1) % 24)}`], [hi, `highest ${signed(bal[hi])}`]]) {
      if (Math.abs(bal[i]) < 0.05) continue;
      svg.append("circle").attr("cx", x(i) + x.bandwidth()).attr("cy", yb(bal[i])).attr("r", 4).style("fill", "var(--ink)");
      const below = i === lo && yb(bal[i]) + 16 < y2top + h2 - 2;   // keep the label off the hour axis
      svg.append("text").attr("class", "lab halo").attr("x", Math.min(W - 150, x(i) + x.bandwidth() + 6)).attr("y", yb(bal[i]) + (below ? 14 : -6)).text(txt);
    }
    svg.append("g").selectAll("text").data(d3.range(0, 24, ctx.width < 560 ? 6 : 3)).join("text").attr("class", "tick-lab")
      .attr("x", h => x(h) + x.bandwidth() / 2).attr("y", H - mg.b + 16).attr("text-anchor", "middle").text(hourLabel);
    svg.append("g").selectAll("rect").data(d3.range(24)).join("rect").attr("class", "hit").attr("x", h => x(h)).attr("width", x.step())
      .attr("y", mg.t).attr("height", H - mg.t - mg.b)
      .on("pointermove", (ev, h) => showTip(ev, tipHTML(`${short(id)} · ${hourRange(h)}`, [["Leaving / day", fmt.dec(a.byHour[h].dep), "var(--c-lose)"],
        ["Arriving / day", fmt.dec(a.byHour[h].arr), "var(--c-gain)"], ["Balance after this hour", signed(bal[h])]], null, "Average day under the filters")))
      .on("pointerleave", hideTip);
  },
};

// ---------------------------------------------------------------- stations x hours
export const netheat = {
  id: "netheat", name: "Stations × hour", group: "Rebalancing",
  controls: [{ key: "n", label: "Stations", options: [["15", "15 most unbalanced"], ["25", "25 most unbalanced"], ["40", "40 most unbalanced"]] }],
  defaults: { n: "25" },
  title: () => "When each station drains or fills",
  sub: () => "Change in bikes per hour (red = more leave than arrive). Rows: the stations with the largest all-day imbalance. Click a row",
  source: "hub/station_hourly.csv",
  render(body, o, ctx) {
    const flow = stationFlow(state.F), inBand = new Set(bandHours());
    let rows = local(flow).sort((a, b) => Math.abs(b[1].net) - Math.abs(a[1].net) || d3.ascending(a[0], b[0])).slice(0, +o.n)
      .sort((a, b) => b[1].net - a[1].net);
    if (!rows.length) return empty(body, "No stations match these filters.");
    const lab = labels(rows.map(([id]) => id));
    const vals = rows.flatMap(([, a]) => a.byHour.map(h => Math.abs(h.dep - h.arr)));
    const color = netColor(d3.quantile(vals.sort(d3.ascending), .97) || 1);
    const W = ctx.width, lw = Math.min(210, W * .28), top = 4, bottom = 22, H = Math.max(200, ctx.height);
    const ch = Math.max(10, (H - top - bottom) / rows.length), cw = (W - lw - 8) / 24;
    const svg = makeSvg(body, W, top + rows.length * ch + bottom, "Station net flow by hour");
    rows.forEach(([id, a], i) => {
      const y = top + i * ch, on = state.sel.station === id;
      svg.append("text").attr("class", on ? "lab-strong" : "tick-lab").attr("x", lw - 8).attr("y", y + ch / 2 + 4).attr("text-anchor", "end")
        .text(lab.get(id).length > 30 ? lab.get(id).slice(0, 29) + "…" : lab.get(id));
      const g = svg.append("g").style("cursor", "pointer").on("click", () => setSel({ station: on ? null : id, route: null }));
      a.byHour.forEach((d, h) => g.append("rect").attr("x", lw + h * cw).attr("y", y + .5).attr("width", Math.max(1, cw - 1.2)).attr("height", ch - 1.5).attr("rx", 2)
        .style("fill", color(d.dep - d.arr)).style("opacity", state.band === "all" || inBand.has(h) ? 1 : .3)
        .on("pointermove", ev => showTip(ev, tipHTML(`${stationName(id)} · ${hourRange(h)}`, [["Leaving / day", fmt.dec(d.dep)], ["Arriving / day", fmt.dec(d.arr)],
          ["Bike change", signed(d.arr - d.dep), color(d.dep - d.arr)]], null, "Minus = the station loses bikes in this hour")))
        .on("pointerleave", hideTip));
      if (on) svg.append("rect").attr("x", lw - 2).attr("y", y - .5).attr("width", W - lw - 4).attr("height", ch + .5).attr("rx", 3)
        .style("fill", "none").style("stroke", "var(--ink)").attr("stroke-width", 1.5);
    });
    [0, 6, 12, 18].forEach(h => svg.append("text").attr("class", "tick-lab").attr("x", lw + h * cw).attr("y", top + rows.length * ch + 16).text(hourLabel(h)));
  },
};

// ---------------------------------------------------------------- facts for the focused station
export const stationfacts = {
  id: "stationfacts", name: "Station detail", group: "Rebalancing",
  controls: [], defaults: {},
  title: () => "Station detail",
  sub: () => (state.sel.station ? "Selected station" : "Station losing most bikes in the chosen hours; click another to compare"),
  source: "hub/station_hourly.csv",
  render(body) {
    const all = stationFlow(state.F), id = focusId();
    if (!id || !all.has(id)) return empty(body, "No stations match these filters.");
    const a = all.get(id), band = stationFlow(state.F, bandHours()).get(id), bal = balance(a);
    const lo = d3.minIndex(bal), hi = d3.maxIndex(bal), peak = d3.maxIndex(a.byHour, d => d.dep + d.arr);
    const facts = [
      ["Station", `${stationName(id)} (${id})`],
      ["Suggested action", action(bal)],
      ["Leave / arrive per day", `${one(a.dep)} / ${one(a.arr)}`],
      ["Net, all day", netText(a.net)],
      ...(state.band !== "all" ? [[`Net, ${BANDS[state.band].short}`, netText(band.net)]] : []),
      ["Fewest bikes (vs midnight)", `${signed(bal[lo])} after ${hourLabel((lo + 1) % 24)}`],
      ["Most bikes (vs midnight)", `${signed(bal[hi])} after ${hourLabel((hi + 1) % 24)}`],
      ["Busiest hour", hourRange(peak)],
    ];
    body.innerHTML = `<div class="facts">${facts.map(([k, v]) => `<div class="fact"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}</div>`;
  },
};
/** Largest fall (or rise) of the running balance within the day: { size, from, to } (hour indexes, balance after the hour).
 *  A station can net out over the day and still run short at noon, so moves are planned on this swing, not on the net. */
function swing(bal, dir) {
  let best = { size: 0, from: 0, to: 0 }, ref = 0, refAt = -1;   // start of the day = midnight, balance 0
  bal.forEach((v, i) => {
    const d = dir * (v - ref);
    if (d < 0) { ref = v; refAt = i; }
    else if (d > best.size) best = { size: d, from: refAt + 1, to: i };
  });
  return best;
}
const netText = v => (Math.abs(v) < 0.05 ? "balanced" : v > 0 ? `loses ${one(v)} bikes` : `gains ${one(-v)} bikes`);
function action(bal) {
  const dn = swing(bal, -1), up = swing(bal, 1), after = h => hourLabel((h + 1) % 24);
  if (Math.max(dn.size, up.size) < 2) return "roughly balanced, no regular move needed";
  return dn.size >= up.size
    ? `~${Math.round(dn.size)} extra bikes before ${hourLabel(dn.from)} (it runs down until ${after(dn.to)})`
    : `~${Math.round(up.size)} free docks before ${hourLabel(up.from)} (it fills until ${after(up.to)})`;
}
