// One state object for the whole hub. Views and charts read it; only the functions below change it.
// Filters, the selected route/station and the view are mirrored in the URL hash so a link reopens the same state.

export const state = {
  view: "overview",
  F: { months: new Set(), user: "all", bike: "all", day: "all" },
  sel: { route: null, station: null },   // route = "startId>endId"
  topN: 10,
  tab: null,                              // main-chart tab of the current workspace (index), from the link
  band: "all",                            // time-of-day band for the rebalancing views (see BANDS in theme.js)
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
export function setView(v) { if (state.view !== v) { state.view = v; state.tab = null; writeHash(); emit("view"); } }

function writeHash() {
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
  const qs = p.toString();
  history.replaceState(null, "", "#" + state.view + (qs ? "?" + qs : ""));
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
}
