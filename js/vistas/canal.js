// Canal: ficha, últimos 50 videos con outliers, patrones e IA.
import { esc, fmtCompact, fmtInt, fmtDur, fmtDate, fmtPct, fmtRatio, fmtDec, ago, isNum, copyText, toast, parseInput } from "../util.js";
import { state, isDemo, isCompetitor, addCompetitor, removeCompetitor, snapshot, isSaved, toggleSaved, MAX_COMPETITORS, addIdea, addMeasure, getMeasure, removeMeasure, hasYouTube } from "../store.js";
import { channelDetail, channelCached } from "../data.js";
import { channelStats, freqLabel, DAYS, DAYS_LONG, BANDS, engagement, isShort, vph } from "../analisis.js";
import * as dg from "../diagnostico.js";
import * as vq from "../vidiq.js";
import { sectionHead, card, act, skeletonGrid, errorBox, barChart, hBars, dotMatrix, medBadge, outlierBadge, kpi, aiCard, demoBadge, go, avatar, thumb, ICON, empty, fchip, paidBtn, costNote, sourceTag } from "../ui.js";
import { buildPrompt } from "../gemini.js";

function intro(root) {
  const open = act((form, ev) => {
    ev.preventDefault();
    const raw = form.querySelector("input").value.trim();
    const p = parseInput(raw.startsWith("@") || /youtube|youtu\.be|^UC/.test(raw) ? raw : "@" + raw);
    if (p && p.type === "channel") go("#canal/" + encodeURIComponent(p.ref));
    else toast("Pegá un @usuario o el link de un canal.");
  });
  const mine = state.config.myChannel ? parseInput(state.config.myChannel.startsWith("@") || /youtu/.test(state.config.myChannel) ? state.config.myChannel : "@" + state.config.myChannel) : null;
  const chRow = (c) => `<div class="row-item">${avatar(c, 40)}<div class="row-main"><a href="#canal/${encodeURIComponent(c.id)}">${esc(c.title)}</a><small>${esc(c.handle || "")}</small></div></div>`;
  root.innerHTML = sectionHead("Canal", "Analizá cualquier canal público: ritmo de subida, outliers y qué le funciona.") +
    `<div class="grid">${card({
      span: 12, title: "Abrir un canal",
      body: `<form class="inline-form" data-act-submit="${open}"><input class="input" type="text" placeholder="@canal o link del canal" aria-label="Canal"><button class="btn btn-primary" type="submit">Ver canal</button></form>
        <div class="btn-row">${mine && mine.type === "channel" ? `<a class="btn btn-ghost" href="#canal/${encodeURIComponent(mine.ref)}">Ver mi canal (${esc(state.config.myChannel)})</a>` : '<a class="btn btn-ghost" href="#ajustes">Configurar mi canal</a>'}</div>`
    })}
    ${card({ span: 6, title: "Competidores", body: state.competitors.length ? `<div class="list">${state.competitors.map(chRow).join("")}</div>` : '<p class="muted">Todavía no agregaste competidores.</p>' })}
    ${card({ span: 6, title: "Canales guardados", body: state.saved.channels.length ? `<div class="list">${state.saved.channels.map(chRow).join("")}</div>` : '<p class="muted">Guardá canales con la estrella para tenerlos a mano.</p>' })}</div>`;
}

