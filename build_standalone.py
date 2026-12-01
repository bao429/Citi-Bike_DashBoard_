"""Build one self-contained HTML file for part 4 (station & route analysis).

Run from the project root after preprocessing:
    python build_standalone.py
Writes dashboard/routes_standalone.html with the CSS, JavaScript and data
(routes.csv, stations.csv, profile.json) embedded. It opens with a double-click,
no web server needed, so it can be sent to someone as a single file.
D3, Leaflet and the OpenStreetMap basemap still load from the internet.
"""
import json
from pathlib import Path

root = Path(__file__).resolve().parent
dash = root / "dashboard"
summary = root / "data" / "processed" / "summary"
out_path = dash / "routes_standalone.html"


def read(p):
    return Path(p).read_text(encoding="utf-8")


def safe_json(obj):
    # "</" would end the <script> tag early
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


html = read(dash / "routes.html")

profile_path = root / "data" / "processed" / "profile.json"
data = {
    "routes": read(summary / "routes.csv"),
    "stations": read(summary / "stations.csv"),
    "profile": json.loads(read(profile_path)) if profile_path.exists() else None,
}

replacements = {
    '<link rel="stylesheet" href="style.css">':
        "<style>\n" + read(dash / "style.css") + "\n</style>",
    '<link rel="stylesheet" href="charts/route_charts.css">':
        "<style>\n" + read(dash / "charts" / "route_charts.css") + "\n</style>",
    '<script src="charts/route_charts.js"></script>':
        "<script>window.ROUTE_DATA = " + safe_json(data) + ";</script>\n"
        "<script>\n" + read(dash / "charts" / "route_charts.js").replace("</script", "<\\/script") + "\n</script>",
}
for old, new in replacements.items():
    if old not in html:
        raise SystemExit(f"Could not find in routes.html: {old}")
    html = html.replace(old, new)

out_path.write_text(html, encoding="utf-8")
print(f"Saved: {out_path.relative_to(root)} ({out_path.stat().st_size / 1024:.0f} KB)")
