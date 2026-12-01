
import pandas as pd
import matplotlib.pyplot as plt

path = "data/processed/summary/top10_routes_named.csv"
df = pd.read_csv(path)

df["route"] = (
    df["start_station_name"].astype(str)
    + " → "
    + df["end_station_name"].astype(str)
)

df = df.sort_values("trips", ascending=True)

fig, ax = plt.subplots(figsize=(12, 7))
ax.barh(df["route"], df["trips"])
ax.set_title("Top 10 Most Common Directed Citi Bike Routes")
ax.set_xlabel("Number of Trips")
ax.set_ylabel("Route")
ax.grid(axis="x", alpha=0.3)

plt.tight_layout()
plt.savefig(
    "data/processed/summary/top10_routes.png",
    dpi=200,
    bbox_inches="tight"
)
plt.close(fig)  # save only; plt.show() would open a window and wait

print("Saved: data/processed/summary/top10_routes.png")
