# Preprocessing

`citibike_prep.py` reads the Citi Bike trip files, checks and cleans them, and writes four small summary
tables for the dashboard. The web page loads only these summary tables, never the raw trips.

## Data

- Source: https://s3.amazonaws.com/tripdata/index.html (NYCBS Data Use Policy)
- Files used: the Jersey City / Hoboken files for January, April, July and October 2025
  (`JC-202501-…`, `JC-202504-…`, `JC-202507-…`, `JC-202510-…`).
- Download them from https://s3.amazonaws.com/tripdata/ (October is named `JC-202510-citibike-tripdata.zip`,
  without `.csv`) and put the four zips in `data/raw/`. That folder is in `.gitignore`: **do not commit raw data.**

## Run

Needs Python 3.10+ and DuckDB.

```bash
python3 -m venv .venv
source .venv/bin/activate              # Windows: .venv\Scripts\activate
pip install -r preprocessing/requirements.txt

python preprocessing/run_pipeline.py        # all steps: citibike_prep -> user_type_prep -> hub_tables
```

`run_pipeline.py` runs these three scripts in order (each can also be run on its own):

1. `citibike_prep.py --input data/raw/*.zip --out data/processed` cleans the trips
2. `user_type_prep.py` builds the user-type tables in `summary/`
3. `hub_tables.py` builds the dashboard tables in `data/processed/hub/` (see below)

It takes a few seconds. Output:

- `data/processed/profile.md`: row counts, missing values, duration checks and the cleaning counts
- `data/processed/summary/*.csv`: the four tables below

The script unzips into a temporary `_work/` folder and deletes it at the end.

## Cleaning rules

Counts are for the four JC months (344,095 rows in total).

| Rule | Rows |
|---|---|
| Trip started in the month before the file's month (files hold trips that *ended* in that month) | 33 |
| No start station | 1 |
| Same start and end station and shorter than 2 minutes (false start) | 803 |
| Longer than 3 hours | 540 |
| **Dropped** | **1,365** |
| **Kept** | **342,720** |
| …of which have an end station (used for arrivals and routes) | 341,577 |

Also done: station IDs are read as text, each station ID gets one name (the most common spelling), and
coordinates outside the service area are blanked (none in these files).

Timestamps in the raw files are `YYYY-MM-DD HH:MM:SS.sss` (24-hour clock) with no time zone. The commute
peaks at 08:00 and 17:00 fit local New York time, so they are treated as local time.

## Output tables

| File | Rows | Size | Columns |
|---|---|---|---|
| `stations.csv` | 337 | 15 KB | station_id, name, lat, lon |
| `station_hourly.csv` | 83,404 | 2.4 MB | station_id, month, weekday, hour, member_type, departures, arrivals |
| `daily.csv` | 246 | 8 KB | date, member_type, trips, avg_duration_min, median_duration_min |
| `routes.csv` | 400 | 14 KB | start_station_id, end_station_id, member_type, day_type, trips, median_duration_min |

- `weekday` is 1 = Monday … 7 = Sunday. `day_type` is `weekday` or `weekend`.
- Departures are counted at the start station by start time, arrivals at the end station by end time.
- `routes.csv` leaves out round trips and keeps the top 100 routes for each member type and day type.
- `stations.csv` has 97 Jersey City / Hoboken stations plus the New York stations where some trips end.

## Options

| Flag | Default | Meaning |
|---|---|---|
| `--top-routes` | 100 | Routes kept per member type × day type |
| `--max-duration-min` | 180 | Drop trips longer than this |
| `--false-start-sec` | 120 | Drop same-station trips shorter than this |
| `--memory-limit` | 2GB | DuckDB memory limit |
| `--threads` | 0 | 0 = DuckDB default |
| `--keep-work` | off | Keep the extracted CSVs and `trips.duckdb` for extra queries |

## Dashboard tables (`data/processed/hub/`)

Written by `hub_tables.py` from `trips_clean.parquet`. Every table is checked to add up to the cleaned trips
(342,730), or to the trips with an end station (341,577) for the route tables.

| File | Columns |
|---|---|
| `trips_cube.csv` | date, hour, member_type, rideable_type, trips, duration_sum_min |
| `duration_bins.csv` | month, day_type, member_type, rideable_type, minute, trips (1-minute bins) |
| `station_activity.csv` | station_id, month, day_type, member_type, rideable_type, departures, arrivals |
| `routes.csv` | start_station_id, end_station_id, month, day_type, member_type, rideable_type, trips, duration_sum_min |
| `route_hourly.csv` | as routes, plus hour; only pairs that reach the top 30 under some filter |
| `meta.json` | row counts, build time, round trips (11,244) and trips without an end station (1,153) |

All columns use the same four filter dimensions (month, day type, user type, bike type), so every dashboard filter
works on every chart. `routes.csv` keeps every directed pair, including round trips; the dashboard leaves round
trips out of the rankings.
