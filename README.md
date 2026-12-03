# Citi Bike JC Hub

An interactive dashboard for Citi Bike trips in Jersey City and Hoboken (January, April, July and October 2025).
It answers three questions:

| View | Question | Analysis |
|---|---|---|
| Riders | How do travel patterns differ between user types? | Hồng Ngọc |
| Time | How does Citi Bike usage vary over time? | Khai |
| Routes | What are the most common travel routes between stations? | Long (first version), Bảo |

Data pipeline, shared filters and dashboard integration: Bảo.

**Overview** shows all three together. In **Explore** you pick which chart goes in each slot.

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
  the map and route rankings. The URL keeps the current view and filters, so you can share a link to a specific state.
- **Every card is configurable.** *Show* changes the measure (trips, average per day, average or median duration) and
  *Split by* changes the breakdown (user type, bike type, day type, month). Changes are remembered in the browser.
- **Linked charts.** Clicking a bar or a summary column filters the whole hub to that group. On the map, clicking a
  station shows only its routes. Clicking a route (on the map or in the ranking) updates "Selected route by hour" and
  "Route summary".
- **Comparison charts** (share bars, box plot, summary, heatmaps) always show every group. The filter for that same
  dimension fades the other groups instead of hiding them.
- **Fair comparisons.** Per-day averages divide by the number of matching calendar days (taken from the calendar, not
  from the trips, so a day without trips still counts), so a month with five Mondays doesn't look busier. The
  duration histogram, the heatmap and "When each group rides" show each group's share of its own trips, so the
  smaller casual group stays readable next to members.
- **Durations.** The histogram (with a cumulative view) is the main duration chart; the box plot is in Explore.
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
  js/main.js           filter bar, tabs, cards, Explore builder
  js/state.js          filters + selection, synced to the URL
  js/data.js           loads hub/*.csv and answers every query (no chart reads CSV directly)
  js/theme.js          dimensions, measures, colours, number formats (shared by everyone)
  js/ui.js             tooltip, legend, bar/line chart helpers
  js/views.js          which cards each view shows
  js/charts/time.js    Q2 - trend, hour of day, day of week, by month
  js/charts/riders.js  Q1 - group comparison, summary, duration histogram, heatmaps, daily rhythm, mix by month, box plot
  js/charts/routes.js  Q3 - map, top routes, selected route, route summary, top stations
  js/charts/kpis.js    KPI tiles (usage, riders and routes)
```

To add a chart, write a definition in one of the `js/charts/*.js` files (the format is documented at the top of
`js/charts/index.js`), register it in `index.js`, and either place it in a view in `views.js` or pick it in Explore.

## Data

Citi Bike System Data, https://citibikenyc.com/system-data, used under the NYCBS Data Use Policy. Student project, not
affiliated with or endorsed by Citi Bike or Lyft. Cleaning rules, checks and row counts are in
`preprocessing/README.md`, `data/processed/profile.md` and `data/processed/hub/meta.json`.
