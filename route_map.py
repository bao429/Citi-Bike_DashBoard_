"""Static map of the Top 10 directed routes (folium / Leaflet + OpenStreetMap).

Run from the project root after top10_routes.py and enrich_top10.py:
    python route_map.py
Writes data/processed/summary/route_map.html. The interactive version for the
dashboard is dashboard/charts/route_charts.js.

Each route is drawn as a slight curve that bends to the right of its direction of
travel, with an arrow, so A→B and B→A show as two separate lines.
"""
import math

import folium
import pandas as pd

base = "data/processed/summary/"

# Same service-area box as preprocessing/citibike_prep.py
LAT_MIN, LAT_MAX = 40.55, 40.95
LON_MIN, LON_MAX = -74.20, -73.70

stations = pd.read_csv(base + "stations.csv", dtype={"station_id": str})
routes = pd.read_csv(
    base + "top10_routes_named.csv",
    dtype={"start_station_id": str, "end_station_id": str}
).sort_values("rank")

# Convert coordinates and discard invalid ones.
stations["lat"] = pd.to_numeric(stations["lat"], errors="coerce")
stations["lon"] = pd.to_numeric(stations["lon"], errors="coerce")
stations = stations.dropna(subset=["lat", "lon"])
stations = stations[
    stations["lat"].between(LAT_MIN, LAT_MAX)
    & stations["lon"].between(LON_MIN, LON_MAX)
].drop_duplicates("station_id")
if stations.empty:
    raise ValueError("No stations have valid coordinates.")

station_lookup = stations.set_index("station_id").to_dict("index")


# ---- geometry helpers (local flat projection; fine at city scale) -----------------
def to_xy(lat, lon, lat0):
    return lon * math.cos(math.radians(lat0)), lat


def to_latlon(x, y, lat0):
    return y, x / math.cos(math.radians(lat0))


def curved_route(a, b, bend=0.15, steps=24):
    """Points on a quadratic curve from a to b, bulging to the right of travel."""
    lat0 = (a[0] + b[0]) / 2
    ax, ay = to_xy(*a, lat0)
    bx, by = to_xy(*b, lat0)
    dx, dy = bx - ax, by - ay
    length = math.hypot(dx, dy)
    # right-hand normal of the direction a -> b
    nx, ny = dy / length, -dx / length
    cx, cy = (ax + bx) / 2 + nx * bend * length, (ay + by) / 2 + ny * bend * length
    pts = []
    for i in range(steps + 1):
        t = i / steps
        x = (1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t ** 2 * bx
        y = (1 - t) ** 2 * ay + 2 * (1 - t) * t * cy + t ** 2 * by
        pts.append(to_latlon(x, y, lat0))
    return pts


def arrow_marker(points, color, label, at=0.6):
    """Arrow on the curve pointing in the direction of travel.

    Drawn as a small rotated character, so it keeps the same size on screen at every zoom.
    """
    lat0 = points[0][0]
    i = max(1, min(len(points) - 2, round(at * (len(points) - 1))))
    x1, y1 = to_xy(*points[i - 1], lat0)
    x2, y2 = to_xy(*points[i + 1], lat0)
    # map angle (counter-clockwise from east) -> CSS rotation (clockwise, screen y points down)
    deg = -math.degrees(math.atan2(y2 - y1, x2 - x1))
    html = (
        f'<div style="transform:rotate({deg:.1f}deg);color:{color};font-size:14px;line-height:16px;'
        f'width:16px;height:16px;text-align:center;text-shadow:0 0 2px #fff,0 0 2px #fff">&#9654;</div>'
    )
    return folium.Marker(
        location=points[i],
        icon=folium.DivIcon(html=html, icon_size=(16, 16), icon_anchor=(8, 8), class_name="route-arrow"),
        tooltip=label,
    )


# ---- map ------------------------------------------------------------------------
route_station_ids = set(routes["start_station_id"]) | set(routes["end_station_id"])
shown = stations[stations["station_id"].isin(route_station_ids)]

m = folium.Map(
    location=[shown["lat"].mean(), shown["lon"].mean()],
    zoom_start=14,
    # OpenStreetMap basemap, as in the task. OSM blocks pages opened straight from a
    # file, so view the saved HTML through a local server (python -m http.server).
    tiles="OpenStreetMap",
)

colors = [
    "#d62728", "#1f77b4", "#2ca02c", "#9467bd", "#ff7f0e",
    "#8c564b", "#17becf", "#bcbd22", "#e377c2", "#333333",
]
max_trips = routes["trips"].max()

drawn = 0
for _, r in routes.iterrows():
    start = station_lookup.get(r["start_station_id"])
    end = station_lookup.get(r["end_station_id"])
    if not start or not end:
        print(f"Skipped rank {r['rank']}: missing coordinates")
        continue

    color = colors[(int(r["rank"]) - 1) % len(colors)]
    pts = curved_route((start["lat"], start["lon"]), (end["lat"], end["lon"]))
    label = f'#{r["rank"]}: {start["name"]} → {end["name"]} ({r["trips"]:,} trips)'

    folium.PolyLine(
        pts, color=color, weight=2 + 6 * r["trips"] / max_trips, opacity=0.85, tooltip=label
    ).add_to(m)
    arrow_marker(pts, color, label).add_to(m)
    drawn += 1

# Station markers on top of the lines
for _, s in shown.iterrows():
    folium.CircleMarker(
        location=[s["lat"], s["lon"]],
        radius=6,
        color="#222222",
        weight=2,
        fill=True,
        fill_color="white",
        fill_opacity=1,
        popup=f'{s["name"]} ({s["station_id"]})',
        tooltip=s["name"],
    ).add_to(m)

# Leave room at the bottom so the legend (bottom-left) does not cover the routes.
m.fit_bounds(
    [[shown["lat"].min(), shown["lon"].min()], [shown["lat"].max(), shown["lon"].max()]],
    padding_top_left=(30, 30),
    padding_bottom_right=(30, 270),
)

# Simple legend
legend_rows = "".join(
    f'<div><span style="display:inline-block;width:14px;height:4px;background:{colors[(int(r["rank"]) - 1) % len(colors)]};'
    f'margin-right:6px;vertical-align:middle"></span>#{r["rank"]} {r["start_station_name"]} → {r["end_station_name"]} '
    f'({r["trips"]:,})</div>'
    for _, r in routes.iterrows()
)
legend = (
    '<div style="position:fixed;bottom:20px;left:20px;z-index:9999;background:white;padding:8px 10px;'
    'border:1px solid #ccc;border-radius:6px;font:12px sans-serif;line-height:1.5">'
    f'<b>Top 10 directed routes</b><br>{legend_rows}'
    '<div style="margin-top:4px;color:#666">Data: Citi Bike System Data (Jersey City &amp; Hoboken). '
    'Not affiliated with Citi Bike or Lyft.</div></div>'
)
m.get_root().html.add_child(folium.Element(legend))

out_path = base + "route_map.html"
m.save(out_path)

print(f"Saved map: {out_path}")
print(f"Valid stations: {len(stations)}")
print(f"Stations displayed: {len(shown)}")
print(f"Routes drawn: {drawn} of {len(routes)}")
