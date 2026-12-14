// Componentes de interfaz reutilizables. Todo devuelve HTML (strings) ya escapado.
import { esc, fmtCompact, fmtInt, fmtDur, fmtRatio, ago, isNum, copyText, toast } from "./util.js";
import { isSaved, toggleSaved, aiGet, aiSet, isDemo, creditsLeft, hasVidiq } from "./store.js";
import { askGemini, freePrompt, hasGemini } from "./gemini.js";
import { outlierTier, isShort } from "./analisis.js";

/* ---------- Registro de acciones (delegación de eventos) ---------- */
const actions = new Map();
let seq = 0;
export function act(fn) { const id = "a" + (++seq); actions.set(id, fn); return id; }
export function resetActions() { actions.clear(); }
export function runAction(id, el, ev) { const fn = actions.get(id); if (fn) fn(el, ev); }

// Navegar a un hash (si ya estamos ahí, vuelve a renderizar).
export function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
  else location.hash = hash;
}

/* ---------- Íconos ---------- */
export const ICON = {
  dots: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  ext: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  spark: "✦"
};

/* ---------- Estructura ---------- */
export function sectionHead(title, sub, right = "") {
  return `<div class="sec-head"><div><h1 class="sec-title">${esc(title)}</h1>${sub ? `<p class="sec-sub">${sub}</p>` : ""}</div>${right ? `<div class="sec-tools">${right}</div>` : ""}</div>`;
}

// menu: [{label, fn}] → botón "···" con su menú.
export function card({ title = "", sub = "", span = 12, body = "", menu = null, cls = "", id = "", head = "" } = {}) {
  const m = menu && menu.length ? menuButton(menu, title) : "";
  const titles = title || sub ? `<div class="card-titles">${title ? `<h2 class="card-title">${title}</h2>` : ""}${sub ? `<p class="card-sub">${sub}</p>` : ""}</div>` : "";
  const hd = title || m || head ? `<div class="card-head">${titles}${head ? `<div class="card-head-extra${titles ? "" : " grow"}">${head}</div>` : ""}${m}</div>` : "";
  return `<section class="card span-${span} ${cls}"${id ? ` id="${esc(id)}"` : ""}>${hd}<div class="card-body">${body}</div></section>`;
}

export function menuButton(items, label) {
  const id = act((el) => toggleMenu(el, items));
  return `<button type="button" class="icon-btn menu-btn" data-act="${id}" aria-haspopup="menu" aria-expanded="false" aria-label="Más opciones${label ? " de " + esc(stripTags(label)) : ""}">${ICON.dots}</button>`;
}
const stripTags = (s) => String(s).replace(/<[^>]*>/g, "");

let openMenu = null;
export function closeMenu() {
  if (openMenu) { openMenu.btn.setAttribute("aria-expanded", "false"); openMenu.el.remove(); openMenu = null; }
}
function toggleMenu(btn, items) {
  const was = openMenu && openMenu.btn === btn;
  closeMenu();
  if (was) return;
  const el = document.createElement("div");
  el.className = "menu";
  el.setAttribute("role", "menu");
  el.innerHTML = items.map((it, i) => `<button type="button" role="menuitem" data-i="${i}">${esc(it.label)}</button>`).join("");
  document.body.appendChild(el);
  const r = btn.getBoundingClientRect();
  const w = el.offsetWidth;
  el.style.top = `${window.scrollY + r.bottom + 6}px`;
  el.style.left = `${Math.max(8, Math.min(window.scrollX + r.right - w, window.scrollX + document.documentElement.clientWidth - w - 8))}px`;
  el.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-i]");
    if (!b) return;
    closeMenu();
    items[+b.dataset.i].fn();
  });
  el.addEventListener("keydown", (ev) => {
    const bs = Array.from(el.querySelectorAll("button"));
    const i = bs.indexOf(document.activeElement);
    if (ev.key === "ArrowDown") { ev.preventDefault(); bs[(i + 1) % bs.length].focus(); }
    if (ev.key === "ArrowUp") { ev.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
    if (ev.key === "Escape") { closeMenu(); btn.focus(); }
  });
  btn.setAttribute("aria-expanded", "true");
  openMenu = { el, btn };
  el.querySelector("button").focus();
}

