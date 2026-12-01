
import pandas as pd

routes_path = "data/processed/summary/top10_routes.csv"
stations_path = "data/processed/summary/stations.csv"
out_path = "data/processed/summary/top10_routes_named.csv"

routes = pd.read_csv(routes_path, dtype={"start_station_id": str, "end_station_id": str})
stations = pd.read_csv(stations_path, dtype={"station_id": str})

stations = stations.drop_duplicates("station_id")

start_names = stations.rename(columns={
    "station_id": "start_station_id",
    "name": "start_station_name"
})[["start_station_id", "start_station_name"]]

end_names = stations.rename(columns={
    "station_id": "end_station_id",
    "name": "end_station_name"
})[["end_station_id", "end_station_name"]]

result = routes.merge(start_names, on="start_station_id", how="left")
result = result.merge(end_names, on="end_station_id", how="left")

print(result.to_string(index=False))
print("\nMissing start names:", result["start_station_name"].isna().sum())
print("Missing end names:", result["end_station_name"].isna().sum())

result.to_csv(out_path, index=False)
print(f"\nSaved to: {out_path}")
