// Boot, header (numbered tabs, theme, About), the filter dropdowns, and the workspace layout: KPI strip + stage + side panel.
// Every slot is a card that can hold several charts behind small tabs; charts are sized to fill their card,
// so a workspace fits the window and the page itself doesn't scroll on a normal screen.

import { load, D, countDays, cubeAgg } from "./data.js";
import { state, initState, subscribe, setFilter, resetFilters, setView, setTab, backFromDetail, clearDetail } from "./state.js";
import { DIMS, fmt, monthShort, monthLong, BANDS, hourLabel, WD_LONG } from "./theme.js";
import { CHARTS } from "./charts/index.js";
import { VIEWS } from "./views.js";
import { hideTip, esc, dropdown } from "./ui.js";

const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep in memory only */ } },
};
let cards = [];   // { def, opts, key, el, body, legend, title, sub, ctl, info, slot }

// ---------------------------------------------------------------- boot
(async function boot() {
  try { await load(); }
  catch (e) {
    $("view").innerHTML = `<div class="boot err"><p>The dashboard could not load its data.</p><pre>${esc(e.message)}</pre></div>`;
    console.error(e); return;
  }
  initState(D.months);
  if (!VIEWS.some(v => v.id === state.view)) state.view = "overview";
  buildTabs(); buildFilters(); buildTheme(); buildAbout();
  subscribe(kind => (kind === "view" ? renderView() : (syncFilters(), drawAll())));
  renderView();
})();

// Each chart body is watched on its own: a card redraws when its own size changes (window resize, panels
// stacking on small screens, a scrollbar appearing), not only when the window does.
const pending = new Set();
let rz;
const sizer = new ResizeObserver(es => {
  for (const e of es) {
    const c = cards.find(c => c.body === e.target);
    if (c && c.drawn !== sizeOf(c)) pending.add(c);
  }
  if (pending.size) { clearTimeout(rz); rz = setTimeout(() => { for (const c of pending) if (cards.includes(c)) draw(c); pending.clear(); }, 100); }
});
const sizeOf = c => `${c.body.clientWidth}x${c.body.clientHeight}`;