export const copyMenu = (getText, label = "Copiar como texto") => ({ label, fn: () => copyText(getText()) });

export function kpi(label, value, { sub = "", delta = null, cls = "" } = {}) {
  // delta: {text, up} → variación en verde (▲) o rojo (▼).
  const d = delta ? `<span class="delta ${delta.up ? "pos" : "neg"}">${delta.up ? "▲" : "▼"} ${esc(delta.text)}</span>` : "";
  return `<div class="kpi ${cls}"><div class="kpi-label">${esc(label)}</div><div class="kpi-value">${esc(value)}</div>${sub || d ? `<div class="kpi-sub">${d}${sub ? `<span>${sub}</span>` : ""}</div>` : ""}</div>`;
}

export function skeleton(kind = "card", n = 1) {
  const one = {
    card: '<div class="sk sk-line w60"></div><div class="sk sk-line w90"></div><div class="sk sk-line w40"></div>',
    videos: '<div class="vgrid">' + Array.from({ length: 8 }, () => '<div><div class="sk sk-thumb"></div><div class="sk sk-line w90"></div><div class="sk sk-line w60"></div></div>').join("") + "</div>",
    chart: '<div class="sk sk-chart"></div>',
    kpis: '<div class="kpi-row">' + Array.from({ length: 4 }, () => '<div class="kpi"><div class="sk sk-line w40"></div><div class="sk sk-line big w60"></div></div>').join("") + "</div>"
  }[kind] || "";
  return Array.from({ length: n }, () => one).join("");
}

export function skeletonGrid(spans) {
  return `<div class="grid" aria-busy="true" aria-label="Cargando">${spans.map(([s, k]) => `<section class="card span-${s}"><div class="card-body">${skeleton(k)}</div></section>`).join("")}</div>`;
}

export function errorBox(e, { retry = null } = {}) {
  const needsSettings = e && ["nokey", "key", "referrer", "api"].includes(e.kind);
  const r = retry ? `<button type="button" class="btn btn-ghost" data-act="${act(retry)}">Reintentar</button>` : "";
  return `<div class="error-box" role="alert"><strong>${e && e.kind === "quota" ? "Sin cupo por hoy" : "No se pudo cargar"}</strong><p>${esc(e && e.message ? e.message : String(e))}</p>` +
    `<div class="btn-row">${needsSettings ? '<a class="btn btn-primary" href="#ajustes">Ir a Ajustes</a>' : ""}${r}</div></div>`;
}

export function empty(title, text, extra = "") {
  return `<div class="empty"><p class="empty-title">${esc(title)}</p><p>${text}</p>${extra}</div>`;
}

/* ---------- Video y canal ---------- */
export function thumb(v, cls = "") {
  const inner = v.thumb
    ? `<img src="${esc(v.thumb)}" alt="" loading="lazy" decoding="async">`
    : `<span class="thumb-ph" aria-hidden="true">${esc((v.title || "?").trim().charAt(0).toUpperCase())}</span>`;
  const dur = isNum(v.duration) && v.duration > 0 ? `<span class="thumb-dur">${isShort(v) ? "Short · " : ""}${esc(fmtDur(v.duration))}</span>` : "";
  return `<span class="thumb ${cls}">${inner}${dur}</span>`;
}

export function avatar(ch, size = 40) {
  return ch && ch.thumb
    ? `<img class="avatar" src="${esc(ch.thumb)}" alt="" width="${size}" height="${size}" loading="lazy">`
    : `<span class="avatar avatar-ph" style="width:${size}px;height:${size}px" aria-hidden="true">${esc(((ch && ch.title) || "?").charAt(0).toUpperCase())}</span>`;
}

