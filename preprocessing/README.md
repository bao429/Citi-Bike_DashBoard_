# Preprocessing

`citibike_prep.py` reads the Citi Bike trip files, checks and cleans them, and writes four small summary
tables for the dashboard. The web page loads only these summary tables, never the raw trips.

## Data

- Source: https://s3.amazonaws.com/tripdata/index.html (NYCBS Data Use Policy)
- Files used: the Jersey City / Hoboken files for January, April, July and October 2025
  (`JC-202501-…`, `JC-202504-…`, `JC-202507-…`, `JC-202510-…`).
- Put the four zips in `data/raw/`. That folder is in `.gitignore`: **do not commit raw data.**

## Run

Needs Python 3.10+. `requirements.txt` installs DuckDB for this script, plus pandas, folium and
matplotlib for the route scripts in the project root.

```bash
python3 -m venv .venv
source .venv/bin/activate              # Windows: .venv\Scripts\activate
pip install -r preprocessing/requirements.txt

python preprocessing/citibike_prep.py --input data/raw --out data/processed
```

`--input` takes a folder (every `.zip` and `.csv` in it is read), single files, or a pattern such as
`data/raw/JC-2025*.zip`. The script expands patterns itself, so they also work in Windows cmd and
PowerShell. A file that turns up twice (a zip next to its unzipped CSV) is read only once.

It takes a few seconds. Output:

- `data/processed/profile.md`: row counts, missing values, duration checks and the cleaning counts
- `data/processed/profile.json`: the same key numbers for scripts and the dashboard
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
| …of which go between two different stations (`routes.csv`) | 330,333 |
| …round trips, same start and end station (left out of `routes.csv`) | 11,244 |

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
| `routes.csv` | 21,967 | 747 KB | start_station_id, end_station_id, member_type, day_type, trips, median_duration_min |

- `weekday` is 1 = Monday … 7 = Sunday. `day_type` is `weekday` or `weekend`.
- Departures are counted at the start station by start time, arrivals at the end station by end time.
- `routes.csv` leaves out round trips and keeps every directed station pair (A→B and B→A are separate rows),
  split by member type and day type. Its `trips` add up to 330,333; the script stops with an error if they do not.
- `stations.csv` has 97 Jersey City / Hoboken stations plus the New York stations where some trips end.

## Options

| Flag | Default | Meaning |
|---|---|---|
| `--top-routes` | 0 | Routes kept per member type × day type (0 = keep all) |
| `--max-duration-min` | 180 | Drop trips longer than this |
| `--false-start-sec` | 120 | Drop same-station trips shorter than this |
| `--memory-limit` | 2GB | DuckDB memory limit |
| `--threads` | 0 | 0 = DuckDB default |
| `--keep-work` | off | Keep the extracted CSVs and `trips.duckdb` for extra queries |
