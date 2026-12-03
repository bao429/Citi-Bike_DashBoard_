// Workspaces. Each tab fills one screen: a KPI strip, a large stage and a side panel, so nothing needs page scrolling.
//   kpis   KPI tile ids (js/charts/kpis.js)
//   stage  the big area: a list of { tab, chart, opts }; more than one entry shows small tabs to switch between them
//   side   slots stacked on the right, each { grow, tabs: [{ tab, chart, opts }] } (grow = share of the height)
// What a viewer picks (sub-tab, Show / Split by...) is remembered in their browser.
//
// The course questions map to the tabs as follows (shown in "About this data"):
//   Q1 user types -> Riders · Q2 usage over time -> Demand · Q3 routes between stations -> Routes (and Rebalancing)

export const VIEWS = [
  {
    id: "overview", tab: "Overview",
    kpis: ["total", "perday", "avgdur", "member", "ebike", "peak"],
    stage: [
      { tab: "Net flow map", chart: "netmap", opts: { fixedBand: "all" } },
      { tab: "Daily trips", chart: "trend", opts: { view: "timeline", measure: "trips", split: "user" } },
      { tab: "Hour of day", chart: "hourly", opts: { measure: "perday", split: "user" } },
    ],
    side: [
      { grow: 1, tabs: [{ tab: "Losing bikes", chart: "netlist", opts: { dir: "losing", n: "10", fixedBand: "all" } },
                        { tab: "Gaining bikes", chart: "netlist", opts: { dir: "gaining", n: "10", fixedBand: "all" } },
                        { tab: "Top routes", chart: "toproutes" }] },
    ],
  },
  {
    id: "rebalancing", tab: "Rebalancing",
    kpis: ["drain", "losing", "worst", "worstgain"],
    stage: [
      { tab: "Map", chart: "netmap" },
      { tab: "Station through the day", chart: "stationprofile" },
      { tab: "Stations × hour", chart: "netheat", opts: { n: "25" } },
    ],
    side: [
      { grow: 3, tabs: [{ tab: "Losing bikes", chart: "netlist", opts: { dir: "losing", n: "20" } },
                        { tab: "Gaining bikes", chart: "netlist", opts: { dir: "gaining", n: "20" } }] },
      { grow: 2, tabs: [{ tab: "Station detail", chart: "stationfacts" }] },
    ],
  },
  {
    id: "demand", tab: "Demand",
    kpis: ["total", "perday", "peak", "busiest", "avgdur"],
    stage: [
      { tab: "Daily trips", chart: "trend", opts: { view: "timeline", measure: "trips", split: "user" } },
      { tab: "Compare months", chart: "trend", opts: { view: "compare", measure: "trips" } },
      { tab: "Hour of day", chart: "hourly", opts: { measure: "perday", split: "user" } },
      { tab: "Day × hour", chart: "heatmap", opts: { facet: "none", metric: "perday" } },
      { tab: "Day of week", chart: "weekday", opts: { measure: "perday", split: "user" } },
      { tab: "By month", chart: "monthly", opts: { measure: "perday", split: "user" } },
    ],
    side: [
      { grow: 1, tabs: [{ tab: "Key facts", chart: "demandfacts" }] },
      { grow: 1, tabs: [{ tab: "By month", chart: "monthly", opts: { measure: "trips", split: "user" } }] },
    ],
  },
  {
    id: "riders", tab: "Riders",
    kpis: ["member", "ebike", "median", "avgdur"],
    stage: [
      { tab: "Trip length", chart: "durdist", opts: { split: "user", view: "hist", range: "30" } },
      { tab: "Daily rhythm", chart: "hourshare", opts: { dim: "user" } },
      { tab: "Day × hour", chart: "heatmap", opts: { facet: "user", metric: "share" } },
      { tab: "Mix by month", chart: "monthmix", opts: { dim: "user" } },
      { tab: "Box plot", chart: "box", opts: { dim: "user", range: "30" } },
    ],
    side: [
      { grow: 2, tabs: [{ tab: "Summary", chart: "summary", opts: { dim: "user" } }] },
      { grow: 1, tabs: [{ tab: "Compare", chart: "share", opts: { dim: "user", measure: "trips" } }] },
    ],
  },
  {
    id: "routes", tab: "Routes",
    kpis: ["routetrips", "pairs", "topshare", "toproute"],
    stage: [
      { tab: "Route map", chart: "map", opts: { size: "dep", stations: "all" } },
      { tab: "Busiest stations", chart: "topstations", opts: { measure: "dep", n: "20" } },
    ],
    side: [
      { grow: 1, tabs: [{ tab: "Top routes", chart: "toproutes" }] },
      { grow: 1, tabs: [{ tab: "By hour", chart: "routehour", opts: { split: "user" } },
                        { tab: "Summary", chart: "routesummary" },
                        { tab: "Who rides it", chart: "routegroup", opts: { dim: "user" } }] },
    ],
  },
];