export function outlierBadge(x, { suffix = "" } = {}) {
  if (!isNum(x)) return '<span class="badge badge-none" title="Suscriptores ocultos">—</span>';
  const t = outlierTier(x);
  const tip = t === "hot" ? "Outlier fuerte" : t === "good" ? "Rinde por encima de sus suscriptores" : "Por debajo de sus suscriptores";
  return `<span class="badge badge-${t}" title="${tip}">${esc(fmtRatio(x))}${suffix}</span>`;
}

// Comparación contra la mediana del propio canal (outlier si ≥2×).
export function medBadge(x) {
  if (!isNum(x)) return '<span class="badge badge-none">—</span>';
  const t = x >= 2 ? "hot" : x >= 1 ? "good" : "low";
  return `<span class="badge badge-${t}" title="${esc(fmtRatio(x))} la mediana del canal">${esc(fmtRatio(x))}</span>`;
}

export function chLink(id, title) {
  return id ? `<a class="ch-link" href="#canal/${encodeURIComponent(id)}">${esc(title)}</a>` : esc(title);
}

export function saveVideoButton(v) {
  const on = isSaved("videos", v.id);
  const id = act((el) => {
    const now = toggleSaved("videos", { id: v.id, title: v.title, channelId: v.channelId, channelTitle: v.channelTitle, thumb: v.thumb, views: v.views, published: v.published });
    el.classList.toggle("is-on", now);
    el.setAttribute("aria-pressed", String(now));
    el.setAttribute("aria-label", now ? "Quitar de guardados" : "Guardar video");
    toast(now ? "Video guardado." : "Video quitado de guardados.");
  });
  return `<button type="button" class="icon-btn save-btn ${on ? "is-on" : ""}" data-act="${id}" aria-pressed="${on}" aria-label="${on ? "Quitar de guardados" : "Guardar video"}">${ICON.star}</button>`;
}