// ---------------------------------------------------------------- tabs (numbered: the order to read them in)
function buildTabs() {
  $("tabs").innerHTML = VIEWS.map((v, i) => `<a class="tab" href="#${v.id}" data-v="${v.id}"><span class="tab-n">${i + 1}</span>${esc(v.tab)}</a>`).join("");
  $("tabs").querySelectorAll(".tab").forEach(a => a.addEventListener("click", e => { e.preventDefault(); setView(a.dataset.v); }));
}
function syncTabs() {
  $("tabs").querySelectorAll(".tab").forEach(a => (a.dataset.v === state.view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
}

// ---------------------------------------------------------------- filters: one dropdown per filter
// Each button shows its label and current value; a filter that isn't "All" is highlighted, and Reset only shows when
// something is filtered or selected. Months is a checklist with "only" per month; the others pick one value.
const DOT = c => (c ? `<i class="sw" style="background:${c}"></i>` : "");
const FILTER_OPTS = {
  user: [["all", "All"], ["member", "Member", "var(--c-member)"], ["casual", "Casual", "var(--c-casual)"]],
  bike: [["all", "All"], ["classic", "Classic", "var(--c-classic)"], ["electric", "E-bike", "var(--c-electric)"]],
  day:  [["all", "All"], ["weekday", "Weekdays"], ["weekend", "Weekends"]],
};
const ddShell = (key, label, menu) => `<div class="dd" data-dd="${key}">
    <button class="dd-btn" type="button" aria-haspopup="true"><span class="dd-l">${label}</span><span class="dd-v"></span></button>
    <div class="dd-menu" role="group" aria-label="${label}" hidden>${menu}</div></div>`;
function buildFilters() {
  const months = `<button type="button" class="dd-opt" role="menuitemcheckbox" data-mall="1">All months</button><hr>`
    + D.months.map(m => `<div class="dd-row"><button type="button" class="dd-opt" role="menuitemcheckbox" data-m="${m}"><i class="ck"></i>${esc(monthLong(m))}</button>`
      + `<button type="button" class="dd-only" data-only="${m}" aria-label="Only ${esc(monthLong(m))}">only</button></div>`).join("");
  const single = dim => FILTER_OPTS[dim].map(([v, l, c]) =>
    `<button type="button" class="dd-opt" role="menuitemradio" data-f="${DIMS[dim].filter}" data-v="${v}">${DOT(c)}${l}</button>`).join("");
  $("filters").innerHTML = ddShell("months", "Months", months)
    + ["user", "bike", "day"].map(d => ddShell(DIMS[d].filter, DIMS[d].label, single(d))).join("")
    + `<button class="link-btn" type="button" id="reset">Reset</button><span class="fsel" id="fsel"></span>`
    + `<span class="fsum" id="fsum"></span>`;
  const dds = {};
  $("filters").querySelectorAll(".dd").forEach(el => { dds[el.dataset.dd] = dropdown(el); });
  // months: the menu stays open so several can be ticked; the last ticked month can't be unticked
  $("filters").querySelectorAll("[data-m]").forEach(b => { b.onclick = () => {
    const ms = new Set(state.F.months), m = b.dataset.m;
    if (ms.has(m)) { if (ms.size > 1) ms.delete(m); } else ms.add(m);
    setFilter({ months: ms });
  }; });
  $("filters").querySelector("[data-mall]").onclick = () => setFilter({ months: new Set(D.months) });
  $("filters").querySelectorAll("[data-only]").forEach(b => { b.onclick = () => { setFilter({ months: new Set([b.dataset.only]) }); dds.months.close(true); }; });
  $("filters").querySelectorAll("[data-f]").forEach(b => { b.onclick = () => { setFilter({ [b.dataset.f]: b.dataset.v }); dds[b.dataset.f].close(true); }; });
  $("reset").onclick = resetFilters;
  syncFilters();
}
function monthsLabel(ms) {
  if (ms.size === D.months.length) return "All months";
  const on = D.months.filter(m => ms.has(m));
  return on.length <= 3 ? on.map(monthShort).join(", ") : `${on.length} of ${D.months.length} months`;
}
function syncFilters() {
  const F = state.F, f = $("filters");
  f.querySelectorAll("[data-m]").forEach(b => b.setAttribute("aria-checked", F.months.has(b.dataset.m)));
  f.querySelector("[data-mall]").setAttribute("aria-checked", F.months.size === D.months.length);
  f.querySelectorAll("[data-f]").forEach(b => b.setAttribute("aria-checked", F[b.dataset.f] === b.dataset.v));
  const setDD = (key, html, on) => { const dd = f.querySelector(`[data-dd="${key}"]`); dd.querySelector(".dd-v").innerHTML = html; dd.classList.toggle("on", on); };
  setDD("months", esc(monthsLabel(F.months)), F.months.size !== D.months.length);
  for (const d of ["user", "bike", "day"]) {
    const k = DIMS[d].filter, [, l, c] = FILTER_OPTS[d].find(o => o[0] === F[k]);
    setDD(k, DOT(c) + l, F[k] !== "all");
  }
  const filtered = F.months.size !== D.months.length || F.user !== "all" || F.bike !== "all" || F.day !== "all";
  $("reset").hidden = !(filtered || state.sel.station || state.sel.route || state.band !== "all" || state.mark || state.from);
  let n = 0; for (const row of cubeAgg(state.F, () => "x", "none").values()) for (const a of row.values()) n += a.n;
  const empty = D.meta.days_without_trips || [];
  $("fsum").innerHTML = `<b>${fmt.int(n)}</b> trips · <b>${countDays(state.F)}</b> days`
    + (empty.length ? ` <span class="warn" title="${esc(empty.join(", "))}">${empty.length} day(s) without trips</span>` : "");
  // what is selected or pointed out; after a drill-down also the way back
  const sel = [], name = id => esc((D.st.get(id)?.name ?? id).replace(/ - .*$/, "")), mk = state.mark;
  if (state.sel.station) sel.push(`Station: <b>${name(state.sel.station)}</b>`);
  if (state.sel.route && state.view === "routes") { const [a, b] = state.sel.route.split(">"); sel.push(`Route: <b>${name(a)} → ${name(b)}</b>`); }
  if (state.band !== "all" && state.view === "rebalancing") sel.push(`Hours: <b>${esc(BANDS[state.band].label)}</b>`);
  if (mk) sel.push(mk.h != null ? `Hour: <b>${hourLabel(mk.h)}</b>` : mk.d ? `Day: <b>${d3.timeFormat("%a %b %-d")(new Date(mk.d + "T00:00"))}</b>`
    : mk.m ? `Month: <b>${esc(monthLong(mk.m))}</b>` : `Day: <b>${WD_LONG[mk.wd]}</b>`);
  const from = state.from && state.from !== state.view ? VIEWS.find(v => v.id === state.from) : null;
  $("fsel").innerHTML = (from ? `<button type="button" class="back-chip" id="back" title="Back to where you clicked">← ${esc(from.tab)}</button>` : "")
    + (sel.length ? `<span class="sel-chip">${from ? "Showing " : ""}${sel.join(" · ")}`
      + `${from || mk ? ` <button type="button" class="x" id="clear-detail" title="Clear the selection, stay here" aria-label="Clear the selection">✕</button>` : ""}</span>` : "");
  $("back")?.addEventListener("click", backFromDetail);
  $("clear-detail")?.addEventListener("click", clearDetail);
}

// ---------------------------------------------------------------- theme toggle and About
function buildTheme() {
  const btn = $("theme"), root = document.documentElement;
  const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
  const label = () => { btn.textContent = isDark() ? "Light mode" : "Dark mode"; };
  btn.onclick = () => { root.dataset.theme = isDark() ? "light" : "dark"; try { localStorage.setItem("cb-theme", root.dataset.theme); } catch {} label(); drawAll(); };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { label(); drawAll(); });
  label();
}
function buildAbout() {
  const m = D.meta || {}, dlg = $("about");
  $("about-body").innerHTML = `
    <div class="about-h"><h2 id="about-h">About this dashboard</h2><button class="icon-btn" type="button" id="about-x" aria-label="Close">×</button></div>
    <p>Trip histories for Citi Bike in Jersey City and Hoboken, ${D.months.map(monthShort).join(", ")} ${D.months[0]?.slice(0, 4) ?? ""}
      (${fmt.int(m.kept_trips ?? 0)} trips after cleaning). Built for the people who plan bike moves and service: where bikes run out,
      when demand peaks, who rides and which corridors carry the most trips.</p>
    <h3>What each workspace answers</h3>
    <table class="tbl"><tbody>
      <tr><td>Rebalancing</td><td>Which stations lose or gain bikes, and at what time of day?</td></tr>
      <tr><td>Demand</td><td>How does usage vary over time (days, hours, weekdays, months)? <em>Course question 2</em></td></tr>
      <tr><td>Riders</td><td>How do travel patterns differ between members and casual riders? <em>Course question 1</em></td></tr>
      <tr><td>Routes</td><td>What are the most common routes between stations? <em>Course question 3</em></td></tr>
    </tbody></table>
    <h3>How to read the numbers</h3>
    <ul>
      <li>Every filter applies to every chart. Clicking a bar, a station or a route filters or selects it everywhere.</li>
      <li><b>Bike change</b> = arrivals − departures per day: a minus sign means the station loses bikes (red, risk of running
        empty), a plus sign that it gains bikes (blue, risk of full docks). Departures count by the hour a trip starts, arrivals by the hour it ends.</li>
      <li><b>Per day</b> values divide by the matching calendar days, so a month with five Mondays doesn't look busier.</li>
      <li>Routes are directed (A→B and B→A are separate); round trips are left out of the rankings.</li>
      <li>Medians come from 1-minute bins (checked against exact values). Trips over 3 hours and false starts are removed.</li>
    </ul>
    <p class="muted">Data: Citi Bike System Data, used under the <a href="https://citibikenyc.com/data-sharing-policy" target="_blank" rel="noopener">NYCBS Data Use Policy</a>.
      Student project, not affiliated with or endorsed by Citi Bike or Lyft. Basemap © Esri, © OpenStreetMap contributors.
      Tables built ${esc(m.generated_at ?? "")}; rebuild with <code>python preprocessing/run_pipeline.py</code>.</p>`;
  $("about-btn").onclick = () => dlg.showModal();
  dlg.addEventListener("click", e => { if (e.target === dlg || e.target.id === "about-x") dlg.close(); });
}

// ---------------------------------------------------------------- workspace
function renderView() {
  hideTip();
  const view = VIEWS.find(v => v.id === state.view) || VIEWS[0];
  syncTabs(); syncFilters();
  $("view").innerHTML = `<section class="kpi-row" id="kpis"></section>` + (view.grid ? `<section class="ov-grid" id="grid"></section>`
    : `<section class="ws"><div class="stage" id="stage"></div><div class="side" id="side"></div></section>`);
  cards.forEach(c => sizer.unobserve(c.body));
  cards = [];
  addSlot($("kpis"), `${view.id}:kpis`, [{ chart: "kpis", opts: { items: view.kpis, links: !!view.kpiLinks } }]);
  if (view.grid) view.grid.forEach(g => {
    const holder = document.createElement("div"); holder.className = "slot"; holder.style.gridArea = g.area;
    $("grid").appendChild(holder);
    addSlot(holder, `${view.id}:${g.area}`, [{ chart: g.chart, opts: g.opts }]);
  });
  else {
    addSlot($("stage"), `${view.id}:stage`, view.stage);
    view.side.forEach((s, i) => {
      const holder = document.createElement("div"); holder.className = "slot"; holder.style.flexGrow = s.grow ?? 1;
      $("side").appendChild(holder);
      addSlot(holder, `${view.id}:side${i}`, s.tabs);
    });
  }
  state.jump = null;   // a drill-down's tab choices apply to this render only
  drawAll();
}

/** A card showing one of several charts (tabs). The chosen tab is remembered per slot. */
function addSlot(holder, key, tabs) {
  const isStage = key.endsWith(":stage");
  // a drill-down names the tab to open in this slot; otherwise the link's tab, otherwise the viewer's last choice
  const jumped = tabs.findIndex(t => t.tab === state.jump?.[key.split(":")[1]]);
  if (jumped >= 0) store.set(`cb-tab:${key}`, jumped);
  const first = jumped >= 0 ? jumped : isStage && state.tab != null && state.tab < tabs.length ? state.tab : store.get(`cb-tab:${key}`, 0);
  const slot = { key, tabs, i: Math.min(first, tabs.length - 1), jumped: jumped >= 0 };
  if (isStage) setTab(slot.i);
  const def0 = CHARTS[tabs[slot.i].chart];
  const el = document.createElement("article");
  el.className = "card" + (def0.bare ? " bare" : "");
  el.innerHTML = def0.bare ? `<div class="card-b"></div>` : `
    <header class="card-h">${tabs.length > 1 ? `<div class="card-tabs" role="tablist">${tabs.map((t, j) =>
      `<button type="button" role="tab" data-i="${j}">${esc(t.tab)}</button>`).join("")}</div>` : ""}
      <div class="card-t"><h3></h3><p class="sub"></p></div><div class="ctls"></div>
      <button type="button" class="info" aria-label="About this chart">ⓘ</button></header>
    <div class="legend"></div><div class="card-b"></div>`;
  holder.appendChild(el);
  const c = { slot, el, legend: el.querySelector(".legend"), title: el.querySelector("h3"), sub: el.querySelector(".sub"),
    ctl: el.querySelector(".ctls"), info: el.querySelector(".info"), body: el.querySelector(".card-b") };
  el.querySelectorAll(".card-tabs button").forEach(b => { b.onclick = () => { slot.i = +b.dataset.i; store.set(`cb-tab:${key}`, slot.i); if (isStage) setTab(slot.i); useTab(c); draw(c); }; });
  useTab(c);
  cards.push(c);
  return c;
}
function useTab(c) {
  const t = c.slot.tabs[c.slot.i];
  c.def = CHARTS[t.chart];
  c.key = `cb-opts:${c.slot.key}:${c.slot.i}:${t.chart}`;
  // after a drill-down the chart opens as the workspace defines it (so what was clicked is visible), not with saved choices
  if (c.slot.jumped) { store.set(c.key, null); c.slot.jumped = false; }
  c.opts = { ...c.def.defaults, ...t.opts, ...store.get(c.key, null), ...fixed(t.opts) };
  c.el.querySelectorAll(".card-tabs button").forEach(b => b.setAttribute("aria-selected", +b.dataset.i === c.slot.i));
  // a fresh body for every chart, so a map's Leaflet instance doesn't leak into the next tab
  const body = document.createElement("div"); body.className = "card-b";
  sizer.unobserve(c.body); c.body.replaceWith(body); c.body = body; sizer.observe(body);
  c.body.dataset.chart = c.def.id;
  if (c.ctl) buildControls(c);
}
/** Options a workspace fixes for a slot (e.g. the Overview map is always "all day"); saved choices don't override them. */
const fixed = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => k.startsWith("fixed")));

