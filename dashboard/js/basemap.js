// The Leaflet map shared by the route map and the rebalancing map: basemap tiles, theme switching and fitting
// the Jersey City / Hoboken stations. Charts add their own layers on top.
//
// Basemap: Esri's light / dark grey canvas (no key needed, a real dark style instead of inverted light tiles) with
// its label layer on top. The grey base keeps the coloured stations and routes in front. Some networks can't reach
// one tile server (tile.openstreetmap.org doesn't resolve on some), so if Esri tiles fail we switch to OSM once.
import { D } from "./data.js";
import { hideTip } from "./ui.js";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/";
const TILES = {
  esri: dark => [`${ESRI}World_${dark ? "Dark" : "Light"}_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
                 `${ESRI}World_${dark ? "Dark" : "Light"}_Gray_Reference/MapServer/tile/{z}/{y}/{x}`],
  osm: () => ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
};
const ATTR = {
  esri: 'Tiles &copy; <a href="https://www.esri.com">Esri</a> &mdash; Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  osm: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
};
let tileSource = "esri";
export const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};
export const SOURCE_NOTE = "basemap © Esri, © OpenStreetMap contributors";

/**
 * Create the map inside `body` on first use and keep it between redraws (charts using it set keep: true).
 * legendHTML goes under the map. onCreate(m) runs once, after the map exists. Returns m = { map, ... }.
 */
export function ensureMap(body, { label, legendHTML = "", onCreate, redraw }) {
  let m = body._m;
  if (!m) {
    body.classList.add("fill");
    body.innerHTML = `<div class="map" role="application" aria-label="${label}"></div><div class="map-legend">${legendHTML}</div>`;
    const el = body.querySelector(".map");
    const lmap = L.map(el, { scrollWheelZoom: true, zoomSnap: 0.25, attributionControl: true });
    const lp = lmap.createPane("labels");   // street names above the basemap but below stations and routes
    lp.style.zIndex = 350; lp.style.pointerEvents = "none";
    m = body._m = { map: lmap, el, tiles: null, dark: null, source: null, size: "", touched: false };
    // once the viewer pans or zooms, stop re-fitting the map when the window changes size
    lmap.on("dragstart", () => { m.touched = true; });
    lmap.on("zoomstart", () => { if (!m.fitting) m.touched = true; });
    lmap.getContainer().addEventListener("pointerleave", hideTip);
    onCreate?.(m);
  }
  m.map.invalidateSize();
  const size = `${m.el.clientWidth}x${m.el.clientHeight}`;
  if (!m.touched && m.el.clientHeight > 0 && size !== m.size) {   // fit the JC / Hoboken stations to the current size
    const nj = [...D.st.values()].filter(s => /^(JC|HB)/.test(s.id) && isFinite(s.lat));
    m.fitting = true;
    m.map.fitBounds(L.latLngBounds(nj.map(s => [s.lat, s.lon])), { padding: [16, 16], animate: false });
    m.fitting = false; m.size = size;
  }
  const dark = isDark();
  if (!m.tiles || m.dark !== dark || m.source !== tileSource) {   // (re)load the basemap when the theme or source changes
    if (m.tiles) m.map.removeLayer(m.tiles);
    let failed = 0;
    const [base, labels] = TILES[tileSource](dark);
    const layers = [L.tileLayer(base, { maxZoom: 19, maxNativeZoom: 16, attribution: ATTR[tileSource] })
      .on("tileerror", () => { if (++failed === 4 && tileSource === "esri") { tileSource = "osm"; redraw?.(); } })];
    if (labels) layers.push(L.tileLayer(labels, { maxZoom: 19, maxNativeZoom: 16, pane: "labels", opacity: .8 }));
    m.tiles = L.layerGroup(layers).addTo(m.map);
    m.dark = dark; m.source = tileSource;
  }
  m.map.getContainer().classList.toggle("dark", dark && tileSource === "osm");
  return m;
}