// metric: {label, value} extra que se muestra (vistas/día o vistas/hora).
export function videoCard(v, { ch = null, outlier = null, metric = null, rank = null, hot = false } = {}) {
  return `<article class="vcard ${hot ? "is-hot" : ""}">
    <a class="vcard-media" href="#video/${encodeURIComponent(v.id)}" aria-label="Analizar: ${esc(v.title)}">${thumb(v)}${rank ? `<span class="rank">#${rank}</span>` : ""}</a>
    <div class="vcard-body">
      <a class="vcard-title" href="#video/${encodeURIComponent(v.id)}">${esc(v.title)}</a>
      <div class="vcard-ch">${chLink(v.channelId, v.channelTitle)}${ch && isNum(ch.subs) ? ` · ${esc(fmtCompact(ch.subs))} subs` : ""}</div>
      <div class="vcard-stats">
        <span><b>${esc(fmtCompact(v.views))}</b> vistas</span>
        ${metric ? `<span><b>${esc(metric.value)}</b> ${esc(metric.label)}</span>` : ""}
        <span>${esc(ago(v.published))}</span>
      </div>
      <div class="vcard-foot">${outlier !== null ? outlierBadge(outlier) : ""}${saveVideoButton(v)}</div>
    </div>
  </article>`;
}

/* ---------- Gráficos ---------- */
// Barras verticales rayadas; las destacadas con degradé y tooltip.
export function barChart(items, { height = 180, fmt = fmtCompact, refLine = null, refLabel = "", hrefOf = null, labelEvery = 0 } = {}) {
  if (!items.length) return '<p class="muted">Sin datos.</p>';
  const max = Math.max(...items.map((i) => i.value || 0), refLine || 0, 1);
  const bars = items.map((it, i) => {
    const h = Math.max(1.5, ((it.value || 0) / max) * 100);
    const tag = hrefOf ? "a" : "div";
    const href = hrefOf ? ` href="${esc(hrefOf(it))}"` : "";
    const lab = labelEvery && (i % labelEvery === 0) ? `<span class="bar-x">${esc(it.x || "")}</span>` : it.x && !labelEvery ? `<span class="bar-x">${esc(it.x)}</span>` : "";
    return `<${tag} class="bar ${it.hi ? "is-hi" : ""}"${href} tabindex="0" aria-label="${esc(it.label + ": " + fmt(it.value))}">
      <span class="bar-fill" style="height:${h.toFixed(2)}%"></span>
      <span class="tip" role="tooltip"><b>${esc(fmt(it.value))}</b>${esc(it.label)}${it.note ? `<em>${esc(it.note)}</em>` : ""}</span>${lab}</${tag}>`;
  }).join("");
  const ref = refLine ? `<span class="ref-line" style="bottom:${((refLine / max) * 100).toFixed(2)}%"><span>${esc(refLabel)}</span></span>` : "";
  return `<div class="bars" style="--h:${height}px">${ref}${bars}</div>`;
}

// Barras horizontales simples (para comparar grupos).
export function hBars(items, { fmt = fmtCompact } = {}) {
  const max = Math.max(...items.map((i) => i.value || 0), 1);
  return `<div class="hbars">${items.map((it) => `<div class="hbar ${it.hi ? "is-hi" : ""}"><span class="hbar-label">${esc(it.label)}</span><span class="hbar-track"><span class="hbar-fill" style="width:${(((it.value || 0) / max) * 100).toFixed(2)}%"></span></span><span class="hbar-val">${esc(fmt(it.value))}${it.note ? `<small>${esc(it.note)}</small>` : ""}</span></div>`).join("")}</div>`;
}

// Línea rosa (SVG) con área suave.
export function lineChart(values, { w = 160, h = 44, label = "" } = {}) {
  const vs = values.filter(isNum);
  if (vs.length < 2) return '<span class="muted">—</span>';
  const max = Math.max(...vs), min = Math.min(...vs);
  const pts = vs.map((v, i) => [(i / (vs.length - 1)) * (w - 4) + 2, h - 3 - ((v - min) / (max - min || 1)) * (h - 8)]);
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const area = d + ` L ${pts[pts.length - 1][0].toFixed(1)} ${h} L ${pts[0][0].toFixed(1)} ${h} Z`;
  const gid = "lg" + (++seq);
  return `<svg class="line" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}" preserveAspectRatio="none">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EC4899" stop-opacity=".35"/><stop offset="1" stop-color="#EC4899" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#${gid})"/><path d="${d}" fill="none" stroke="#EC4899" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${pts[pts.length - 1][0].toFixed(1)}" cy="${pts[pts.length - 1][1].toFixed(1)}" r="3" fill="#EC4899"/></svg>`;
}

// Matriz de puntos: filas × columnas. Tamaño = cantidad; color = rendimiento.
export function dotMatrix(grid, rows, cols) {
  const maxN = Math.max(1, ...grid.flat().map((c) => c.n));
  const head = `<div class="dm-row dm-head"><span></span>${cols.map((c) => `<span>${esc(c)}</span>`).join("")}</div>`;
  const body = grid.map((row, i) => `<div class="dm-row"><span class="dm-label">${esc(rows[i])}</span>${row.map((c, j) => {
    const size = c.n ? 8 + (c.n / maxN) * 18 : 4;
    const perf = c.perf;
    const cls = !c.n ? "dm-0" : perf == null ? "dm-1" : perf >= 1.3 ? "dm-hi" : perf >= 0.8 ? "dm-mid" : "dm-lo";
    const tip = c.n ? `${c.n} video${c.n > 1 ? "s" : ""} · mediana ${fmtCompact(c.med)} vistas` : "Sin videos";
    return `<span class="dm-cell" tabindex="${c.n ? 0 : -1}" aria-label="${esc(rows[i] + " " + cols[j] + ": " + tip)}"><i class="${cls}" style="width:${size}px;height:${size}px"></i><span class="tip" role="tooltip">${esc(tip)}</span></span>`;
  }).join("")}</div>`).join("");
  return `<div class="dm">${head}${body}</div>
    <div class="legend"><span><i class="dot dm-hi"></i>Rinde arriba</span><span><i class="dot dm-mid"></i>Normal</span><span><i class="dot dm-lo"></i>Abajo</span><span>Tamaño = cantidad de videos</span></div>`;
}

