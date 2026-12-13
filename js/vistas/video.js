// Análisis de video: reproductor, estadísticas, tags, puntaje SEO e IA.
import { esc, fmtCompact, fmtInt, fmtDur, fmtDate, fmtPct, fmtRatio, ago, isNum, isVideoId, copyText, toast, parseInput } from "../util.js";
import { state, isDemo } from "../store.js";
import { videoDetail, channelMedian } from "../data.js";
import { vpd, outlierScore, seoScore, guessKeyword, isShort } from "../analisis.js";
import { isDemoId } from "../demo.js";
import { sectionHead, card, act, skeletonGrid, errorBox, gauge, outlierBadge, medBadge, kpi, aiCard, demoBadge, go, avatar, chLink, saveVideoButton, thumb, ICON, empty } from "../ui.js";
import { buildPrompt } from "../gemini.js";

function intro(root) {
  const open = act((form, ev) => {
    ev.preventDefault();
    const p = parseInput(form.querySelector("input").value);
    if (p && p.type === "video") go("#video/" + p.id);
    else toast("Eso no parece un link de video de YouTube.");
  });
  const saved = state.saved.videos.slice(0, 8);
  root.innerHTML = sectionHead("Análisis de video", "Pegá el link de cualquier video público para ver sus números, tags y SEO.") +
    `<div class="grid">${card({
      span: 12, title: "Analizar un video",
      body: `<form class="inline-form" data-act-submit="${open}"><input class="input" type="url" inputmode="url" placeholder="https://www.youtube.com/watch?v=…" aria-label="Link del video"><button class="btn btn-primary" type="submit">Analizar</button></form>
        <p class="hint">También podés pegar el link en el buscador de arriba. Funciona con videos, Shorts y directos terminados.</p>`
    })}${card({
      span: 12, title: "Videos guardados",
      body: saved.length ? `<div class="list">${saved.map((v) => `<div class="row-item">${thumb(v)}<div class="row-main"><a href="#video/${encodeURIComponent(v.id)}">${esc(v.title)}</a><small>${esc(v.channelTitle || "")}</small></div></div>`).join("")}</div>` : empty("Sin videos guardados", "Tocá la estrella en cualquier video para guardarlo.")
    })}</div>`;
}

