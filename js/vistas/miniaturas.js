// Miniaturas: inspiración (outliers, tendencias, competencia), patrones de color,
// miniaturas parecidas, cambios que funcionaron, y un simulador para probar la tuya.
import { esc, fmtCompact, fmtRatio, fmtDur, ago, isNum, median, mean, toast, parseInput } from "../util.js";
import { state, isDemo } from "../store.js";
import { searchTopic, competitorsData, trending } from "../data.js";
import * as vq from "../vidiq.js";
import { outlierScore, isShort } from "../analisis.js";
import { sectionHead, card, act, seg, skeleton, errorBox, empty, outlierBadge, demoBadge, saveVideoButton, kpi, go, sourceTag } from "../ui.js";

/* ---------- Estado de la pantalla (se mantiene mientras la pestaña esté abierta) ---------- */
const S = {
  gallery: [],          // [{ v, score }]
  source: "",           // texto de qué se está mostrando
  metrics: new Map(),   // url -> métricas de canvas | null
  mine: [],             // [{ name, url, w, h, size, m }]
  active: 0,
  theme: "dark",
  test: "none",
  title: "",
  channel: "",
  legible: false,
  shuffle: 0
};

const TABS = [["outliers", "Outliers del tema"], ["tendencias", "Tendencias"], ["competencia", "Mi competencia"], ["guardadas", "Guardadas"]];

/* ---------- Análisis de imagen con canvas (local, sin IA) ---------- */
function loadImg(src, cors) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("img"));
    img.src = src;
  });
}

const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export async function analyze(src, { cors = true } = {}) {
  if (!src) return null;
  if (S.metrics.has(src)) return S.metrics.get(src);
  let m = null;
  try {
    const img = await loadImg(src, cors);
    const W = 160, H = 90;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data; // tira error si el servidor de la imagen no permite CORS
    const Y = new Float32Array(W * H);
    let sumY = 0, sumS = 0, warm = 0;
    const bins = new Map();
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const r = d[i], gg = d[i + 1], b = d[i + 2];
      const y = lum(r, gg, b); Y[p] = y; sumY += y;
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      const s = mx ? (mx - mn) / mx : 0; sumS += s;
      if (s > 0.35 && mx > 90 && r >= gg && r > b + 20) warm++;
      const k = ((r >> 5) << 6) | ((gg >> 5) << 3) | (b >> 5);
      const e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 };
      e.n++; e.r += r; e.g += gg; e.b += b; bins.set(k, e);
    }
    const n = W * H, meanY = sumY / n;
    let varY = 0;
    for (let p = 0; p < n; p++) varY += (Y[p] - meanY) ** 2;
    // Detalle (bordes) en toda la imagen y en la esquina inferior derecha, donde YouTube pone la duración.
    const edge = (x0, y0, x1, y1) => {
      let s = 0, k = 0;
      for (let y = y0; y < y1 - 1; y++) for (let x = x0; x < x1 - 1; x++) {
        const p = y * W + x;
        s += Math.abs(Y[p] - Y[p + 1]) + Math.abs(Y[p] - Y[p + W]); k++;
      }
      return k ? s / k : 0;
    };
    const eAll = edge(0, 0, W, H), eBR = edge(Math.floor(W * 0.72), Math.floor(H * 0.72), W, H);
    const palette = Array.from(bins.values()).sort((a, b) => b.n - a.n).slice(0, 5)
      .map((e) => ({ r: Math.round(e.r / e.n), g: Math.round(e.g / e.n), b: Math.round(e.b / e.n), share: e.n / n }));
    m = {
      brightness: meanY / 255,
      contrast: Math.min(1, Math.sqrt(varY / n) / 100),
      saturation: sumS / n,
      warm: warm / n,
      detail: Math.min(1, eAll / 40),
      corner: eAll ? eBR / eAll : 0,
      palette
    };
  } catch (e) {
    m = null;
  }
  S.metrics.set(src, m);
  return m;
}

const hex = (c) => "#" + [c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, "0")).join("");
const cdist = (a, b) => Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
const pct = (x) => (isNum(x) ? Math.round(x * 100) + "%" : "—");

export function pattern(items) {
  const ms = items.map((x) => x.m).filter(Boolean);
  if (!ms.length) return null;
  const avg = (k) => mean(ms.map((m) => m[k]));
  const colors = [];
  ms.forEach((m) => m.palette.slice(0, 3).forEach((c) => {
    const near = colors.find((x) => cdist(x, c) < 48);
    if (near) { near.w += c.share; } else colors.push({ ...c, w: c.share });
  }));
  colors.sort((a, b) => b.w - a.w);
  return { n: ms.length, brightness: avg("brightness"), contrast: avg("contrast"), saturation: avg("saturation"), warm: avg("warm"), detail: avg("detail"), corner: avg("corner"), colors: colors.slice(0, 8) };
}