// Medidor circular 0–100.
export function gauge(score, label, tone = "mid", { size = 150, caption = "" } = {}) {
  const r = 54, c = 2 * Math.PI * r, arc = c * 0.75;
  const val = Math.max(0, Math.min(100, score || 0));
  const gid = "gg" + (++seq);
  return `<div class="gauge tone-${tone}" style="--size:${size}px" role="img" aria-label="${esc(`${label}: ${val} de 100`)}">
    <svg viewBox="0 0 140 140" width="${size}" height="${size}">
      <defs><linearGradient id="${gid}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="var(--g1)"/><stop offset="1" stop-color="var(--g2)"/></linearGradient></defs>
      <circle cx="70" cy="70" r="${r}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${arc} ${c}" transform="rotate(135 70 70)"/>
      <circle class="gauge-arc" cx="70" cy="70" r="${r}" fill="none" stroke="url(#${gid})" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(arc * val) / 100} ${c}" transform="rotate(135 70 70)"/>
    </svg>
    <div class="gauge-center"><span class="gauge-num">${val}</span><span class="gauge-max">/100</span></div>
    <div class="gauge-label">${esc(label)}</div>${caption ? `<div class="gauge-cap">${caption}</div>` : ""}
  </div>`;
}

// Filtro tipo chip con un select. options: [[valor, texto]].
export function fchip(label, options, value, onChange) {
  const id = act((el) => onChange(el.value));
  return `<label class="fchip"><span class="sr-only">${esc(label)}</span><select data-act-change="${id}" aria-label="${esc(label)}">${options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
}

// Botones segmentados. options: [[valor, texto]].
export function seg(label, options, value, onChange) {
  return `<div class="seg" role="group" aria-label="${esc(label)}">${options.map(([v, t]) => `<button type="button" aria-pressed="${String(v) === String(value)}" data-act="${act(() => onChange(v))}">${esc(t)}</button>`).join("")}</div>`;
}

export function chips(list, { fnFor = null, cls = "" } = {}) {
  return `<div class="chips ${cls}">${list.map((c) => {
    if (fnFor) return `<button type="button" class="chip" data-act="${act(() => fnFor(c))}">${esc(c.label || c)}${c.count ? `<small>${esc(c.count)}</small>` : ""}</button>`;
    return `<span class="chip">${esc(c.label || c)}</span>`;
  }).join("")}</div>`;
}

/* ---------- IA ---------- */
const LABELS = {
  angulos_que_funcionan: "Ángulos que funcionan", huecos: "Qué falta cubrir", titulos: "Títulos", miniaturas: "Ideas de miniatura",
  por_que: "Por qué funcionó (o no)", descripcion: "Mejoras para la descripción", tags: "Tags sugeridos", resumen: "Resumen",
  que_funciona: "Qué le funciona", estrategia: "Estrategia", ideas: "Ideas de videos", lo_que_hacen_bien: "Lo que hacen bien",
  respuesta: "Respuesta", puntos: "Puntos clave", oportunidades: "Oportunidades"
};
const label = (k) => LABELS[k] || k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export function renderAI(obj) {
  if (!obj || typeof obj !== "object") return "";
  return Object.keys(obj).map((k) => {
    const v = obj[k];
    if (Array.isArray(v)) {
      const items = v.map((x) => (typeof x === "object" && x ? Object.values(x).join(" — ") : String(x))).filter((x) => x.trim());
      if (!items.length) return "";
      const tagLike = k === "tags";
      if (tagLike) {
        return `<div class="ai-block"><h3>${esc(label(k))}</h3><div class="chips">${items.map((t) => `<button type="button" class="chip" data-act="${act(() => copyText(t))}" title="Copiar">${esc(t)}</button>`).join("")}</div>
          <button type="button" class="btn btn-ghost btn-sm" data-act="${act(() => copyText(items.join(", ")))}">${ICON.copy} Copiar todos</button></div>`;
      }
      return `<div class="ai-block"><h3>${esc(label(k))}</h3><ol class="ai-list">${items.map((t) => `<li><span>${esc(t)}</span><button type="button" class="icon-btn icon-sm" data-act="${act(() => copyText(t))}" aria-label="Copiar">${ICON.copy}</button></li>`).join("")}</ol></div>`;
    }
    if (v && typeof v === "object") return `<div class="ai-block"><h3>${esc(label(k))}</h3>${renderAI(v)}</div>`;
    if (String(v || "").trim()) return `<div class="ai-block"><h3>${esc(label(k))}</h3><p>${esc(v)}</p></div>`;
    return "";
  }).join("");
}

// Tarjeta de IA con botón principal, barra ✦ para preguntas libres y chips de sugerencias.
// main: {label, prompt: () => string}; context: () => objeto con los datos para preguntas libres.
export function aiCard({ key, title = "Análisis con IA", sub = "", main, context, suggestions = [], span = 12, disabled = "" }) {
  if (!AI_ON) return ""; // El panel funciona sin IA.
  const saved = aiGet(key);
  const outId = "ai-" + (++seq);
  const run = async (btn, prompt, q) => {
    const out = document.getElementById(outId);
    if (!out) return;
    if (!hasGemini()) {
      out.innerHTML = errorBox({ kind: "nokey", message: "Para usar la IA, pegá tu clave de Gemini en Ajustes. Es gratis." });
      return;
    }
    const card = out.closest(".ai-card");
    card.querySelectorAll("button, input").forEach((b) => { b.disabled = true; });
    if (btn) btn.classList.add("is-loading");
    out.innerHTML = `<div class="ai-thinking" role="status"><span class="spark">✦</span> Pensando…</div>${skeleton("card")}`;
    try {
      const data = await askGemini(prompt);
      aiSet(key, { q: q || "", data });
      if (!document.getElementById(outId)) return;
      out.innerHTML = aiResult({ q, data, at: Date.now() });
    } catch (e) {
      if (document.getElementById(outId)) out.innerHTML = errorBox(e);
    } finally {
      const c = document.getElementById(outId) && document.getElementById(outId).closest(".ai-card");
      if (c) c.querySelectorAll("button, input").forEach((b) => { b.disabled = false; });
      if (btn) btn.classList.remove("is-loading");
    }
  };
  const mainId = act((btn) => run(btn, main.prompt(), ""));
  const askId = act((form, ev) => {
    ev.preventDefault();
    const inp = form.querySelector("input");
    const q = inp.value.trim();
    if (!q) return;
    run(null, freePrompt(context(), q), q);
  });
  const sugg = suggestions.map((s) => `<button type="button" class="chip chip-ai" data-act="${act(() => run(null, freePrompt(context(), s), s))}">${esc(s)}</button>`).join("");
  const body = `
    ${disabled ? `<p class="muted">${disabled}</p>` : `<div class="ai-actions"><button type="button" class="btn btn-primary" data-act="${mainId}"><span class="spinner" aria-hidden="true"></span><span class="spark" aria-hidden="true">✦</span> ${esc(main.label)}</button></div>
    <form class="ai-bar" data-act-submit="${askId}" role="search" aria-label="Preguntale a la IA">
      <span class="spark" aria-hidden="true">✦</span>
      <input type="text" placeholder="Preguntale algo a la IA sobre esto…" aria-label="Pregunta para la IA" maxlength="300">
      <button type="submit" class="btn btn-sm btn-ghost">Preguntar</button>
    </form>
    ${sugg ? `<div class="chips">${sugg}</div>` : ""}`}
    <div class="ai-out" id="${outId}" aria-live="polite">${saved ? aiResult(saved) : ""}</div>`;
  return card({
    title: `<span class="spark" aria-hidden="true">✦</span> ${esc(title)}`, sub: sub || (hasGemini() ? "Con Gemini, a partir de estos datos." : "Necesita tu clave de Gemini (gratis) en Ajustes."),
    span, body, cls: "ai-card",
    menu: [{ label: "Copiar respuesta", fn: () => { const o = document.getElementById(outId); copyText(o ? o.innerText : ""); } }]
  });
}

function aiResult(r) {
  return `<div class="ai-meta">${r.q ? `Pregunta: «${esc(r.q)}» · ` : ""}Generado ${esc(ago(r.at))}</div>${renderAI(r.data)}`;
}

/* ---------- Botones que gastan créditos de vidIQ ---------- */
// Muestra el costo, avisa si no alcanzan los créditos y deshabilita mientras carga.
export function paidBtn(label, cost, fn, { cls = "btn-primary btn-sm" } = {}) {
  const id = act(async (btn) => {
    if (!hasVidiq()) { toast(isDemo() ? "Esto usa vidIQ: abrí el panel con iniciar.bat para usarlo." : "Esto usa vidIQ y no está conectado. Mirá Ajustes → Conexión con vidIQ."); return; }
    const left = creditsLeft();
    if (cost > 0 && left != null && left < cost) { toast(`No te alcanzan los créditos: necesitás ${cost} y te quedan ${left}.`); return; }
    btn.disabled = true; btn.classList.add("is-loading");
    try { await fn(btn); } finally { btn.disabled = false; btn.classList.remove("is-loading"); }
  });
  return `<button type="button" class="btn ${cls}" data-act="${id}"${hasVidiq() ? "" : ' title="Necesita conexión con vidIQ"'}><span class="spinner" aria-hidden="true"></span>${esc(label)} <span class="cost">(${cost ? "≈" + cost + " créditos" : "gratis"})</span></button>`;
}
// Indicador chico de dónde salen los datos de una tarjeta: "YouTube · gratis", "vidIQ · 5 créditos" o "desde caché".
export function sourceTag(d) {
  if (!d || !d.source || d.source === "demo") return "";
  if (d.source === "youtube") {
    const t = d.cached ? "YouTube · gratis · desde caché" : `YouTube · gratis${isNum(d.units) && d.units ? ` · ${d.units} unidad${d.units === 1 ? "" : "es"}` : ""}`;
    return `<span class="src src-yt" title="YouTube Data API v3: no gasta créditos de vidIQ">${esc(t)}</span>`;
  }
  const t = d.cached ? "vidIQ · desde caché" : `vidIQ · ${isNum(d.credits) ? "≈" + d.credits : "≈5"} créditos`;
  return `<span class="src src-vq">${esc(t)}</span>`;
}

// Nota de costo debajo de un resultado de vidIQ.
export function costNote(r) {
  if (!r) return "";
  if (r.source === "youtube") return `<p class="cost-note">${r.cached ? "YouTube · desde caché (0 unidades)" : `YouTube · gratis (${isNum(r.units) ? r.units : 1} unidad${r.units === 1 ? "" : "es"} del cupo diario)`}</p>`;
  return `<p class="cost-note">${r.cached ? "Desde caché (0 créditos)" : `Usó ${isNum(r.credits) ? r.credits : "≈5"} créditos de vidIQ`}</p>`;
}

const AI_ON = false;
export const demoBadge = () => (isDemo() ? '<span class="pill-demo">Datos de ejemplo</span>' : "");
export { fmtInt };
