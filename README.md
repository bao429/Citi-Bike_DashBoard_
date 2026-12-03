# Citi Bike JC Ops

An interactive dashboard for Citi Bike trips in Jersey City and Hoboken (January, April, July and October 2025),
built for the people who plan bike moves and service: where stations run empty or full, when demand peaks, who rides,
and which corridors carry the most trips.

| Workspace | Question | Analysis |
|---|---|---|
| Overview | Summary of the other four, with highlights; every number opens its detail | all |
| Rebalancing | Which stations lose or gain bikes, and at what time of day? | Bảo |
| Demand | How does Citi Bike usage vary over time? (course question 2) | Khai |
| Riders | How do travel patterns differ between user types? (course question 1) | Hồng Ngọc |
| Routes | What are the most common travel routes between stations? (course question 3) | Long (first version), Bảo |

Data pipeline, shared filters and dashboard integration: Bảo.

Each workspace fits one screen: a KPI strip, one large chart (switch between charts with the small tabs above it) and
a side panel. ⓘ About explains the measures and the data source.

## Run it

Needs Python 3.10+ and an internet connection (D3, Leaflet and the map tiles load from the web).

```bash
python -m venv .venv
.venv\Scripts\activate                  # macOS/Linux: source .venv/bin/activate
pip install -r preprocessing/requirements.txt

# 1. put the four raw zips in data/raw/ (see preprocessing/README.md), then build every table:
python preprocessing/run_pipeline.py

# 2. serve the repo root and open the dashboard
python -m http.server 8000
#    -> http://localhost:8000/dashboard/
```

You must open the page through the server. Opening `dashboard/index.html` straight from disk won't work,
because the browser blocks it from loading the CSV files.

The processed tables are committed, so step 1 is only needed after changing the data or the cleaning rules.

## How the dashboard works

- **One filter bar for everything.** Months, user type, bike type and weekday/weekend apply to every chart, including
  the map and route rankings. The URL keeps the workspace, the main chart, the filters and the selection, so you can
  share a link to a specific state.
- **Drill-down from the Overview.** Every number, name and highlight on the Overview is a link. It opens the chart
  that shows it, with the same filters, the station or route selected and the hour, day or month marked
  (e.g. a station opens on "Station through the day"; "Peak hour 5 PM" opens Demand › Hour of day with 5 PM marked).
  "← Overview" in the filter bar, or the browser's Back button, returns; ✕ clears the selection. The destinations are
  listed in `js/drill.js`.
- **Net flow** (Rebalancing) is departures minus arrivals per day: red stations lose bikes, blue ones fill up.
  Departures count by the hour a trip starts and arrivals by the hour it ends. *Time of day* (morning peak, midday,
  evening peak, night) limits the map, the lists and the KPIs to those hours. The suggested action for a station comes
  from the largest drop (or rise) of its bike count within the day, not from the all-day net: a station can balance
  out by midnight and still run empty at noon.
- **Every card is configurable.** *Show* changes the measure (trips, average per day, average or median duration) and
  *Split by* changes the breakdown (user type, bike type, day type, month). Changes are remembered in the browser.
- **Linked charts.** Clicking a bar or a summary column filters the whole hub to that group. On the map, clicking a
  station shows only its routes. Clicking a route (on the map or in the ranking) updates "Selected route by hour" and
  "Route summary". On Rebalancing, clicking a station (map, list or grid) shows it in "Station through the day" and
  "Station detail".
- **Comparison charts** (share bars, box plot, summary, heatmaps) always show every group. The filter for that same
  dimension fades the other groups instead of hiding them.
- **Fair comparisons.** Per-day averages divide by the number of matching calendar days (taken from the calendar, not
  from the trips, so a day without trips still counts), so a month with five Mondays doesn't look busier. The
  duration histogram, the heatmap and "When each group rides" show each group's share of its own trips, so the
  smaller casual group stays readable next to members.
- **Durations.** The histogram (with a cumulative view) is the main duration chart; the box plot is one tab further.
  Medians come from 1-minute bins and are checked against the exact values by the pipeline.
- **Routes are directed.** A→B and B→A are ranked separately; ⇄ marks a route whose opposite direction is in the
  same top list. Round trips are left out of the rankings.
- **Any number of months.** Month colours and dash patterns are generated, so the dashboard works with one month
  or a whole year of trip files.

## Code layout

```
preprocessing/
  citibike_prep.py     clean raw trips -> profile.md, profile.json, trips_clean.parquet, summary/stations.csv
  user_type_prep.py    exact duration stats by user type -> summary/duration_stats*.csv (checks the binned medians)
  hub_tables.py        dashboard tables -> data/processed/hub/ (checks totals, stations, calendar, map coordinates)
  run_pipeline.py      runs the three steps in order
dashboard/
  index.html, css/style.css
  js/main.js           header, filter bar, About, workspace layout (KPI strip, stage, side panel), card tabs
  js/state.js          filters + selection, synced to the URL
  js/data.js           loads hub/*.csv and answers every query (no chart reads CSV directly)
  js/theme.js          dimensions, measures, colours, number formats (shared by everyone)
  js/ui.js             tooltip, legend, bar/line chart helpers
  js/views.js          what each workspace shows (KPIs, main-chart tabs, side panel; Overview: summary cards)
  js/drill.js          drill-down destinations: which workspace, chart and selection each Overview item opens
  js/basemap.js        shared Leaflet map (Esri grey canvas, OpenStreetMap fallback)
  js/charts/time.js    Q2 - trend, hour of day, day of week, by month, key facts
  js/charts/riders.js  Q1 - group comparison, summary, duration histogram, heatmaps, daily rhythm, mix by month, box plot
  js/charts/routes.js  Q3 - map, top routes, selected route, route summary, top stations
  js/charts/rebalance.js  net flow map, losing/gaining lists, station through the day, stations x hour, station detail
  js/charts/overview.js  Overview summary cards (Demand, Riders, Rebalancing, Routes) and Highlights
  js/charts/kpis.js    KPI tiles (usage, riders, routes and rebalancing)
```

To add a chart, write a definition in one of the `js/charts/*.js` files (the format is documented at the top of
`js/charts/index.js`), register it in `index.js`, and add it as a tab in a workspace in `views.js`.

## Data

Citi Bike System Data, https://citibikenyc.com/system-data, used under the NYCBS Data Use Policy. Student project, not
affiliated with or endorsed by Citi Bike or Lyft. Cleaning rules, checks and row counts are in
`preprocessing/README.md`, `data/processed/profile.md` and `data/processed/hub/meta.json`.