/* ---------- Galería ---------- */
async function loadGallery(tab, q, days) {
  if (tab === "outliers") {
    const d = await searchTopic({ q, d: String(days), o: "relevance", r: state.config.region, l: state.config.lang, dur: "long" });
    S.source = (d.source === "youtube" ? `Resultados de «${q}» (outlier = vistas ÷ subs)` : `Outliers de «${q}»`); S.src = d;
    return d.videos.map((v) => ({ v, score: outlierScore(v, d.channels[v.channelId]) }));
  }
  if (tab === "tendencias") {
    const d = await trending(state.config.region, "0", {}, "long");
    S.source = "Tendencias de hoy"; S.src = d;
    return d.videos.map((v) => ({ v, score: outlierScore(v, d.channels && d.channels[v.channelId]) }));
  }
  if (tab === "competencia") {
    const d = await competitorsData();
    S.source = "Últimos videos de tu competencia"; S.src = d;
    const out = [];
    d.list.forEach((x) => {
      const med = median(x.videos.map((v) => v.views)) || 0;
      x.videos.slice(0, 12).forEach((v) => out.push({ v, score: isNum(v.breakout) ? v.breakout : med ? v.views / med : null }));
    });
    return out.sort((a, b) => (b.score || 0) - (a.score || 0));
  }
  S.source = "Tus videos guardados"; S.src = null;
  return state.saved.videos.map((v) => ({ v: { ...v, thumb: v.thumb || vq.thumbFor(v.id) }, score: null }));
}

export function hiThumb(v) {
  if (!v.id || String(v.id).includes("demo")) return v.thumb || "";
  return vq.thumbFor(v.id, "hqdefault");
}

export function galleryHTML(items) {
  if (!items.length) return empty("Nada para mostrar", "Probá con otro tema o pestaña.");
  return `<div class="tgrid">${items.map((x) => {
    const src = hiThumb(x.v);
    return `<article class="tcard${isNum(x.score) && x.score >= 3 ? " is-hot" : ""}">
      <a class="tcard-media" href="#video/${encodeURIComponent(x.v.id)}" aria-label="${esc(x.v.title)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<span class="thumb-ph">${esc((x.v.title || "?").charAt(0))}</span>`}
        ${isNum(x.v.duration) && x.v.duration > 0 ? `<span class="thumb-dur">${esc(fmtDur(x.v.duration))}</span>` : ""}</a>
      <div class="tcard-body"><p class="tcard-title">${esc(x.v.title)}</p>
        <div class="tcard-meta"><span>${esc(x.v.channelTitle || "")}</span><span>${esc(fmtCompact(x.v.views))} vistas</span></div>
        <div class="vcard-foot">${isNum(x.score) ? outlierBadge(x.score) : ""}
          <button type="button" class="btn btn-ghost btn-sm" data-act="${act(() => goSimilar(x.v.id))}">Parecidas</button>${saveVideoButton(x.v)}</div>
      </div></article>`;
  }).join("")}</div>`;
}

function goSimilar(id) {
  const qs = new URLSearchParams((location.hash.split("?")[1]) || "");
  qs.set("similar", id);
  go("#miniaturas?" + qs.toString());
}

export function swatches(colors) {
  return `<div class="swatches">${colors.map((c) => `<span class="sw" style="background:${hex(c)}" title="${hex(c)}"><small>${hex(c)}</small></span>`).join("")}</div>`;
}

export function meterRow(label, val, ref, hint) {
  const w = Math.round(Math.max(0, Math.min(1, val || 0)) * 100);
  const r = isNum(ref) ? Math.round(Math.max(0, Math.min(1, ref)) * 100) : null;
  return `<div class="pmeter"><div class="pmeter-top"><span>${esc(label)}</span><b>${pct(val)}</b></div>
    <div class="pmeter-bar"><i style="width:${w}%"></i>${r != null ? `<em style="left:${r}%" title="Referencia: ${r}%"></em>` : ""}</div>${hint ? `<small class="muted">${esc(hint)}</small>` : ""}</div>`;
}

