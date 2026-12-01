// ==========================================
// THÀNH VIÊN 4: STATION & ROUTE ANALYSIS
// Q: What are the most common travel routes between stations?
// ==========================================
//
// Cần có trên trang (trước file này): D3 v7 và Leaflet 1.9.
// Các phần tử HTML mà module dùng (thiếu cái nào thì bỏ qua cái đó):
//   #route-filters   nút lọc: data-route-member="all|member|casual",
//                    data-route-day="all|weekday|weekend"
//   #route-kpi-trips, #route-kpi-pairs, #route-kpi-top10-share, #route-kpi-top-route
//   #route-map       bản đồ Leaflet (cần có chiều cao, xem route_charts.css)
//   #route-show-all  checkbox hiện tất cả trạm
//   #route-top10     bar chart Top 10
//   #route-note      dòng ghi chú về dữ liệu
//   #route-source-months  chỗ điền các tháng có dữ liệu trong dòng ghi nguồn
//
// Toàn bộ code nằm trong một hàm riêng nên không đụng tên biến toàn cục của
// temporal_charts.js (margin, width, tooltip...). Bên ngoài chỉ thấy
// window.RouteCharts để trang chính điều khiển bộ lọc:
//   RouteCharts.setFilter({ member: "casual", day: "weekend" })
//   RouteCharts.select(3)   // làm nổi bật tuyến hạng 3; select(null) để bỏ
//
// Mọi con số đều tính từ routes.csv / stations.csv / profile.json, không ghi cứng.

