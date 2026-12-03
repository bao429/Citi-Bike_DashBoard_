// Shared vocabulary: dimensions, measures, colours and number formats.
// Every module uses these so a member is always blue, a weekend always the same colour, etc.

export const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WD_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MON_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthShort = m => MON[+m.slice(5, 7) - 1];
export const monthLong = m => `${MON_LONG[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;

// A dimension is something trips can be split or filtered by. `field` is the property on parsed rows,
// `filter` is the key in state.F.
export const DIMS = {
  user:  { label: "User type", field: "u",  filter: "user",   values: ["member", "casual"],     names: { member: "Member", casual: "Casual" } },
  bike:  { label: "Bike type", field: "b",  filter: "bike",   values: ["classic", "electric"],  names: { classic: "Classic bike", electric: "E-bike" } },
  day:   { label: "Day type",  field: "dt", filter: "day",    values: ["weekday", "weekend"],   names: { weekday: "Weekdays", weekend: "Weekends" } },
  month: { label: "Month",     field: "m",  filter: "months", values: [],                       names: {} },   // filled in by data.js
};
export const SPLITS = [["none", "None"], ["user", "User type"], ["bike", "Bike type"], ["day", "Day type"], ["month", "Month"]];
export const DIM_OPTIONS = SPLITS.filter(s => s[0] !== "none");

export function colorOf(dim, v) {
  if (dim === "none" || v === "all") return "var(--c-total)";
  if (dim === "month") return `var(--c-m${DIMS.month.values.indexOf(v) + 1})`;
  return `var(--c-${v})`;
}
export function dashOf(dim, v) {
  return dim === "month" ? ["2 3", "7 3", "12 3", null][DIMS.month.values.indexOf(v)] : null;
}
export const nameOf = (dim, v) => dim === "none" || v === "all" ? "All trips" : DIMS[dim].names[v];

/** Series to draw for a split, leaving out values the filters hide. */
export function seriesFor(dim, F) {
  if (!dim || dim === "none") return [{ key: "all", label: "All trips", color: colorOf("none") }];
  let vals = DIMS[dim].values;
  if (dim === "month") vals = vals.filter(v => F.months.has(v));
  else if (F[DIMS[dim].filter] !== "all") vals = [F[DIMS[dim].filter]];
  return vals.map(v => ({ key: v, label: DIMS[dim].names[v], color: colorOf(dim, v), dash: dashOf(dim, v) }));
}

export const fmt = {
  int: d3.format(","),
  si: v => (Math.abs(v) >= 1000 ? d3.format(".3~s")(v).replace("G", "B") : d3.format(",.4~r")(v)),
  dec: v => (v >= 100 ? d3.format(",.0f")(v) : v >= 10 ? d3.format(",.1f")(v) : d3.format(",.2~f")(v)),
  pct: v => (isFinite(v) ? (100 * v).toFixed(1) + "%" : "–"),
  min: v => (isFinite(v) ? v.toFixed(1) + " min" : "–"),
};
export const hourLabel = h => (h === 0 ? "12 AM" : h < 12 ? `${h} AM` : h === 12 ? "Noon" : `${h - 12} PM`);
export const hourRange = h => `${hourLabel(h)}–${hourLabel((h + 1) % 24)}`;

// Measures. `additive` ones can be stacked; the others are drawn side by side.
export const MEASURES = {
  trips:  { label: "Trips",              short: "Trips",          additive: true,  fmt: fmt.int, axis: fmt.si },
  perday: { label: "Avg trips per day",  short: "Trips per day",  additive: true,  fmt: fmt.dec, axis: fmt.si },
  avgdur: { label: "Avg duration",       short: "Avg duration",   additive: false, fmt: fmt.min, axis: v => v + "" },
  median: { label: "Median duration",    short: "Median duration", additive: false, fmt: fmt.min, axis: v => v + "" },
  share:  { label: "Share of trips",     short: "Share",          additive: false, fmt: fmt.pct, axis: d3.format(".0%") },
};
export const measureOptions = keys => keys.map(k => [k, MEASURES[k].label]);

/** Read a CSS custom property (for the few places that need a real colour, e.g. heatmap scales). */
export const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
