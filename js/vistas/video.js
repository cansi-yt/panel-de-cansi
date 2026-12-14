// Análisis de video: diagnóstico, títulos, hashtags, miniatura recomendada, comentarios,
// reproductor, estadísticas, tags y SEO. Lo que gasta créditos de vidIQ va detrás de un botón con su costo.
import { esc, fmtCompact, fmtInt, fmtDur, fmtDate, fmtPct, fmtRatio, ago, isNum, isVideoId, copyText, toast, parseInput, normalize } from "../util.js";
import { state, isDemo, addIdea, creditsLeft, hasYouTube, hasVidiq } from "../store.js";
import { videoDetail, channelMedian, keywordData, videoComments as commentsOf } from "../data.js";
import * as vq from "../vidiq.js";
import { vpd, outlierScore, seoScore, isShort, channelStats, relatedKeywords } from "../analisis.js";
import * as dg from "../diagnostico.js";
import { isDemoId } from "../demo.js";
import { sectionHead, card, act, skeletonGrid, errorBox, gauge, outlierBadge, medBadge, kpi, aiCard, demoBadge, go, avatar, chLink, saveVideoButton, thumb, ICON, empty, paidBtn, costNote, sourceTag } from "../ui.js";
import { analyze, pattern as colorPattern, hiThumb, galleryHTML, winsHTML, scoreHTML } from "./miniaturas.js";
import { buildPrompt } from "../gemini.js";

function intro(root) {
  const open = act((form, ev) => {
    ev.preventDefault();
    const p = parseInput(form.querySelector("input").value);
    if (p && p.type === "video") go("#video/" + p.id);
    else toast("Eso no parece un link de video de YouTube.");
  });
  const saved = state.saved.videos.slice(0, 8);
  root.innerHTML = sectionHead("Análisis de video", "Pegá el link de cualquier video público: te decimos por qué funciona o no y qué cambiar.") +
    `<div class="grid">${card({
      span: 12, title: "Analizar un video",
      body: `<form class="inline-form" data-act-submit="${open}"><input class="input" type="url" inputmode="url" placeholder="https://www.youtube.com/watch?v=…" aria-label="Link del video"><button class="btn btn-primary" type="submit">Analizar</button></form>
        <p class="hint">También podés pegar el link en el buscador de arriba. Funciona con videos, Shorts y directos terminados.</p>`
    })}${card({
      span: 12, title: "Videos guardados",
      body: saved.length ? `<div class="list">${saved.map((v) => `<div class="row-item">${thumb(v)}<div class="row-main"><a href="#video/${encodeURIComponent(v.id)}">${esc(v.title)}</a><small>${esc(v.channelTitle || "")}</small></div></div>`).join("")}</div>` : empty("Sin videos guardados", "Tocá la estrella en cualquier video para guardarlo.")
    })}</div>`;
}

// Fila de puntaje 0–100 con marca en 50 (= igual que el canal).
function scoreRow(label, score, hint) {
  const w = isNum(score) ? Math.max(0, Math.min(100, score)) : 0;
  const tone = !isNum(score) ? "" : score >= 70 ? "pos" : score >= 45 ? "mid" : "neg";
  return `<div class="pmeter ${tone ? "tone-" + tone : ""}"><div class="pmeter-top"><span>${esc(label)}</span><b>${isNum(score) ? score + "/100" : "—"}</b></div>
    <div class="pmeter-bar"><i style="width:${w}%"></i><em style="left:50%" title="Igual que el canal"></em></div>${hint ? `<small class="muted">${esc(hint)}</small>` : ""}</div>`;
}

const PRIO = { alta: "Alta", media: "Media", baja: "Baja" };
function causesHTML(list) {
  if (!list.length) return '<p class="muted">No encontramos problemas claros con los datos disponibles.</p>';
  return `<ul class="causes">${list.map((c) => `<li class="prio-${c.prio}"><span class="prio">${PRIO[c.prio]}</span><div><b>${esc(c.title)}</b><small>${esc(c.evidence)}</small></div></li>`).join("")}</ul>`;
}