export async function render(root, r, ctx) {
  const id = r.arg;
  if (!id) return intro(root);
  if (!isVideoId(id)) {
    root.innerHTML = sectionHead("Análisis de video", "") + errorBox({ message: "Ese no es un ID de video válido. Pegá el link completo del video en el buscador." });
    return;
  }
  const head0 = sectionHead("Análisis de video", demoBadge());
  root.innerHTML = head0 + skeletonGrid([[7, "chart"], [5, "kpis"], [6, "card"], [6, "card"]]);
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

  const player = demoVid
    ? `<div class="player"><div class="player-ph"><div><p class="empty-title">Video de ejemplo</p><p>Con tu clave de API vas a ver acá el reproductor del video real.</p></div></div></div>`
    : `<div class="player"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.id)}?rel=0" title="Reproductor: ${esc(v.title)}" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;

  const ytUrl = "https://www.youtube.com/watch?v=" + v.id;
  const left = card({
    span: 7,
    menu: [
      { label: "Copiar link", fn: () => copyText(ytUrl) },
      { label: "Copiar título", fn: () => copyText(v.title) },
      { label: "Copiar descripción", fn: () => copyText(v.desc) },
      { label: "Actualizar datos (gasta cupo)", fn: async () => { try { await videoDetail(id, { fresh: true }); ctx.rerender(); } catch (e) { toast(e.message); } } }
    ],
    head: `<div class="v-meta">${avatar(ch, 36)}<div>${chLink(v.channelId, v.channelTitle)}<br><small class="muted">${ch && isNum(ch.subs) ? esc(fmtCompact(ch.subs)) + " suscriptores" : "Suscriptores ocultos"}</small></div></div>`,
    body: `${player}<h2 class="v-title">${esc(v.title)}</h2>
      <div class="v-meta"><span>Publicado el ${esc(fmtDate(v.published))} (${esc(ago(v.published))})</span>${isShort(v) ? '<span class="badge badge-low">Short</span>' : ""}</div>
      <div class="btn-row">${saveVideoButton(v)}<a class="btn btn-ghost" href="#canal/${encodeURIComponent(v.channelId)}">Ver canal</a>${demoVid ? "" : `<a class="btn btn-ghost" href="${esc(ytUrl)}" target="_blank" rel="noopener">Abrir en YouTube ${ICON.ext}</a>`}</div>
      <details class="desc"><summary>Descripción (${fmtInt(v.desc.length)} caracteres)</summary><pre>${esc(v.desc || "Sin descripción.")}</pre></details>`
  });

  const right = card({
    span: 5, title: "Estadísticas",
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
        ${kpi("Outlier vs subs", isNum(out) ? fmtRatio(out) : "—", { sub: "vistas ÷ suscriptores" })}
      </div>`
  });

  const tags = v.tags || [];
  const tagsCard = card({
    span: 6, title: `Tags <span class="muted" style="font-weight:400">(${tags.length})</span>`, sub: "Tocá uno para copiarlo.",
    menu: tags.length ? [{ label: "Copiar todos separados por coma", fn: () => copyText(tags.join(", ")) }] : null,
    body: tags.length
      ? `<div class="chips">${tags.map((t) => `<button type="button" class="chip" data-act="${act(() => copyText(t))}" title="Copiar">${esc(t)}</button>`).join("")}</div>
         <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="${act(() => copyText(tags.join(", ")))}">${ICON.copy} Copiar todos</button><span class="hint">${fmtInt(tags.join(",").length)} de 500 caracteres</span></div>`
      : '<p class="muted">Este video no tiene tags públicos.</p>'
  });

  const seoId = "seo-" + Date.now();
  let keyword = guessKeyword(v);
  const seoCard = card({
    span: 6, title: "Puntaje SEO", sub: "Qué tan bien está armado para que YouTube lo entienda.",
    body: `<form class="inline-form" data-act-submit="${act((f, ev) => { ev.preventDefault(); keyword = f.querySelector("input").value.trim(); paintSeo(); })}">
      <input class="input" type="text" value="${esc(keyword)}" aria-label="Palabra clave principal" placeholder="Palabra clave principal"><button class="btn btn-ghost" type="submit">Recalcular</button></form>
      <div id="${seoId}"></div>`
  });

  const aiCtx = () => ({
    video: { titulo: v.title, descripcion: v.desc.slice(0, 1500), tags, vistas: v.views, vistas_por_dia: Math.round(vpd(v)), likes: v.likes, comentarios: v.comments, duracion_seg: v.duration, publicado: v.published.slice(0, 10), es_short: isShort(v) },
    canal: ch ? { nombre: ch.title, subs: ch.subs, mediana_vistas_ultimos_videos: Math.round(med) } : null,
    rendimiento_vs_mediana: vsMed ? +vsMed.toFixed(2) : null,
    seo: (() => { const s = seoScore(v, keyword); return { puntaje: s.score, palabra_clave: keyword, fallas: s.checks.filter((c) => c.state !== "ok").map((c) => c.label + ": " + c.detail) }; })(),
    otros_titulos_del_canal: others.slice().sort((a, b) => b.views - a.views).slice(0, 8).map((x) => ({ titulo: x.title, vistas: x.views }))
  });
  const ai = aiCard({
    key: "video:" + v.id, title: "Por qué funcionó y cómo mejorarlo",
    main: { label: "Analizar el video", prompt: () => buildPrompt(aiCtx(), "Analizá este video: explicá por qué funcionó o no comparado con el canal, proponé 5 títulos alternativos, mejoras concretas para la descripción y tags sugeridos.", '{"por_que":"3 a 5 oraciones con evidencia de los datos","titulos":["5 títulos alternativos"],"descripcion":["3 a 5 mejoras concretas"],"tags":["10 a 15 tags sugeridos"]}') },
    context: aiCtx,
    suggestions: ["¿Qué video debería hacer después de este?", "Reescribí los primeros 2 renglones de la descripción", "¿Qué haría distinto en la miniatura?"]
  });

  root.innerHTML = sectionHead("Análisis de video", demoBadge() + (vsMed != null ? ` ${medBadge(vsMed)} contra su canal · ${outlierBadge(out)} contra sus subs` : "")) +
    `<div class="grid">${left}${right}${tagsCard}${seoCard}${ai}</div>`;

  function paintSeo() {
    const el = document.getElementById(seoId);
    if (!el) return;
    const s = seoScore(v, keyword);
    const icon = { ok: "✓", half: "!", no: "✕" };
    el.innerHTML = gauge(s.score, s.label, s.tone, { size: 150 }) +
      `<ul class="checks">${s.checks.map((c) => `<li class="${c.state}"><span class="ic" aria-hidden="true">${icon[c.state]}</span><div><b>${esc(c.label)}</b>${c.detail ? `<small>${esc(c.detail)}</small>` : ""}</div><span class="pts">${c.got}/${c.pts}<span class="sr-only"> puntos, ${c.state === "ok" ? "cumple" : c.state === "half" ? "cumple a medias" : "no cumple"}</span></span></li>`).join("")}</ul>`;
  }
  paintSeo();
}