function patternsHTML(items) {
  const withM = items.filter((x) => x.m);
  if (!withM.length) {
    return `<p class="muted">No se pudieron leer los colores de estas miniaturas en el navegador (el servidor de imágenes no lo permitió). Igual podés compararlas a ojo en la galería.</p>`;
  }
  const sorted = withM.slice().sort((a, b) => (b.score || 0) - (a.score || 0));
  const third = Math.max(1, Math.round(sorted.length / 3));
  const top = pattern(sorted.slice(0, third)), rest = pattern(sorted.slice(third));
  const diff = (k, label) => {
    if (!top || !rest || !isNum(top[k]) || !isNum(rest[k]) || !rest[k]) return "";
    const d = (top[k] - rest[k]) / rest[k];
    if (Math.abs(d) < 0.08) return "";
    return `<li>Las que mejor rinden tienen <b>${Math.round(Math.abs(d) * 100)}% ${d > 0 ? "más" : "menos"}</b> ${label}.</li>`;
  };
  const tips = [diff("saturation", "saturación de color"), diff("contrast", "contraste"), diff("brightness", "brillo"), diff("warm", "tonos cálidos (rojo, naranja, amarillo)"), diff("corner", "detalle en la esquina inferior derecha")].filter(Boolean);
  return `<div class="pgrid"><div>
      <p class="card-sub">Colores más usados por las que mejor rinden (${top.n})</p>${swatches(top.colors)}
      ${tips.length ? `<ul class="tips">${tips.join("")}</ul>` : '<p class="muted">Las mejores y el resto tienen colores y contraste parecidos.</p>'}
    </div><div>
      ${meterRow("Brillo", top.brightness, rest && rest.brightness, "La marca blanca es el promedio del resto.")}
      ${meterRow("Contraste", top.contrast, rest && rest.contrast)}
      ${meterRow("Saturación", top.saturation, rest && rest.saturation)}
      ${meterRow("Tonos cálidos", top.warm, rest && rest.warm)}
    </div></div>
    <small class="hint">Analizadas ${withM.length} de ${items.length} miniaturas, en tu navegador. «Las que mejor rinden» = el tercio con mejor outlier.</small>`;
}

/* ---------- Simulador de YouTube ---------- */
function mineCur() { return S.mine[S.active] || null; }

function previewTile(kind, src, title, channel, dur, testCls) {
  const img = src ? `<img src="${esc(src)}" alt="">` : `<span class="thumb-ph">?</span>`;
  const thumbEl = `<span class="yt-thumb ${testCls}">${img}<span class="yt-dur">${esc(dur)}</span></span>`;
  const meta = `<span class="yt-meta">${esc(channel)}<br>12 k vistas · hace 2 días</span>`;
  if (kind === "home") return `<div class="yt yt-home">${thumbEl}<div class="yt-row"><span class="yt-av"></span><div><p class="yt-title">${esc(title)}</p>${meta}</div></div></div>`;
  if (kind === "side") return `<div class="yt yt-side">${thumbEl}<div><p class="yt-title sm">${esc(title)}</p>${meta}</div></div>`;
  if (kind === "mobile") return `<div class="yt yt-mobile">${thumbEl}<div class="yt-row"><span class="yt-av"></span><div><p class="yt-title">${esc(title)}</p>${meta}</div></div></div>`;
  return `<div class="yt yt-search">${thumbEl}<div><p class="yt-title lg">${esc(title)}</p>${meta}<p class="yt-desc">Descripción del video…</p></div></div>`;
}

function previewsHTML() {
  const m = mineCur();
  if (!m) return `<p class="muted">Subí tu miniatura arriba para verla como en YouTube.</p>`;
  const title = S.title || "Tu título va acá: escribilo arriba para ver cómo queda";
  const ch = S.channel || state.ficha.nombre || "Tu canal";
  const t = S.test === "bw" ? "t-bw" : S.test === "blur" ? "t-blur" : "";
  return `<div class="yt-stage theme-${S.theme}">
    <div class="yt-col"><p class="yt-label">Inicio (computadora)</p>${previewTile("home", m.url, title, ch, "12:34", t)}</div>
    <div class="yt-col"><p class="yt-label">Sugeridos (al costado)</p>${previewTile("side", m.url, title, ch, "12:34", t)}</div>
    <div class="yt-col"><p class="yt-label">Celular</p>${previewTile("mobile", m.url, title, ch, "12:34", t)}</div>
    <div class="yt-col wide"><p class="yt-label">Búsqueda</p>${previewTile("search", m.url, title, ch, "12:34", t)}</div>
  </div>`;
}

function gridTestHTML() {
  const m = mineCur();
  if (!m) return `<p class="muted">Subí tu miniatura para la prueba de grilla.</p>`;
  const others = S.gallery.filter((x) => hiThumb(x.v)).slice(0, 24);
  if (others.length < 4) return `<p class="muted">Cargá primero una galería (arriba) para mezclar tu miniatura con miniaturas reales del tema.</p>`;
  // Mezcla determinística según S.shuffle
  let seed = S.shuffle * 9301 + 49297;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const pick = others.slice().sort(() => rnd() - 0.5).slice(0, 8);
  const pos = Math.floor(rnd() * 9);
  const cells = pick.map((x) => ({ src: hiThumb(x.v), title: x.v.title, ch: x.v.channelTitle, mine: false }));
  cells.splice(pos, 0, { src: m.url, title: S.title || "Tu video", ch: S.channel || state.ficha.nombre || "Tu canal", mine: true });
  const t = S.test === "bw" ? "t-bw" : S.test === "blur" ? "t-blur" : "";
  return `<div class="yt-stage theme-${S.theme}"><div class="ggrid">${cells.map((c) => `<div class="yt yt-home${c.mine ? " is-mine" : ""}"><span class="yt-thumb ${t}"><img src="${esc(c.src)}" alt=""></span><p class="yt-title sm">${esc(c.title)}</p><span class="yt-meta">${esc(c.ch)}</span></div>`).join("")}</div></div>
    <p class="hint">¿Encontraste la tuya en menos de 2 segundos? Si no, probá más contraste o un color que no use nadie. <button type="button" class="linklike" data-act="${act(() => { S.shuffle++; paintSim(); })}">Mezclar de nuevo</button> · <button type="button" class="linklike" data-act="${act(() => { const g = document.querySelector(".ggrid"); if (g) g.classList.toggle("reveal"); })}">Mostrar cuál es</button></p>`;
}

