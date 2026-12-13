// Canal: ficha, últimos 50 videos con outliers, patrones e IA.
import { esc, fmtCompact, fmtInt, fmtDur, fmtDate, fmtPct, fmtRatio, ago, isNum, copyText, toast, parseInput } from "../util.js";
import { state, isDemo, isCompetitor, addCompetitor, removeCompetitor, snapshot, isSaved, toggleSaved, MAX_COMPETITORS } from "../store.js";
import { channelDetail } from "../data.js";
import { channelStats, freqLabel, DAYS, DAYS_LONG, BANDS, engagement, isShort } from "../analisis.js";
import { sectionHead, card, act, skeletonGrid, errorBox, barChart, hBars, dotMatrix, medBadge, kpi, aiCard, demoBadge, go, avatar, thumb, ICON, empty } from "../ui.js";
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
      { label: "Actualizar datos (gasta cupo)", fn: async () => { try { await channelDetail(ref, { fresh: true }); ctx.rerender(); } catch (e) { toast(e.message); } } }
    ],
    body: `<div class="ch-head">${avatar(ch, 72)}<div><h2 class="ch-name">${esc(ch.title)}</h2><p class="ch-handle">${esc(ch.handle || "")}${ch.country ? " · " + esc(ch.country) : ""} · ${fmtInt(ch.videoCount)} videos</p></div>
      <div class="btn-row"><button type="button" class="btn btn-primary" data-act="${compBtn}">${comp ? "✓ En competidores" : "+ Agregar a competidores"}</button>
      <button type="button" class="btn btn-ghost" aria-pressed="${savedOn}" data-act="${saveBtn}">${savedOn ? "★ Guardado" : "☆ Guardar canal"}</button>
      ${isDemo() ? "" : `<a class="btn btn-ghost" href="${esc(ytUrl)}" target="_blank" rel="noopener">YouTube ${ICON.ext}</a>`}</div></div>`
  });

  const kpis = card({
    span: 12, title: "Ficha",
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

  root.innerHTML = sectionHead("Canal", demoBadge()) + `<div class="grid">${headCard}${kpis}${bars}${best}${days}${durs}${table}${ai}</div>`;
}
