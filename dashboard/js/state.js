// One state object for the whole hub. Views and charts read it; only the functions below change it.
// Filters, the selected route/station and the view are mirrored in the URL hash so a link reopens the same state.

export const state = {
  view: "overview",
  F: { months: new Set(), user: "all", bike: "all", day: "all" },
  sel: { route: null, station: null },   // route = "startId>endId"
  topN: 10,
  tab: null,                              // main-chart tab of the current workspace (index), from the link
  band: "all",                            // time-of-day band for the rebalancing views (see BANDS in theme.js)
  mark: null,                             // one thing to point out on arrival: { h: hour } | { d: "YYYY-MM-DD" } | { m: "YYYY-MM" } | { wd }
  from: null,                             // workspace a drill-down came from ("overview"), for the back chip
  jump: null,                             // tab names to open in each slot on the next render, e.g. { stage: "Map", side1: "By hour" }
};

const subs = new Set();
export const subscribe = fn => subs.add(fn);
const emit = kind => subs.forEach(fn => fn(kind));
let allMonths = [];

export function initState(months) {
  allMonths = months;
  state.F.months = new Set(months);
  readHash();
  // only fires when someone edits the URL or pastes a link; our own updates use replaceState
  // fires for pasted links and for Back / Forward between drill-downs (they change the hash)
  addEventListener("hashchange", () => { readHash(); emit("view"); });
}

export function setFilter(patch) {
  Object.assign(state.F, patch);
  if (!state.F.months.size) state.F.months = new Set(allMonths);
  writeHash();
  emit("filter");
}
export function resetFilters() {
  state.F = { months: new Set(allMonths), user: "all", bike: "all", day: "all" };
  state.sel = { route: null, station: null };
  state.band = "all";
  state.mark = null; state.from = null;
  writeHash();
  emit("filter");
}
/** Toggle one value of a dimension filter: picking the active value goes back to "all". */
export function toggleDim(dimFilter, value) {
  if (dimFilter === "months") {
    const only = state.F.months.size === 1 && state.F.months.has(value);
    setFilter({ months: only ? new Set(allMonths) : new Set([value]) });
  } else setFilter({ [dimFilter]: state.F[dimFilter] === value ? "all" : value });
}
export function setSel(patch) {
  Object.assign(state.sel, patch);
  writeHash();
  emit("select");
}
export function setTopN(n) { state.topN = n; writeHash(); emit("select"); }
export function setTab(i) { state.tab = i; writeHash(); }
export function setBand(b) { state.band = b; writeHash(); emit("select"); }
export function setView(v) {
  if (state.view === v) return;
  state.view = v; state.tab = null; state.mark = null; state.from = null;
  writeHash(); emit("view");
}
/**
 * Drill-down: open a workspace on the chart that explains something, with it selected.
 *   view    workspace id
 *   tabs    tab names per slot: { stage: "Station through the day", side0: "Gaining bikes", side1: "By hour" }
 *   select  { station } or { route }  (anything not given is cleared)
 *   band    time-of-day band (default: all day)
 *   mark    what to point out on the chart ({ h }, { d }, { m }, { wd })
 * Filters are kept, so the numbers match what was clicked. Each jump is a browser history entry, so Back returns.
 */
export function openDetail({ view, tabs = {}, select = {}, band = "all", mark = null }) {
  state.from = state.view;
  state.view = view; state.tab = null; state.jump = tabs;
  state.sel = { route: select.route ?? null, station: select.station ?? null };
  state.band = band; state.mark = mark;
  writeHash(true);
  emit("view");
}
/** Leave a drill-down: back to where it came from (browser Back when we pushed the entry ourselves). */
export function backFromDetail() {
  if (history.state?.drill) { history.back(); return; }   // the entry we pushed: Back restores the page before it
  const to = state.from || "overview";
  state.sel = { route: null, station: null }; state.band = "all";
  state.view = to; state.tab = null; state.mark = null; state.from = null;
  writeHash(); emit("view");
}
/** Clear what a drill-down selected or marked, but stay on this workspace. */
export function clearDetail() {
  state.sel = { route: null, station: null }; state.mark = null; state.from = null; state.band = "all";
  writeHash(); emit("filter");
}


function writeHash(push = false) {
  const F = state.F, p = new URLSearchParams();
  if (F.months.size !== allMonths.length) p.set("m", [...F.months].sort().join(","));
  if (F.user !== "all") p.set("u", F.user);
  if (F.bike !== "all") p.set("b", F.bike);
  if (F.day !== "all") p.set("d", F.day);
  if (state.sel.route) p.set("r", state.sel.route);
  if (state.sel.station) p.set("s", state.sel.station);
  if (state.topN !== 10) p.set("n", state.topN);
  if (state.band !== "all") p.set("t", state.band);
  if (state.tab != null) p.set("c", state.tab);
  if (state.mark) { const [k, v] = Object.entries(state.mark)[0]; p.set("k", `${k}:${v}`); }
  if (state.from) p.set("f", state.from);
  const qs = p.toString(), url = "#" + state.view + (qs ? "?" + qs : "");
  if (push) history.pushState({ drill: true }, "", url); else history.replaceState(history.state, "", url);
}
function readHash() {
  const [view, qs] = location.hash.replace(/^#/, "").split("?");
  const p = new URLSearchParams(qs || "");
  if (view) state.view = { time: "demand", explore: "overview" }[view] || view;   // old links keep working
  const ms = (p.get("m") || "").split(",").filter(m => allMonths.includes(m));
  state.F.months = new Set(ms.length ? ms : allMonths);
  const pick = (k, ok) => (ok.includes(p.get(k)) ? p.get(k) : "all");
  state.F.user = pick("u", ["member", "casual"]);
  state.F.bike = pick("b", ["classic", "electric"]);
  state.F.day = pick("d", ["weekday", "weekend"]);
  state.sel.route = p.get("r") || null;
  state.sel.station = p.get("s") || null;
  state.topN = [5, 10, 20, 30].includes(+p.get("n")) ? +p.get("n") : 10;
  state.band = ["am", "mid", "pm", "night"].includes(p.get("t")) ? p.get("t") : "all";
  state.tab = /^\d+$/.test(p.get("c") || "") ? +p.get("c") : null;
  const [mk, mv] = (p.get("k") || "").split(":");
  state.mark = { h: /^\d+$/.test(mv) ? { h: +mv } : null, wd: /^\d$/.test(mv) ? { wd: +mv } : null,
    d: /^\d{4}-\d\d-\d\d$/.test(mv) ? { d: mv } : null, m: /^\d{4}-\d\d$/.test(mv) ? { m: mv } : null }[mk] || null;
  state.from = ["overview"].includes(p.get("f")) ? p.get("f") : null;
}