export async function render(root, r, ctx) {
  const ref = r.arg;
  if (!ref) return intro(root);
  const head0 = sectionHead("Canal", demoBadge());
  root.innerHTML = head0 + skeletonGrid([[12, "card"], [12, "kpis"], [8, "chart"], [4, "card"]]);
  let d;
  try { d = await channelDetail(ref); } catch (e) {
    if (ctx.alive()) root.innerHTML = head0 + errorBox(e, { retry: ctx.rerender });
    return;
  }
  if (!ctx.alive()) return;
  const { channel: ch, videos } = d;
  if (isCompetitor(ch.id)) snapshot(ch);
  const st = channelStats(ch, videos);
  const ytUrl = ch.handle ? "https://www.youtube.com/" + ch.handle : "https://www.youtube.com/channel/" + ch.id;

  const comp = isCompetitor(ch.id);
  const compBtn = act((btn) => {
    if (isDemo()) { toast("Para guardar competidores reales, pegá tu clave de API en Ajustes."); return; }
    if (isCompetitor(ch.id)) { removeCompetitor(ch.id); btn.textContent = "+ Agregar a competidores"; toast("Quitado de competidores."); return; }
    const res = addCompetitor(ch);
    if (res === "full") { toast(`Ya tenés ${MAX_COMPETITORS} competidores. Quitá uno para sumar otro.`); return; }
    btn.textContent = "✓ En competidores"; toast("Agregado a competidores.");
  });
  const savedOn = isSaved("channels", ch.id);
  const saveBtn = act((btn) => {
    const on = toggleSaved("channels", { id: ch.id, title: ch.title, handle: ch.handle, thumb: ch.thumb, subs: ch.subs });
    btn.textContent = on ? "★ Guardado" : "☆ Guardar canal";
    btn.setAttribute("aria-pressed", String(on));
    toast(on ? "Canal guardado." : "Canal quitado de guardados.");
  });

  const headCard = card({
    span: 12,
    menu: [
      { label: "Copiar link del canal", fn: () => copyText(ytUrl) },
      { label: hasYouTube() ? "Actualizar datos (YouTube · gratis)" : "Actualizar datos (5–10 créditos de vidIQ)", fn: async () => { try { await channelDetail(ref, { fresh: true }); ctx.rerender(); } catch (e) { toast(e.message); } } }
    ],
    body: `<div class="ch-head">${avatar(ch, 72)}<div><h2 class="ch-name">${esc(ch.title)}</h2><p class="ch-handle">${esc(ch.handle || "")}${ch.country ? " · " + esc(ch.country) : ""} · ${fmtInt(ch.videoCount)} videos</p></div>
      <div class="btn-row"><button type="button" class="btn btn-primary" data-act="${compBtn}">${comp ? "✓ En competidores" : "+ Agregar a competidores"}</button>
      <button type="button" class="btn btn-ghost" aria-pressed="${savedOn}" data-act="${saveBtn}">${savedOn ? "★ Guardado" : "☆ Guardar canal"}</button>
      ${isDemo() ? "" : `<a class="btn btn-ghost" href="${esc(ytUrl)}" target="_blank" rel="noopener">YouTube ${ICON.ext}</a>`}</div></div>`
  });

  const kpis = card({
    span: 12, title: "Ficha", sub: sourceTag(d),
    body: `<div class="kpi-row">
      ${kpi("Suscriptores", ch.subs == null ? "Ocultos" : fmtCompact(ch.subs), { cls: "big" })}
      ${kpi("Vistas totales", fmtCompact(ch.views))}
      ${kpi("Videos", fmtInt(ch.videoCount))}
      ${kpi("Creado", ch.created ? new Date(ch.created).getFullYear() : "—", { sub: ch.created ? esc(fmtDate(ch.created)) : "" })}
      ${kpi("Frecuencia", freqLabel(st.perWeek), { sub: st.lastUpload ? "último " + esc(ago(st.lastUpload)) : "" })}
      ${kpi("Prom. últimos 20", fmtCompact(st.avg20), { sub: "vistas por video" })}
      ${kpi("Mediana", fmtCompact(st.med), { sub: `últimos ${st.videos.length}` })}
      ${kpi("Engagement", fmtPct(st.eng, 2), { sub: "(likes + coment.) ÷ vistas" })}
    </div>`
  });

  const chrono = st.videos.slice().reverse();
  const bars = card({
    span: 8, title: `Últimos ${st.videos.length} videos`, sub: `Vistas por video, del más viejo al más nuevo. Destacados: outliers (≥2× la mediana).`,
    menu: [{ label: "Copiar outliers", fn: () => copyText(st.outliers.map((v) => `${v.title} — ${fmtInt(v.views)} vistas (${fmtRatio(v.views / st.med)})`).join("\n")) }],
    body: st.videos.length ? barChart(chrono.map((v) => ({
      value: v.views, label: v.title, hi: st.med > 0 && v.views >= 2 * st.med, id: v.id,
      note: st.med > 0 ? `${fmtRatio(v.views / st.med)} la mediana · ${fmtDate(v.published)}` : fmtDate(v.published)
    })), { height: 220, refLine: st.med, refLabel: "Mediana " + fmtCompact(st.med), hrefOf: (it) => "#video/" + encodeURIComponent(it.id) }) +
      `<div class="legend"><span><i class="lg-stripe"></i>Video</span><span><i class="lg-hi"></i>Outlier (${st.outliers.length})</span><span><i class="lg-ref"></i>Mediana</span></div>`
      : empty("Sin videos", "Este canal no tiene videos públicos.")
  });

  const best = card({
    span: 4, title: "Mejores videos", sub: "Los más vistos de los últimos 50.",
    body: `<div class="list">${st.top.map((v) => `<div class="row-item">${thumb(v)}<div class="row-main"><a href="#video/${encodeURIComponent(v.id)}">${esc(v.title)}</a><small>${esc(fmtCompact(v.views))} vistas · ${esc(ago(v.published))}</small></div><div class="row-side">${medBadge(st.med ? v.views / st.med : null)}</div></div>`).join("") || '<p class="muted">Sin datos.</p>'}</div>`
  });

  const pattText = [];
  if (st.bestDay) pattText.push(`Mejor día: <b>${esc(DAYS_LONG[st.bestDay.day])}</b> (mediana ${esc(fmtCompact(st.bestDay.med))})`);
  if (st.bestBand) pattText.push(`Mejor franja: <b>${esc(BANDS[st.bestBand.band])}</b>`);
  const days = card({
    span: 6, title: "Cuándo publica y cuándo rinde", sub: "Día y franja horaria (hora de Argentina) de los últimos videos.",
    body: dotMatrix(st.grid, DAYS, BANDS) + (pattText.length ? `<p>${pattText.join(" · ")}</p>` : "")
  });
  const durs = card({
    span: 6, title: "Duración que mejor rinde", sub: `Mediana de vistas por largo de video. Shorts: ${fmtPct(st.shortsShare * 100, 0)} de lo último.`,
    body: st.durations.length ? hBars(st.durations.map((x) => ({ label: x.label, value: x.med, hi: st.bestDur && x.k === st.bestDur.k, note: `${x.n} video${x.n > 1 ? "s" : ""}` }))) +
      (st.bestDur ? `<p>Le va mejor con <b>${esc(st.bestDur.label.toLowerCase())}</b>.</p>` : "") : '<p class="muted">Sin datos de duración.</p>'
  });

  const table = card({
    span: 12, title: "Todos los videos", sub: "Ordenados por fecha. Los outliers (≥2× la mediana) están marcados.",
    body: `<div class="table-wrap"><table class="t"><thead><tr><th scope="col">Video</th><th scope="col" class="n">Publicado</th><th scope="col" class="n">Duración</th><th scope="col" class="n">Vistas</th><th scope="col" class="n">vs mediana</th><th scope="col" class="n">Likes</th><th scope="col" class="n">Engagement</th></tr></thead><tbody>
      ${st.videos.map((v) => { const x = st.med ? v.views / st.med : null; return `<tr class="${x >= 2 ? "is-hot" : ""}"><td><div class="t-video"><a href="#video/${encodeURIComponent(v.id)}" tabindex="-1" aria-hidden="true">${thumb(v)}</a><a href="#video/${encodeURIComponent(v.id)}">${esc(v.title)}</a></div></td>
        <td class="n">${esc(fmtDate(v.published))}</td><td class="n">${isShort(v) ? "Short · " : ""}${esc(fmtDur(v.duration))}</td><td class="n">${esc(fmtCompact(v.views))}</td><td class="n">${medBadge(x)}</td><td class="n">${esc(fmtCompact(v.likes))}</td><td class="n">${esc(fmtPct(engagement(v), 2))}</td></tr>`; }).join("")}
    </tbody></table></div>`
  });

  const aiCtx = () => ({
    canal: { nombre: ch.title, handle: ch.handle, subs: ch.subs, vistas_totales: ch.views, videos: ch.videoCount, creado: (ch.created || "").slice(0, 10) },
    stats: { mediana_vistas: Math.round(st.med), promedio_ultimos_20: Math.round(st.avg20 || 0), videos_por_semana: st.perWeek ? +st.perWeek.toFixed(2) : null, engagement_pct: st.eng ? +st.eng.toFixed(2) : null, porcentaje_shorts: Math.round(st.shortsShare * 100), mejor_dia: st.bestDay ? DAYS_LONG[st.bestDay.day] : null, mejor_franja_ar: st.bestBand ? BANDS[st.bestBand.band] : null, mejor_duracion: st.bestDur ? st.bestDur.label : null },
    outliers: st.outliers.slice(0, 10).map((v) => ({ titulo: v.title, vistas: v.views, veces_mediana: +(v.views / st.med).toFixed(1) })),
    ultimos_videos: st.videos.slice(0, 30).map((v) => ({ titulo: v.title, vistas: v.views, duracion_seg: v.duration, publicado: v.published.slice(0, 10) }))
  });
  const ai = aiCard({
    key: "channel:" + ch.id, title: "Estrategia para este canal",
    main: { label: "Analizar el canal", prompt: () => buildPrompt(aiCtx(), "Analizá este canal: qué le funciona (con evidencia), una estrategia concreta para crecer y 5 ideas de videos basadas en sus outliers.", '{"resumen":"2 a 4 oraciones","que_funciona":["3 a 5"],"estrategia":["4 a 6 pasos concretos"],"ideas":["5 ideas de videos con título"]}') },
    context: aiCtx,
    suggestions: ["¿Qué puedo copiar de este canal para el mío?", "¿Qué temas está dejando sin explotar?", "¿Le conviene hacer más Shorts?"]
  });

  const lastCard = card({ span: 12, id: "lastCard", title: "Lo mejor de tu último video", sub: "Tu último video contra los 10 anteriores. Gratis.", body: '<div id="lastBody"></div>' });
  const relCard = card({ span: 12, id: "relCard", title: "Relanzar videos", sub: "Videos viejos que conviene re-empaquetar o aprovechar. Gratis.", body: '<div id="relBody"></div>' });
  const cmpCard = card({ span: 12, id: "cmpCard", title: "Comparar con un competidor", sub: "Lado a lado con datos ya cargados. Si falta el otro canal, se carga con un botón.", body: '<div id="cmpBody"></div>' });

  root.innerHTML = sectionHead("Canal", demoBadge()) + `<div class="grid">${headCard}${kpis}${lastCard}${bars}${best}${days}${durs}${cmpCard}${relCard}${table}${ai}</div>`;

  const live = () => ctx.alive();
  const errInto = (id, e) => { const el = document.getElementById(id); if (el) el.insertAdjacentHTML("afterbegin", errorBox(e)); };

  /* ---------- 8) Lo mejor de tu último video ---------- */
  const L = { ideas: null };
  function paintLast() {
    const el = document.getElementById("lastBody");
    if (!el) return;
    const lv = dg.lastVideoReport(st);
    if (!lv) { el.innerHTML = '<p class="muted">Hacen falta al menos 3 videos para comparar.</p>'; return; }
    const last = lv.last;
    const kw = dg.bestKeyword(last);
    const b = dg.baseline(last, st.videos);
    const ver = dg.verdict(last, b);
    const acts = dg.topActions(dg.causes(last, b, ver, { keyword: kw, st }), 3);
    const arrow = (x) => (x.up == null ? '<span class="muted">—</span>' : x.up ? `<span class="arrow-up" aria-label="arriba">▲ ${esc(fmtRatio(x.ratio))}</span>` : `<span class="arrow-down" aria-label="abajo">▼ ${esc(fmtRatio(x.ratio))}</span>`);
    // Para las ideas: el video reciente (últimos 10) que más supera la mediana del canal.
    const bestRecent = st.videos.slice(0, 10).map((v) => ({ v, r: isNum(v.breakout) && v.breakout > 0 ? v.breakout : st.med ? v.views / st.med : 0 })).sort((a, z) => z.r - a.r)[0];
    const ideasHTML = L.ideas
      ? (L.ideas.length ? `<ul class="com-list">${L.ideas.slice(0, 10).map((x) => `<li><span><a href="#video/${encodeURIComponent(x.video.id)}">${esc(x.video.title)}</a> <small class="muted">· ${esc(x.video.channelTitle)} · ${esc(fmtCompact(x.video.views))} vistas</small> ${isNum(x.video.breakout) ? outlierBadge(x.video.breakout) : ""}</span><button type="button" class="btn btn-ghost btn-xs" data-act="${act((btn) => { addIdea(x.video.title, "Idea a partir de «" + bestRecent.v.title + "». Referencia: https://www.youtube.com/watch?v=" + x.video.id); btn.textContent = "✓ Guardada"; btn.disabled = true; })}">Guardar como idea</button></li>`).join("")}</ul>` : '<p class="muted">vidIQ no encontró videos parecidos.</p>') + costNote({ cached: L.ideas.cached })
      : (bestRecent ? `<div class="btn-row">${paidBtn("Ideas para el próximo video", 5, async () => { try { L.ideas = await vq.outliers({ seedVideoId: bestRecent.v.id, short: isShort(bestRecent.v), limit: 20 }); paintLast(); } catch (e) { errInto("lastBody", e); } }, { cls: "btn-ghost btn-sm" })}</div><p class="hint">Busca en vidIQ videos que la rompen sobre el mismo tema que «${esc(bestRecent.v.title)}», tu mejor video reciente.</p>` : "");
    el.innerHTML = `<div class="row-item">${thumb(last)}<div class="row-main"><a href="#video/${encodeURIComponent(last.id)}">${esc(last.title)}</a><small>${esc(ago(last.published))} · ${esc(fmtCompact(last.views))} vistas · ${esc(fmtDur(last.duration))}</small></div></div>
      ${lv.early ? '<p class="hint">Tiene menos de 3 días: los números todavía se mueven mucho. Volvé a mirarlo en unos días.</p>' : ""}
      <div class="table-wrap"><table class="t t-mini"><thead><tr><th scope="col">Métrica</th><th scope="col" class="n">Último</th><th scope="col" class="n">Mediana de los 10 anteriores</th><th scope="col" class="n">Diferencia</th></tr></thead><tbody>
        ${lv.rows.map((x) => `<tr><th scope="row">${esc(x.label)}${x.hint ? `<br><small class="muted">${esc(x.hint)}</small>` : ""}</th><td class="n">${isNum(x.val) ? esc(x.fmt(x.val)) : "—"}</td><td class="n">${isNum(x.ref) ? esc(x.fmt(x.ref)) : "—"}</td><td class="n">${arrow(x)}</td></tr>`).join("")}
        <tr><th scope="row">Duración</th><td class="n">${esc(fmtDur(last.duration))}</td><td class="n">${lv.bestDur ? "Mejor: " + esc(lv.bestDur.label.toLowerCase()) : "—"}</td><td class="n">${lv.durOk == null ? "—" : lv.durOk ? '<span class="arrow-up">▲ en la mejor franja</span>' : '<span class="arrow-down">▼ fuera de la mejor franja</span>'}</td></tr>
      </tbody></table></div>
      <div class="cmp-cols">
        <div><h3 class="sub-h">Lo que funcionó</h3>${lv.good.length ? `<ul class="tips">${lv.good.map((x) => `<li>${esc(x.label)}: ${esc(fmtRatio(x.ratio))} lo normal.</li>`).join("")}<li><b>Repetí:</b> ${esc(lv.repeat.join(", "))}.</li></ul>` : '<p class="muted">Ninguna métrica quedó arriba de la mediana.</p>'}</div>
        <div><h3 class="sub-h">Lo que no</h3>${lv.bad.length ? `<ul class="tips">${lv.bad.map((x) => `<li>${esc(x.label)}: ${esc(fmtRatio(x.ratio))} lo normal.</li>`).join("")}</ul>${acts.length ? `<p class="card-sub">Qué hacer</p><ol class="actions">${acts.map((a) => `<li>${esc(a)}</li>`).join("")}</ol>` : ""}` : '<p class="muted">Nada quedó abajo de la mediana.</p>'}</div>
      </div>
      <div class="btn-row"><a class="btn btn-primary btn-sm" href="#video/${encodeURIComponent(last.id)}">Ver diagnóstico completo</a></div>
      ${ideasHTML}`;
  }

  /* ---------- 7) Relanzar videos ---------- */
  let trendWords = null;
  function paintRel() {
    const el = document.getElementById("relBody");
    if (!el) return;
    const list = dg.relaunchCandidates(st, trendWords);
    const measures = state.measures.filter((m) => st.videos.some((v) => v.id === m.id));
    const measureHTML = (v) => {
      const m = getMeasure(v.id);
      if (!m) return `<button type="button" class="btn btn-ghost btn-xs" data-act="${act(() => { addMeasure(v, vph(v)); toast("Guardado. Volvé en 7 días para comparar."); paintRel(); })}">Guardar para medir</button>`;
      const days = Math.floor((Date.now() - m.at) / 86400000);
      const now = vph(v);
      const ratio = m.vph > 0 ? now / m.vph : null;
      return `<span class="hint">Medido hace ${days} día${days === 1 ? "" : "s"}: ${esc(fmtDec(m.vph))} → ${esc(fmtDec(now))} vistas por hora${days >= 7 && ratio ? ` (<b class="${ratio >= 1 ? "arrow-up" : "arrow-down"}">${esc(fmtRatio(ratio))}</b>)` : ` · faltan ${Math.max(0, 7 - days)} días para comparar`}</span>
        <button type="button" class="btn btn-ghost btn-xs" data-act="${act(() => { removeMeasure(v.id); paintRel(); })}">Quitar medición</button>`;
    };
    el.innerHTML = (list.length ? `<ul class="relaunch">${list.map((c) => {
      const kw = dg.bestKeyword(c.v);
      const con = dg.thumbConcept(c.v, kw);
      const titles = dg.titleIdeas(c.v, kw).slice(0, 3);
      return `<li><div class="row-item">${thumb(c.v)}<div class="row-main"><a href="#video/${encodeURIComponent(c.v.id)}">${esc(c.v.title)}</a><small>${esc(ago(c.v.published))} · ${esc(fmtCompact(c.v.views))} vistas</small></div></div>
        <ul>${c.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        <div class="chips">${c.actions.map((a) => `<span class="chip chip-hash">${esc(a)}</span>`).join("")}</div>
        <p class="card-sub">Títulos nuevos</p><ol class="title-list">${titles.map((t) => `<li><div class="t-line"><span>${esc(t.title)}</span><small class="muted">${t.len} caracteres · <b>${t.score}/100</b></small></div><div class="t-acts"><button type="button" class="icon-btn icon-sm" data-act="${act(() => copyText(t.title))}" aria-label="Copiar título">${ICON.copy}</button></div></li>`).join("")}</ol>
        <p class="hint"><b>Miniatura:</b> ${esc(con.label)}, texto «${esc(con.text)}», acento ${esc(con.palette.accent)}. ${esc(con.composition)}</p>
        <div class="btn-row">${measureHTML(c.v)}</div></li>`;
    }).join("")}</ul>` : '<p class="muted">No encontramos candidatos claros: ningún video tiene buen engagement con pocas vistas, ni demanda sostenida medible.</p>') +
      `<p class="hint">Después de cambiar título o miniatura, esperá 7 días y compará las vistas por hora. «Guardar para medir» anota las de hoy en este navegador.${trendWords ? "" : " Para detectar temas en tendencia, abrí la sección Tendencias (queda en caché)."}</p>` +
      (measures.length ? `<p class="card-sub">Mediciones en curso</p><ul class="com-list">${measures.map((m) => { const v = st.videos.find((x) => x.id === m.id); return `<li><span>${esc(m.title)}</span>${measureHTML(v)}</li>`; }).join("")}</ul>` : "");
  }

  /* ---------- 6) Comparar con un competidor ---------- */
  const cmpRef = r.params.cmp || "";
  const C = { data: null };
  function cmpPicker() {
    const opts = [["", "Elegí un canal…"]].concat(state.competitors.filter((c) => c.id !== ch.id).map((c) => [c.id, c.title]))
      .concat(state.saved.channels.filter((c) => c.id !== ch.id && !state.competitors.some((x) => x.id === c.id)).map((c) => [c.id, c.title + " (guardado)"]));
    const goCmp = (v) => { if (v) go(`#canal/${encodeURIComponent(ref)}?cmp=${encodeURIComponent(v)}`); };
    const form = act((f, ev) => { ev.preventDefault(); const raw = f.querySelector("input").value.trim(); if (!raw) return; const p = parseInput(raw.startsWith("@") || /youtu|^UC/.test(raw) ? raw : "@" + raw); if (p && p.type === "channel") goCmp(p.ref); else toast("Pegá un @usuario o el link de un canal."); });
    return `<div class="btn-row">${opts.length > 1 ? fchip("Comparar con", opts, cmpRef, goCmp) : ""}
      <form class="inline-form" data-act-submit="${form}"><input class="input" type="text" placeholder="o un @usuario" aria-label="Canal para comparar" value="${esc(cmpRef && !opts.some((o) => o[0] === cmpRef) ? cmpRef : "")}"><button class="btn btn-ghost btn-sm" type="submit">Comparar</button></form></div>`;
  }
  function paintCmp() {
    const el = document.getElementById("cmpBody");
    if (!el) return;
    if (!cmpRef) { el.innerHTML = cmpPicker() + '<p class="muted">Elegí un competidor para ver la comparación.</p>'; return; }
    if (!C.data) {
      el.innerHTML = cmpPicker() + `<p class="muted">Ese canal no está en la caché todavía.</p><div class="btn-row">${paidBtn("Cargar el canal", 10, async () => { try { C.data = await channelDetail(cmpRef); paintCmp(); } catch (e) { errInto("cmpBody", e); } })}</div>`;
      return;
    }
    const them = C.data;
    const stB = channelStats(them.channel, them.videos);
    const A = dg.channelProfile(ch, st), B = dg.channelProfile(them.channel, stB);
    const res = dg.compareChannels(A, B);
    const num = (x, fmt) => (isNum(x) ? fmt(x) : "—");
    const rowsT = [
      ["Suscriptores", A.subs, B.subs, fmtCompact, true],
      ["Vistas promedio (últ. 20)", A.avg20, B.avg20, fmtCompact, true],
      ["Vistas mediana (últ. 20)", A.med20, B.med20, fmtCompact, true],
      ["Videos por semana", A.perWeek, B.perWeek, (x) => fmtDec(x), true],
      ["Engagement", A.eng, B.eng, (x) => fmtPct(x, 2), true],
      ["% de videos outlier (≥2×)", A.outlierShare, B.outlierShare, (x) => fmtPct(x * 100, 0), true],
      ["Largo promedio del título", A.titleLen, B.titleLen, (x) => fmtInt(x) + " car.", null],
      ["% títulos con número", A.numShare, B.numShare, (x) => fmtPct(x * 100, 0), null],
      ["% títulos en pregunta", A.qShare, B.qShare, (x) => fmtPct(x * 100, 0), null],
      ["% títulos con MAYÚSCULAS", A.capsShare, B.capsShare, (x) => fmtPct(x * 100, 0), null]
    ];
    const win = (a, b, better, side) => (better && isNum(a) && isNum(b) && a !== b && ((side === "a") === (a > b)) ? ' class="n win"' : ' class="n"');
    const last12A = st.videos.slice(0, 12), last12B = stB.videos.slice(0, 12);
    const max = Math.max(1, ...last12A.map((v) => v.views), ...last12B.map((v) => v.views));
    const bars = Array.from({ length: Math.max(last12A.length, last12B.length) }, (_, i) => {
      const a = last12A[i], b = last12B[i];
      return `<div class="dbar"><span>#${i + 1}</span><div class="dbar-tracks"><i class="a" style="width:${a ? ((a.views / max) * 100).toFixed(1) : 0}%" title="${a ? esc(a.title) + ": " + fmtInt(a.views) : ""}"></i><i class="b" style="width:${b ? ((b.views / max) * 100).toFixed(1) : 0}%" title="${b ? esc(b.title) + ": " + fmtInt(b.views) : ""}"></i></div></div>`;
    }).join("");
    el.innerHTML = cmpPicker() + `
      <div class="table-wrap"><table class="t cmp-table"><thead><tr><th scope="col">Métrica</th><th scope="col" class="n">${esc(ch.title)}</th><th scope="col" class="n">${esc(them.channel.title)}</th></tr></thead><tbody>
        ${rowsT.map(([l, a, b, fmt, better]) => `<tr><th scope="row">${esc(l)}</th><td${win(a, b, better, "a")}>${esc(num(a, fmt))}</td><td${win(a, b, better, "b")}>${esc(num(b, fmt))}</td></tr>`).join("")}
        <tr><th scope="row">Duración que mejor rinde</th><td class="n">${esc(A.bestDur || "—")}</td><td class="n">${esc(B.bestDur || "—")}</td></tr>
        <tr><th scope="row">Mejor día y horario</th><td class="n">${esc([A.bestDay, A.bestBand].filter(Boolean).join(", ") || "—")}</td><td class="n">${esc([B.bestDay, B.bestBand].filter(Boolean).join(", ") || "—")}</td></tr>
      </tbody></table></div>
      <h3 class="sub-h">Vistas de los últimos 12 videos (del más nuevo al más viejo)</h3>
      <div class="dbars">${bars}</div>
      <div class="legend"><span><i class="dot lg-a"></i>${esc(ch.title)}</span><span><i class="dot lg-b"></i>${esc(them.channel.title)}</span></div>
      <div class="cmp-cols">
        <div><h3 class="sub-h">Temas en común</h3>${res.common.length ? `<div class="chips">${res.common.map((t) => `<span class="chip">${esc(t)}</span>`).join("")}</div>` : '<p class="muted">—</p>'}</div>
        <div><h3 class="sub-h">Temas que ellos cubren y vos no</h3>${res.onlyThem.length ? `<div class="chips">${res.onlyThem.map((t) => `<span class="chip chip-hash">${esc(t)}</span>`).join("")}</div>` : '<p class="muted">—</p>'}</div>
      </div>
      <h3 class="sub-h">Lo que les funciona a ellos</h3>
      ${res.best.length ? `<div class="list">${res.best.map((x) => `<div class="row-item">${thumb(x.v)}<div class="row-main"><a href="#video/${encodeURIComponent(x.v.id)}">${esc(x.v.title)}</a><small>${esc(x.pattern)}</small></div><div class="row-side">${medBadge(x.ratio)}</div></div>`).join("")}</div>` : '<p class="muted">—</p>'}
      <div class="cmp-cols">
        <div><h3 class="sub-h">Qué copiar (adaptado)</h3>${res.copy.length ? `<ul class="tips">${res.copy.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : '<p class="muted">No hay diferencias claras a favor de ellos.</p>'}</div>
        <div><h3 class="sub-h">Qué evitar</h3>${res.avoid.length ? `<ul class="tips">${res.avoid.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : '<p class="muted">No vemos nada que les juegue en contra.</p>'}</div>
      </div>`;
  }

  paintLast(); paintRel(); paintCmp();
  // Datos en caché (gratis): ideas, tendencias y el canal a comparar.
  if (!isDemo()) {
    const lv = dg.lastVideoReport(st);
    const bestRecent = lv && st.videos.slice(0, 10).map((v) => ({ v, r: isNum(v.breakout) && v.breakout > 0 ? v.breakout : st.med ? v.views / st.med : 0 })).sort((a, z) => z.r - a.r)[0];
    if (bestRecent) vq.outliers({ seedVideoId: bestRecent.v.id, short: isShort(bestRecent.v), limit: 20 }, { cacheOnly: true }).then((x) => { if (x && live()) { L.ideas = x; paintLast(); } }).catch(() => {});
    vq.peek("vidiq_trending_videos", { channelCountry: state.config.region }).then((t) => {
      if (!t || !live()) return;
      const titles = ((t.data && t.data.videos) || []).map((x) => x.videoTitle || x.title || "");
      trendWords = dg.wordSet(titles);
      paintRel();
    }).catch(() => {});
  }
  if (cmpRef) {
    channelCached(cmpRef).then((x) => { if (x && live()) { C.data = x; paintCmp(); } }).catch(() => {});
  }
}
