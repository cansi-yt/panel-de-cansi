// Buscar tema: resultados, puntaje del tema, palabras relacionadas e IA.
import { esc, fmtCompact, fmtInt, fmtDur, fmtDate, fmtPct, fmtRatio, median, isNum, normalize, copyText, toast } from "../util.js";
import { state, save, addRecent, isSaved, toggleSaved } from "../store.js";
import { searchTopic, keywordData, vidiqOutliers } from "../data.js";
import { isDemo, hasVidiq, hasYouTube } from "../store.js";
import { topicScore, relatedKeywords, vpd, outlierScore } from "../analisis.js";
import { sectionHead, card, act, fchip, seg, skeleton, skeletonGrid, errorBox, gauge, videoCard, outlierBadge, thumb, chLink, kpi, aiCard, demoBadge, go, empty, saveVideoButton, paidBtn, costNote, sourceTag } from "../ui.js";
import { buildPrompt } from "../gemini.js";
import { REGIONS, LANGS } from "./ajustes.js";

export const PERIODS = [["7", "Últimos 7 días"], ["30", "Últimos 30 días"], ["90", "Últimos 90 días"], ["365", "Último año"]];
const ORDERS = [["relevance", "Orden: relevancia"], ["viewCount", "Orden: vistas"], ["date", "Orden: fecha"]];
const DURS = [["any", "Todos"], ["short", "Shorts"], ["long", "Largos"]];

export function searchHash(q, p = {}) {
  const s = state.search, c = state.config;
  const o = { q, d: p.d || s.d, o: p.o || s.o, r: p.r || c.region, l: p.l || c.lang, dur: p.dur || s.dur };
  return "#buscar?" + new URLSearchParams(o).toString();
}

const SORTS = {
  outlier: { label: "Outlier", get: (r) => r.outlier },
  views: { label: "Vistas", get: (r) => r.v.views },
  vpd: { label: "Vistas/día", get: (r) => r.vpd },
  subs: { label: "Subs", get: (r) => (r.ch ? r.ch.subs : null) },
  published: { label: "Fecha", get: (r) => new Date(r.v.published).getTime() },
  duration: { label: "Duración", get: (r) => r.v.duration },
  title: { label: "Título", get: (r) => normalize(r.v.title) },
  channel: { label: "Canal", get: (r) => normalize(r.v.channelTitle) }
};
let sortKey = "outlier", sortDir = -1;

