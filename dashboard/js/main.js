// Boot, filter bar, view tabs, card rendering and the Explore builder.

import { load, D, countDays, cubeAgg } from "./data.js";
import { state, initState, subscribe, setFilter, resetFilters, setView } from "./state.js";
import { DIMS, fmt, monthShort } from "./theme.js";
import { CHARTS, PICKER } from "./charts/index.js";
import { VIEWS } from "./views.js";
import { hideTip, esc } from "./ui.js";

const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep in memory only */ } },
};
let cards = [];   // { def, spec, opts, el, body, legend, title, sub, ctl }

// ---------------------------------------------------------------- boot
(async function boot() {
  try { await load(); }
  catch (e) {
    $("view").innerHTML = `<div class="boot err"><p>The dashboard could not load its data.</p><pre>${esc(e.message)}</pre></div>`;
    console.error(e); return;
  }
  initState(D.months);
  if (!VIEWS.some(v => v.id === state.view)) state.view = "overview";
  buildTabs(); buildFilters(); buildTheme(); buildFooter();
  subscribe(kind => (kind === "view" ? renderView() : (syncFilters(), drawAll())));
  renderView();
  let rz, lastW = 0;
  new ResizeObserver(es => {
    const w = Math.round(es[0].contentRect.width);
    if (w !== lastW) { lastW = w; clearTimeout(rz); rz = setTimeout(drawAll, 150); }
  }).observe($("view"));
})();

