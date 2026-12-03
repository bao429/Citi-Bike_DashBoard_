#!/usr/bin/env python3
"""Tables for the dashboard hub (dashboard/index.html).

Reads the CLEANED trips written by citibike_prep.py (data/processed/trips_clean.parquet) and writes
small tables into data/processed/hub/. Every chart in the hub is computed in the browser from these:

  trips_cube.csv        date, hour, member_type, rideable_type, trips, duration_sum_min
                        (month, weekday and day_type are derived from date in the browser)
  duration_bins.csv     month, day_type, member_type, rideable_type, minute, trips
                        (1-minute bins, minute = floor(duration); for medians and box plots)
  station_activity.csv  station_id, month, day_type, member_type, rideable_type, departures, arrivals
                        (both counted by the trip's START time, so they follow the same filters)
  routes.csv            start_station_id, end_station_id, month, day_type, member_type, rideable_type, trips,
                        duration_sum_min
                        (every directed station pair, round trips included; the hub leaves them out of rankings)
  route_hourly.csv      start_station_id, end_station_id, month, day_type, member_type, rideable_type, hour, trips
                        (only for pairs that reach the top --top-n under some month/day/user/bike filter)
  meta.json             row counts and the checks below

Checks: every table adds up to the cleaned trips (or to the trips with an end station, for routes).

Usage (from the project root, after citibike_prep.py):
    python preprocessing/hub_tables.py
"""
import argparse
import json
import os
import sys
import time

import duckdb

REQUIRED = {"member_type", "rideable_type", "duration_min", "date", "month", "hour", "is_weekend", "start_id", "end_id"}


def q(path):
    """Escape a path for use inside a SQL string literal."""
    return path.replace("\\", "/").replace("'", "''")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--trips", default=os.path.join("data", "processed", "trips_clean.parquet"))
    ap.add_argument("--out", default=os.path.join("data", "processed", "hub"))
    ap.add_argument("--top-n", type=int, default=30,
                    help="route_hourly keeps every pair that is in the top N for some filter (default 30)")
    args = ap.parse_args()

    if not os.path.exists(args.trips):
        sys.exit(f"Cannot find {args.trips}. Run preprocessing/citibike_prep.py first.")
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
        SELECT member_type, rideable_type, duration_min, date, month, hour, start_id, end_id,
               CASE WHEN is_weekend THEN 'weekend' ELSE 'weekday' END AS day_type
        FROM {src}
    """)
    n, n_od, n_round = con.execute("""
        SELECT count(*), count(*) FILTER (end_id IS NOT NULL),
               count(*) FILTER (end_id IS NOT NULL AND start_id = end_id) FROM t""").fetchone()
    bad = con.execute("""
        SELECT count(*) FROM t
        WHERE member_type NOT IN ('member', 'casual') OR rideable_type NOT IN ('classic_bike', 'electric_bike')
           OR duration_min IS NULL OR duration_min <= 0 OR hour NOT BETWEEN 0 AND 23 OR start_id IS NULL
    """).fetchone()[0]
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
    sums = {name: con.execute(f"SELECT sum({col}) FROM {name}").fetchone()[0] for name, col in [
        ("trips_cube", "trips"), ("duration_bins", "trips"), ("station_activity", "departures"),
        ("routes", "trips")]}
    arr = con.execute("SELECT sum(arrivals) FROM station_activity").fetchone()[0]
    assert sums["trips_cube"] == n, ("trips_cube", sums["trips_cube"], n)
    assert sums["duration_bins"] == n, ("duration_bins", sums["duration_bins"], n)
    assert sums["station_activity"] == n, ("departures", sums["station_activity"], n)
    assert arr == n_od, ("arrivals", arr, n_od)
    assert sums["routes"] == n_od, ("routes", sums["routes"], n_od)
    rh = con.execute("""SELECT count(*) FROM (SELECT start_station_id, end_station_id, sum(trips) s FROM route_hourly GROUP BY 1, 2) h
                        JOIN (SELECT start_station_id, end_station_id, sum(trips) s FROM routes GROUP BY 1, 2) r
                        USING (start_station_id, end_station_id) WHERE h.s <> r.s""").fetchone()[0]
    assert rh == 0, f"{rh} pairs in route_hourly do not add up to routes"

    # ---- 4. write -------------------------------------------------------------------------
    meta = dict(generated_at=time.strftime("%Y-%m-%d %H:%M"), source=args.trips, kept_trips=n,
                trips_with_end_station=n_od, round_trips=n_round, trips_without_end_station=n - n_od,
                months=[r[0] for r in con.execute("SELECT DISTINCT month FROM t ORDER BY 1").fetchall()],
                route_hourly_top_n=args.top_n, tables={})
    for name in ("trips_cube", "duration_bins", "station_activity", "routes", "route_hourly"):
        path = os.path.join(args.out, f"{name}.csv")
        con.execute(f"COPY {name} TO '{q(path)}' (HEADER, DELIMITER ',')")
        rows = con.execute(f"SELECT count(*) FROM {name}").fetchone()[0]
        meta["tables"][name] = dict(rows=rows, kb=round(os.path.getsize(path) / 1024, 1))
        print(f"  {name}.csv  {rows:,} rows  {os.path.getsize(path) / 1024:,.0f} KB")
    with open(os.path.join(args.out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"Checks passed: {n:,} trips, {n_od:,} with an end station. Done in {time.time() - t0:.1f} s.")
    con.close()


if __name__ == "__main__":
    main()