function checklistHTML(ref) {
  const m = mineCur();
  if (!m) return "";
  const x = m.m;
  const items = [];
  const ratio = m.w && m.h ? m.w / m.h : null;
  items.push([ratio && Math.abs(ratio - 16 / 9) < 0.02, "Formato 16:9", ratio ? `${m.w}×${m.h}${m.w < 1280 ? " (recomendado 1280×720 o más)" : ""}` : "—"]);
  items.push([m.size <= 2 * 1024 * 1024, "Pesa menos de 2 MB", (m.size / 1024 / 1024).toFixed(2) + " MB"]);
  if (x) {
    items.push([x.contrast >= (ref ? ref.contrast * 0.9 : 0.45), "Contraste alto", `${pct(x.contrast)}${ref ? " · las mejores del tema: " + pct(ref.contrast) : ""}`]);
    items.push([ref ? Math.abs(x.saturation - ref.saturation) <= 0.15 || x.saturation > ref.saturation : x.saturation >= 0.35, "Colores con fuerza (saturación)", `${pct(x.saturation)}${ref ? " · las mejores: " + pct(ref.saturation) : ""}`]);
    items.push([x.corner <= 1.15, "Esquina inferior derecha despejada", x.corner <= 1.15 ? "Ahí va la duración y no tapa nada importante." : "Hay mucho detalle donde YouTube pone la duración."]);
    if (ref && ref.colors.length) {
      const myMain = x.palette[0];
      const near = ref.colors.slice(0, 5).some((c) => cdist(c, myMain) < 60);
      items.push([!near, "Se diferencia de la competencia", near ? `Tu color principal (${hex(myMain)}) es muy común en este tema.` : `Tu color principal (${hex(myMain)}) no es de los más usados: te destaca.`]);
    }
  }
  const leg = act((el) => { S.legible = el.checked; paintSim(); });
  items.push([S.legible, "Se entiende en tamaño mini", `<label class="chk"><input type="checkbox" data-act-change="${leg}"${S.legible ? " checked" : ""}> Lo miré con la prueba «Mini» y se entiende</label>`]);
  return `<ul class="checklist">${items.map(([ok, t, d]) => `<li class="${ok ? "ok" : "no"}"><span class="dot" aria-hidden="true">${ok ? "✓" : "!"}</span><div><b>${esc(t)}</b><small>${d}</small></div></li>`).join("")}</ul>`;
}

function compareHTML(ref) {
  if (S.mine.length < 2) return `<p class="muted">Subí 2 o 3 versiones para compararlas lado a lado.</p>`;
  const row = (label, f) => `<tr><th scope="row">${esc(label)}</th>${S.mine.map((m) => `<td class="n">${m.m ? f(m.m) : "—"}</td>`).join("")}${ref ? `<td class="n muted">${f(ref)}</td>` : ""}</tr>`;
  const score = (m) => {
    if (!m.m) return null;
    let s = 0;
    s += Math.min(1, m.m.contrast / (ref ? ref.contrast : 0.5)) * 40;
    s += Math.min(1, m.m.saturation / (ref ? ref.saturation : 0.45)) * 30;
    s += (m.m.corner <= 1.15 ? 1 : 0.4) * 15;
    if (ref && ref.colors.length) s += (ref.colors.slice(0, 5).some((c) => cdist(c, m.m.palette[0]) < 60) ? 0.3 : 1) * 15; else s += 10;
    return Math.round(s);
  };
  const scores = S.mine.map(score);
  const best = scores.indexOf(Math.max(...scores.filter(isNum)));
  return `<div class="cmp">${S.mine.map((m, i) => `<figure class="${i === best ? "best" : ""}"><img src="${esc(m.url)}" alt="Versión ${"ABC"[i]}"><figcaption>Versión ${"ABC"[i]}${isNum(scores[i]) ? ` · <b>${scores[i]}</b>/100` : ""}${i === best ? " · la que más se destaca" : ""}</figcaption></figure>`).join("")}</div>
    <div class="table-wrap"><table class="t"><thead><tr><th></th>${S.mine.map((m, i) => `<th class="n" scope="col">${"ABC"[i]}</th>`).join("")}${ref ? '<th class="n" scope="col">Mejores del tema</th>' : ""}</tr></thead><tbody>
      ${row("Contraste", (x) => pct(x.contrast))}${row("Saturación", (x) => pct(x.saturation))}${row("Brillo", (x) => pct(x.brightness))}${row("Tonos cálidos", (x) => pct(x.warm))}
      ${row("Color principal", (x) => { const c = x.palette ? x.palette[0] : x.colors[0]; return c ? `<span class="sw-mini" style="background:${hex(c)}"></span>${hex(c)}` : "—"; })}
    </tbody></table></div>
    <small class="hint">Puntaje orientativo calculado en tu navegador (contraste, color, esquina libre y diferencia con la competencia). El CTR real solo lo ves en YouTube Studio → «Probar y comparar».</small>`;
}