function sortRows(rows) {
  const g = SORTS[sortKey].get;
  return rows.slice().sort((a, b) => {
    const x = g(a), y = g(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * sortDir;
  });
}

function intro(root) {
  const go2 = act((form, ev) => { ev.preventDefault(); const q = form.querySelector("input").value.trim(); if (q) go(searchHash(q)); });
  const recent = state.recent.map((r) => ({ label: r.q }));
  const topics = state.saved.topics.map((t) => ({ label: t.q }));
  const ideas = ["recetas fáciles", "finanzas personales", "edición de video", "minecraft", "rutina de gimnasio", "viajar barato"].map((x) => ({ label: x }));
  const chipList = (list) => `<div class="chips">${list.map((c) => `<a class="chip" href="${esc(searchHash(c.label))}">${esc(c.label)}</a>`).join("")}</div>`;
  root.innerHTML = sectionHead("Buscar tema", "Encontrá qué funciona en un tema, quién compite y qué falta cubrir.") +
    `<div class="grid">${card({
      span: 12, cls: "hero",
      body: `<div class="hero-eyebrow">Buscador</div><p class="hero-title">¿De qué querés hacer tu próximo video?</p>
        <form class="ai-bar" data-act-submit="${go2}" role="search" style="background:rgba(0,0,0,.35);border-color:rgba(255,255,255,.3)">
          <span aria-hidden="true">🔎</span><input type="search" placeholder="Un tema o palabra clave, por ejemplo: armar una pc gamer" aria-label="Tema a buscar" maxlength="120">
          <button type="submit" class="btn btn-light btn-sm">Buscar</button></form>
        <p class="muted">${hasYouTube() ? "Las búsquedas salen gratis de YouTube (100 unidades del cupo diario de 10.000; se repiten desde la caché por 6 h). Palabras clave y outliers de vidIQ quedan en botones aparte." : "Cada búsqueda nueva usa unos 10 créditos de vidIQ (videos + palabras clave). Si la repetís dentro de las 12 h siguientes, sale de la caché y no gasta."}</p>`
    })}
    ${card({ span: 6, title: "Búsquedas recientes", body: recent.length ? chipList(recent) : '<p class="muted">Todavía no buscaste nada.</p>' })}
    ${card({ span: 6, title: "Temas guardados", body: topics.length ? chipList(topics) : '<p class="muted">Guardá un tema con la estrella para tenerlo a mano.</p>' })}
    ${card({ span: 12, title: "Para probar", body: chipList(ideas) })}</div>`;
}

export async function render(root, r, ctx) {
  const p = {
    q: (r.params.q || "").trim(), d: r.params.d || state.search.d, o: r.params.o || state.search.o,
    r: r.params.r || state.config.region, l: r.params.l || state.config.lang, dur: r.params.dur || state.search.dur
  };
  document.getElementById("gq").value = p.q;
  if (!p.q) return intro(root);
  state.search.d = p.d; state.search.o = p.o; state.search.dur = p.dur; save();

  const nav = (patch) => go("#buscar?" + new URLSearchParams({ ...p, ...patch }).toString());
  const topicOn = isSaved("topics", p.q);
  const saveTopic = act((btn) => {
    const on = toggleSaved("topics", { q: p.q, params: { d: p.d, o: p.o, r: p.r, l: p.l, dur: p.dur } });
    btn.setAttribute("aria-pressed", String(on));
    btn.textContent = on ? "★ Tema guardado" : "☆ Guardar tema";
    toast(on ? "Tema guardado." : "Tema quitado de guardados.");
  });
  const tools = fchip("Período", PERIODS, p.d, (v) => nav({ d: v })) +
    fchip("Orden", ORDERS, p.o, (v) => nav({ o: v })) +
    fchip("Región", REGIONS.map(([v, t]) => [v, "Región: " + t]), p.r, (v) => nav({ r: v })) +
    fchip("Idioma", LANGS.map(([v, t]) => [v, "Idioma: " + t]), p.l, (v) => nav({ l: v })) +
    seg("Duración", DURS, p.dur, (v) => nav({ dur: v })) +
    `<button type="button" class="btn btn-ghost" aria-pressed="${topicOn}" data-act="${saveTopic}">${topicOn ? "★ Tema guardado" : "☆ Guardar tema"}</button>`;
  const periodTxt = (PERIODS.find((x) => x[0] === p.d) || PERIODS[1])[1].toLowerCase();
  const head = sectionHead(`«${p.q}»`, `${demoBadge()} Videos publicados en los ${periodTxt}`, tools);
  root.innerHTML = head + skeletonGrid([[4, "card"], [8, "card"], [12, "videos"]]);

  let data;
  try {
    data = await searchTopic(p);
  } catch (e) {
    if (ctx.alive()) root.innerHTML = head + errorBox(e, { retry: ctx.rerender });
    return;
  }
  if (!ctx.alive()) return;
  addRecent(p.q);

  const { videos, channels } = data;
  if (!videos.length) {
    root.innerHTML = head + card({ body: empty("Sin resultados", "No hay videos para ese tema con estos filtros. Probá con un período más largo o con otra duración.") });
    return;
  }
  const rows = videos.map((v) => {
    const ch = channels[v.channelId] || null;
    return { v, ch, vpd: vpd(v), outlier: outlierScore(v, ch) };
  });
  const score = topicScore(videos, channels);
  const related = relatedKeywords(videos, p.q);
  const best = rows.filter((x) => isNum(x.outlier)).sort((a, b) => b.outlier - a.outlier)[0];

  // Puntaje del tema
  const meter = (label, value, pct, neg) => `<div class="meter"><span>${esc(label)}</span><b>${esc(value)}</b><div class="meter-bar"><i class="${neg ? "neg" : ""}" style="width:${Math.round(pct * 100)}%"></i></div></div>`;
  const scoreCard = card({
    title: "Puntaje del tema", span: 4, sub: "Demanda contra competencia, según estos resultados.",
    menu: [{ label: "Copiar resumen", fn: () => copyText(`${p.q}: ${score.score}/100 (${score.label}). Vistas medianas ${fmtCompact(score.medViews)}, subs medianos ${fmtCompact(score.medSubs)}.`) }],
    body: gauge(score.score, score.label, score.tone, { size: 168 }) + `<div class="meters">
      ${meter("Demanda · vistas medianas", fmtCompact(score.medViews), score.demand)}
      ${meter("Competencia · subs medianos", fmtCompact(score.medSubs), score.comp, true)}
      ${meter("Canales grandes (+1 M)", `${score.big} de ${score.channels}`, score.bigShare, true)}
      ${meter("Videos que superan sus subs", fmtPct(score.outlierShare * 100, 0), score.outlierShare)}
    </div>`
  });

  const stats = `<div class="kpi-row">
    ${kpi("Resultados", fmtInt(videos.length), { sub: `${score.channels} canales` })}
    ${kpi("Vistas medianas", fmtCompact(score.medViews))}
    ${kpi("Vistas/día (mediana)", fmtCompact(median(rows.map((x) => x.vpd))))}
    ${kpi("Mejor outlier", best ? fmtRatio(best.outlier) : "—", { sub: best ? esc(best.v.channelTitle) : "" })}
  </div>`;
  const relatedCard = card({
    title: "Palabras relacionadas", span: 8, sub: "Lo más repetido en títulos y tags de los resultados. Tocá una para buscarla.",
    menu: [{ label: "Copiar todas", fn: () => copyText(related.map((x) => x.k).join(", ")) }],
    body: stats + (related.length
      ? `<div class="chips">${related.map((x) => `<a class="chip" href="${esc(searchHash(x.k, p))}">${esc(x.k)}<small>${x.c}</small></a>`).join("")}</div>`
      : '<p class="muted">No hay suficientes repeticiones para sugerir palabras.</p>')
  });

  const resultsId = "results-" + Date.now();
  const view = state.search.view || "cards";
  const resCard = card({
    title: `Resultados <span class="muted" style="font-weight:400">(${videos.length})</span> ${sourceTag(data)}`, span: 12,
    head: `<div class="btn-row">${seg("Vista", [["cards", "Tarjetas"], ["table", "Tabla"]], view, (v) => { state.search.view = v; save(); paint(); })}
      ${fchip("Ordenar por", Object.keys(SORTS).map((k) => [k, "Ordenar: " + SORTS[k].label]), sortKey, (v) => { sortKey = v; sortDir = v === "title" || v === "channel" ? 1 : -1; paint(); })}</div>`,
    menu: [
      { label: "Copiar títulos", fn: () => copyText(videos.map((v) => v.title).join("\n")) },
      { label: "Copiar como CSV", fn: () => copyText(toCSV(rows)) },
      { label: data.source === "youtube" ? "Actualizar (YouTube · 102 unidades)" : "Actualizar (5–10 créditos de vidIQ)", fn: async () => { try { await searchTopic(p, { fresh: true }); ctx.rerender(); } catch (e) { toast(e.message); } } }
    ],
    body: `<div id="${resultsId}"></div><div class="legend"><span><span class="badge badge-hot">≥3×</span> Outlier fuerte</span><span><span class="badge badge-good">≥1×</span> Supera sus subs</span><span><span class="badge badge-low">&lt;1×</span> Por debajo</span><span>${data.source === "youtube" ? "Outlier = vistas del video ÷ suscriptores del canal" : "Outlier = vistas del video contra el promedio de su canal (vidIQ)"}</span></div>`
  });

  const aiCtx = () => ({
    tema: p.q, filtros: { periodo_dias: +p.d, region: p.r, idioma: p.l, duracion: p.dur },
    puntaje_tema: { puntaje: score.score, etiqueta: score.label, vistas_medianas: Math.round(score.medViews), subs_medianos: Math.round(score.medSubs), canales_grandes: score.big, canales: score.channels },
    palabras_relacionadas: related.slice(0, 15).map((x) => x.k),
    videos: sortByViews(rows).slice(0, 25).map((x) => ({ titulo: x.v.title, canal: x.v.channelTitle, subs: x.ch ? x.ch.subs : null, vistas: x.v.views, vistas_por_dia: Math.round(x.vpd), outlier: x.outlier ? +x.outlier.toFixed(2) : null, duracion_seg: x.v.duration, publicado: x.v.published.slice(0, 10) }))
  });
  const ai = aiCard({
    key: "search:" + normalize(p.q) + ":" + p.d + p.dur, title: "Qué hacer con este tema",
    main: { label: "Analizar el tema", prompt: () => buildPrompt(aiCtx(), "Analizá estos resultados de búsqueda de YouTube para el tema. Decime qué ángulos funcionan (con evidencia de los datos), qué falta cubrir, 10 títulos nuevos sin clickbait engañoso y 3 ideas de miniatura.", '{"angulos_que_funcionan":["3 a 5"],"huecos":["3 a 5"],"titulos":["10 títulos"],"miniaturas":["3 ideas concretas: elementos, texto y emoción"]}') },
    context: aiCtx,
    suggestions: ["¿Me conviene un Short o un video largo?", "¿Qué canal chico está ganando y por qué?", "Escribime el gancho de los primeros 15 segundos"]
  });

  const kwId = "kw-" + Date.now();
  const kwCard = !hasVidiq() ? "" : card({
    title: "Palabras clave en vidIQ", span: 12, id: kwId,
    sub: "Volumen de búsqueda, competencia y puntaje general de vidIQ (0–100). Más volumen y menos competencia = mejor.",
    body: `<div class="kw-body">${skeleton("card")}</div>`
  });
  // Con YouTube como base, los outliers de vidIQ (vistas contra el promedio del canal) quedan como opcionales.
  const vqId = "vqo-" + Date.now();
  const vqCard = data.source === "youtube" && hasVidiq() ? card({
    title: "Outliers de vidIQ", span: 12, id: vqId,
    sub: "Videos del tema que más superan el promedio de su propio canal, según vidIQ.",
    body: `<div class="vqo-body"></div>`
  }) : "";
  root.innerHTML = head + `<div class="grid">${kwCard}${scoreCard}${relatedCard}${resCard}${vqCard}${ai}</div>`;
  if (kwCard) loadKeywords(kwId, p);
  if (vqCard) loadVqOutliers(vqId, p);

  function paint() {
    const el = document.getElementById(resultsId);
    if (!el) return;
    const sorted = sortRows(rows);
    const v = state.search.view || "cards";
    if (v === "table") {
      const th = (k, label, n) => {
        const sorted2 = sortKey === k ? (sortDir === -1 ? "descending" : "ascending") : "none";
        return `<th scope="col" class="${n ? "n" : ""}" aria-sort="${sorted2}"><button type="button" class="sort-btn" aria-sort="${sorted2}" data-act="${act(() => { if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = k === "title" || k === "channel" ? 1 : -1; } paint(); })}">${esc(label)}</button></th>`;
      };
      el.innerHTML = `<div class="table-wrap"><table class="t"><thead><tr>${th("title", "Video")}${th("channel", "Canal")}${th("subs", "Subs", 1)}${th("views", "Vistas", 1)}${th("vpd", "Vistas/día", 1)}${th("outlier", "Outlier", 1)}${th("published", "Publicado", 1)}${th("duration", "Duración", 1)}<th scope="col"><span class="sr-only">Guardar</span></th></tr></thead><tbody>
        ${sorted.map((x) => `<tr class="${x.outlier >= 3 ? "is-hot" : ""}"><td><div class="t-video"><a href="#video/${encodeURIComponent(x.v.id)}" tabindex="-1" aria-hidden="true">${thumb(x.v)}</a><a href="#video/${encodeURIComponent(x.v.id)}">${esc(x.v.title)}</a></div></td>
          <td>${chLink(x.v.channelId, x.v.channelTitle)}</td><td class="n">${esc(fmtCompact(x.ch && x.ch.subs))}</td><td class="n">${esc(fmtCompact(x.v.views))}</td>
          <td class="n">${esc(fmtCompact(Math.round(x.vpd)))}</td><td class="n">${outlierBadge(x.outlier)}</td><td class="n">${esc(fmtDate(x.v.published))}</td><td class="n">${esc(fmtDur(x.v.duration))}</td><td>${saveVideoButton(x.v)}</td></tr>`).join("")}
      </tbody></table></div>`;
    } else {
      el.innerHTML = `<div class="vgrid">${sorted.map((x) => videoCard(x.v, { ch: x.ch, outlier: x.outlier, metric: { label: "vistas/día", value: fmtCompact(Math.round(x.vpd)) }, hot: x.outlier >= 3 })).join("")}</div>`;
    }
  }
  paint();
}

function kwVal(row, ...keys) {
  for (const k of keys) {
    const v = row[k];
    if (v != null && v !== "" && v !== "null") return v;
  }
  return null;
}
const kwNum = (v) => (v == null || v === "null" || isNaN(Number(String(v).replace(/,/g, ""))) ? null : Number(String(v).replace(/,/g, "")));
function kwTone(x, inverse) {
  if (!isNum(x)) return "";
  const good = inverse ? x <= 40 : x >= 60, bad = inverse ? x >= 70 : x <= 30;
  return good ? "kw-good" : bad ? "kw-bad" : "kw-mid";
}

async function loadVqOutliers(cardId, p, load = false) {
  const box = document.querySelector("#" + cardId + " .vqo-body");
  if (!box) return;
  try {
    const d = await vidiqOutliers({ ...p, dur: p.dur === "short" ? "short" : "any" }, load ? {} : { cacheOnly: true });
    if (!document.getElementById(cardId)) return;
    if (!d) {
      box.innerHTML = `<div class="btn-row">${paidBtn("Ver outliers de vidIQ", 5, () => loadVqOutliers(cardId, p, true))}</div>`;
      return;
    }
    const vids = d.videos.slice().sort((a, b) => (b.breakout || 0) - (a.breakout || 0)).slice(0, 16);
    box.innerHTML = (vids.length ? `<div class="vgrid">${vids.map((v) => videoCard(v, { ch: d.channels[v.channelId], outlier: outlierScore(v, d.channels[v.channelId]), metric: { label: "vistas/día", value: fmtCompact(Math.round(vpd(v))) }, hot: v.breakout >= 3 })).join("")}</div>` : '<p class="muted">vidIQ no encontró outliers para este tema.</p>') + costNote(d);
  } catch (e) {
    if (document.getElementById(cardId)) box.innerHTML = errorBox(e);
  }
}

async function loadKeywords(cardId, p, load = false) {
  const box = document.querySelector("#" + cardId + " .kw-body");
  if (!box) return;
  try {
    // Con YouTube conectado, vidIQ va detrás de un botón (salvo que ya esté en caché).
    const d = await keywordData(p.q, p.r, hasYouTube() && !load ? { cacheOnly: true } : {});
    if (!document.getElementById(cardId)) return;
    if (!d) {
      box.innerHTML = `<div class="btn-row">${paidBtn("Ver palabras clave en vidIQ", 5, () => loadKeywords(cardId, p, true))}</div>`;
      return;
    }
    if (!document.getElementById(cardId)) return;
    const t = (d && d.tables) || {};
    const findSec = (re) => Object.keys(t).find((k) => re.test(k));
    const seed = (t[findSec(/seed/i)] || [])[0];
    const rel = t[findSec(/related/i)] || [];
    const rows = Array.isArray(t.keywords) ? t.keywords : rel;
    if (!seed && !rows.length) { box.innerHTML = `<pre class="raw">${esc((d && d.raw) || "Sin datos de palabras clave para este tema.")}</pre>`; return; }
    const kpis = seed ? `<div class="kpi-row">
      ${kpi("Puntaje vidIQ", esc(kwVal(seed, "overall") || "—"), { sub: "de 100" })}
      ${kpi("Volumen", esc(kwVal(seed, "volume") || "—"), { sub: "puntaje de búsqueda" })}
      ${kpi("Competencia", esc(kwVal(seed, "competition") || "—"), { sub: "más bajo = más fácil" })}
      ${kpi("Búsquedas/mes", fmtCompact(kwNum(kwVal(seed, "estimatedMonthlySearch"))), { sub: "estimadas" })}
    </div>` : "";
    const table = rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th scope="col">Palabra clave</th><th class="n" scope="col">Puntaje</th><th class="n" scope="col">Volumen</th><th class="n" scope="col">Competencia</th><th class="n" scope="col">Búsquedas/mes</th><th scope="col">Mercados</th></tr></thead><tbody>
      ${rows.map((r) => { const k = kwVal(r, "keyword"); const ov = kwNum(kwVal(r, "overall")), vo = kwNum(kwVal(r, "volume")), co = kwNum(kwVal(r, "competition"));
        return `<tr><td><a href="${esc(searchHash(k, p))}">${esc(k)}</a></td><td class="n"><span class="kw ${kwTone(ov)}">${esc(ov == null ? "—" : ov)}</span></td><td class="n"><span class="kw ${kwTone(vo)}">${esc(vo == null ? "—" : vo)}</span></td><td class="n"><span class="kw ${kwTone(co, true)}">${esc(co == null ? "—" : co)}</span></td><td class="n">${esc(fmtCompact(kwNum(kwVal(r, "estimatedMonthlySearch"))))}</td><td><small class="muted">${esc(kwVal(r, "topMarkets (top 3)", "topMarkets") || "—")}</small></td></tr>`; }).join("")}
    </tbody></table></div>` : "";
    box.innerHTML = kpis + table + (d.notes && d.notes.length ? `<small class="hint">Los valores vacíos son desconocidos, no cero.</small>` : "") + costNote(d);
  } catch (e) {
    if (document.getElementById(cardId)) box.innerHTML = errorBox(e);
  }
}

function sortByViews(rows) { return rows.slice().sort((a, b) => b.v.views - a.v.views); }

function toCSV(rows) {
  const q = (s) => `"${String(s == null ? "" : s).replace(/"/g, '""')}"`;
  return ["titulo,canal,subs,vistas,vistas_por_dia,outlier,publicado,duracion_seg,url"].concat(rows.map((x) =>
    [q(x.v.title), q(x.v.channelTitle), x.ch ? x.ch.subs : "", x.v.views, Math.round(x.vpd), x.outlier ? x.outlier.toFixed(2) : "", x.v.published.slice(0, 10), x.v.duration || "", "https://www.youtube.com/watch?v=" + x.v.id].join(","))).join("\n");
}
