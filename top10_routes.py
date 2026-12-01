
import pandas as pd

routes_path = "data/processed/summary/routes.csv"
out_path = "data/processed/summary/top10_routes.csv"

routes = pd.read_csv(routes_path, dtype={
    "start_station_id": str,
    "end_station_id": str
})

# Sum trips across member type and day type for each directed route.
ranked = (
    routes.groupby(
        ["start_station_id", "end_station_id"],
        as_index=False
    )["trips"]
    .sum()
    .sort_values(
        ["trips", "start_station_id", "end_station_id"],
        ascending=[False, True, True]
    )
    .head(10)
    .reset_index(drop=True)
)

ranked.insert(0, "rank", range(1, len(ranked) + 1))
ranked.to_csv(out_path, index=False)

print(ranked.to_string(index=False))
print(f"\nSaved to: {out_path}")