// ---------------------------------------------------------------- tabs
function buildTabs() {
  $("tabs").innerHTML = VIEWS.map(v => `<a class="tab" href="#${v.id}" data-v="${v.id}">${esc(v.tab)}<small>${esc(v.tabSub)}</small></a>`).join("");
  $("tabs").querySelectorAll(".tab").forEach(a => a.addEventListener("click", e => { e.preventDefault(); setView(a.dataset.v); }));
}
function syncTabs() {
  $("tabs").querySelectorAll(".tab").forEach(a => (a.dataset.v === state.view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
}

// ---------------------------------------------------------------- filters
function buildFilters() {
  const seg = (dim, opts) => `<div class="fgroup"><span class="flabel">${DIMS[dim].label}</span><div class="chips">${opts.map(([v, l, c]) =>
    `<button class="chip" type="button" data-f="${DIMS[dim].filter}" data-v="${v}">${c ? `<i class="sw" style="background:${c}"></i>` : ""}${l}</button>`).join("")}</div></div>`;
  $("filters").innerHTML = `
    <div class="fgroup"><span class="flabel">Months</span><div class="chips">${D.months.map(m =>
      `<button class="chip" type="button" data-m="${m}" title="Click to toggle · double-click to show only ${monthShort(m)}">${monthShort(m)}</button>`).join("")}</div></div>
    ${seg("user", [["all", "All"], ["member", "Member", "var(--c-member)"], ["casual", "Casual", "var(--c-casual)"]])}
    ${seg("bike", [["all", "All"], ["classic", "Classic", "var(--c-classic)"], ["electric", "E-bike", "var(--c-electric)"]])}
    ${seg("day", [["all", "All"], ["weekday", "Weekdays"], ["weekend", "Weekends"]])}
    <div class="fsum"><span id="fsum"></span><button class="link-btn" type="button" id="reset">Reset filters</button></div>`;
  $("filters").querySelectorAll("[data-m]").forEach(b => {
    let t;
    b.onclick = () => { clearTimeout(t); t = setTimeout(() => {
      const ms = new Set(state.F.months), m = b.dataset.m;
      if (ms.has(m)) { if (ms.size > 1) ms.delete(m); } else ms.add(m);
      setFilter({ months: ms });
    }, 180); };
    b.ondblclick = () => { clearTimeout(t); setFilter({ months: new Set([b.dataset.m]) }); };
  });
  $("filters").querySelectorAll("[data-f]").forEach(b => { b.onclick = () => setFilter({ [b.dataset.f]: b.dataset.v }); });
  $("reset").onclick = resetFilters;
  syncFilters();
}
function syncFilters() {
  $("filters").querySelectorAll("[data-m]").forEach(b => b.setAttribute("aria-pressed", state.F.months.has(b.dataset.m)));
  $("filters").querySelectorAll("[data-f]").forEach(b => b.setAttribute("aria-pressed", state.F[b.dataset.f] === b.dataset.v));
  let n = 0; for (const row of cubeAgg(state.F, () => "x", "none").values()) for (const a of row.values()) n += a.n;
  $("fsum").innerHTML = `<b>${fmt.int(n)}</b> trips · <b>${countDays(state.F)}</b> days`;
}

// ---------------------------------------------------------------- theme toggle
function buildTheme() {
  const btn = $("theme"), root = document.documentElement;
  const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
  const label = () => { btn.textContent = isDark() ? "Light mode" : "Dark mode"; };
  btn.onclick = () => { root.dataset.theme = isDark() ? "light" : "dark"; try { localStorage.setItem("cb-theme", root.dataset.theme); } catch {} label(); drawAll(); };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { label(); drawAll(); });
  label();
}
function buildFooter() {
  const m = D.meta || {};
  $("foot").innerHTML = `<span>Data: Citi Bike trip histories (Jersey City &amp; Hoboken), ${D.months.map(monthShort).join(", ")} ${D.months[0]?.slice(0, 4) ?? ""}</span>
    <span>${fmt.int(m.kept_trips ?? 0)} trips after cleaning · tables built ${esc(m.generated_at ?? "")}</span>
    <span>Rebuild: <code>python preprocessing/run_pipeline.py</code></span>
    <span>Citi Bike System Data, used under the <a href="https://citibikenyc.com/data-sharing-policy" target="_blank" rel="noopener">NYCBS Data Use Policy</a>. Student project, not affiliated with or endorsed by Citi Bike or Lyft.</span>
    ${(m.days_without_trips || []).length ? `<span class="warn">No trips at all on ${m.days_without_trips.length} day(s): ${esc(m.days_without_trips.join(", "))}. Check the source files before reading daily patterns.</span>` : ""}`;
}

// ---------------------------------------------------------------- views and cards
const optsKey = (view, i) => `cb-opts:${view}:${i}`;
function viewCards(view) {
  if (!view.explore) return view.cards;
  return structuredClone(store.get("cb-explore", null) || view.cards);
}
function saveExplore() {
  store.set("cb-explore", cards.map(c => ({ chart: c.def.id, span: c.spec.span, opts: c.opts })));
}

function renderView() {
  hideTip();
  const view = VIEWS.find(v => v.id === state.view) || VIEWS[0];
  syncTabs(); syncFilters();
  const root = $("view");
  root.innerHTML = `<div class="view-head"><div><h1>${esc(view.title)}</h1><p>${esc(view.intro)}</p></div></div>
    ${view.explore ? `<div class="explore-bar"><button class="chip" type="button" id="ex-reset">Restore starting layout</button></div>` : ""}
    <div class="grid" id="grid"></div>`;
  cards = [];
  const grid = $("grid");
  viewCards(view).forEach((spec, i) => addCard(grid, view, spec, i));
  if (view.explore) {
    addPicker(grid, view);
    $("ex-reset").onclick = () => { try { localStorage.removeItem("cb-explore"); } catch { /* nothing saved */ } renderView(); };
  }
  drawAll();
}

function addCard(grid, view, spec, i, before = null) {
  if (spec.stack) {   // several cards sharing one column of the grid
    const col = document.createElement("div"); col.className = `stack span-${spec.span}`;
    grid.insertBefore(col, before);
    spec.stack.forEach((sub, j) => addCard(col, view, { ...sub, span: 12 }, `${i}.${j}`));
    return;
  }
  const def = CHARTS[spec.chart];
  if (!def) return;
  const key = `${optsKey(view.id, i)}:${spec.chart}`;   // per chart, so a layout change can't apply old options to a new chart
  const saved = view.explore ? null : store.get(key, null);
  const c = { def, spec, key, opts: { ...def.defaults, ...spec.opts, ...saved }, view };
  const el = document.createElement("article");
  el.className = `card${grid.classList.contains("stack") ? "" : ` span-${spec.span}`}${def.bare ? " bare" : ""}`;
  el.innerHTML = def.bare ? `<div class="card-b"></div>` : `
    <header class="card-h"><div class="card-t"><h3></h3><p class="sub"></p></div><div class="ctls"></div></header>
    <div class="legend"></div><div class="card-b"></div><footer class="card-f"></footer>`;
  Object.assign(c, { el, body: el.querySelector(".card-b"), legend: el.querySelector(".legend"), title: el.querySelector("h3"),
    sub: el.querySelector(".sub"), ctl: el.querySelector(".ctls") });
  if (c.ctl) buildControls(c);
  grid.insertBefore(el, before);
  cards.push(c);
  return c;
}

function buildControls(c) {
  c.ctl.innerHTML = "";
  const make = (label, options, value, onChange, cls = "") => {
    const lab = document.createElement("label"); lab.className = "ctl " + cls;
    lab.innerHTML = `<span>${esc(label)}</span>`;
    const sel = document.createElement("select");
    sel.innerHTML = options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(l)}</option>`).join("");
    sel.onchange = () => onChange(sel.value);
    lab.appendChild(sel); c.ctl.appendChild(lab);
  };
  if (c.view.explore) {
    // chart picker: the "hub" part — any slot can show any chart
    const lab = document.createElement("label"); lab.className = "ctl";
    lab.innerHTML = `<span>Chart</span>`;
    const sel = document.createElement("select");
    sel.innerHTML = PICKER.map(([g, list]) => `<optgroup label="${g}">${list.map(d => `<option value="${d.id}"${d.id === c.def.id ? " selected" : ""}>${esc(d.name)}</option>`).join("")}</optgroup>`).join("");
    sel.onchange = () => replaceCard(c, sel.value);
    lab.appendChild(sel); c.ctl.appendChild(lab);
  }
  for (const k of c.def.controls) {
    if (k.when && !k.when(c.opts)) continue;
    make(k.label, k.options, k.get ? k.get() : c.opts[k.key], v => {
      if (k.set) k.set(v);
      else { c.opts[k.key] = v; persist(c); buildControls(c); draw(c); }
    });
  }
  if (c.view.explore) {
    make("Width", [["4", "⅓"], ["6", "½"], ["8", "⅔"], ["12", "Full"]], c.spec.span, v => {
      c.el.classList.remove(`span-${c.spec.span}`); c.spec.span = +v; c.el.classList.add(`span-${v}`); saveExplore(); draw(c);
    });
    const x = document.createElement("button"); x.type = "button"; x.className = "card-x"; x.title = "Remove this chart"; x.setAttribute("aria-label", "Remove this chart"); x.textContent = "×";
    x.onclick = () => { c.el.remove(); cards = cards.filter(o => o !== c); saveExplore(); };
    c.ctl.appendChild(x);
  }
}
function persist(c) {
  if (c.view.explore) saveExplore();
  else store.set(c.key, c.opts);
}
function replaceCard(c, chartId) {
  const grid = $("grid"), idx = cards.indexOf(c);
  const nc = addCard(grid, c.view, { chart: chartId, span: c.spec.span, opts: {} }, idx, c.el);
  c.el.remove(); cards.splice(cards.indexOf(nc), 1); cards.splice(idx, 1, nc);
  saveExplore(); draw(nc);
}
function addPicker(grid, view) {
  const box = document.createElement("div"); box.className = "add-card span-6";
  box.innerHTML = `<span>Add a chart</span><select aria-label="Chart to add"><option value="">Choose…</option>${PICKER.map(([g, list]) =>
    `<optgroup label="${g}">${list.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join("")}</optgroup>`).join("")}</select>`;
  box.querySelector("select").onchange = e => {
    if (!e.target.value) return;
    const c = addCard(grid, view, { chart: e.target.value, span: 6, opts: {} }, cards.length, box);
    saveExplore(); draw(c); e.target.value = "";
  };
  grid.appendChild(box);
}

function draw(c) {
  const { def, opts } = c;
  if (!def.keep) c.body.innerHTML = "";
  if (c.legend) c.legend.innerHTML = "";
  if (c.title) c.title.textContent = def.title(opts);
  if (c.sub) c.sub.textContent = def.sub(opts);
  const f = c.el.querySelector(".card-f"); if (f) f.innerHTML = def.source ? `Source: <code>${esc(def.source)}</code>` : "";
  const width = Math.max(260, Math.floor(c.body.clientWidth || c.el.clientWidth - 32));
  try { def.render(c.body, opts, { width, legend: c.legend || document.createElement("div") }); }
  catch (e) { console.error(def.id, e); c.body.innerHTML = `<div class="empty">This chart hit an error: ${esc(e.message)}</div>`; }
}
function drawAll() {
  hideTip();
  for (const c of cards) {
    // controls that mirror global state (e.g. "Show top") need refreshing
    if (c.ctl && c.def.controls.some(k => k.get)) buildControls(c);
    draw(c);
  }
}