function buildControls(c) {
  c.ctl.innerHTML = "";
  for (const k of c.def.controls) {
    if (k.when && !k.when(c.opts)) continue;
    const lab = document.createElement("label"); lab.className = "ctl";
    lab.innerHTML = `<span>${esc(k.label)}</span>`;
    const sel = document.createElement("select"), value = k.get ? k.get() : c.opts[k.key];
    sel.innerHTML = k.options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(l)}</option>`).join("");
    sel.onchange = () => {
      if (k.set) return k.set(sel.value);
      c.opts[k.key] = sel.value; store.set(c.key, c.opts); buildControls(c); draw(c);
    };
    lab.appendChild(sel); c.ctl.appendChild(lab);
  }
}

function draw(c) {
  const { def, opts } = c;
  if (c.title) c.title.textContent = def.title(opts);
  if (c.sub) { const s = def.sub(opts); c.sub.textContent = s; c.sub.title = s; }
  if (c.info) c.info.title = [def.sub(opts), def.source ? `Source: ${def.source}` : ""].filter(Boolean).join("\n\n");
  // measure with the previous legend still in place (it is usually the same), then redraw;
  // if the legend's height changes, the size watcher sees it and redraws once more at the right size
  // The body's size comes from the card (flex: 1; min-height: 0), not from what is drawn inside it, so it can be
  // re-measured after drawing. If the new legend took a different amount of room, draw once more at the new size.
  for (let pass = 0; pass < 2; pass++) {
    if (!def.keep) c.body.innerHTML = "";
    const before = sizeOf(c);
    const width = Math.max(240, Math.floor(c.body.clientWidth || c.el.clientWidth - 24));
    const height = Math.max(130, Math.floor(c.body.clientHeight || 300) - 4);
    const legend = document.createElement("div");
    try { def.render(c.body, opts, { width, height, legend }); }
    catch (e) { console.error(def.id, e); c.body.innerHTML = `<div class="empty">This chart hit an error: ${esc(e.message)}</div>`; }
    if (c.legend) c.legend.replaceChildren(...legend.childNodes);
    if (def.keep || sizeOf(c) === before) break;
  }
  c.drawn = sizeOf(c);
}
function drawAll() {
  hideTip();
  for (const c of cards) {
    if (c.ctl && c.def.controls.some(k => k.get)) buildControls(c);   // controls that mirror global state
    draw(c);
  }
  syncFilters();
}