let refPattern = null;
function paintSim() {
  const el = (id, html) => { const n = document.getElementById(id); if (n) n.innerHTML = html; };
  el("simPreviews", previewsHTML());
  el("simGrid", gridTestHTML());
  el("simCheck", checklistHTML(refPattern) || '<p class="muted">Subí tu miniatura para ver el checklist.</p>');
  el("simCompare", compareHTML(refPattern));
  el("simVersions", versionsHTML());
}

function versionsHTML() {
  if (!S.mine.length) return "";
  return `<div class="versions">${S.mine.map((m, i) => `<button type="button" class="ver${i === S.active ? " is-on" : ""}" aria-pressed="${i === S.active}" data-act="${act(() => { S.active = i; paintSim(); })}"><img src="${esc(m.url)}" alt=""><span>Versión ${"ABC"[i]}</span></button>`).join("")}
    <button type="button" class="btn btn-ghost btn-sm" data-act="${act(() => { S.mine.forEach((m) => URL.revokeObjectURL(m.url)); S.mine = []; S.active = 0; paintSim(); })}">Quitar todas</button></div>`;
}

async function addFiles(files) {
  const list = Array.from(files || []).filter((f) => /^image\//.test(f.type));
  if (!list.length) { toast("Elegí una imagen PNG o JPG."); return; }
  for (const f of list) {
    if (S.mine.length >= 3) { toast("Hasta 3 versiones. Quitá alguna para subir otra."); break; }
    const url = URL.createObjectURL(f);
    const img = await loadImg(url, false).catch(() => null);
    if (!img) { toast("No se pudo abrir " + f.name); continue; }
    const m = await analyze(url, { cors: false });
    S.mine.push({ name: f.name, url, w: img.naturalWidth, h: img.naturalHeight, size: f.size, m });
    if (img.naturalWidth && Math.abs(img.naturalWidth / img.naturalHeight - 16 / 9) > 0.02) toast(`${f.name} no es 16:9: YouTube la va a recortar o poner bandas.`);
    if (f.size > 2 * 1024 * 1024) toast(`${f.name} pesa más de 2 MB: YouTube no la acepta.`);
  }
  S.active = S.mine.length - 1;
  paintSim();
}

/* ---------- Render ---------- */
export async function render(root, r, ctx) {
  const tab = TABS.some((t) => t[0] === r.params.tab) ? r.params.tab : "outliers";
  const q = (r.params.q || state.ficha.nicho || "").trim();
  const days = ["7", "30", "90", "365"].includes(r.params.d) ? r.params.d : "90";
  const similar = r.params.similar || "";
  if (r.params.title) S.title = r.params.title.slice(0, 100);
  const nav = (patch) => go("#miniaturas?" + new URLSearchParams({ tab, q, d: days, ...patch }).toString());

  const searchForm = act((form, ev) => { ev.preventDefault(); const v = form.querySelector("input").value.trim(); nav({ q: v, tab: tab === "guardadas" ? "outliers" : tab, similar: "" }); });
  const head = sectionHead("Miniaturas", `${demoBadge()} Mirá qué miniaturas funcionan en tu tema y probá la tuya antes de publicar.`,
    seg("Fuente", TABS, tab, (v) => nav({ tab: v, similar: "" })) + seg("Período", [["30", "30 días"], ["90", "90 días"], ["365", "1 año"]], days === "7" ? "30" : days, (v) => nav({ d: v })));

  const galleryCard = card({
    span: 12, id: "galCard", title: "Galería de inspiración",
    sub: tab === "outliers" ? "Videos que superan el promedio de su canal (vidIQ). 5 créditos por búsqueda nueva." : tab === "tendencias" ? "Lo que más rápido suma vistas hoy en tu país. 5 créditos (1 h en caché)." : tab === "competencia" ? "Últimos videos de tus competidores, ordenados por cuánto superan su mediana." : "Los videos que guardaste con la estrella.",
    head: tab === "outliers" ? `<form class="inline-form" data-act-submit="${searchForm}"><input class="input" type="search" value="${esc(q)}" placeholder="Tema, por ejemplo: setup gamer barato" aria-label="Tema" maxlength="120"><button class="btn btn-primary btn-sm" type="submit">Buscar</button></form>` : "",
    body: `<div id="galBody">${tab === "outliers" && !q ? empty("Escribí un tema", "Buscá un tema para ver las miniaturas que mejor funcionan.") : skeleton("videos")}</div>`
  });
  const patternCard = card({ span: 12, id: "patCard", title: "Patrones de color", sub: "Qué tienen en común las miniaturas que mejor rinden en esta galería.", body: `<div id="patBody">${skeleton("card")}</div>` });

  const simId = "sim-" + Date.now();
  const upload = act((el) => { addFiles(el.files); el.value = ""; });
  const setTitle = act((el) => { S.title = el.value; paintSim(); });
  const setCh = act((el) => { S.channel = el.value; paintSim(); });
  const simCard = card({
    span: 12, id: simId, title: "Probar mi miniatura",
    sub: "Tu imagen no se sube a ningún lado: todo pasa en tu navegador.",
    body: `<div class="drop" data-drop="1">
        <p><b>Arrastrá tu miniatura acá</b> o <label class="linklike">elegí un archivo<input type="file" accept="image/png,image/jpeg,image/webp" multiple class="sr-only" data-act-change="${upload}"></label>. Hasta 3 versiones (A/B/C). Ideal 1280×720, menos de 2 MB.</p>
      </div>
      <div id="simVersions"></div>
      <div class="form-grid">
        <label class="field"><span>Título del video</span><input type="text" maxlength="100" value="${esc(S.title)}" data-act-input="${setTitle}" placeholder="Escribí el título que vas a usar"></label>
        <label class="field"><span>Nombre del canal</span><input type="text" maxlength="60" value="${esc(S.channel || state.ficha.nombre)}" data-act-input="${setCh}" placeholder="Tu canal"></label>
      </div>
      <div class="btn-row">${seg("Tema de YouTube", [["dark", "Oscuro"], ["light", "Claro"]], S.theme, (v) => { S.theme = v; paintSim(); })}
        ${seg("Prueba", [["none", "Normal"], ["bw", "Blanco y negro"], ["blur", "Desenfocada"], ["mini", "Mini"]], S.test, (v) => { S.test = v; paintSim(); document.getElementById(simId).classList.toggle("is-mini", v === "mini"); })}</div>
      <div id="simPreviews"></div>`
  });
  const gridCard = card({ span: 12, title: "Prueba de grilla", sub: "Tu miniatura mezclada con 8 reales de la galería, como en la página de inicio.", body: `<div id="simGrid"></div>` });
  const checkCard = card({ span: 6, title: "Checklist", sub: "Comparado con las que mejor rinden en la galería.", body: `<div id="simCheck"></div>` });
  const cmpCard = card({ span: 6, title: "Comparar versiones A/B/C", body: `<div id="simCompare"></div>` });

  // vidIQ: parecidas, cambios que funcionaron y puntaje
  const simForm = act((form, ev) => {
    ev.preventDefault();
    const v = form.querySelector("input").value.trim();
    if (!v) return;
    const p = parseInput(v);
    if (p && p.type === "video") nav({ similar: p.id }); else nav({ similar: "desc:" + v });
  });
  const similarCard = card({
    span: 12, id: "simlCard", title: "Miniaturas parecidas (vidIQ)",
    sub: "Pegá el link de un video o describí la imagen (por ejemplo: «chico sorprendido señalando una PC con luces RGB»). 5 créditos.",
    head: `<form class="inline-form" data-act-submit="${simForm}"><input class="input" type="search" value="${esc(similar.startsWith("desc:") ? similar.slice(5) : similar)}" placeholder="Link de video o descripción" aria-label="Video o descripción" maxlength="300"><button class="btn btn-primary btn-sm" type="submit">Buscar</button></form>`,
    body: `<div id="simlBody">${similar ? skeleton("videos") : '<p class="muted">También podés tocar «Parecidas» en cualquier miniatura de la galería.</p>'}</div>`
  });

  const winsBtn = act(async (btn) => {
    const out = document.getElementById("winsBody");
    btn.disabled = true; btn.classList.add("is-loading");
    out.innerHTML = skeleton("card");
    try {
      const r2 = await vq.titleThumbWins({ topic: q || undefined, changeType: "thumbnail", lang: state.config.lang });
      out.innerHTML = winsHTML(r2);
    } catch (e) { out.innerHTML = errorBox(e); }
    btn.disabled = false; btn.classList.remove("is-loading");
  });
  const winsCard = card({
    span: 6, title: "Cambios de miniatura que funcionaron",
    sub: `Videos que al menos duplicaron sus vistas por hora después de cambiar la miniatura${q ? ` (tema: «${esc(q)}»)` : ""}. Últimos 3 meses.`,
    body: `<div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-act="${winsBtn}"${isDemo() ? " disabled" : ""}><span class="spinner" aria-hidden="true"></span>Ver ejemplos (5 créditos)</button></div><div id="winsBody"></div>`
  });

  const scoreForm = act(async (form, ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const p = parseInput(String(fd.get("video") || ""));
    const img = String(fd.get("img") || "").trim();
    const title = String(fd.get("title") || "").trim();
    const out = document.getElementById("scoreBody");
    if (!p || p.type !== "video") { out.innerHTML = '<p class="muted">Pegá el link de un video de YouTube.</p>'; return; }
    if (img && !/^https:\/\//.test(img)) { out.innerHTML = '<p class="muted">El link de la imagen tiene que empezar con https://</p>'; return; }
    const btn = form.querySelector("button");
    btn.disabled = true; btn.classList.add("is-loading");
    out.innerHTML = skeleton("card");
    try {
      const r2 = await vq.scoreThumbnail({ videoId: p.id, image: img || undefined, title: title || undefined });
      out.innerHTML = scoreHTML(r2);
    } catch (e) { out.innerHTML = errorBox(e); }
    btn.disabled = false; btn.classList.remove("is-loading");
  });
  const scoreCard = card({
    span: 6, title: "Puntaje de miniatura (vidIQ)",
    sub: "vidIQ puntúa de 0 a 100 el potencial de clics. Usa la miniatura actual del video, o una imagen tuya si pegás su link público (https). 5 créditos.",
    body: `<form class="form-grid" data-act-submit="${scoreForm}">
      <label class="field wide"><span>Link del video</span><input name="video" type="text" placeholder="https://youtube.com/watch?v=…" required></label>
      <label class="field wide"><span>Link público de otra imagen (opcional)</span><input name="img" type="url" placeholder="https://…/mi-miniatura.jpg"></label>
      <label class="field wide"><span>Título a evaluar (opcional)</span><input name="title" type="text" maxlength="200" placeholder="Si lo dejás vacío, usa el título actual"></label>
      <div class="wide btn-row"><button type="submit" class="btn btn-primary btn-sm"${isDemo() ? " disabled" : ""}><span class="spinner" aria-hidden="true"></span>Puntuar (5 créditos)</button></div>
    </form><div id="scoreBody"></div>`
  });

  const guide = card({
    span: 12, title: "Guía rápida para más clics",
    body: `<ul class="guide">
      <li><b>Una sola idea.</b> Un punto focal grande: una cara, un objeto o un resultado. Si hay que explicarla, sobra algo.</li>
      <li><b>Cara con emoción.</b> Sorpresa, duda o entusiasmo reales, mirando a cámara o al objeto. Que se vea en tamaño mini.</li>
      <li><b>0 a 4 palabras.</b> El texto completa al título, no lo repite. Letra gruesa, con borde o fondo.</li>
      <li><b>Contraste y color.</b> Sujeto claro sobre fondo oscuro (o al revés) y un color que no use nadie más en tu tema.</li>
      <li><b>Esquina inferior derecha libre.</b> Ahí YouTube pone la duración.</li>
      <li><b>Coherencia con el título.</b> La miniatura genera la pregunta y el título la empuja; lo que prometen tiene que estar en el video.</li>
      <li><b>Consistencia de marca.</b> Mismos colores o tipografía para que te reconozcan, sin que todas sean iguales.</li>
      <li><b>Medí de verdad.</b> El CTR real está en YouTube Studio. Subí 3 versiones a «Probar y comparar» y dejá que YouTube elija.</li>
    </ul>`
  });

  root.innerHTML = head + `<div class="grid">${galleryCard}${patternCard}${simCard}${gridCard}${checkCard}${cmpCard}${similarCard}${winsCard}${scoreCard}${guide}</div>`;

  // Arrastrar y soltar
  const drop = root.querySelector("[data-drop]");
  if (drop) {
    ["dragenter", "dragover"].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add("is-over"); }));
    ["dragleave", "drop"].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.remove("is-over"); }));
    drop.addEventListener("drop", (ev) => addFiles(ev.dataTransfer && ev.dataTransfer.files));
  }
  paintSim();

  // Parecidas
  if (similar) {
    (async () => {
      const box = document.getElementById("simlBody");
      try {
        if (isDemo()) { box.innerHTML = '<p class="muted">Conectá el panel a vidIQ para buscar miniaturas parecidas.</p>'; return; }
        const rows = await vq.similarThumbnails(similar.startsWith("desc:") ? { description: similar.slice(5) } : { videoId: similar });
        if (!ctx.alive()) return;
        box.innerHTML = galleryHTML(rows.map((x) => ({ v: x.video, score: isNum(x.video.breakout) ? x.video.breakout : x.subs ? x.video.views / x.subs : null })));
      } catch (e) { if (ctx.alive()) box.innerHTML = errorBox(e); }
    })();
    setTimeout(() => { const c = document.getElementById("simlCard"); if (c) c.scrollIntoView({ behavior: "smooth", block: "start" }); }, 50);
  }

  // Galería + patrones
  if (tab === "outliers" && !q) { document.getElementById("patBody").innerHTML = '<p class="muted">Buscá un tema para ver sus patrones.</p>'; return; }
  try {
    S.gallery = await loadGallery(tab, q, Number(days));
  } catch (e) {
    if (!ctx.alive()) return;
    document.getElementById("galBody").innerHTML = errorBox(e, { retry: ctx.rerender });
    document.getElementById("patBody").innerHTML = "";
    return;
  }
  if (!ctx.alive()) return;
  S.gallery = S.gallery.filter((x) => !isShort(x.v));
  document.getElementById("galBody").innerHTML = `<p class="hint">${esc(S.source)} · ${S.gallery.length} miniaturas ${sourceTag(S.src)}</p>` + galleryHTML(S.gallery);
  paintSim();

  const items = await Promise.all(S.gallery.slice(0, 40).map(async (x) => ({ ...x, m: await analyze(hiThumb(x.v)) })));
  if (!ctx.alive()) return;
  const withM = items.filter((x) => x.m);
  const sorted = withM.slice().sort((a, b) => (b.score || 0) - (a.score || 0));
  refPattern = pattern(sorted.slice(0, Math.max(1, Math.round(sorted.length / 3))));
  const pb = document.getElementById("patBody");
  if (pb) pb.innerHTML = patternsHTML(items);
  paintSim();
}

