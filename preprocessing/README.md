# Preprocessing

Three scripts turn the raw Citi Bike trip files into the small tables the dashboard loads. The web page never
reads raw trips. `run_pipeline.py` runs all three in order.

## Data

- Source: https://s3.amazonaws.com/tripdata/index.html (Citi Bike System Data, NYCBS Data Use Policy)
- Files used: the Jersey City / Hoboken files for January, April, July and October 2025
  (`JC-202501-…`, `JC-202504-…`, `JC-202507-…`, `JC-202510-…`).
- Download them from https://s3.amazonaws.com/tripdata/ (October is named `JC-202510-citibike-tripdata.zip`,
  without `.csv`) and put the four zips in `data/raw/`. That folder is in `.gitignore`: **do not commit raw data.**

## Run

Needs Python 3.10+ and DuckDB (1.x or 2.x).

```bash
python3 -m venv .venv
source .venv/bin/activate              # Windows: .venv\Scripts\activate
pip install -r preprocessing/requirements.txt

python preprocessing/run_pipeline.py   # reads data/raw/*.zip, takes a few seconds
```

| Step | Script | Writes |
|---|---|---|
| 1 | `citibike_prep.py --input data/raw --out data/processed` | `profile.md`, `profile.json`, `trips_clean.parquet`, `summary/stations.csv` |
| 2 | `user_type_prep.py` | `summary/duration_stats.csv`, `summary/duration_stats_by_bike.csv` |
| 3 | `hub_tables.py` | `hub/*.csv`, `hub/meta.json` |

Each step can be run on its own and overwrites only its own outputs, so the pipeline can be run again at any time.

`--input` takes a folder (every `.zip` and `.csv` in it), single files, or a pattern such as
`data/raw/JC-2025*.zip`. Patterns are expanded by the script, so they also work in Windows cmd and PowerShell.
A file that turns up twice (a zip next to its own unzipped CSV) is read only once.

## Cleaning rules

Counts are for the four JC months (344,095 rows in total). A row can break several rules.

| Rule | Rows |
|---|---|
| Trip started in the month before the file's month (files hold trips that *ended* in that month) | 33 |
| No start station | 1 |
| Same start and end station and shorter than 2 minutes (false start) | 803 |
| Longer than 3 hours | 540 |
| **Dropped** | **1,365** |
| **Kept** | **342,730** |
| …with an end station (used for arrivals and routes) | 341,577 |
| …of those, between two different stations (route rankings) | 330,333 |
| …of those, round trips that end where they started (left out of route rankings) | 11,244 |
| …without an end station (left out of arrivals and routes) | 1,153 |

No trips ended before they started, and no IDs belonged to test or service stations. Station IDs are read as text.
Each station ID gets one name (the most common spelling, e.g. `Monmouth & 6th` / `Monmouth and 6th`), and
coordinates outside the service area are blanked (none in these files). Long trips are not removed below 3 hours.
The dashboard uses medians next to averages because a few long trips pull the average up.

Timestamps in the raw files are `YYYY-MM-DD HH:MM:SS.sss` (24-hour clock) with no time zone. The commute
peaks at 08:00 and 17:00 fit local New York time, so they are treated as local time. Every trip is placed by its
**start** time (date, hour, weekday).

## Checks

The pipeline stops with an error if any of these fail:

- headers are the same in every file and match the expected columns
- departures add up to the kept trips; arrivals add up to the trips with an end station
- kept trips = route trips + round trips + trips without an end station
- every dashboard table adds up to the cleaned trips (or to the trips with an end station, for route tables)
- every station ID in the trips has a row in `stations.csv`
- the dashboard's medians and quartiles, estimated from 1-minute bins, are within 0.25 min of the exact values

Recorded in `hub/meta.json` without stopping: days with no trips at all (`days_without_trips`, none in these files),
stations without valid coordinates and the route trips that cannot be drawn on the map (none).

## Output

| File | Read by | Columns |
|---|---|---|
| `profile.md` | people | full data-quality report: row counts, missing values, durations, cleaning counts |
| `profile.json` | scripts | the key numbers from `profile.md` |
| `trips_clean.parquet` | steps 2 and 3 | one row per kept trip (not committed) |
| `summary/stations.csv` | dashboard | station_id, name, lat, lon (97 JC/Hoboken stations + NYC stations where trips end) |
| `summary/duration_stats*.csv` | report | exact mean, median and percentiles of trip duration by user type (and bike type) |
| `hub/trips_cube.csv` | dashboard | date, hour, member_type, rideable_type, trips, duration_sum_min |
| `hub/duration_bins.csv` | dashboard | month, day_type, member_type, rideable_type, minute, trips (1-minute bins) |
| `hub/station_activity.csv` | dashboard | station_id, month, day_type, member_type, rideable_type, departures, arrivals |
| `hub/station_hourly.csv` | dashboard | station_id, month, day_type, member_type, rideable_type, hour, departures (by start hour), arrivals (by end hour) |
| `hub/routes.csv` | dashboard | start_station_id, end_station_id, month, day_type, member_type, rideable_type, trips, duration_sum_min |
| `hub/route_hourly.csv` | dashboard | as routes, plus hour; only pairs that reach the top 30 under some filter |
| `hub/meta.json` | dashboard | row counts, build time, calendar and the checks above |

- `day_type` is `weekday` (Mon–Fri) or `weekend` (Sat–Sun).
- In `station_activity.csv` departures and arrivals are both counted by the trip's start time, so they follow the
  same filters.
- In `station_hourly.csv` departures count by the hour a trip starts and arrivals by the hour it ends (month, day type
  and the other filters still come from the start), so the dashboard can show when a station actually loses or gains
  bikes. The pipeline checks that departures add up to the kept trips and arrivals to the trips with an end station.
- Routes are directed: A→B and B→A are separate rows. `hub/routes.csv` keeps every pair, round trips included; the
  dashboard leaves round trips out of the rankings.
- All hub tables share the same four filter dimensions (month, day type, user type, bike type), so every dashboard
  filter works on every chart.

## Options (`citibike_prep.py`)

| Flag | Default | Meaning |
|---|---|---|
| `--max-duration-min` | 180 | Drop trips longer than this |
| `--false-start-sec` | 120 | Drop same-station trips shorter than this |
| `--memory-limit` | 2GB | DuckDB memory limit |
| `--threads` | 0 | 0 = DuckDB default |
| `--keep-work` | off | Keep the extracted CSVs and `trips.duckdb` for extra queries |