(function () {
    "use strict";

    // Lỡ nạp file này 2 lần trên cùng một trang thì bỏ qua lần sau,
    // tránh lỗi "Map container is already initialized" của Leaflet.
    if (window.RouteCharts) {
        console.warn("route_charts.js was loaded twice; the second copy is ignored.");
        return;
    }

    const DATA_BASE = window.ROUTE_DATA_BASE || "../data/processed/";
    const TOP_N = 10;

    // Cùng khung toạ độ với preprocessing/citibike_prep.py
    const BBOX = { latMin: 40.55, latMax: 40.95, lonMin: -74.20, lonMax: -73.70 };

    const COLOR_ROUTE = "#4c78a8";
    const COLOR_SELECTED = "#e45756";

    const state = {
        member: "all",   // all | member | casual
        day: "all",      // all | weekday | weekend
        selected: null,  // rank đang được chọn
        showAll: true
    };

    let routesRaw = [];
    let stationById = new Map();
    let current = { top: [], total: 0, pairs: 0 };

    let map = null;
    let layers = null;        // { allStations, routes, topStations }
    let routeLayerByRank = new Map();

    const fmt = d3.format(",");
    const pct = d3.format(".1%");

    // Tooltip riêng, không dùng chung #tooltip của các thành viên khác
    let tip = d3.select("#route-tooltip");
    if (tip.empty()) {
        tip = d3.select("body").append("div").attr("id", "route-tooltip").attr("class", "tooltip");
    }

    // ---------------------------------------------------------------- data
    const parseRoute = d => ({
        start: d.start_station_id,
        end: d.end_station_id,
        member: d.member_type,
        day: d.day_type,
        trips: +d.trips
    });
    const parseStation = d => ({ id: d.station_id, name: d.name, lat: +d.lat, lon: +d.lon });

    // Bản một file (routes_standalone.html) nhúng sẵn dữ liệu vào window.ROUTE_DATA,
    // nên mở bằng cách bấm đúp vẫn chạy. Bình thường thì đọc CSV qua web server.
    const inline = window.ROUTE_DATA;
    const loading = inline
        ? Promise.resolve([d3.csvParse(inline.routes, parseRoute), d3.csvParse(inline.stations, parseStation), inline.profile || null])
        : Promise.all([
            d3.csv(DATA_BASE + "summary/routes.csv", parseRoute),
            d3.csv(DATA_BASE + "summary/stations.csv", parseStation),
            d3.json(DATA_BASE + "profile.json").catch(() => null)
        ]);

    loading.then(([routes, stations, profile]) => {
        routesRaw = routes.filter(r => r.start && r.end && r.start !== r.end && r.trips > 0);

        stations.forEach(s => {
            const ok = Number.isFinite(s.lat) && Number.isFinite(s.lon) &&
                s.lat >= BBOX.latMin && s.lat <= BBOX.latMax &&
                s.lon >= BBOX.lonMin && s.lon <= BBOX.lonMax;
            if (ok && !stationById.has(s.id)) stationById.set(s.id, s);
        });

        writeNote(profile);
        initFilters();
        initMap();
        update();
    }).catch(err => {
        console.error("Route charts: could not load data", err);
        d3.select("#route-top10").text("Could not load route data. Open the page through a local web server.");
    });

    // ---------------------------------------------------------------- compute
    function compute() {
        const rows = routesRaw.filter(r =>
            (state.member === "all" || r.member === state.member) &&
            (state.day === "all" || r.day === state.day));

        const byPair = d3.rollup(rows, v => d3.sum(v, r => r.trips), r => r.start + "|" + r.end);
        const all = Array.from(byPair, ([key, trips]) => {
            const [start, end] = key.split("|");
            return { start, end, trips };
        });

        // Cùng cách xếp hạng với top10_routes.py: trips giảm dần, rồi ID tăng dần
        all.sort((a, b) => d3.descending(a.trips, b.trips) ||
            d3.ascending(a.start, b.start) || d3.ascending(a.end, b.end));

        const total = d3.sum(all, d => d.trips);
        const top = all.slice(0, TOP_N).map((d, i) => {
            const s = stationById.get(d.start);
            const e = stationById.get(d.end);
            return {
                ...d,
                rank: i + 1,
                startName: s ? s.name : d.start,
                endName: e ? e.name : d.end,
                share: total ? d.trips / total : 0,
                drawable: Boolean(s && e)
            };
        });
        const pairSet = new Set(top.map(d => d.start + "|" + d.end));
        top.forEach(d => { d.hasReverse = pairSet.has(d.end + "|" + d.start); });

        return { top, total, pairs: all.length };
    }

    function update() {
        current = compute();
        if (state.selected && state.selected > current.top.length) state.selected = null;
        renderKpis();
        renderBars();
        renderMap();
        applySelection();
    }

    // ---------------------------------------------------------------- filters
    function initFilters() {
        const box = d3.select("#route-filters");
        box.selectAll("[data-route-member]").on("click", function () {
            setFilter({ member: this.dataset.routeMember });
        });
        box.selectAll("[data-route-day]").on("click", function () {
            setFilter({ day: this.dataset.routeDay });
        });
        d3.select("#route-show-all").on("change", function () {
            state.showAll = this.checked;
            renderMap(false);
        });
        syncFilterButtons();
    }

    function syncFilterButtons() {
        const box = d3.select("#route-filters");
        box.selectAll("[data-route-member]").classed("active", function () {
            return this.dataset.routeMember === state.member;
        });
        box.selectAll("[data-route-day]").classed("active", function () {
            return this.dataset.routeDay === state.day;
        });
    }

    function setFilter(f) {
        if (f.member) state.member = f.member;
        if (f.day) state.day = f.day;
        state.selected = null;
        syncFilterButtons();
        if (routesRaw.length) update();
    }

    // ---------------------------------------------------------------- KPIs
    function renderKpis() {
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        const topTrips = d3.sum(current.top, d => d.trips);
        set("route-kpi-trips", fmt(current.total));
        set("route-kpi-pairs", fmt(current.pairs));
        set("route-kpi-top10-share", current.total ? pct(topTrips / current.total) : "--");
        const first = current.top[0];
        set("route-kpi-top-route", first ? `${first.startName} → ${first.endName}` : "--");
    }

    function writeNote(profile) {
        const el = document.getElementById("route-note");
        if (!el) return;
        let text = "Routes are directed (A → B and B → A are counted separately). " +
            "Round trips that start and end at the same station are left out.";
        if (profile && profile.route_trips != null) {
            text += ` Of ${fmt(profile.kept_trips)} cleaned trips, ${fmt(profile.route_trips)} go between two ` +
                `different stations, ${fmt(profile.round_trips)} are round trips and ` +
                `${fmt(profile.kept_no_end_station)} have no end station.`;
        }
        el.textContent = text;

        // Các tháng có trong dữ liệu, cho dòng ghi nguồn (lấy từ profile.json, không ghi cứng)
        const monthsEl = document.getElementById("route-source-months");
        if (monthsEl && profile && Array.isArray(profile.file_months) && profile.file_months.length) {
            const parse = d3.timeParse("%Y%m"), show = d3.timeFormat("%b %Y");
            const months = profile.file_months.map(m => parse(String(m))).filter(Boolean).map(show);
            if (months.length) monthsEl.textContent = ` (${months.join(", ")})`;
        }
    }

    // ---------------------------------------------------------------- bar chart
    function renderBars() {
        const host = d3.select("#route-top10");
        if (host.empty()) return;
        host.selectAll("*").remove();

        const data = current.top;
        if (!data.length) { host.text("No routes for this filter."); return; }

        const W = Math.max(260, host.node().getBoundingClientRect().width || 520);
        const rowH = 44;
        const m = { top: 4, right: 70, bottom: 26, left: 34 };
        const H = m.top + m.bottom + rowH * data.length;
        const innerW = W - m.left - m.right;

        const svg = host.append("svg").attr("width", W).attr("height", H)
            .attr("role", "img").attr("aria-label", "Top 10 directed routes by number of trips");
        const g = svg.append("g").attr("transform", `translate(${m.left},${m.top})`);

        const x = d3.scaleLinear().domain([0, d3.max(data, d => d.trips)]).nice().range([0, innerW]);
        const y = d3.scaleBand().domain(data.map(d => d.rank)).range([0, rowH * data.length]).paddingInner(0);

        g.append("g").attr("class", "route-axis")
            .attr("transform", `translate(0,${rowH * data.length})`)
            .call(d3.axisBottom(x).ticks(5).tickFormat(d3.format("~s")))
            .call(a => a.select(".domain").remove());

        const row = g.selectAll(".route-row").data(data, d => d.rank).join("g")
            .attr("class", "route-row")
            .attr("transform", d => `translate(0,${y(d.rank)})`)
            .style("cursor", d => d.drawable ? "pointer" : "default")
            .on("mouseenter", (event, d) => { hover(d.rank, true); showTip(event, d); })
            .on("mousemove", (event, d) => showTip(event, d))
            .on("mouseleave", (event, d) => { hover(d.rank, false); hideTip(); })
            .on("click", (event, d) => select(state.selected === d.rank ? null : d.rank));

        row.append("rect").attr("class", "route-hit")
            .attr("x", -m.left).attr("width", W).attr("height", rowH).attr("fill", "transparent");

        row.append("text").attr("class", "route-rank")
            .attr("x", -8).attr("y", rowH - 10).attr("text-anchor", "end")
            .text(d => "#" + d.rank);

        row.append("text").attr("class", "route-label")
            .attr("x", 0).attr("y", 13)
            .text(d => `${d.startName} → ${d.endName}` + (d.hasReverse ? "  ⇄" : ""))
            .each(function () { truncate(this, innerW + m.right); });

        row.append("rect").attr("class", "route-bar")
            .attr("x", 0).attr("y", 19).attr("height", 16)
            .attr("width", d => x(d.trips))
            .attr("fill", COLOR_ROUTE);

        row.append("text").attr("class", "route-value")
            .attr("x", d => x(d.trips) + 6).attr("y", 32)
            .text(d => fmt(d.trips));
    }

    function truncate(node, maxW) {
        let t = node.textContent;
        while (node.getComputedTextLength() > maxW && t.length > 4) {
            t = t.slice(0, -2);
            node.textContent = t + "…";
        }
    }

    // ---------------------------------------------------------------- map
    function initMap() {
        const el = document.getElementById("route-map");
        if (!el || typeof L === "undefined") return;

        map = L.map(el, { scrollWheelZoom: false });
        // Nền OpenStreetMap theo đề bài. Lưu ý: OSM chặn trang mở trực tiếp từ file
        // (bấm đúp), nên cần mở qua web server (localhost hoặc GitHub Pages).
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(map);

        layers = {
            allStations: L.layerGroup().addTo(map),
            routes: L.layerGroup().addTo(map),
            topStations: L.layerGroup().addTo(map)
        };

        // Tất cả trạm có toạ độ hợp lệ: chấm xám nhỏ
        stationById.forEach(s => {
            L.circleMarker([s.lat, s.lon], {
                radius: 3, color: "#777", weight: 1, fillColor: "#999", fillOpacity: 0.6
            }).bindTooltip(`${s.name} (${s.id})`).addTo(layers.allStations);
        });

        map.on("click", () => select(null));
    }

    function renderMap(refit = true) {
        if (!map) return;

        if (state.showAll) layers.allStations.addTo(map); else layers.allStations.remove();

        layers.routes.clearLayers();
        layers.topStations.clearLayers();
        routeLayerByRank = new Map();

        const top = current.top.filter(d => d.drawable);
        const maxTrips = d3.max(top, d => d.trips) || 1;

        // Vẽ từ hạng thấp lên hạng cao để tuyến hạng 1 nằm trên cùng
        top.slice().reverse().forEach(d => {
            const s = stationById.get(d.start);
            const e = stationById.get(d.end);
            const pts = curvedLatLngs([s.lat, s.lon], [e.lat, e.lon]);
            const weight = 2 + 6 * d.trips / maxTrips;

            const line = L.polyline(pts, { color: COLOR_ROUTE, weight, opacity: 0.85 });
            const arrow = L.marker(arrowPoint(pts), {
                icon: arrowIcon(arrowAngle(pts), COLOR_ROUTE),
                interactive: true, keyboard: false
            });
            const label = `<b>#${d.rank}</b> ${d.startName} → ${d.endName}<br>${fmt(d.trips)} trips (${pct(d.share)})`;

            [line, arrow].forEach(layer => {
                layer.bindTooltip(label, { sticky: true });
                layer.on("click", ev => { L.DomEvent.stopPropagation(ev); select(state.selected === d.rank ? null : d.rank); });
                layer.on("mouseover", () => hover(d.rank, true));
                layer.on("mouseout", () => hover(d.rank, false));
                layer.addTo(layers.routes);
            });
            routeLayerByRank.set(d.rank, { line, arrow, weight, d, arrowColor: COLOR_ROUTE });
        });

        // Trạm thuộc Top 10: chấm trắng viền đậm
        const ids = new Set(top.flatMap(d => [d.start, d.end]));
        ids.forEach(id => {
            const s = stationById.get(id);
            L.circleMarker([s.lat, s.lon], {
                radius: 6, color: "#222", weight: 2, fillColor: "#fff", fillOpacity: 1
            }).bindTooltip(`${s.name} (${s.id})`).addTo(layers.topStations);
        });

        if (refit && ids.size) {
            const b = L.latLngBounds(Array.from(ids, id => [stationById.get(id).lat, stationById.get(id).lon]));
            map.fitBounds(b, { padding: [40, 40] });
        }
    }

    // Đường cong nhẹ lệch sang phải theo hướng đi, để A→B và B→A không đè nhau.
    // Tính trên mặt phẳng Web Mercator nên hình dạng giống nhau ở mọi mức zoom.
    function curvedLatLngs(a, b, bend = 0.15, steps = 24) {
        const Z = 16;
        const p0 = map.project(a, Z), p2 = map.project(b, Z);
        const dx = p2.x - p0.x, dy = p2.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        // pháp tuyến bên phải hướng đi (trục y màn hình hướng xuống)
        const nx = -dy / len, ny = dx / len;
        const c = L.point((p0.x + p2.x) / 2 + nx * bend * len, (p0.y + p2.y) / 2 + ny * bend * len);
        const out = [];
        for (let i = 0; i <= steps; i++) {
            const t = i / steps, u = 1 - t;
            const x = u * u * p0.x + 2 * u * t * c.x + t * t * p2.x;
            const y = u * u * p0.y + 2 * u * t * c.y + t * t * p2.y;
            out.push(map.unproject(L.point(x, y), Z));
        }
        return out;
    }

    function arrowIndex(pts) { return Math.round(0.6 * (pts.length - 1)); }
    function arrowPoint(pts) { return pts[arrowIndex(pts)]; }
    function arrowAngle(pts) {
        const i = arrowIndex(pts);
        const a = map.project(pts[i - 1], 16), b = map.project(pts[i + 1] || pts[i], 16);
        return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    }
    function arrowIcon(angle, color) {
        return L.divIcon({
            className: "route-arrow",
            html: `<div style="transform:rotate(${angle}deg);color:${color}">&#9654;</div>`,
            iconSize: [16, 16],
            iconAnchor: [8, 8]
        });
    }

    // ---------------------------------------------------------------- selection
    function select(rank) {
        state.selected = rank;
        applySelection();
        const sel = rank && routeLayerByRank.get(rank);
        if (sel && map) map.fitBounds(sel.line.getBounds(), { padding: [80, 80], maxZoom: 16 });
    }

    function hover(rank, on) {
        if (state.selected) return; // khi đã chọn một tuyến thì giữ nguyên
        styleRoutes(on ? rank : null);
    }

    function applySelection() { styleRoutes(state.selected); }

    function styleRoutes(focus) {
        d3.selectAll("#route-top10 .route-row")
            .classed("is-dim", d => focus != null && d.rank !== focus)
            .classed("is-focus", d => d.rank === focus)
            .select(".route-bar")
            .attr("fill", d => d.rank === focus ? COLOR_SELECTED : COLOR_ROUTE);

        routeLayerByRank.forEach((entry, rank) => {
            const { line, arrow, weight } = entry;
            const isFocus = rank === focus;
            const dim = focus != null && !isFocus;
            const color = isFocus ? COLOR_SELECTED : COLOR_ROUTE;
            line.setStyle({ color, opacity: dim ? 0.15 : 0.85, weight: isFocus ? weight + 2 : weight });
            if (entry.arrowColor !== color) {   // chỉ thay icon khi đổi màu, tránh nhấp nháy khi rê chuột
                arrow.setIcon(arrowIcon(arrowAngle(line.getLatLngs()), color));
                entry.arrowColor = color;
            }
            arrow.setOpacity(dim ? 0.2 : 1);
            if (isFocus) { line.bringToFront(); arrow.setZIndexOffset(1000); } else { arrow.setZIndexOffset(0); }
        });
    }

    // ---------------------------------------------------------------- tooltip
    function showTip(event, d) {
        const reverse = d.hasReverse ? "<br><i>The opposite direction is also in the top 10</i>" : "";
        tip.html(`<b>#${d.rank}</b><br>${d.startName} → ${d.endName}<br>` +
            `${fmt(d.trips)} trips · ${pct(d.share)} of route trips${reverse}`)
            .style("left", (event.pageX + 14) + "px")
            .style("top", (event.pageY - 20) + "px")
            .style("opacity", 1);
    }
    function hideTip() { tip.style("opacity", 0); }

    // Vẽ lại bar chart khi đổi kích thước cửa sổ
    let resizeTimer = null;
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { if (routesRaw.length) { renderBars(); applySelection(); } }, 150);
    });

    window.RouteCharts = { setFilter, select, getState: () => ({ ...state }), getTop: () => current.top.slice() };
})();
