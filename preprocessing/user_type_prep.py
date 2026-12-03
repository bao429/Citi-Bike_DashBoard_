#!/usr/bin/env python3
"""Exact trip-duration statistics by user type, for the report and as a check on the dashboard.

Reads the CLEANED trips written by citibike_prep.py (data/processed/trips_clean.parquet) and writes
into data/processed/summary/:

  duration_stats.csv          member_type, trips, pct_trips, mean/median/p25/p75/p90/p95/p99 (min), pct_weekend
  duration_stats_by_bike.csv  member_type, rideable_type, trips, mean_min, median_min, p25_min, p75_min

The browser does not load these files. The dashboard estimates medians and quartiles from 1-minute
bins (hub/duration_bins.csv); this script checks that those estimates are within --tolerance minutes
of the exact values, so the numbers on screen can be quoted in the report.

Usage (from the project root, after citibike_prep.py):
    python preprocessing/user_type_prep.py
"""
import argparse
import os
import sys

import duckdb

REQUIRED = {"member_type", "rideable_type", "duration_min", "weekday"}


def q(path):
    """Escape a path for use inside a SQL string literal."""
    return path.replace("\\", "/").replace("'", "''")


def binned_quantile(bins, p):
    """Same method as quantile() in dashboard/js/data.js: 1-minute bins, linear inside a bin."""
    n = sum(bins.values())
    target, cum = p * n, 0
    for minute in sorted(bins):
        c = bins[minute]
        if cum + c >= target:
            return minute + (target - cum) / c
        cum += c
    return max(bins) + 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--trips", default=os.path.join("data", "processed", "trips_clean.parquet"))
    ap.add_argument("--out", default=os.path.join("data", "processed", "summary"))
    ap.add_argument("--max-min", type=float, default=180,
                    help="longest trip (minutes) allowed in the cleaned data; must match citibike_prep.py")
    ap.add_argument("--tolerance", type=float, default=0.25,
                    help="largest allowed gap (minutes) between binned and exact quartiles (default 0.25)")
    args = ap.parse_args()

    if not os.path.exists(args.trips):
        sys.exit(f"Cannot find {args.trips}. Run preprocessing/citibike_prep.py first.")
    os.makedirs(args.out, exist_ok=True)
    con = duckdb.connect()

    # ---- 1. load and check ------------------------------------------------------------
    src = f"read_parquet('{q(args.trips)}')"
    cols = {r[0] for r in con.execute(f"DESCRIBE SELECT * FROM {src}").fetchall()}
    missing = REQUIRED - cols
    if missing:
        sys.exit(f"{args.trips} is missing columns: {sorted(missing)}. Re-run citibike_prep.py.")
    con.execute(f"CREATE TABLE t AS SELECT member_type, rideable_type, duration_min, weekday FROM {src}")
    n = con.execute("SELECT count(*) FROM t").fetchall()[0][0]
    bad = con.execute(f"""
        SELECT count(*) FROM t
        WHERE member_type NOT IN ('member', 'casual') OR member_type IS NULL OR rideable_type IS NULL
           OR duration_min IS NULL OR duration_min <= 0 OR duration_min > {args.max_min}
           OR weekday NOT BETWEEN 1 AND 7
    """).fetchall()[0][0]
    if bad:
        sys.exit(f"{bad:,} cleaned rows have an unexpected user type, bike type, duration or weekday.")
    print(f"Cleaned trips read: {n:,}")

    # ---- 2. tables ----------------------------------------------------------------------
    con.execute("""
        CREATE TABLE duration_stats AS
        SELECT member_type, count(*) AS trips,
               round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS pct_trips,
               round(avg(duration_min), 2) AS mean_min,
               round(median(duration_min), 2) AS median_min,
               round(quantile_cont(duration_min, 0.25), 2) AS p25_min,
               round(quantile_cont(duration_min, 0.75), 2) AS p75_min,
               round(quantile_cont(duration_min, 0.90), 2) AS p90_min,
               round(quantile_cont(duration_min, 0.95), 2) AS p95_min,
               round(quantile_cont(duration_min, 0.99), 2) AS p99_min,
               round(100.0 * avg((weekday >= 6)::INT), 1) AS pct_weekend
        FROM t GROUP BY member_type ORDER BY member_type;

        CREATE TABLE duration_stats_by_bike AS
        SELECT member_type, rideable_type, count(*) AS trips,
               round(avg(duration_min), 2) AS mean_min,
               round(median(duration_min), 2) AS median_min,
               round(quantile_cont(duration_min, 0.25), 2) AS p25_min,
               round(quantile_cont(duration_min, 0.75), 2) AS p75_min
        FROM t GROUP BY ALL ORDER BY ALL;
    """)

    # ---- 3. checks ----------------------------------------------------------------------
    for name in ("duration_stats", "duration_stats_by_bike"):
        s = con.execute(f"SELECT sum(trips) FROM {name}").fetchall()[0][0]
        assert s == n, f"{name}: trips add up to {s:,} but the cleaned data has {n:,}"
    # the dashboard's binned quartiles must be close to the exact ones
    worst = 0.0
    for mt, p25, med, p75 in con.execute("SELECT member_type, p25_min, median_min, p75_min FROM duration_stats").fetchall():
        bins = dict(con.execute("SELECT CAST(floor(duration_min) AS INTEGER), count(*) FROM t WHERE member_type = ? GROUP BY 1",
                                [mt]).fetchall())
        for p, exact in ((0.25, p25), (0.5, med), (0.75, p75)):
            gap = abs(binned_quantile(bins, p) - exact)
            worst = max(worst, gap)
            if gap > args.tolerance:
                sys.exit(f"{mt} p{int(p * 100)}: binned estimate is {gap:.2f} min from the exact value {exact}. "
                         f"Use finer duration bins in hub_tables.py.")
    print(f"Checks passed: tables add up to the cleaned trips; binned quartiles are within {worst:.2f} min of exact.")

    # ---- 4. write -------------------------------------------------------------------------
    for name in ("duration_stats", "duration_stats_by_bike"):
        path = os.path.join(args.out, f"{name}.csv")
        con.execute(f"COPY {name} TO '{q(path)}' (HEADER, DELIMITER ',')")
        print(f"  {name}.csv  {con.execute(f'SELECT count(*) FROM {name}').fetchall()[0][0]} rows")
    for title, name in (("Member vs casual", "duration_stats"), ("By bike type", "duration_stats_by_bike")):
        cur = con.execute(f"SELECT * FROM {name}")
        print(f"\n{title}:\n  " + " | ".join(c[0] for c in cur.description))
        for r in cur.fetchall():
            print("  " + " | ".join(str(v) for v in r))
    con.close()


if __name__ == "__main__":
    main()
