// Small UI pieces shared by every chart: tooltip, legend, horizontal bar lists, and the SVG helpers.

const tip = () => document.getElementById("tip");

export function showTip(ev, html) {
  const t = tip(); t.innerHTML = html; t.hidden = false;
  const r = t.getBoundingClientRect(), pad = 14;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
  t.style.left = Math.max(8, x) + "px"; t.style.top = Math.max(8, y) + "px";
}
export const hideTip = () => { tip().hidden = true; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export { esc };

/** rows: [label, value, color?]; total: [label, value] or null; hint: small grey line at the bottom. */
export function tipHTML(title, rows, total = null, hint = "") {
  const r = ([l, v, c], cls = "") => `<div class="r ${cls}"><span>${c ? `<i class="sw" style="background:${c}"></i>` : ""}${esc(l)}</span><b>${esc(v)}</b></div>`;
  return `<div class="t">${esc(title)}</div>${rows.map(x => r(x)).join("")}${total ? r(total, "tot") : ""}${hint ? `<div class="hint">${esc(hint)}</div>` : ""}`;
}

export function legend(el, series, kind = "sw") {
  el.innerHTML = series.length < 2 ? "" : series.map(s => kind === "line"
    ? `<span><svg width="22" height="8" aria-hidden="true"><line x1="1" x2="21" y1="4" y2="4" stroke-width="2" stroke-linecap="round" style="stroke:${s.color}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ""}/></svg>${esc(s.label)}</span>`
    : `<span><i class="sw" style="background:${s.color}"></i>${esc(s.label)}</span>`).join("");
}

/** Ranked / share bars as HTML rows (wrap long names, accessible as buttons when clickable). */
export function barList(el, rows, { max, onClick, onEnter, onLeave, selected } = {}) {
  const top = max ?? d3.max(rows, r => r.value) ?? 1;
  const wrap = document.createElement("div"); wrap.className = "hl";
  for (const r of rows) {
    const b = document.createElement(onClick ? "button" : "div");
    if (onClick) b.type = "button";
    b.className = "hl-row" + (onClick ? " click" : "") + (selected && selected === r.key ? " on" : "") + (r.dim ? " dimmed" : "");
    b.innerHTML = `<span class="rk">${r.rank ?? ""}</span><span class="nm">${r.html ?? esc(r.label)}</span>
      <span class="n">${esc(r.valueText)}${r.extra ? `<small>${esc(r.extra)}</small>` : ""}</span>
      <span class="track"><i style="width:${Math.max(0.5, 100 * r.value / (top || 1))}%;background:${r.color}"></i></span>
      ${r.sub ? `<span class="sub">${esc(r.sub)}</span>` : ""}`;
    if (onClick) b.onclick = () => onClick(r);
    if (onEnter) b.onpointerenter = ev => onEnter(r, ev);
    if (onLeave) b.onpointerleave = () => onLeave(r);
    wrap.appendChild(b);
  }
  el.appendChild(wrap);
}

export const empty = (el, msg) => { el.innerHTML = `<div class="empty">${esc(msg)}</div>`; };

// ---------- SVG helpers

export function makeSvg(el, w, h, label) {
  return d3.select(el).append("svg").attr("width", w).attr("height", h).attr("role", "img").attr("aria-label", label);
}
export function gridY(svg, y, x0, x1, fmtFn, ticks = 5) {
  const tv = y.ticks(ticks);
  svg.append("g").attr("class", "gridl").selectAll("line").data(tv).join("line")
    .attr("x1", x0).attr("x2", x1).attr("y1", d => Math.round(y(d)) + .5).attr("y2", d => Math.round(y(d)) + .5);
  svg.append("g").selectAll("text").data(tv).join("text").attr("class", "tick-lab")
    .attr("x", x0 - 8).attr("y", d => y(d) + 4).attr("text-anchor", "end").text(fmtFn);
}
export const rectPath = (x, y, w, h) => `M${x},${y}h${w}v${h}h${-w}Z`;
export function topRounded(x, y, w, h, r = 4) {
  if (h <= 0) return ""; r = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Vertical bars. mode "stack" (additive measures) or "group" (side by side).
 * cfg: width, height, cats, catLabel, tickEvery, series [{key,label,color}], value(cat,key), yFmt, valueFmt,
 *      tipTitle(cat), onClick(cat), isDim(cat), annotate(cat,total) -> label, hint,
 *      mark (a category to point out, e.g. the hour someone clicked on the Overview)
 */
export function barChart(el, c) {
  const W = c.width, H = c.height ?? 260, mg = { t: 22, r: 6, b: 26, l: 46 };
  const S = c.series, svg = makeSvg(el, W, H, c.label || "Bar chart");
  const x = d3.scaleBand().domain(c.cats).range([mg.l, W - mg.r]).paddingInner(c.mode === "group" ? 0.22 : 0.18).paddingOuter(0.08);
  const vals = c.cats.map(cat => S.map(s => +c.value(cat, s.key) || 0));
  const tot = vals.map(v => (c.mode === "stack" ? d3.sum(v) : d3.max(v)));
  const y = d3.scaleLinear().domain([0, d3.max(tot) || 1]).nice().range([H - mg.b, mg.t]);
  gridY(svg, y, mg.l, W - mg.r, c.yFmt);
  svg.append("line").attr("class", "baseline").attr("x1", mg.l).attr("x2", W - mg.r).attr("y1", y(0) + .5).attr("y2", y(0) + .5);
  if (c.mark != null && c.cats.includes(c.mark)) {
    const pad = x.step() * x.paddingInner() / 2;
    svg.append("rect").attr("class", "mark-band").attr("x", x(c.mark) - pad).attr("width", x.bandwidth() + 2 * pad)
      .attr("y", mg.t - 16).attr("height", H - mg.b - mg.t + 16).attr("rx", 4);
  }
  const every = c.tickEvery ?? 1;
  svg.append("g").selectAll("text").data(c.cats.filter((d, i) => i % every === 0 || d === c.mark)).join("text").attr("class", "tick-lab")
    .attr("x", d => x(d) + x.bandwidth() / 2).attr("y", H - mg.b + 16).attr("text-anchor", "middle").text(c.catLabel || String);
  const g = svg.append("g");
  c.cats.forEach((cat, i) => {
    const v = vals[i], cls = c.isDim?.(cat) ? "dim" : null;
    if (c.mode === "stack") {
      const bw = Math.min(28, x.bandwidth()), bx = x(cat) + (x.bandwidth() - bw) / 2;
      const vis = v.map((val, j) => (val > 0 ? j : -1)).filter(j => j >= 0), last = vis[vis.length - 1];
      let acc = 0;
      v.forEach((val, j) => {
        if (!(val > 0)) return;
        const y0 = y(acc), y1 = y(acc + val); acc += val;
        const h = y0 - y1 - (j === vis[0] ? 0 : 2);
        if (h > 0.3) g.append("path").attr("d", j === last ? topRounded(bx, y1, bw, h, 3) : rectPath(bx, y1, bw, h)).style("fill", S[j].color).attr("class", cls);
      });
    } else {
      const inner = d3.scaleBand().domain(S.map(s => s.key)).range([0, x.bandwidth()]).paddingInner(S.length > 1 ? 0.1 : 0);
      const bw = Math.min(26, inner.bandwidth());
      S.forEach((s, j) => {
        const val = v[j]; if (!(val > 0)) return;
        const bx = x(cat) + inner(s.key) + (inner.bandwidth() - bw) / 2;
        g.append("path").attr("d", topRounded(bx, y(val), bw, y(0) - y(val), 3)).style("fill", s.color).attr("class", cls);
      });
    }
  });
  if (c.annotate) {
    const i = d3.maxIndex(tot);
    if (tot[i] > 0) svg.append("text").attr("class", "lab-strong halo").attr("text-anchor", "middle")
      .attr("x", Math.min(W - 40, Math.max(mg.l + 30, x(c.cats[i]) + x.bandwidth() / 2))).attr("y", y(tot[i]) - 7).text(c.annotate(c.cats[i], tot[i]));
  }
  svg.append("g").selectAll("rect").data(c.cats).join("rect").attr("class", "hit")
    .attr("x", d => x(d)).attr("width", x.bandwidth()).attr("y", mg.t).attr("height", H - mg.t - mg.b)
    .style("cursor", c.onClick ? "pointer" : null)
    .on("pointermove", (ev, cat) => {
      const i = c.cats.indexOf(cat);
      const rows = S.map((s, j) => [s.label, c.valueFmt(vals[i][j]), S.length > 1 ? s.color : null]);
      showTip(ev, tipHTML(c.tipTitle(cat), rows, c.mode === "stack" && S.length > 1 ? ["Total", c.valueFmt(tot[i])] : null, c.hint));
    })
    .on("pointerleave", hideTip)
    .on("click", (ev, cat) => { if (c.onClick) { hideTip(); c.onClick(cat); } });
}

/**
 * Lines over a numeric x. cfg: width, height, xDomain, xTicks [{x,label}], series [{key,label,color,dash,faded,points:[{x,y}]}],
 * yFmt, shade [x], step, tip(xv) -> html, xValues (sorted), yZero (start y at 0, default true),
 * onClick(xv), mark { x, label } (a vertical marker, e.g. the day someone clicked on the Overview)
 */
export function lineChart(el, c) {
  const W = c.width, H = c.height ?? 260, mg = { t: 14, r: 10, b: 26, l: 46 };
  const svg = makeSvg(el, W, H, c.label || "Line chart");
  const x = d3.scaleLinear().domain(c.xDomain).range([mg.l + 4, W - mg.r - 4]);
  const ys = c.series.flatMap(s => s.points.map(p => p.y)).filter(v => v != null && isFinite(v));
  const y = d3.scaleLinear().domain([c.yZero === false ? d3.min(ys) * 0.9 : 0, d3.max(ys) || 1]).nice().range([H - mg.b, mg.t]);
  const step = c.step ?? (x(1) - x(0));
  svg.append("g").selectAll("rect").data(c.shade || []).join("rect")
    .attr("x", d => x(d) - step / 2).attr("width", step).attr("y", mg.t).attr("height", H - mg.b - mg.t).style("fill", "var(--shade)");
  gridY(svg, y, mg.l, W - mg.r, c.yFmt, 4);
  svg.append("g").selectAll("text").data(c.xTicks).join("text").attr("class", d => d.strong ? "lab-strong" : "tick-lab")
    .attr("x", d => x(d.x)).attr("y", H - mg.b + 16).attr("text-anchor", d => d.anchor || "middle").text(d => d.label);
  if (c.mark && isFinite(x(c.mark.x))) {
    svg.append("rect").attr("class", "mark-band").attr("x", x(c.mark.x) - Math.max(3, step / 2)).attr("width", Math.max(6, step))
      .attr("y", mg.t).attr("height", H - mg.b - mg.t).attr("rx", 2);
    svg.append("text").attr("class", "lab-strong halo").attr("x", Math.min(W - mg.r - 4, Math.max(mg.l + 4, x(c.mark.x))))
      .attr("y", mg.t + 12).attr("text-anchor", x(c.mark.x) > W - 120 ? "end" : x(c.mark.x) < mg.l + 120 ? "start" : "middle").text(c.mark.label);
  }
  const line = d3.line().defined(p => p.y != null && isFinite(p.y)).x(p => x(p.x)).y(p => y(p.y)).curve(d3.curveMonotoneX);
  for (const s of c.series) {
    svg.append("path").datum(s.points).attr("d", line).style("fill", "none").style("stroke", s.color)
      .attr("stroke-width", 2).attr("stroke-linejoin", "round").attr("stroke-linecap", "round").attr("stroke-dasharray", s.dash)
      .style("opacity", s.faded ? 0.3 : null);
    // single points between gaps would vanish: draw them as dots
    s.points.forEach((p, i) => {
      const ok = q => q && q.y != null && isFinite(q.y);
      if (ok(p) && !ok(s.points[i - 1]) && !ok(s.points[i + 1])) svg.append("circle").attr("cx", x(p.x)).attr("cy", y(p.y)).attr("r", 2.5).style("fill", s.color);
    });
  }
  const focus = svg.append("g").style("display", "none");
  focus.append("line").attr("y1", mg.t).attr("y2", H - mg.b).style("stroke", "var(--axis)");
  const dots = c.series.map(s => focus.append("circle").attr("r", 4).style("fill", s.color).style("stroke", "var(--surface)").attr("stroke-width", 2));
  const nearest = ev => { const xv0 = x.invert(d3.pointer(ev)[0]); return c.xValues[d3.minIndex(c.xValues, v => Math.abs(v - xv0))]; };
  svg.append("rect").attr("x", mg.l).attr("y", mg.t).attr("width", W - mg.l - mg.r).attr("height", H - mg.t - mg.b).style("fill", "transparent")
    .style("cursor", c.onClick ? "pointer" : null)
    .on("click", ev => { if (c.onClick) { hideTip(); c.onClick(nearest(ev)); } })
    .on("pointermove", ev => {
      const [mx] = d3.pointer(ev), xv0 = x.invert(mx);
      const xv = c.xValues[d3.minIndex(c.xValues, v => Math.abs(v - xv0))];
      const html = c.tip(xv);
      if (!html) { focus.style("display", "none"); hideTip(); return; }
      focus.style("display", null).select("line").attr("x1", x(xv)).attr("x2", x(xv));
      c.series.forEach((s, i) => {
        const p = s.points.find(q => q.x === xv);
        dots[i].style("display", p && p.y != null ? null : "none").attr("cx", x(xv)).attr("cy", p && p.y != null ? y(p.y) : 0);
      });
      showTip(ev, html);
    })
    .on("pointerleave", () => { focus.style("display", "none"); hideTip(); });
}

// ---------------------------------------------------------------- dropdown (filter bar)
// Markup: <div class="dd"><button class="dd-btn">…</button><div class="dd-menu" hidden>…buttons…</div></div>.
// The menu is built once; callers update its buttons' attributes in place, so keyboard focus survives a filter change.
// Keys: Enter / Space / ↓ open, ↑ ↓ Home End move, Esc closes and returns focus, Tab closes.
const dds = new Set();
export function dropdown(root) {
  const btn = root.querySelector(".dd-btn"), menu = root.querySelector(".dd-menu");
  const items = () => [...menu.querySelectorAll("button:not([disabled])")];
  const close = (focus = false) => {
    if (menu.hidden) return;
    menu.hidden = true; btn.setAttribute("aria-expanded", "false"); root.classList.remove("open");
    if (focus) btn.focus();
  };
  const open = () => {
    dds.forEach(d => d !== root && d._close());
    menu.hidden = false; btn.setAttribute("aria-expanded", "true"); root.classList.add("open");
    (menu.querySelector('[aria-checked="true"]') || items()[0])?.focus();
  };
  btn.setAttribute("aria-expanded", "false");
  btn.addEventListener("click", () => (menu.hidden ? open() : close()));
  btn.addEventListener("keydown", e => { if (e.key === "ArrowDown") { e.preventDefault(); open(); } });
  menu.addEventListener("keydown", e => {
    const it = items(), i = it.indexOf(document.activeElement);
    const go = j => { e.preventDefault(); it[(j + it.length) % it.length]?.focus(); };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(it.length - 1);
    else if (e.key === "Escape") { e.preventDefault(); close(true); }
    else if (e.key === "Tab") close();
  });
  root._close = close;
  dds.add(root);
  return { close };
}
document.addEventListener("pointerdown", e => dds.forEach(d => { if (!d.contains(e.target)) d._close(); }));