/* ---------- Respuestas de vidIQ en texto o JSON ---------- */
function mdLite(text) {
  return esc(String(text || "").trim())
    .replace(/^###\s*(.+)$/gm, "<h3 class=\"md-h\">$1</h3>")
    .replace(/^##\s*(.+)$/gm, "<h3 class=\"md-h\">$1</h3>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/(https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/[\w]+\.jpg)/g, '<img class="md-img" src="$1" alt="" loading="lazy">')
    .replace(/^- (.+)$/gm, "<li>$1</li>")
    .replace(/\n{2,}/g, "<br>");
}

export function winsHTML(r) {
  const d = r.data;
  const list = d && (d.changes || d.results || d.videos);
  if (Array.isArray(list) && list.length) {
    return `<div class="wins">${list.map((x) => {
      const id = x.videoId || x.id;
      const before = x.before || x.previous || {};
      const after = x.after || x.current || {};
      const bImg = before.thumbnail || before.thumbnailUrl || x.thumbnailBefore || x.previousThumbnail;
      const aImg = after.thumbnail || after.thumbnailUrl || x.thumbnailAfter || x.thumbnail || (id ? vq.thumbFor(id, "hqdefault") : "");
      const ratio = x.viewsRatio || x.views_ratio || x.ratio;
      return `<div class="win"><div class="win-imgs">${bImg ? `<figure><img src="${esc(bImg)}" alt=""><figcaption>Antes</figcaption></figure>` : ""}${aImg ? `<figure><img src="${esc(aImg)}" alt=""><figcaption>Después</figcaption></figure>` : ""}</div>
        <p><b>${esc(x.title || after.title || x.videoTitle || "")}</b></p><small class="muted">${esc(x.channelTitle || "")}${isNum(ratio) ? ` · <b>${esc(fmtRatio(ratio))}</b> vistas por hora` : ""}</small>${id ? ` <a href="#video/${encodeURIComponent(id)}">Ver video</a>` : ""}</div>`;
    }).join("")}</div>`;
  }
  return r.text ? `<div class="md">${mdLite(r.text)}</div>` : '<p class="muted">vidIQ no encontró cambios para este tema.</p>';
}

export function scoreHTML(r) {
  const d = r.data || {};
  const score = d.score != null ? d.score : d.overallScore;
  const list = (k) => (Array.isArray(d[k]) ? d[k] : []);
  if (isNum(score)) {
    const strengths = list("strengths").concat(list("pros"));
    const improve = list("improvements").concat(list("suggestions")).concat(list("cons"));
    const txt = (x) => (typeof x === "string" ? x : x.text || x.description || x.title || JSON.stringify(x));
    return `<div class="kpi-row">${kpi("Puntaje vidIQ", Math.round(score) + "/100")}</div>
      ${strengths.length ? `<p class="card-sub">Lo que funciona</p><ul class="tips">${strengths.map((x) => `<li>${esc(txt(x))}</li>`).join("")}</ul>` : ""}
      ${improve.length ? `<p class="card-sub">Para mejorar</p><ul class="tips">${improve.map((x) => `<li>${esc(txt(x))}</li>`).join("")}</ul>` : ""}
      ${!strengths.length && !improve.length && r.text ? `<div class="md">${mdLite(r.text)}</div>` : ""}`;
  }
  return `<div class="md">${mdLite(r.text || JSON.stringify(d, null, 2))}</div>`;
}
