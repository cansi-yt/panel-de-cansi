// Tendencias: lo más popular por país y categoría, y tendencias de tu nicho.
import { esc, fmtCompact, fmtInt, median, toast } from "../util.js";
import { state, hasYouTube } from "../store.js";
import { trending, categories, nicheTrends } from "../data.js";
import { vph, vpd, isShort, outlierScore } from "../analisis.js";
import { sectionHead, card, act, fchip, seg, skeleton, skeletonGrid, errorBox, videoCard, kpi, demoBadge, go, empty, aiCard, sourceTag } from "../ui.js";
import { buildPrompt } from "../gemini.js";
import { REGIONS, regionName } from "./ajustes.js";

const FORMATS = [["long", "Videos largos"], ["short", "Shorts"]];

export async function render(root, r, ctx) {
  const p = { r: r.params.r || state.config.region, c: r.params.c || "0", f: r.params.f === "short" ? "short" : "long" };
  const yt = hasYouTube();
  const nav = (patch) => go("#tendencias?" + new URLSearchParams({ ...p, ...patch }).toString());

  let cats = [];
  try { cats = await categories(p.r); } catch (e) { cats = []; }
  if (!ctx.alive()) return;
  const catName = p.c === "0" ? "todos los temas" : ((cats.find((c) => c.id === p.c) || {}).title || "esta categoría");

  const tools = fchip("País", REGIONS.map(([v, t]) => [v, t]), p.r, (v) => nav({ r: v, c: "0" })) +
    fchip("Tema", [["0", "Todos los temas"]].concat(cats.map((c) => [c.id, c.title])), p.c, (v) => nav({ c: v })) +
    seg("Formato", FORMATS, p.f, (v) => nav({ f: v }));
  const head = sectionHead("Tendencias", `${demoBadge()} Lo más popular hoy en ${esc(regionName(p.r))}, ${esc(catName)}.`, tools);

  const nicheId = "niche-" + Date.now();
  const nicheQ = state.ficha.nicho || "";
  const runNiche = act(async (form, ev) => {
    ev.preventDefault();
    const q = form.querySelector("input").value.trim();
    if (!q) return;
    state.trendNiche = q;
    const out = document.getElementById(nicheId);
    const btn = form.querySelector("button");
    btn.disabled = true; btn.classList.add("is-loading");
    out.innerHTML = skeleton("videos");
    try {
      const d = await nicheTrends(q, p.r);
      if (!document.getElementById(nicheId)) return;
      const vids = d.videos.slice().sort((a, b) => b.views - a.views).slice(0, 12);
      out.innerHTML = vids.length
        ? `<p class="hint">Lo más visto de los últimos 7 días sobre «${esc(q)}» en ${esc(regionName(p.r))}. <a href="${esc("#buscar?" + new URLSearchParams({ q, d: "7", o: "viewCount", r: p.r, l: state.config.lang, dur: "any" }))}">Ver análisis completo del tema</a></p>
           <div class="vgrid">${vids.map((v) => videoCard(v, { ch: d.channels[v.channelId], outlier: outlierScore(v, d.channels[v.channelId]), metric: { label: "vistas/día", value: fmtCompact(Math.round(vpd(v))) } })).join("")}</div>`
        : empty("Sin resultados", "No hubo videos sobre ese tema en los últimos 7 días.");
    } catch (e) {
      if (document.getElementById(nicheId)) out.innerHTML = errorBox(e);
    } finally {
      btn.disabled = false; btn.classList.remove("is-loading");
    }
  });
  const nicheCard = card({
    span: 12, title: "Tendencias de tu nicho", sub: yt ? "Lo más visto de la última semana sobre un tema. YouTube · gratis (100 unidades del cupo diario; queda en caché 6 h)." : "Lo que más rápido crece esta semana sobre un tema. Usa 5 créditos de vidIQ (después queda en caché 1 h).",
    body: `<form class="inline-form" data-act-submit="${runNiche}"><input class="input" type="text" value="${esc(nicheQ)}" placeholder="Tu nicho o palabra clave, por ejemplo: recetas veganas" aria-label="Nicho o palabra clave" maxlength="120"><button class="btn btn-primary" type="submit"><span class="spinner" aria-hidden="true"></span>Ver tendencias del nicho</button></form>
      <div id="${nicheId}"></div>`
  });

  root.innerHTML = head + skeletonGrid([[12, "kpis"], [12, "videos"]]);
  let d;
  try { d = await trending(p.r, p.c, {}, p.f); } catch (e) {
    if (!ctx.alive()) return;
    root.innerHTML = head + errorBox(e, { retry: ctx.rerender }) + `<div class="grid">${nicheCard}</div>`;
    return;
  }
  if (!ctx.alive()) return;

  const all = d.videos;
  const vids = p.f === "short" ? all.filter(isShort) : p.f === "long" ? all.filter((v) => !isShort(v)) : all;
  const shortsPct = all.length ? Math.round((all.filter(isShort).length / all.length) * 100) : 0;
  const fastest = vids.slice().sort((a, b) => vph(b) - vph(a))[0];

  const stats = card({
    span: 12,
    body: `<div class="kpi-row">
      ${kpi("Videos en tendencia", fmtInt(vids.length), { sub: p.f === "all" ? "" : `de ${all.length}` })}
      ${kpi("Vistas medianas", fmtCompact(median(vids.map((v) => v.views))))}
      ${kpi("Vistas/hora (mediana)", fmtCompact(median(vids.map(vph))))}
      ${kpi("Shorts en la lista", shortsPct + "%")}
      ${kpi("El más rápido", fastest ? fmtCompact(Math.round(vph(fastest))) + "/h" : "—", { sub: fastest ? esc(fastest.channelTitle) : "" })}
    </div>`
  });
  const grid = card({
    span: 12, title: `En tendencia en ${esc(regionName(p.r))}`, sub: (d.source === "youtube" ? "Lo más popular de YouTube en este país ahora. " : "Videos de canales de este país que más vistas sumaron en la última hora (vidIQ). ") + sourceTag(d),
    menu: [{ label: d.source === "youtube" ? "Actualizar (YouTube · gratis)" : "Actualizar (5 créditos)", fn: async () => { try { await trending(p.r, p.c, { fresh: true }, p.f); ctx.rerender(); } catch (e) { toast(e.message); } } }],
    body: vids.length ? `<div class="vgrid">${vids.map((v, i) => videoCard(v, { rank: all.indexOf(v) + 1, metric: { label: "vistas/h", value: fmtCompact(Math.round(vph(v))) } })).join("")}</div>`
      : empty("Nada para mostrar", p.f === "short" ? "No hay Shorts en esta lista. Probá con «Todos»." : "No hay videos con este filtro.")
  });

  const aiCtx = () => ({
    pais: regionName(p.r), categoria: catName,
    tendencias: vids.slice(0, 30).map((v) => ({ titulo: v.title, canal: v.channelTitle, vistas: v.views, vistas_por_hora: Math.round(vph(v)), duracion_seg: v.duration }))
  });
  const ai = aiCard({
    key: "trend:" + p.r + ":" + p.c + ":" + p.f, title: "Qué puedo aprovechar de estas tendencias",
    main: { label: "Analizar tendencias", prompt: () => buildPrompt(aiCtx(), "Mirá estas tendencias y decime qué patrones se repiten, qué oportunidades hay para MI canal según su ficha (si la hay) y 5 ideas de videos que pueda hacer esta semana.", '{"resumen":"2 a 3 oraciones","oportunidades":["3 a 5"],"ideas":["5 ideas de videos con título"]}') },
    context: aiCtx,
    suggestions: ["¿Qué tendencia encaja con mi nicho?", "¿Qué tienen en común los títulos?"]
  });

  root.innerHTML = head + `<div class="grid">${stats}${grid}${nicheCard}${ai}</div>`;
}
