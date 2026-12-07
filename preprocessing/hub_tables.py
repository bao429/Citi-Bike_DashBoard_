#!/usr/bin/env python3
"""Tables for the dashboard hub (dashboard/index.html).

Reads the CLEANED trips written by citibike_prep.py (data/processed/trips_clean.parquet) and writes
small tables into data/processed/hub/. Every chart in the hub is computed in the browser from these:

  trips_cube.csv        date, hour, member_type, rideable_type, trips, duration_sum_min
                        (month, weekday and day_type are derived from date in the browser)
  duration_bins.csv     month, day_type, member_type, rideable_type, minute, trips
                        (1-minute bins, minute = floor(duration); for medians and the duration histogram)
  station_activity.csv  station_id, month, day_type, member_type, rideable_type, departures, arrivals
                        (both counted by the trip's START time, so they follow the same filters)
  station_hourly.csv    station_id, month, day_type, member_type, rideable_type, hour, departures, arrivals
                        (departures by start hour, arrivals by end hour: when docks empty and fill; for rebalancing)
  routes.csv            start_station_id, end_station_id, month, day_type, member_type, rideable_type, trips,
                        duration_sum_min
                        (every directed station pair, round trips included; the hub leaves them out of rankings)
  route_hourly.csv      start_station_id, end_station_id, month, day_type, member_type, rideable_type, hour, trips
                        (only for pairs that reach the top --top-n under some month/day/user/bike filter)
  meta.json             row counts, the calendar and the quality checks below

Checks (the script stops if one fails):
  - every table adds up to the cleaned trips (or to the trips with an end station, for routes)
  - every station ID in the trips is in summary/stations.csv
Recorded in meta.json (reported, not fatal):
  - calendar: the days of each month, and days with no trips at all (a real quiet day or missing data?)
  - stations without valid coordinates and the route trips that therefore cannot be drawn on the map

Usage (from the project root, after citibike_prep.py):
    python preprocessing/hub_tables.py
"""
import argparse
import calendar
import datetime as dt
import json
import os
import sys
import time

import duckdb

# same service-area box as citibike_prep.py
BBOX = dict(lat_min=40.55, lat_max=40.95, lng_min=-74.20, lng_max=-73.70)
REQUIRED = {"member_type", "rideable_type", "duration_min", "date", "month", "hour", "is_weekend", "start_id", "end_id", "ended_at"}


