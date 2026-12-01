"""Quality checks for the station & route analysis (part 4).

Run from the project root after preprocessing, top10_routes.py and enrich_top10.py:
    python route_qc.py
Exits with an error if any check fails.
"""
import json
import sys

import pandas as pd

base = "data/processed/"
summary = base + "summary/"

# Same service-area box as preprocessing/citibike_prep.py
LAT_MIN, LAT_MAX = 40.55, 40.95
LON_MIN, LON_MAX = -74.20, -73.70

routes = pd.read_csv(summary + "routes.csv", dtype={"start_station_id": str, "end_station_id": str})
stations = pd.read_csv(summary + "stations.csv", dtype={"station_id": str})
top10 = pd.read_csv(summary + "top10_routes_named.csv", dtype={"start_station_id": str, "end_station_id": str})
with open(base + "profile.json", encoding="utf-8") as f:
    profile = json.load(f)

failures = []


def check(name, ok, detail=""):
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))
    if not ok:
        failures.append(name)


print("=== ROUTE DATA QUALITY CHECK ===\n")

# 1. routes.csv itself
key_cols = ["start_station_id", "end_station_id", "member_type", "day_type", "trips"]
check("routes.csv has no missing values in key columns",
      routes[key_cols].notna().all().all())
check("trip counts are positive whole numbers",
      (routes["trips"] > 0).all() and (routes["trips"] % 1 == 0).all())
check("no round trips (start = end) in routes.csv",
      (routes["start_station_id"] != routes["end_station_id"]).all())
check("one row per route x member type x day type",
      not routes.duplicated(["start_station_id", "end_station_id", "member_type", "day_type"]).any())

# 2. Reconcile with the cleaned trip counts from preprocessing
route_total = int(routes["trips"].sum())
if "route_trips" in profile:
    kept = profile["kept_trips"]
    route_trips = profile["route_trips"]
    round_trips = profile["round_trips"]
    no_end = profile["kept_no_end_station"]
    check("routes.csv adds up to all trips between two different stations",
          route_total == route_trips, f"{route_total:,} vs {route_trips:,}")
    check("route + round trips + no end station = cleaned trips",
          route_trips + round_trips + no_end == kept,
          f"{route_trips:,} + {round_trips:,} + {no_end:,} = {route_trips + round_trips + no_end:,} (cleaned: {kept:,})")
else:
    check("profile.json has the route reconciliation", False,
          "re-run preprocessing/citibike_prep.py to add it")

# 3. Stations: one name per ID, valid coordinates
check("each station ID appears once in stations.csv", not stations["station_id"].duplicated().any())
lat = pd.to_numeric(stations["lat"], errors="coerce")
lon = pd.to_numeric(stations["lon"], errors="coerce")
valid = lat.between(LAT_MIN, LAT_MAX) & lon.between(LON_MIN, LON_MAX)
valid_ids = set(stations.loc[valid, "station_id"])
check("all stations have coordinates inside the service area",
      valid.all(), f"{(~valid).sum()} invalid of {len(stations)}")

route_ids = set(routes["start_station_id"]) | set(routes["end_station_id"])
unknown = route_ids - set(stations["station_id"])
check("every station in routes.csv is in stations.csv", not unknown, f"{len(unknown)} unknown")

drawable = routes["start_station_id"].isin(valid_ids) & routes["end_station_id"].isin(valid_ids)
not_drawable = int(routes.loc[~drawable, "trips"].sum())
print(f"       route trips that cannot be drawn on the map: {not_drawable:,}")

# 4. Top 10: recompute from routes.csv and compare with the saved file
recomputed = (
    routes.groupby(["start_station_id", "end_station_id"], as_index=False)["trips"].sum()
    .sort_values(["trips", "start_station_id", "end_station_id"], ascending=[False, True, True])
    .head(10).reset_index(drop=True)
)
saved = top10.sort_values("rank").reset_index(drop=True)
same = (
    len(saved) == 10
    and (recomputed["start_station_id"] == saved["start_station_id"]).all()
    and (recomputed["end_station_id"] == saved["end_station_id"]).all()
    and (recomputed["trips"] == saved["trips"]).all()
)
check("top10_routes_named.csv matches routes.csv", same)
check("top 10 routes have both station names",
      saved[["start_station_name", "end_station_name"]].notna().all().all())
check("top 10 stations all have valid coordinates",
      saved["start_station_id"].isin(valid_ids).all() and saved["end_station_id"].isin(valid_ids).all())

# 5. Summary numbers for the report
pairs = routes[["start_station_id", "end_station_id"]].drop_duplicates().shape[0]
top10_trips = int(saved["trips"].sum())
print("\n=== SUMMARY ===")
print(f"Route trips analysed:          {route_total:,}")
print(f"Directed station pairs:        {pairs:,}")
print(f"Top 10 routes:                 {top10_trips:,} trips ({100 * top10_trips / route_total:.1f}% of route trips)")

saved_pairs = set(zip(saved["start_station_id"], saved["end_station_id"]))
reverse_pairs = sorted({tuple(sorted(p)) for p in saved_pairs if (p[1], p[0]) in saved_pairs})
print(f"Pairs in the top 10 that appear in both directions: {len(reverse_pairs)}")

print("\n=== TOP 10 ROUTES ===")
print(saved[["rank", "start_station_name", "end_station_name", "trips"]].to_string(index=False))

if failures:
    print(f"\n{len(failures)} check(s) failed.")
    sys.exit(1)
print("\nAll checks passed.")
