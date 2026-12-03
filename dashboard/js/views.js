// View layouts. Each card: { chart, span (of 12), opts }. Opts here are the starting values;
// whatever a viewer changes on a card is remembered in their browser.

export const VIEWS = [
  {
    id: "overview", tab: "Overview", tabSub: "All three questions",
    title: "Overview",
    intro: "Usage, riders and routes at a glance. Every filter above applies to every chart; click a bar to filter by it.",
    cards: [
      { chart: "kpis", span: 12, opts: { items: ["total", "avgdur", "member", "median", "ebike", "peak"] } },
      { chart: "trend", span: 12, opts: { view: "timeline", measure: "trips", split: "user" } },
      { chart: "hourly", span: 7, opts: { measure: "perday", split: "user" } },
      { span: 5, stack: [{ chart: "share", opts: { dim: "user", measure: "trips" } }, { chart: "share", opts: { dim: "bike", measure: "trips" } }] },
      { chart: "map", span: 7, opts: { size: "dep" } },
      { chart: "toproutes", span: 5 },
    ],
  },
  {
    id: "riders", tab: "Riders", tabSub: "Q1 · user types",
    title: "How do travel patterns differ between user types?",
    intro: "Members and casual riders side by side. These charts compare groups, so the User filter fades a group instead of hiding it.",
    cards: [
      { span: 5, stack: [{ chart: "share", opts: { dim: "user", measure: "trips" } }, { chart: "summary", opts: { dim: "user" } }] },
      { chart: "durdist", span: 7, opts: { split: "user", view: "hist", range: "30" } },
      { chart: "heatmap", span: 12, opts: { facet: "user", metric: "share" } },
      { chart: "hourshare", span: 7, opts: { dim: "user" } },
      { chart: "monthmix", span: 5, opts: { dim: "user" } },
    ],
  },
  {
    id: "time", tab: "Time", tabSub: "Q2 · usage over time",
    title: "How does Citi Bike usage vary over time?",
    intro: "Daily, hourly, weekly and monthly patterns. Per-day averages divide by the number of matching days, so months of different length compare fairly.",
    cards: [
      { chart: "kpis", span: 12, opts: { items: ["total", "avgdur", "peak", "busiest"] } },
      { chart: "trend", span: 12, opts: { view: "compare", measure: "trips", split: "user" } },
      { chart: "hourly", span: 8, opts: { measure: "trips", split: "user" } },
      { chart: "monthly", span: 4, opts: { measure: "trips", split: "user" } },
      { chart: "weekday", span: 6, opts: { measure: "perday", split: "user" } },
      { chart: "monthly", span: 6, opts: { measure: "avgdur", split: "user" } },
    ],
  },
  {
    id: "routes", tab: "Routes", tabSub: "Q3 · stations & routes",
    title: "What are the most common travel routes between stations?",
    intro: "Routes keep their direction: A→B and B→A are counted separately. Round trips that end where they started are left out of the ranking.",
    cards: [
      { chart: "kpis", span: 12, opts: { items: ["routetrips", "pairs", "topshare", "toproute"] } },
      { chart: "map", span: 8, opts: { size: "dep", stations: "all" } },
      { chart: "toproutes", span: 4 },
      { chart: "routehour", span: 6, opts: { split: "user" } },
      { chart: "routegroup", span: 3, opts: { dim: "user" } },
      { chart: "routesummary", span: 3 },
      { chart: "topstations", span: 6, opts: { measure: "dep", n: "10" } },
      { chart: "topstations", span: 6, opts: { measure: "net", n: "10" } },
    ],
  },
  {
    id: "explore", tab: "Explore", tabSub: "Build your own",
    title: "Explore",
    intro: "Pick a chart for each slot, change what it shows and how it is split, add or remove slots. Your layout is saved in this browser.",
    explore: true,
    cards: [
      { chart: "monthly", span: 6, opts: { measure: "perday", split: "bike" } },
      { chart: "share", span: 6, opts: { dim: "bike", measure: "median" } },
      { chart: "heatmap", span: 12, opts: { facet: "bike", metric: "share" } },
      { chart: "box", span: 6, opts: { dim: "bike", range: "30" } },
      { chart: "weekday", span: 6, opts: { measure: "perday", split: "month" } },
    ],
  },
];