def q(path):
    """Escape a path for use inside a SQL string literal."""
    return path.replace("\\", "/").replace("'", "''")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--trips", default=os.path.join("data", "processed", "trips_clean.parquet"))
    ap.add_argument("--stations", default=os.path.join("data", "processed", "summary", "stations.csv"))
    ap.add_argument("--out", default=os.path.join("data", "processed", "hub"))
    ap.add_argument("--top-n", type=int, default=30,
                    help="route_hourly keeps every pair that is in the top N for some filter (default 30)")
    args = ap.parse_args()

    for path in (args.trips, args.stations):
        if not os.path.exists(path):
            sys.exit(f"Cannot find {path}. Run preprocessing/citibike_prep.py first.")
    os.makedirs(args.out, exist_ok=True)
    t0 = time.time()
    con = duckdb.connect()

    # ---- 1. load and check ------------------------------------------------------------
    src = f"read_parquet('{q(args.trips)}')"
    cols = {r[0] for r in con.execute(f"DESCRIBE SELECT * FROM {src}").fetchall()}
    missing = REQUIRED - cols
    if missing:
        sys.exit(f"{args.trips} is missing columns: {sorted(missing)}. Re-run citibike_prep.py.")
    con.execute(f"""
        CREATE TABLE t AS
        SELECT member_type, rideable_type, duration_min, date, month, hour, hour(ended_at) AS end_hour, start_id, end_id,
               CASE WHEN is_weekend THEN 'weekend' ELSE 'weekday' END AS day_type
        FROM {src}
    """)
    n, n_od, n_round = con.execute("""
        SELECT count(*), count(*) FILTER (end_id IS NOT NULL),
               count(*) FILTER (end_id IS NOT NULL AND start_id = end_id) FROM t""").fetchall()[0]
    bad = con.execute("""
        SELECT count(*) FROM t
        WHERE member_type NOT IN ('member', 'casual') OR rideable_type NOT IN ('classic_bike', 'electric_bike')
           OR duration_min IS NULL OR duration_min <= 0 OR hour NOT BETWEEN 0 AND 23 OR start_id IS NULL
    """).fetchall()[0][0]
    if bad:
        sys.exit(f"{bad:,} cleaned rows have an unexpected user type, bike type, duration, hour or start station.")

    # ---- 2. tables --------------------------------------------------------------------
    con.execute(f"""
        CREATE TABLE trips_cube AS
        SELECT date, hour, member_type, rideable_type, count(*) AS trips,
               round(sum(duration_min), 2) AS duration_sum_min
        FROM t GROUP BY ALL ORDER BY ALL;

        CREATE TABLE duration_bins AS
        SELECT month, day_type, member_type, rideable_type,
               CAST(floor(duration_min) AS INTEGER) AS minute, count(*) AS trips
        FROM t GROUP BY ALL ORDER BY ALL;

        CREATE TABLE station_activity AS
        WITH dep AS (SELECT start_id AS station_id, month, day_type, member_type, rideable_type, count(*) AS departures
                     FROM t GROUP BY ALL),
             arr AS (SELECT end_id AS station_id, month, day_type, member_type, rideable_type, count(*) AS arrivals
                     FROM t WHERE end_id IS NOT NULL GROUP BY ALL)
        SELECT station_id, month, day_type, member_type, rideable_type,
               coalesce(departures, 0) AS departures, coalesce(arrivals, 0) AS arrivals
        FROM dep FULL OUTER JOIN arr USING (station_id, month, day_type, member_type, rideable_type)
        ORDER BY ALL;

        -- departures by the hour the trip started, arrivals by the hour it ended (when the dock fills);
        -- month and day type come from the start, like every other table, so all filters line up
        CREATE TABLE station_hourly AS
        WITH dep AS (SELECT start_id AS station_id, month, day_type, member_type, rideable_type, hour, count(*) AS departures
                     FROM t GROUP BY ALL),
             arr AS (SELECT end_id AS station_id, month, day_type, member_type, rideable_type, end_hour AS hour, count(*) AS arrivals
                     FROM t WHERE end_id IS NOT NULL GROUP BY ALL)
        SELECT station_id, month, day_type, member_type, rideable_type, hour,
               coalesce(departures, 0) AS departures, coalesce(arrivals, 0) AS arrivals
        FROM dep FULL OUTER JOIN arr USING (station_id, month, day_type, member_type, rideable_type, hour)
        ORDER BY ALL;

        CREATE TABLE routes AS
        SELECT start_id AS start_station_id, end_id AS end_station_id, month, day_type, member_type, rideable_type,
               count(*) AS trips, round(sum(duration_min), 2) AS duration_sum_min
        FROM t WHERE end_id IS NOT NULL GROUP BY ALL ORDER BY ALL;

        -- candidate pairs: top N (round trips excluded) under every combination of the month,
        -- day type, user type and bike type filters, including "all"
        CREATE TABLE candidates AS
        SELECT DISTINCT start_station_id, end_station_id FROM (
            SELECT start_station_id, end_station_id,
                   row_number() OVER (PARTITION BY month, day_type, member_type, rideable_type, g ORDER BY trips DESC,
                                      start_station_id, end_station_id) AS rk
            FROM (SELECT start_station_id, end_station_id, month, day_type, member_type, rideable_type,
                         GROUPING(month, day_type, member_type, rideable_type) AS g, sum(trips) AS trips
                  FROM routes WHERE start_station_id <> end_station_id
                  GROUP BY start_station_id, end_station_id, CUBE (month, day_type, member_type, rideable_type)))
        WHERE rk <= {args.top_n};

        CREATE TABLE route_hourly AS
        SELECT start_id AS start_station_id, end_id AS end_station_id, month, day_type, member_type, rideable_type,
               hour, count(*) AS trips
        FROM t JOIN candidates c ON c.start_station_id = t.start_id AND c.end_station_id = t.end_id
        GROUP BY ALL ORDER BY ALL;
    """)
    # month filters with several months selected can rank a pair that is not in any single cell's
    # top N; that is rare, and the hub says "no hourly detail" for such a pair instead of guessing.

    # ---- 3. checks ----------------------------------------------------------------------
    sums = {name: con.execute(f"SELECT sum({col}) FROM {name}").fetchall()[0][0] for name, col in [
        ("trips_cube", "trips"), ("duration_bins", "trips"), ("station_activity", "departures"),
        ("routes", "trips"), ("station_hourly", "departures")]}
    arr = con.execute("SELECT sum(arrivals) FROM station_activity").fetchall()[0][0]
    assert sums["trips_cube"] == n, ("trips_cube", sums["trips_cube"], n)
    assert sums["duration_bins"] == n, ("duration_bins", sums["duration_bins"], n)
    assert sums["station_activity"] == n, ("departures", sums["station_activity"], n)
    assert arr == n_od, ("arrivals", arr, n_od)
    assert sums["routes"] == n_od, ("routes", sums["routes"], n_od)
    assert sums["station_hourly"] == n, ("station_hourly departures", sums["station_hourly"], n)
    sh_arr = con.execute("SELECT sum(arrivals) FROM station_hourly").fetchall()[0][0]
    assert sh_arr == n_od, ("station_hourly arrivals", sh_arr, n_od)
    rh = con.execute("""SELECT count(*) FROM (SELECT start_station_id, end_station_id, sum(trips) s FROM route_hourly GROUP BY 1, 2) h
                        JOIN (SELECT start_station_id, end_station_id, sum(trips) s FROM routes GROUP BY 1, 2) r
                        USING (start_station_id, end_station_id) WHERE h.s <> r.s""").fetchall()[0][0]
    assert rh == 0, f"{rh} pairs in route_hourly do not add up to routes"

    # stations: every ID must be known; coordinates outside the area make a route undrawable
    con.execute(f"""CREATE TABLE st AS SELECT * FROM read_csv('{q(args.stations)}', header=true,
                   types={{'station_id': 'VARCHAR', 'name': 'VARCHAR', 'lat': 'DOUBLE', 'lon': 'DOUBLE'}})""")
    unknown = [r[0] for r in con.execute("""
        SELECT DISTINCT id FROM (SELECT start_id AS id FROM t UNION ALL SELECT end_id FROM t WHERE end_id IS NOT NULL)
        WHERE id NOT IN (SELECT station_id FROM st) ORDER BY 1""").fetchall()]
    if unknown:
        sys.exit(f"{len(unknown)} station IDs are not in {args.stations}: {unknown[:10]}. Re-run citibike_prep.py.")
    con.execute("""CREATE TABLE st_ok AS SELECT station_id FROM st
                   WHERE lat BETWEEN {lat_min} AND {lat_max} AND lon BETWEEN {lng_min} AND {lng_max}""".format(**BBOX))
    no_coord = [r[0] for r in con.execute("SELECT station_id FROM st WHERE station_id NOT IN (SELECT * FROM st_ok) ORDER BY 1").fetchall()]
    undrawable = con.execute("""SELECT coalesce(sum(trips), 0) FROM routes WHERE start_station_id <> end_station_id
        AND (start_station_id NOT IN (SELECT * FROM st_ok) OR end_station_id NOT IN (SELECT * FROM st_ok))""").fetchall()[0][0]
    n_pairs = con.execute("SELECT count(DISTINCT (start_station_id, end_station_id)) FROM routes WHERE start_station_id <> end_station_id").fetchall()[0][0]

    # calendar: every day of every month in the data, and the days with no trips at all
    have = {str(r[0]) for r in con.execute("SELECT DISTINCT date FROM t").fetchall()}
    months = [r[0] for r in con.execute("SELECT DISTINCT month FROM t ORDER BY 1").fetchall()]
    cal = {}
    for m in months:
        y, mo = (int(x) for x in m.split("-"))
        cal[m] = calendar.monthrange(y, mo)[1]
    empty_days = [str(dt.date(int(m[:4]), int(m[5:]), d)) for m in months for d in range(1, cal[m] + 1)
                  if str(dt.date(int(m[:4]), int(m[5:]), d)) not in have]
    if empty_days:
        print(f"  WARNING: {len(empty_days)} days have no trips at all: {empty_days[:10]}. "
              "Check whether the source file is missing data for them before reading the daily charts.")

    # ---- 4. write -------------------------------------------------------------------------
    meta = dict(generated_at=time.strftime("%Y-%m-%d %H:%M"), source=args.trips.replace(os.sep, "/"), kept_trips=n,
                trips_with_end_station=n_od, round_trips=n_round, trips_without_end_station=n - n_od,
                months=months, days_in_month=cal, days_without_trips=empty_days,
                directed_pairs=n_pairs, stations=con.execute("SELECT count(*) FROM st").fetchall()[0][0],
                stations_without_valid_coords=no_coord, route_trips_not_drawable=int(undrawable),
                route_hourly_top_n=args.top_n, tables={})
    for name in ("trips_cube", "duration_bins", "station_activity", "station_hourly", "routes", "route_hourly"):
        path = os.path.join(args.out, f"{name}.csv")
        con.execute(f"COPY {name} TO '{q(path)}' (HEADER, DELIMITER ',')")
        rows = con.execute(f"SELECT count(*) FROM {name}").fetchall()[0][0]
        meta["tables"][name] = dict(rows=rows, kb=round(os.path.getsize(path) / 1024, 1))
        print(f"  {name}.csv  {rows:,} rows  {os.path.getsize(path) / 1024:,.0f} KB")
    with open(os.path.join(args.out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"Checks passed: {n:,} trips, {n_od:,} with an end station, {n_pairs:,} directed station pairs; "
          f"{len(empty_days)} days without trips, {int(undrawable):,} route trips without map coordinates. "
          f"Done in {time.time() - t0:.1f} s.")
    con.close()


if __name__ == "__main__":
    main()
