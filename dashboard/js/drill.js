// Drill-down destinations: where a summary item leads when someone wants the detail behind it.
// Each one opens the workspace on the chart that shows that number, with the same filters, the thing selected
// and (where it helps) marked. Tab names must match the ones in views.js; the harness checks they exist.

import { openDetail } from "./state.js";

export const to = {
  // Demand
  hour: h => openDetail({ view: "demand", tabs: { stage: "Hour of day" }, mark: { h } }),
  day: d => openDetail({ view: "demand", tabs: { stage: "Daily trips" }, mark: { d } }),
  month: m => openDetail({ view: "demand", tabs: { stage: "By month" }, mark: { m } }),
  weekday: wd => openDetail({ view: "demand", tabs: { stage: "Day of week" }, mark: wd == null ? null : { wd } }),
  demand: () => openDetail({ view: "demand", tabs: { stage: "Daily trips" } }),
  // Riders
  share: () => openDetail({ view: "riders", tabs: { stage: "Mix by month", side1: "Compare" } }),
  length: () => openDetail({ view: "riders", tabs: { stage: "Trip length" } }),
  rhythm: () => openDetail({ view: "riders", tabs: { stage: "Daily rhythm" } }),
  week: () => openDetail({ view: "riders", tabs: { stage: "Day × hour" } }),
  riders: () => openDetail({ view: "riders", tabs: { stage: "Trip length" } }),
  // Rebalancing: one station opens on its day profile, with its detail and the matching list beside it
  station: (id, gaining = false, band = "all") => openDetail({ view: "rebalancing", select: { station: id }, band,
    tabs: { stage: "Station through the day", side0: gaining ? "Gaining bikes" : "Losing bikes" } }),
  rebalMap: (band = "all") => openDetail({ view: "rebalancing", tabs: { stage: "Map" }, band }),
  rebalGrid: () => openDetail({ view: "rebalancing", tabs: { stage: "Stations × hour" } }),
  // Routes
  route: key => openDetail({ view: "routes", select: { route: key }, tabs: { stage: "Route map", side1: "By hour" } }),
  routes: () => openDetail({ view: "routes", tabs: { stage: "Route map" } }),
  topStations: () => openDetail({ view: "routes", tabs: { stage: "Busiest stations" } }),
};

/** Wire every [data-go] element inside el: data-go="hour|17" calls to.hour(17); "station|JC022|true|am" calls
 *  to.station("JC022", true, "am"). Works with the keyboard too. */
export function wireLinks(el) {
  el.querySelectorAll("[data-go]").forEach(b => {
    const [fn, ...args] = b.dataset.go.split("|");
    const go = () => to[fn](...args.map(a => (/^-?\d+$/.test(a) ? +a : a === "true" ? true : a === "false" ? false : a)));
    b.addEventListener("click", go);
    if (b.tagName !== "BUTTON") { b.tabIndex = 0; b.addEventListener("keydown", e => { if (e.key === "Enter") go(); }); }
  });
}
