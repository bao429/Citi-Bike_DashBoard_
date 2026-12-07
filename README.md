# Citi Bike JC Ops

An interactive dashboard for Citi Bike trips in **Jersey City and Hoboken** (January, April, July and October 2025,
342,730 trips after cleaning). It is built for the people who plan bike moves and service: where stations run empty or
full, when demand peaks, who rides, and which corridors carry the most trips.

![Overview: KPI tiles, one summary card per workspace and highlights](docs/overview.png)

## Workspaces

The tabs are numbered in the order to read them. Each one fits a single screen: a row of KPI tiles, one large chart
(switch charts with the small tabs above it) and a side panel. ⓘ **About** in the header explains the measures and
the data source.

| Tab | Answers |
|---|---|
| **1 Overview** | What does the system look like right now? A summary card per workspace and plain-language highlights |
| **2 Rebalancing** | Which stations lose or gain bikes, and at what time of day? |
| **3 Demand** | How does usage vary over time? *(course question 2)* |
| **4 Riders** | How do travel patterns differ between members and casual riders? *(course question 1)* |
| **5 Routes** | What are the most common routes between stations? *(course question 3)* |

### From summary to detail

Every number, name and underlined phrase on the Overview is a link to the chart behind it. The filters stay the same,
and the thing you clicked is selected or marked when you arrive:

| Click on the Overview | Opens |
|---|---|
| A station (e.g. *McGinley Square −3.8*) | Rebalancing › *Station through the day* for that station, with its detail and suggested move |
| *Peak hour 5 PM* | Demand › *Hour of day*, 5 PM marked |
| *Busiest day*, or any day on the small trips line | Demand › *Daily trips*, that day marked |
| *Busiest month* | Demand › *By month*, that month marked |
| A route | Routes › *Route map* with the route selected, and its trips by hour |
| A row of the Riders table | The Riders chart for that measure |

**← Overview** in the filter bar (or the browser's Back button) returns. **✕** clears the selection.

![Rebalancing, opened from the Overview on McGinley Square](docs/rebalancing.png)

## Run it

You need Python 3.10+ and an internet connection (D3, Leaflet and the map tiles load from the web).

```bash
# from the repo root, then open http://localhost:8000/dashboard/
python -m http.server 8000
```

The processed tables are committed, so nothing else is needed. Rebuild them only after changing the data or the
cleaning rules: put the four raw zips in `data/raw/` (see [preprocessing/README.md](preprocessing/README.md)), then

```bash
python -m venv .venv
source .venv/bin/activate               # Windows: .venv\Scripts\activate
pip install -r preprocessing/requirements.txt
python preprocessing/run_pipeline.py
```

Open the page through the server. Opening `dashboard/index.html` straight from disk won't work, because the browser
blocks it from loading the CSV files.

## How to read it

- **One filter bar for everything.** Four dropdowns (Months, User type, Bike type, Day type) apply to every chart,
  including the maps and rankings.
  - Each dropdown shows its current value. A filter that isn't "All" is highlighted in blue, so filtered data is never
    mistaken for the whole.
  - Months is a checklist: tick several, or click **only** next to a month to show just that one.
  - **Reset** appears only when something is filtered or selected. The trip count at the right follows the filters.
  - Keyboard: ↓ opens a dropdown, ↑ ↓ move, Enter picks, Esc closes.
- **Shareable links.** The address keeps the tab, the main chart, the filters and the selection, so a copied link
  opens the same view.
- **Linked charts.** Clicking a bar or a summary column filters everything to that group. On the route map, clicking a
  station shows only its routes; clicking a route shows its trips by hour. On Rebalancing, clicking a station (map,
  list or grid) shows its day profile and detail.
- **Bike change** (Rebalancing) is arrivals minus departures per day: a minus sign (red) means the station loses
  bikes and risks running empty; a plus sign (blue) means it fills up and risks running out of docks. Departures
  count by the hour a trip starts, arrivals by the hour it ends. *Time of day* (morning peak, midday, evening peak,
  night) limits the map, lists and KPIs to those hours.
- **Suggested moves** come from the largest drop (or rise) of a station's bike count within the day, not from its
  all-day total: Hamilton Park ends the day almost even but loses about 11 bikes by noon.
- **Fair comparisons.** Per-day averages divide by the matching calendar days, so a month with five Mondays doesn't
  look busier. The duration histogram, the heatmaps and "Daily rhythm" can show each group's share of its own trips,
  so the smaller casual group stays readable next to members. Side-by-side heatmaps share one colour scale, shown
  under the maps. Comparison charts always show every group and fade the
  ones the filter leaves out.
- **Durations.** Trips over 3 hours and false starts are removed. Medians come from 1-minute bins and are checked
  against the exact values by the pipeline; the average sits above the median because a few long trips pull it up.
- **Routes are directed.** A→B and B→A are ranked separately; ⇄ marks a route whose opposite direction is also in
  the list. Round trips are left out of the rankings.
- **Any number of months.** Colours, dash patterns and calendars are generated, so the dashboard also works with one
  month or a whole year of trip files.
- **Screens.** Built for laptop and desktop windows (light and dark mode). Below about 1100 px wide the panels stack
  and the page scrolls.

## Code layout

```
preprocessing/
  citibike_prep.py        clean raw trips -> profile.md, profile.json, trips_clean.parquet, summary/stations.csv
  user_type_prep.py       exact duration stats by user type -> summary/duration_stats*.csv (checks the binned medians)
  hub_tables.py           dashboard tables -> data/processed/hub/ (checks totals, stations, calendar, coordinates)
  run_pipeline.py         runs the three steps in order
dashboard/
  index.html, css/style.css
  js/main.js              header and numbered tabs, filter dropdowns, About, workspace layout, card tabs, resizing
  js/state.js             filters, selection and drill-downs, synced to the URL
  js/data.js              loads hub/*.csv and answers every query (no chart reads CSV directly)
  js/views.js             what each tab shows: KPIs, main-chart tabs, side panel (Overview: summary cards)
  js/drill.js             where each Overview item leads
  js/theme.js             dimensions, measures, colours, number formats
  js/ui.js                tooltip, legend, filter dropdown, bar and line chart helpers
  js/basemap.js           shared Leaflet map (Esri grey canvas, OpenStreetMap fallback)
  js/charts/overview.js   Overview cards and Highlights
  js/charts/rebalance.js  bike-change map, losing/gaining lists, station through the day, stations × hour, detail
  js/charts/time.js       Demand: daily trend, hour of day, day of week, by month, key facts
  js/charts/riders.js     Riders: comparison, summary, trip length, heatmaps, daily rhythm, mix by month
  js/charts/routes.js     Routes: map, top routes, selected route, route summary, busiest stations
  js/charts/kpis.js       KPI tiles
```

To add a chart, write a definition in one of the `js/charts/*.js` files (the format is documented at the top of
`js/charts/index.js`), register it in `index.js`, and add it as a tab in `views.js`.

## Team

| Member | Work |
|---|---|
| **Bảo** | Data pipeline, shared filters, dashboard integration, Rebalancing, Routes *(question 3)* |
| **Khải** | Demand *(question 2)* |
| **Hồng Ngọc** | Riders *(question 1)* |

The Overview is shared team work.

## Data

Citi Bike System Data (https://citibikenyc.com/system-data), used under the
[NYCBS Data Use Policy](https://citibikenyc.com/data-sharing-policy). Student project, not affiliated with or endorsed
by Citi Bike or Lyft. Cleaning rules, checks and row counts are in
[preprocessing/README.md](preprocessing/README.md), `data/processed/profile.md` and `data/processed/hub/meta.json`.
