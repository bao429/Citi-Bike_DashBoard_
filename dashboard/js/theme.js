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

// Months: a light-to-dark ramp with the latest month darkest and solid, earlier months dashed, so they
// stay apart in greyscale and for colour-blind readers. Four months use the four tokens (--c-m1..4);
// any other number of months is spread along the same ramp, so one month or twelve months both work.
const DASHES = ["12 3", "7 3", "2 3", "12 3 2 3", "7 3 2 3", "2 6"];
function monthPos(v) {
  const vals = DIMS.month.values, i = vals.indexOf(v), n = vals.length;
  return { i, n, k: n - 1 - i };   // k = months before the latest one
}
export function colorOf(dim, v) {
  if (dim === "none" || v === "all") return "var(--c-total)";
  if (dim === "month") {
    const { i, n } = monthPos(v);
    if (n <= 4) return `var(--c-m${4 - n + 1 + i})`;
    return d3.interpolateRgb(cssVar("--c-m1"), cssVar("--c-m4"))(n > 1 ? i / (n - 1) : 1);
  }
  return `var(--c-${v})`;
}
export function dashOf(dim, v) {
  if (dim !== "month") return null;
  const { k } = monthPos(v);
  return k <= 0 ? null : DASHES[(k - 1) % DASHES.length];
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
// Time-of-day bands used by the rebalancing views (hours the trips start / end in).
export const BANDS = {
  all:   { label: "All day",        short: "All day", hours: [...Array(24).keys()] },
  am:    { label: "Morning peak 6–10 AM", short: "6–10 AM", hours: [6, 7, 8, 9] },
  mid:   { label: "Midday 10 AM–4 PM",    short: "10 AM–4 PM", hours: [10, 11, 12, 13, 14, 15] },
  pm:    { label: "Evening peak 4–8 PM",  short: "4–8 PM", hours: [16, 17, 18, 19] },
  night: { label: "Night 8 PM–6 AM",      short: "8 PM–6 AM", hours: [20, 21, 22, 23, 0, 1, 2, 3, 4, 5] },
};
export const BAND_OPTIONS = Object.entries(BANDS).map(([k, b]) => [k, b.label]);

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