// Boceto de miniatura: bloques de color + texto, en un canvas de 16:9.
function drawConcept(canvas, con) {
  if (!canvas || !canvas.getContext) return;
  const W = canvas.width, H = canvas.height, g = canvas.getContext("2d");
  const p = con.palette;
  g.fillStyle = p.bg; g.fillRect(0, 0, W, H);
  // Franja de acento detrás del sujeto
  g.fillStyle = p.accent; g.globalAlpha = 0.9;
  const sx = con.layout === "left" ? W * 0.04 : W * 0.3, sw = W * 0.42;
  g.beginPath(); g.moveTo(sx, H); g.lineTo(sx + sw * 0.15, H * 0.12); g.lineTo(sx + sw, H * 0.05); g.lineTo(sx + sw * 0.9, H); g.closePath(); g.fill();
  g.globalAlpha = 1;
  // Sujeto (silueta simple: cabeza + hombros, o una caja para objetos y comparaciones)
  g.fillStyle = p.bg === "#F2F2F2" ? "#2A2A35" : "#E9E9EF";
  const cx = sx + sw * 0.5;
  if (con.type === "comparacion" || con.type === "antes") {
    g.fillRect(W * 0.04, H * 0.22, W * 0.26, H * 0.6);
    g.fillRect(W * 0.34, H * 0.22, W * 0.26, H * 0.6);
    g.fillStyle = p.accent; g.font = `900 ${Math.round(H * 0.14)}px Inter, system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(con.type === "antes" ? "→" : "VS", W * 0.32, H * 0.52);
  } else if (con.type === "objeto" || con.type === "resultado") {
    g.beginPath(); g.roundRect ? g.roundRect(cx - W * 0.15, H * 0.25, W * 0.3, H * 0.55, 14) : g.rect(cx - W * 0.15, H * 0.25, W * 0.3, H * 0.55); g.fill();
  } else {
    g.beginPath(); g.arc(cx, H * 0.42, H * 0.2, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(cx, H * 1.02, W * 0.2, H * 0.36, 0, Math.PI, 0); g.fill();
  }
  // Texto (arriba a la derecha) con borde para que se lea en chico
  if (con.text) {
    const lines = con.text.split(" ").reduce((acc, w) => { const l = acc[acc.length - 1]; if (l && (l + " " + w).length <= 12) acc[acc.length - 1] = l + " " + w; else acc.push(w); return acc; }, []);
    const fs = Math.round(H * (lines.length > 2 ? 0.13 : 0.17));
    g.font = `900 ${fs}px Inter, system-ui, sans-serif`; g.textAlign = "right"; g.textBaseline = "top"; g.lineJoin = "round";
    lines.forEach((l, i) => {
      const x = W * 0.95, y = H * 0.08 + i * fs * 1.08;
      g.lineWidth = fs * 0.18; g.strokeStyle = p.text === "#FFFFFF" ? "#000" : "#FFF"; g.strokeText(l, x, y);
      g.fillStyle = i === 0 ? p.accent : p.text; g.fillText(l, x, y);
    });
  }
  // Esquina inferior derecha: donde YouTube pone la duración
  g.setLineDash([5, 4]); g.strokeStyle = "rgba(128,128,128,.9)"; g.lineWidth = 1.5;
  g.strokeRect(W * 0.8, H * 0.8, W * 0.17, H * 0.14); g.setLineDash([]);
  g.fillStyle = "rgba(128,128,128,.95)"; g.font = `600 ${Math.round(H * 0.06)}px Inter, system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("duración", W * 0.885, H * 0.87);
}

export async function render(root, r, ctx) {
  const id = r.arg;
  if (!id) return intro(root);
  if (!isVideoId(id)) {
    root.innerHTML = sectionHead("Análisis de video", "") + errorBox({ message: "Ese no es un ID de video válido. Pegá el link completo del video en el buscador." });
    return;
  }
  const head0 = sectionHead("Análisis de video", demoBadge());
  root.innerHTML = head0 + skeletonGrid([[12, "card"], [7, "chart"], [5, "kpis"], [6, "card"], [6, "card"]]);
  let d;
  try { d = await videoDetail(id); } catch (e) {
    if (ctx.alive()) root.innerHTML = head0 + errorBox(e, { retry: ctx.rerender });
    return;
  }
  if (!ctx.alive()) return;
  const { video: v, channel: ch, channelVideos } = d;
  const others = channelVideos.filter((x) => x.id !== v.id);
  const med = channelMedian(others.length ? others : channelVideos);
  const vsMed = med > 0 ? v.views / med : null;
  const out = outlierScore(v, ch);
  const likeR = v.likes != null && v.views ? (v.likes / v.views) * 100 : null;
  const comR = v.comments != null && v.views ? (v.comments / v.views) * 100 : null;
  const demoVid = isDemo() || isDemoId(v.id);
  const st = channelStats(ch, channelVideos.some((x) => x.id === v.id) ? channelVideos : channelVideos.concat([v]));
  const type = isShort(v) ? "short" : "long";
  const lang = state.config.lang || "es";
  const region = state.config.region;
  const live = () => ctx.alive();

  // Estado del análisis (vive mientras la pantalla esté abierta).
  const D = {
    kw: dg.bestKeyword(v), kwRes: null, kwRows: [], kwRow: null,
    out: null, outFrom: "", pat: null, curM: undefined,
    titlesVq: null, curScore: null, scores: {}, thumbScore: null, similar: null, wins: null, comments: null
  };

  /* ---------- Cálculos (gratis) ---------- */
  const outTitles = () => (D.out ? D.out.map((x) => x.video.title) : []);
  const outRelated = () => (D.out ? relatedKeywords(D.out.map((x) => x.video), D.kw, 20).map((k) => k.k) : []);
  const chRelated = () => relatedKeywords(st.videos, D.kw, 15).map((k) => k.k);
  const concept = () => dg.thumbConcept(v, D.kw, { pattern: D.pat, outlierTitles: outTitles() });
  function analysis() {
    const b = dg.baseline(v, channelVideos);
    const ver = dg.verdict(v, b);
    const con = concept();
    const titles = dg.titleIdeas(v, D.kw, { outlierTitles: outTitles(), related: outRelated().concat(chRelated()), thumbText: con.text });
    const cs = dg.causes(v, b, ver, { keyword: D.kw, st, kw: D.kwRow, bestTitle: titles[0] && titles[0].title });
    return { b, ver, con, titles, cs };
  }
  function tagPlan() {
    const sources = [{ from: "Outliers del tema", list: outRelated() }, { from: "Tu canal", list: chRelated() }];
    return dg.hashtagPlan(v, D.kw, sources, D.kwRows.length ? D.kwRows : null);
  }

  /* ---------- Cargas de vidIQ (o.cacheOnly = solo si ya está en caché, gratis) ---------- */
  function setKw(res) {
    D.kwRes = res;
    D.kwRows = vq.keywordRows(res);
    const nk = normalize(D.kw);
    D.kwRow = D.kwRows.find((x) => x.seed) || D.kwRows.find((x) => normalize(x.keyword) === nk) || null;
  }
  async function loadKw(o = {}) {
    const res = await keywordData(D.kw, region, o);
    if (res) { setKw(res); paintDiag(); paintTags(); }
    return res;
  }
  async function loadOut(o = {}) {
    let rows = null;
    if (o.cacheOnly) {
      // Primero la palabra clave; si no, alguna búsqueda reciente que comparta palabras con el título.
      const tries = [D.kw].concat(state.recent.map((x) => x.q).filter((q) => { const w = normalize(q).split(/\s+/).filter((x) => x.length > 3); return w.some((x) => normalize(v.title).includes(x)); })).slice(0, 4);
      for (const q of tries) {
        const hit = await vq.peek("vidiq_outliers", { keyword: q });
        if (hit) { rows = vq.outlierRows(hit); D.outFrom = q; break; }
      }
    } else {
      rows = await vq.outliers({ q: D.kw, days: 90, lang, limit: 50 });
      D.outFrom = D.kw;
    }
    if (!rows) return null;
    D.out = rows.filter((x) => !isShort(x.video));
    paintTitles(); paintTags(); paintThumb();
    // Colores de las miniaturas outlier (en el navegador, gratis).
    const items = await Promise.all(D.out.slice(0, 24).map(async (x) => ({ m: await analyze(hiThumb(x.video)) })));
    if (!live()) return rows;
    D.pat = colorPattern(items);
    paintThumb(); paintTitles();
    return rows;
  }
  async function loadVqTitles(o = {}) {
    const t = await vq.generateTitles({ videoId: v.id, type, lang, region }, o);
    if (t) D.titlesVq = t;
    const s = await vq.scoreTitle({ title: v.title, type, videoId: v.id }, o);
    if (s) D.curScore = s;
    paintTitles();
    return t || s;
  }
  async function scoreOne(title) {
    const s = await vq.scoreTitle({ title, type, videoId: v.id });
    if (s) D.scores[title] = s;
    paintTitles();
  }
  async function loadThumbScore(o = {}) { const x = await vq.scoreThumbnail({ videoId: v.id }, o); if (x) { D.thumbScore = x; paintThumb(); } return x; }
  async function loadSimilar(o = {}) { const x = await vq.similarThumbnails({ videoId: v.id }, o); if (x) { D.similar = x; paintThumb(); } return x; }
  async function loadWins(o = {}) { const x = await vq.titleThumbWins({ topic: D.kw, changeType: "thumbnail", lang }, o); if (x) { D.wins = x; paintThumb(); } return x; }
  // Comentarios: con YouTube salen gratis (1 unidad); si no, vidIQ (5 créditos).
  async function loadComments(o = {}) {
    const x = hasYouTube() ? await commentsOf(v.id) : await commentsOf(v.id, { ...o, vidiq: true });
    if (x) { D.comments = x; paintComments(); }
    return x;
  }

  const guard = (fn, boxId) => async () => {
    try { await fn(); } catch (e) {
      const box = document.getElementById(boxId);
      if (box) box.insertAdjacentHTML("afterbegin", errorBox(e)); else toast(e.message);
    }
  };

  /* ---------- Tarjetas ---------- */
  const ids = { diag: "dg-" + Date.now(), titles: "tt-" + Date.now(), tags: "hs-" + Date.now(), thumb: "th-" + Date.now(), com: "cm-" + Date.now(), seo: "seo-" + Date.now(), full: "fa-" + Date.now() };
  const kwForm = act((f, ev) => { ev.preventDefault(); const val = f.querySelector("input").value.trim(); if (!val) return; setKeyword(val); });
  const diagCard = card({
    span: 12, id: "diagCard", title: "Diagnóstico",
    sub: "Gratis: compara este video con los otros de su canal y revisa título, descripción, tags y momento de publicación.",
    head: `<form class="inline-form kw-form" data-act-submit="${kwForm}"><label class="sr-only" for="kwIn">Palabra clave principal</label><input id="kwIn" class="input" type="text" value="${esc(D.kw)}" maxlength="80" placeholder="Palabra clave principal"><button class="btn btn-ghost btn-sm" type="submit">Recalcular</button></form>`,
    body: `<div id="${ids.full}"></div><div id="${ids.diag}"></div>`
  });

  const player = demoVid
    ? `<div class="player"><div class="player-ph"><div><p class="empty-title">Video de ejemplo</p><p>Con el panel conectado a vidIQ vas a ver acá el reproductor del video real.</p></div></div></div>`
    : `<div class="player"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.id)}?rel=0" title="Reproductor: ${esc(v.title)}" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;

  const ytUrl = "https://www.youtube.com/watch?v=" + v.id;
  const left = card({
    span: 7,
    menu: [
      { label: "Copiar link", fn: () => copyText(ytUrl) },
      { label: "Copiar título", fn: () => copyText(v.title) },
      { label: "Copiar descripción", fn: () => copyText(v.desc) },
      { label: "Actualizar datos (5–10 créditos de vidIQ)", fn: async () => { try { await videoDetail(id, { fresh: true }); ctx.rerender(); } catch (e) { toast(e.message); } } }
    ],
    head: `<div class="v-meta">${avatar(ch, 36)}<div>${chLink(v.channelId, v.channelTitle)}<br><small class="muted">${ch && isNum(ch.subs) ? esc(fmtCompact(ch.subs)) + " suscriptores" : (isDemo() ? "Suscriptores ocultos" : "Tocá el canal para ver sus suscriptores")}</small></div></div>`,
    body: `${player}<h2 class="v-title">${esc(v.title)}</h2>
      <div class="v-meta"><span>Publicado el ${esc(fmtDate(v.published))} (${esc(ago(v.published))})</span>${isShort(v) ? '<span class="badge badge-low">Short</span>' : ""}</div>
      <div class="btn-row">${saveVideoButton(v)}<a class="btn btn-ghost" href="#canal/${encodeURIComponent(v.channelId)}">Ver canal</a>${demoVid ? "" : `<a class="btn btn-ghost" href="${esc(ytUrl)}" target="_blank" rel="noopener">Abrir en YouTube ${ICON.ext}</a>`}</div>
      <details class="desc"><summary>Descripción (${fmtInt(v.desc.length)} caracteres)</summary><pre>${esc(v.desc || "Sin descripción.")}</pre></details>`
  });

  const right = card({
    span: 5, title: "Estadísticas", sub: sourceTag(d),
    menu: [{ label: "Copiar estadísticas", fn: () => copyText(`${v.title}\nVistas: ${fmtInt(v.views)}\nVistas/día: ${fmtInt(Math.round(vpd(v)))}\nLikes: ${fmtInt(v.likes)}\nComentarios: ${fmtInt(v.comments)}\nDuración: ${fmtDur(v.duration)}\nPublicado: ${fmtDate(v.published)}\n${ytUrl}`) }],
    body: `<div class="compare">
        <span class="compare-num ${vsMed >= 1 ? "pos" : "neg"}">${esc(fmtRatio(vsMed))}</span>
        <div><b>${vsMed >= 2 ? "Outlier del canal" : vsMed >= 1 ? "Arriba de lo normal del canal" : "Abajo de lo normal del canal"}</b><br><small class="muted">contra la mediana de ${esc(fmtCompact(med))} vistas de sus últimos ${others.length || channelVideos.length} videos</small></div>
      </div>
      <div class="kpi-row">
        ${kpi("Vistas", fmtCompact(v.views), { sub: fmtInt(v.views) })}
        ${kpi("Vistas por día", fmtCompact(Math.round(vpd(v))))}
        ${kpi("Likes", fmtCompact(v.likes), { sub: v.likes == null ? "ocultos" : "" })}
        ${kpi("Comentarios", fmtCompact(v.comments), { sub: v.comments == null ? "desactivados" : "" })}
        ${kpi("Like / vista", fmtPct(likeR, 2))}
        ${kpi("Comentario / vista", fmtPct(comR, 2))}
        ${kpi("Duración", fmtDur(v.duration))}
        ${kpi(isNum(v.breakout) ? "Outlier vidIQ" : "Outlier vs subs", isNum(out) ? fmtRatio(out) : "—", { sub: isNum(v.breakout) ? "vistas contra el promedio del canal" : "vistas ÷ suscriptores" })}
      </div>`
  });

  const titlesCard = card({ span: 6, id: "titlesCard", title: "Títulos mejores", sub: "Gratis: 10 títulos armados con plantillas y tu palabra clave, con puntaje local.", body: `<div id="${ids.titles}"></div>` });
  const tagsCard2 = card({ span: 6, id: "tagsCard", title: "Hashtags y tags", sub: "3 hashtags para la descripción (aparecen arriba del título) y de 10 a 15 tags.", body: `<div id="${ids.tags}"></div>` });
  const thumbCard = card({ span: 12, id: "thumbCard", title: "Miniatura recomendada", sub: "Gratis: concepto, texto, paleta y composición. Los colores de tu miniatura se miden en tu navegador.", body: `<div id="${ids.thumb}"></div>` });
  const comCard = card({ span: 12, id: "comCard", title: "Qué dicen los comentarios", sub: "Preguntas del público (ideas para videos nuevos), quejas, elogios y temas que se repiten.", body: `<div id="${ids.com}"></div>` });

  const tags = v.tags || [];
  const tagsCard = card({
    span: 6, title: `Tags actuales <span class="muted" style="font-weight:400">(${tags.length})</span>`, sub: "Tocá uno para copiarlo.",
    menu: tags.length ? [{ label: "Copiar todos separados por coma", fn: () => copyText(tags.join(", ")) }] : null,
    body: tags.length
      ? `<div class="chips">${tags.map((t) => `<button type="button" class="chip" data-act="${act(() => copyText(t))}" title="Copiar">${esc(t)}</button>`).join("")}</div>
         <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="${act(() => copyText(tags.join(", ")))}">${ICON.copy} Copiar todos</button><span class="hint">${fmtInt(tags.join(",").length)} de 500 caracteres</span></div>`
      : '<p class="muted">Este video no tiene tags públicos.</p>'
  });
  const seoCard = card({ span: 6, title: "Puntaje SEO", sub: "Qué tan bien está armado para que YouTube lo entienda (usa la palabra clave del diagnóstico).", body: `<div id="${ids.seo}"></div>` });

  const aiCtx = () => ({
    video: { titulo: v.title, descripcion: v.desc.slice(0, 1500), tags, vistas: v.views, vistas_por_dia: Math.round(vpd(v)), likes: v.likes, comentarios: v.comments, duracion_seg: v.duration, publicado: v.published.slice(0, 10), es_short: isShort(v) },
    canal: ch ? { nombre: ch.title, subs: ch.subs, mediana_vistas_ultimos_videos: Math.round(med) } : null,
    rendimiento_vs_mediana: vsMed ? +vsMed.toFixed(2) : null
  });
  const ai = aiCard({
    key: "video:" + v.id, title: "Por qué funcionó y cómo mejorarlo",
    main: { label: "Analizar el video", prompt: () => buildPrompt(aiCtx(), "Analizá este video.", '{"por_que":"3 a 5 oraciones"}') },
    context: aiCtx, suggestions: []
  });

  const fullBtn = act(() => showFull());
  const reportBtn = act(() => copyText(report()));
  const tools = `<button type="button" class="btn btn-primary btn-sm" data-act="${fullBtn}">Análisis completo <span class="cost">(≈15–25 créditos)</span></button>
    <button type="button" class="btn btn-ghost btn-sm" data-act="${reportBtn}">${ICON.copy} Copiar informe</button>`;
  root.innerHTML = sectionHead("Análisis de video", demoBadge() + (vsMed != null ? ` ${medBadge(vsMed)} contra su canal · ${outlierBadge(out)} ${isNum(v.breakout) ? "outlier vidIQ" : "contra sus subs"}` : ""), tools) +
    `<div class="grid">${diagCard}${left}${right}${titlesCard}${tagsCard2}${thumbCard}${comCard}${tagsCard}${seoCard}${ai}</div>`;

  /* ---------- Pintado de cada tarjeta ---------- */
  function paintDiag() {
    const el = document.getElementById(ids.diag);
    if (!el) return;
    const A = analysis();
    const ver = A.ver;
    const kwInfo = D.kwRow
      ? `<p class="kw-info">vidIQ para «${esc(D.kwRow.keyword)}»: volumen <b>${isNum(D.kwRow.volume) ? D.kwRow.volume : "—"}</b>/100 · competencia <b>${isNum(D.kwRow.competition) ? D.kwRow.competition : "—"}</b>/100 · puntaje general <b>${isNum(D.kwRow.overall) ? D.kwRow.overall : "—"}</b>/100</p>${costNote(D.kwRes)}`
      : D.kwRes ? `<p class="muted">vidIQ no devolvió datos para «${esc(D.kw)}».</p>${costNote(D.kwRes)}`
        : `<div class="btn-row">${paidBtn(`Ver competencia de «${D.kw}» en vidIQ`, 5, guard(() => loadKw(), ids.diag), { cls: "btn-ghost btn-sm" })}</div><p class="hint">Suma la regla «mucha competencia y poca búsqueda».</p>`;
    el.innerHTML = `<div class="diag">
      <div class="diag-score">
        ${gauge(ver.score == null ? 0 : ver.score, ver.label, ver.tone, { size: 160, caption: ver.early ? "Tiene menos de 72 h: todavía es temprano, no se penaliza el rendimiento." : ver.score == null ? "Faltan datos del canal para comparar." : "" })}
        ${ver.parts.map((p) => scoreRow(p.label, p.score, p.detail + (p.sub ? " · " + p.sub : ""))).join("")}
        <p class="hint">50 = igual que el resto del canal (${A.b.n} videos). La marca blanca muestra ese punto.</p>
      </div>
      <div class="diag-why">
        <h3 class="sub-h">${ver.early ? "Qué revisar mientras tanto" : ver.score != null && ver.score >= 70 ? "Qué se puede mejorar igual" : "Por qué no está funcionando"}</h3>
        ${causesHTML(A.cs)}
        <h3 class="sub-h">Qué mejorar primero</h3>
        ${A.cs.length ? `<ol class="actions">${dg.topActions(A.cs).map((a) => `<li>${esc(a)}</li>`).join("")}</ol>` : '<p class="muted">Nada urgente. Seguí con lo que estás haciendo.</p>'}
        ${kwInfo}
      </div></div>`;
  }

  function paintTitles() {
    const el = document.getElementById(ids.titles);
    if (!el) return;
    const A = analysis();
    const cur = dg.scoreTitleLocal(v.title, D.kw, A.con.text);
    const vqScore = (s) => (s && isNum(s.score) ? ` · <span class="badge badge-good" title="Puntaje de vidIQ">vidIQ ${Math.round(s.score)}</span>` : "");
    const row = (t, s, extra = "") => `<li><div class="t-line"><span>${esc(t)}</span><small class="muted">${t.length} caracteres · <b>${s}/100</b>${extra}</small></div>
      <div class="t-acts"><button type="button" class="icon-btn icon-sm" data-act="${act(() => copyText(t))}" aria-label="Copiar título">${ICON.copy}</button>${D.scores[t] ? "" : paidBtn("vidIQ", 5, guard(() => scoreOne(t), ids.titles), { cls: "btn-ghost btn-xs" })}</div></li>`;
    const vqList = D.titlesVq
      ? (D.titlesVq.titles.length
        ? `<ol class="title-list">${D.titlesVq.titles.map((x) => `<li><div class="t-line"><span>${esc(x.title)}</span><small class="muted">${x.title.length} caracteres${isNum(x.score) ? ` · <b>vidIQ ${Math.round(x.score)}</b>` : ""}${x.why ? ` · ${esc(String(x.why).slice(0, 140))}` : ""}</small></div><div class="t-acts"><button type="button" class="icon-btn icon-sm" data-act="${act(() => copyText(x.title))}" aria-label="Copiar título">${ICON.copy}</button></div></li>`).join("")}</ol>`
        : `<pre class="raw">${esc(String(D.titlesVq.text || "").slice(0, 3000))}</pre>`) + costNote(D.titlesVq)
      : `<div class="btn-row">${paidBtn("Títulos de vidIQ", 10, guard(() => loadVqTitles(), ids.titles))}</div><p class="hint">Genera 10 títulos con puntaje de vidIQ y puntúa el título actual.</p>`;
    el.innerHTML = `<div class="cur-title"><small class="muted">Título actual</small><p>${esc(v.title)}</p><small class="muted">${v.title.length} caracteres · puntaje local <b>${cur.score}/100</b>${vqScore(D.curScore)}</small></div>
      <ol class="title-list">${A.titles.map((t) => row(t.title, t.score, vqScore(D.scores[t.title]))).join("")}</ol>
      <p class="hint">Puntaje local: largo de 40 a 65 caracteres, palabra clave en las primeras 4 palabras, número, palabra de poder, sin todo en mayúsculas y sin repetir el texto de la miniatura.${D.out ? ` Usa los patrones de ${D.out.length} outliers de «${esc(D.outFrom)}».` : ""}</p>
      <h3 class="sub-h">vidIQ</h3>${vqList}`;
  }

  function paintTags() {
    const el = document.getElementById(ids.tags);
    if (!el) return;
    const plan = tagPlan();
    const desc = dg.suggestedDescription(v, D.kw, plan.hashtags);
    const byKw = new Map(D.kwRows.map((x) => [normalize(x.keyword), x]));
    // Color con datos de vidIQ: verde = volumen 40+ y competencia menor a 40; rojo = competencia 60+.
    const tone = (t) => { const x = byKw.get(normalize(t)); if (!x) return ""; return isNum(x.competition) && x.competition >= 60 ? "kw-bad" : isNum(x.volume) && x.volume >= 40 && isNum(x.competition) && x.competition < 40 ? "kw-good" : "kw-mid"; };
    const tip = (t) => { const x = byKw.get(normalize(t)); return x ? ` title="Volumen ${x.volume ?? "—"}/100 · competencia ${x.competition ?? "—"}/100"` : ""; };
    el.innerHTML = `<p class="card-sub">Hashtags (máximo 3)</p>
      <div class="chips">${plan.hashtags.map((h) => `<button type="button" class="chip chip-hash" data-act="${act(() => copyText(h))}">${esc(h)}</button>`).join("") || '<span class="muted">—</span>'}</div>
      <p class="card-sub">Tags (${plan.tags.length}, ${plan.chars} de 500 caracteres)</p>
      <div class="chips">${plan.tags.map((t) => `<button type="button" class="chip ${tone(t.t)}"${tip(t.t)} data-act="${act(() => copyText(t.t))}">${esc(t.t)}<small>${esc(t.from)}</small></button>`).join("")}</div>
      ${D.kwRows.length ? '<div class="legend"><span><i class="dot kw-good"></i>Mucho volumen, poca competencia</span><span><i class="dot kw-mid"></i>Intermedio</span><span><i class="dot kw-bad"></i>Mucha competencia</span></div>' + costNote(D.kwRes) : `<div class="btn-row">${paidBtn("Mejorar con vidIQ", 5, guard(() => loadKw(), ids.tags), { cls: "btn-ghost btn-sm" })}</div>`}
      <div class="btn-row">
        <button type="button" class="btn btn-ghost btn-sm" data-act="${act(() => copyText(plan.hashtags.join(" ")))}">${ICON.copy} Copiar hashtags</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="${act(() => copyText(plan.tags.map((t) => t.t).join(", ")))}">${ICON.copy} Copiar tags</button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="${act(() => copyText(desc))}">${ICON.copy} Copiar descripción sugerida</button>
      </div>
      <details class="desc"><summary>Ver descripción sugerida</summary><pre>${esc(desc)}</pre></details>`;
  }

  function paintThumb() {
    const el = document.getElementById(ids.thumb);
    if (!el) return;
    const con = concept();
    const p = con.palette;
    const m = D.curM, pat = D.pat;
    const metric = (label, k) => {
      const a = m && isNum(m[k]) ? Math.round(m[k] * 100) : null, b = pat && isNum(pat[k]) ? Math.round(pat[k] * 100) : null;
      return `<tr><th scope="row">${esc(label)}</th><td class="n">${a == null ? "—" : a + "%"}</td><td class="n">${b == null ? "—" : b + "%"}</td><td class="n">${a != null && b != null ? `<span class="delta ${a >= b ? "pos" : "neg"}">${a >= b ? "▲" : "▼"} ${Math.abs(a - b)}</span>` : "—"}</td></tr>`;
    };
    const simUrl = `#miniaturas?${new URLSearchParams({ title: v.title, q: D.kw }).toString()}`;
    el.innerHTML = `<div class="thumb-plan">
      <div>
        <canvas class="concept" width="640" height="360" aria-label="Boceto de la miniatura recomendada"></canvas>
        <ul class="concept-list">
          <li><b>Tipo:</b> ${esc(con.label)}. <span class="muted">${esc(con.why)}</span></li>
          <li><b>Texto (${con.words} palabra${con.words === 1 ? "" : "s"}):</b> «${esc(con.text)}» <span class="muted">completa al título, no lo repite.</span></li>
          <li><b>Paleta:</b> <span class="swatch-inline" style="background:${esc(p.bg)}"></span>${esc(p.bg)} fondo · <span class="swatch-inline" style="background:${esc(p.accent)}"></span>${esc(p.accent)} acento (${esc(p.accentName)}) · <span class="swatch-inline" style="background:${esc(p.text)}"></span>${esc(p.text)} texto.
            <span class="muted">${p.fromData ? "El acento es el color que menos usan las miniaturas que mejor rinden en el tema." : "Sin colores de la competencia todavía: es un acento de alto contraste por defecto."}</span></li>
          <li><b>Composición:</b> ${esc(con.composition)}</li>
          ${con.note ? `<li class="muted">${esc(con.note)}</li>` : ""}
        </ul>
        <div class="btn-row"><a class="btn btn-ghost btn-sm" href="${esc(simUrl)}">Probar en el simulador</a></div>
      </div>
      <div>
        <p class="card-sub">Tu miniatura actual</p>
        <img class="cur-thumb" src="${esc(hiThumb(v) || v.thumb)}" alt="Miniatura actual de ${esc(v.title)}" loading="lazy">
        <table class="t t-mini"><thead><tr><th scope="col">Color</th><th scope="col" class="n">Tuya</th><th scope="col" class="n">Outliers</th><th scope="col" class="n">Dif.</th></tr></thead><tbody>
          ${metric("Contraste", "contrast")}${metric("Saturación", "saturation")}${metric("Brillo", "brightness")}
        </tbody></table>
        ${m === null ? '<p class="hint">No se pudieron leer los colores de tu miniatura en el navegador.</p>' : ""}
        ${pat ? `<p class="hint">Promedio de ${pat.n} miniaturas outlier de «${esc(D.outFrom)}».</p>` : `<p class="hint">Para comparar con la competencia hacen falta los outliers del tema.</p><div class="btn-row">${paidBtn(`Cargar outliers de «${D.kw}»`, 5, guard(() => loadOut(), ids.thumb), { cls: "btn-ghost btn-sm" })}</div>`}
      </div></div>
      <h3 class="sub-h">vidIQ</h3>
      <div class="btn-row">
        ${D.thumbScore ? "" : paidBtn("Puntuar la actual con vidIQ", 5, guard(() => loadThumbScore(), ids.thumb), { cls: "btn-ghost btn-sm" })}
        ${D.similar ? "" : paidBtn("Ver miniaturas parecidas que funcionan", 5, guard(() => loadSimilar(), ids.thumb), { cls: "btn-ghost btn-sm" })}
        ${D.wins ? "" : paidBtn("Cambios de miniatura que funcionaron en este tema", 5, guard(() => loadWins(), ids.thumb), { cls: "btn-ghost btn-sm" })}
      </div>
      ${D.thumbScore ? `<div class="vq-block"><p class="card-sub">Puntaje de tu miniatura</p>${scoreHTML(D.thumbScore)}${costNote(D.thumbScore)}</div>` : ""}
      ${D.similar ? `<div class="vq-block"><p class="card-sub">Miniaturas parecidas que funcionan</p>${galleryHTML(D.similar.slice(0, 8).map((x) => ({ v: x.video, score: isNum(x.video.breakout) ? x.video.breakout : x.subs ? x.video.views / x.subs : null })))}${costNote({ cached: D.similar.cached })}</div>` : ""}
      ${D.wins ? `<div class="vq-block"><p class="card-sub">Cambios de miniatura que funcionaron («${esc(D.kw)}»)</p>${winsHTML(D.wins)}${costNote(D.wins)}</div>` : ""}`;
    drawConcept(el.querySelector("canvas.concept"), con);
  }

  function paintComments() {
    const el = document.getElementById(ids.com);
    if (!el) return;
    if (!D.comments) {
      el.innerHTML = `<p class="muted">Lee hasta 100 comentarios del video y los ordena en preguntas, quejas y elogios (el análisis se hace en tu navegador).</p>
        <div class="btn-row">${hasYouTube()
          ? `<button type="button" class="btn btn-primary btn-sm" data-act="${act(guard(() => loadComments(), ids.com))}">Leer comentarios <span class="cost">(YouTube · gratis)</span></button>`
          : paidBtn("Leer comentarios", 5, guard(() => loadComments(), ids.com))}</div>`;
      return;
    }
    const a = dg.analyzeComments(D.comments.comments);
    if (!a.total) {
      el.innerHTML = `<p class="muted">No se pudieron separar los comentarios. Esto es lo que devolvió vidIQ:</p><pre class="raw">${esc(String(D.comments.text || "Sin comentarios.").slice(0, 4000))}</pre>${costNote(D.comments)}`;
      return;
    }
    const line = (c) => `<li><span>${esc(c.text.slice(0, 280))}</span>${c.likes ? `<small class="muted"> · ${esc(fmtCompact(c.likes))} likes</small>` : ""}</li>`;
    el.innerHTML = `<div class="kpi-row">
        ${kpi("Comentarios leídos", fmtInt(a.total))}
        ${kpi("Preguntas", fmtInt(a.questions.length))}
        ${kpi("Elogios", fmtPct(a.praiseShare != null ? a.praiseShare * 100 : null, 0))}
        ${kpi("Quejas", fmtPct(a.complaintShare != null ? a.complaintShare * 100 : null, 0))}
      </div>
      ${a.topics.length ? `<p class="card-sub">Temas que se repiten</p><div class="chips">${a.topics.map((t) => `<span class="chip">${esc(t.k)}<small>${t.c}</small></span>`).join("")}</div>` : ""}
      <div class="com-grid">
        <div><h3 class="sub-h">Preguntas del público</h3>${a.questions.length ? `<ul class="com-list">${a.questions.map((q) => `<li><span>${esc(q.text.slice(0, 280))}</span><button type="button" class="btn btn-ghost btn-xs" data-act="${act((b) => { addIdea(q.text.slice(0, 200), `Pregunta en los comentarios de «${v.title}» (${ytUrl})`); b.textContent = "✓ Guardada"; b.disabled = true; toast("Idea guardada en Guardados."); })}">Guardar como idea</button></li>`).join("")}</ul>` : '<p class="muted">Sin preguntas.</p>'}</div>
        <div><h3 class="sub-h">Quejas</h3>${a.complaints.length ? `<ul class="com-list">${a.complaints.map(line).join("")}</ul>` : '<p class="muted">Sin quejas claras.</p>'}
          <h3 class="sub-h">Elogios</h3>${a.praise.length ? `<ul class="com-list">${a.praise.map(line).join("")}</ul>` : '<p class="muted">Sin elogios claros.</p>'}</div>
      </div>${costNote(D.comments)}`;
  }

  function paintSeo() {
    const el = document.getElementById(ids.seo);
    if (!el) return;
    const s = seoScore(v, D.kw);
    const icon = { ok: "✓", half: "!", no: "✕" };
    el.innerHTML = `<p class="hint">Palabra clave: «${esc(D.kw)}» (cambiala en el Diagnóstico).</p>` + gauge(s.score, s.label, s.tone, { size: 150 }) +
      `<ul class="checks">${s.checks.map((c) => `<li class="${c.state}"><span class="ic" aria-hidden="true">${icon[c.state]}</span><div><b>${esc(c.label)}</b>${c.detail ? `<small>${esc(c.detail)}</small>` : ""}</div><span class="pts">${c.got}/${c.pts}<span class="sr-only"> puntos, ${c.state === "ok" ? "cumple" : c.state === "half" ? "cumple a medias" : "no cumple"}</span></span></li>`).join("")}</ul>`;
  }

  function paintAll() { paintDiag(); paintTitles(); paintTags(); paintThumb(); paintComments(); paintSeo(); }

  function setKeyword(val) {
    D.kw = val; D.kwRes = null; D.kwRows = []; D.kwRow = null; D.wins = null;
    const inp = document.getElementById("kwIn"); if (inp && inp.value !== val) inp.value = val;
    paintAll();
    if (!isDemo()) { loadKw({ cacheOnly: true }).catch(() => {}); loadWins({ cacheOnly: true }).catch(() => {}); if (!D.out) loadOut({ cacheOnly: true }).catch(() => {}); }
  }

  /* ---------- Análisis completo ---------- */
  function steps() {
    return [
      { label: "Palabra clave (volumen y competencia)", cost: D.kwRes ? 0 : 5, run: () => (D.kwRes ? null : loadKw()) },
      { label: "Títulos de vidIQ y puntaje del título actual", cost: (D.titlesVq ? 0 : 5) + (D.curScore ? 0 : 5), run: () => (D.titlesVq && D.curScore ? null : loadVqTitles()) },
      { label: "Puntaje de la miniatura", cost: D.thumbScore ? 0 : 5, run: () => (D.thumbScore ? null : loadThumbScore()) },
      { label: "Comentarios", cost: D.comments || hasYouTube() ? 0 : 5, run: () => (D.comments ? null : loadComments()) }
    ];
  }
  function showFull() {
    const box = document.getElementById(ids.full);
    if (!box) return;
    if (isDemo()) { toast("El análisis completo usa vidIQ: abrí el panel con iniciar.bat."); return; }
    const S = steps();
    const total = S.reduce((s, x) => s + x.cost, 0);
    const cl = creditsLeft();
    {
      const enough = cl == null || cl >= total;
      const go2 = act(async (btn) => {
        btn.disabled = true; btn.classList.add("is-loading");
        const list = box.querySelector(".full-steps");
        for (let i = 0; i < S.length; i++) {
          const li = list.children[i];
          if (!S[i].cost) { li.classList.add("done"); continue; }
          li.classList.add("running");
          try { await S[i].run(); li.classList.remove("running"); li.classList.add("done"); } catch (e) {
            li.classList.remove("running"); li.classList.add("fail"); li.insertAdjacentHTML("beforeend", ` <small>${esc(e.message)}</small>`);
            if (e.kind === "credits") break;
          }
        }
        btn.classList.remove("is-loading"); btn.textContent = "Listo";
        toast("Análisis completo terminado.");
      });
      const cancel = act(() => { box.innerHTML = ""; });
      box.innerHTML = `<div class="full-box" role="region" aria-label="Análisis completo">
        <p><b>Análisis completo:</b> ${total ? `va a usar <b>${total} créditos</b> de vidIQ` : "todo ya está en caché, no gasta créditos"}${cl != null ? ` · te quedan <b>${fmtInt(cl)}</b>` : ""}.</p>
        <ol class="full-steps">${S.map((x) => `<li>${esc(x.label)} <small class="muted">${x.cost ? x.cost + " créditos" : "en caché (0 créditos)"}</small></li>`).join("")}</ol>
        ${enough ? "" : `<p class="neg-text">No te alcanzan los créditos: necesitás ${total} y te quedan ${cl}. Podés usar los botones de a uno.</p>`}
        <div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-act="${go2}"${enough ? "" : " disabled"}><span class="spinner" aria-hidden="true"></span>Confirmar</button><button type="button" class="btn btn-ghost btn-sm" data-act="${cancel}">Cancelar</button></div>
      </div>`;
      box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  /* ---------- Informe en texto ---------- */
  function report() {
    const A = analysis();
    const plan = tagPlan();
    const L = [];
    L.push(`INFORME DE VIDEO — ${v.title}`, ytUrl, `Canal: ${v.channelTitle || "—"} · ${fmtInt(v.views)} vistas · publicado ${fmtDate(v.published)}`, "");
    L.push(`VEREDICTO: ${A.ver.score == null ? "—" : A.ver.score + "/100"} (${A.ver.label})`);
    A.ver.parts.forEach((p) => L.push(`- ${p.label}: ${p.score == null ? "—" : p.score + "/100"} · ${p.detail}`));
    L.push("", "POR QUÉ:");
    if (A.cs.length) A.cs.forEach((c) => L.push(`- [${PRIO[c.prio]}] ${c.title}: ${c.evidence}`)); else L.push("- Sin problemas claros.");
    L.push("", "QUÉ MEJORAR PRIMERO:");
    dg.topActions(A.cs).forEach((a, i) => L.push(`${i + 1}. ${a}`));
    L.push("", `PALABRA CLAVE: ${D.kw}${D.kwRow ? ` (vidIQ: volumen ${D.kwRow.volume ?? "—"}/100, competencia ${D.kwRow.competition ?? "—"}/100)` : ""}`);
    L.push("", "TÍTULOS SUGERIDOS:");
    A.titles.slice(0, 5).forEach((t) => L.push(`- ${t.title} (${t.score}/100)`));
    if (D.titlesVq && D.titlesVq.titles.length) { L.push("", "TÍTULOS DE vidIQ:"); D.titlesVq.titles.slice(0, 5).forEach((t) => L.push(`- ${t.title}${isNum(t.score) ? ` (vidIQ ${Math.round(t.score)})` : ""}`)); }
    L.push("", `HASHTAGS: ${plan.hashtags.join(" ") || "—"}`, `TAGS: ${plan.tags.map((t) => t.t).join(", ") || "—"}`);
    L.push("", "MINIATURA:", `- Tipo: ${A.con.label}`, `- Texto: «${A.con.text}»`, `- Paleta: fondo ${A.con.palette.bg}, acento ${A.con.palette.accent}, texto ${A.con.palette.text}`, `- ${A.con.composition}`);
    if (D.thumbScore) { const sc = vq.findNum(D.thumbScore.data, ["score", "overallScore"]); if (isNum(sc)) L.push(`- Puntaje vidIQ de la actual: ${Math.round(sc)}/100`); }
    if (D.comments) {
      const a = dg.analyzeComments(D.comments.comments);
      if (a.questions.length) { L.push("", "PREGUNTAS DEL PÚBLICO:"); a.questions.slice(0, 5).forEach((q) => L.push(`- ${q.text.slice(0, 200)}`)); }
    }
    L.push("", `Generado con el Panel de Cansi el ${new Date().toLocaleString("es-AR")}.`);
    return L.join("\n");
  }

  paintAll();
  // Métricas de color de la miniatura actual (gratis, en el navegador).
  analyze(hiThumb(v) || v.thumb).then((m) => { if (!live()) return; D.curM = m; paintThumb(); });
  // Lo que ya esté en la caché de vidIQ aparece solo, sin gastar créditos.
  // Con YouTube, los comentarios se cargan solos (1 unidad, gratis).
  if (!demoVid && hasYouTube()) loadComments().catch(() => null);
  if (!demoVid && hasVidiq()) {
    const pre = [loadKw, loadOut, loadVqTitles, loadThumbScore, loadSimilar, loadWins].concat(hasYouTube() ? [] : [loadComments]);
    for (const fn of pre) { if (!live()) break; await fn({ cacheOnly: true }).catch(() => null); }
  }
}
