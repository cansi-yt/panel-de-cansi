// Competencia: lista de competidores, tabla comparativa, feed, outliers e IA.
import { esc, fmtCompact, fmtPct, fmtRatio, ago, copyText, toast, parseInput, daysSince } from "../util.js";
import { state, isDemo, addCompetitor, removeCompetitor, snapshot, MAX_COMPETITORS } from "../store.js";
import { competitorsData } from "../data.js";
import { channelByRef } from "../yt.js";
import { channelStats, freqLabel, growth } from "../analisis.js";
import { sectionHead, card, act, seg, skeletonGrid, errorBox, lineChart, medBadge, aiCard, demoBadge, avatar, thumb, empty, chLink, sourceTag } from "../ui.js";
import { buildPrompt } from "../gemini.js";

let outPeriod = 30;
let armedRemove = null;

export async function render(root, r, ctx) {
  const add = act(async (form, ev) => {
    ev.preventDefault();
    if (isDemo()) { toast("Para guardar competidores reales, pegá tu clave de API en Ajustes."); return; }
    const raw = form.querySelector("input").value.trim();
    if (!raw) return;
    const p = parseInput(raw.startsWith("@") || /youtu|^UC/.test(raw) ? raw : "@" + raw);
    if (!p || p.type !== "channel") { toast("Pegá un @usuario o el link de un canal."); return; }
    if (state.competitors.length >= MAX_COMPETITORS) { toast(`Ya tenés ${MAX_COMPETITORS} competidores. Quitá uno para sumar otro.`); return; }
    const btn = form.querySelector("button");
    btn.disabled = true; btn.classList.add("is-loading");
    try {
      const ch = await channelByRef(p.ref);
      const res = addCompetitor(ch);
      toast(res === "dup" ? "Ese canal ya está en tu lista." : res === "full" ? "Llegaste al máximo de competidores." : `${ch.title} agregado.`);
      ctx.rerender();
    } catch (e) {
      toast(e.message);
      btn.disabled = false; btn.classList.remove("is-loading");
    }
  });

  const tools = seg("Período de outliers", [[30, "Outliers 30 días"], [90, "Outliers 90 días"]], outPeriod, (v) => { outPeriod = Number(v); ctx.rerender(); });
  const listChips = state.competitors.map((c) => {
    const armed = armedRemove === c.id;
    const rm = act(() => {
      if (armedRemove !== c.id) { armedRemove = c.id; ctx.rerender(); return; }
      armedRemove = null; removeCompetitor(c.id); toast(`${c.title} quitado.`); ctx.rerender();
    });
    return `<span class="chip">${avatar(c, 22)}<a class="ch-link" href="#canal/${encodeURIComponent(c.id)}">${esc(c.title)}</a>
      <button type="button" class="icon-btn icon-sm" style="width:28px;height:28px;border:0" data-act="${rm}" aria-label="${armed ? "Confirmar: quitar" : "Quitar"} ${esc(c.title)}">${armed ? "¿Quitar?" : "✕"}</button></span>`;
  }).join("");
  const addCard = card({
    span: 12, title: `Tus competidores <span class="muted" style="font-weight:400">(${state.competitors.length}/${MAX_COMPETITORS})</span>`,
    body: `<form class="inline-form" data-act-submit="${add}"><input class="input" type="text" placeholder="@canal o link del canal" aria-label="Canal a agregar" ${state.competitors.length >= MAX_COMPETITORS ? "disabled" : ""}><button class="btn btn-primary" type="submit" ${state.competitors.length >= MAX_COMPETITORS ? "disabled" : ""}><span class="spinner" aria-hidden="true"></span>Agregar</button></form>
      ${listChips ? `<div class="chips">${listChips}</div>` : isDemo() ? '<p class="muted">Abajo ves competidores de ejemplo.</p>' : ""}`
  });
  const head = sectionHead("Competencia", `${demoBadge()} Seguí a hasta ${MAX_COMPETITORS} canales y detectá qué les funciona.`, tools);

  if (!isDemo() && !state.competitors.length) {
    root.innerHTML = head + `<div class="grid">${addCard}${card({ span: 12, body: empty("Todavía no seguís a nadie", "Agregá canales de tu nicho con su @usuario o link. También podés agregarlos desde la sección Canal.") })}</div>`;
    return;
  }
  root.innerHTML = head + `<div class="grid">${addCard}</div>` + skeletonGrid([[12, "card"], [7, "card"], [5, "card"]]);

  let d;
  try { d = await competitorsData(); } catch (e) {
    if (ctx.alive()) root.innerHTML = head + `<div class="grid">${addCard}</div>` + errorBox(e, { retry: ctx.rerender });
    return;
  }
  if (!ctx.alive()) return;

  const items = d.list.map((x) => {
    if (!d.demo) snapshot(x.channel);
    const st = channelStats(x.channel, x.videos);
    return { ...x, st, g: growth(x.comp) };
  });

  // Mi canal (de Ajustes) para el botón «Comparar con mi canal».
  const mc = (state.config.myChannel || "").trim();
  const mine = mc ? parseInput(mc.startsWith("@") || /youtu|^UC/.test(mc) ? mc : "@" + mc) : null;
  const myRef = mine && mine.type === "channel" ? mine.ref : "";
  const cmpLink = (id) => (myRef
    ? `<a class="btn btn-ghost btn-xs" href="#canal/${encodeURIComponent(myRef)}?cmp=${encodeURIComponent(id)}">Comparar con mi canal</a>`
    : '<a class="btn btn-ghost btn-xs" href="#ajustes" title="Configurá tu canal en Ajustes">Configurar mi canal</a>');

  const table = card({
    span: 12, title: "Comparación", sub: "Crecimiento: suscriptores por mes desde que empezaste a seguirlos. Mientras no haya historial, se muestran las vistas de sus videos de los últimos 30 días. " + sourceTag(d),
    menu: [{ label: "Copiar tabla", fn: () => copyText(items.map((x) => `${x.channel.title}\t${x.channel.subs}\t${Math.round(x.st.avg20 || 0)}\t${freqLabel(x.st.perWeek)}\t${fmtPct(x.st.eng, 2)}`).join("\n")) }],
    body: `<div class="table-wrap"><table class="t"><thead><tr><th scope="col">Canal</th><th scope="col" class="n">Subs</th><th scope="col" class="n">Crecimiento</th><th scope="col" class="n">Vistas prom. (últ. 20)</th><th scope="col" class="n">Frecuencia</th><th scope="col" class="n">Engagement</th><th scope="col">Últimos 12 videos</th><th scope="col" class="n">Último video</th><th scope="col">Comparar</th></tr></thead><tbody>
      ${items.map((x) => {
        const gr = x.g ? `<span class="delta ${x.g.perMonth >= 0 ? "pos" : "neg"}">${x.g.perMonth >= 0 ? "+" : "−"}${esc(fmtCompact(Math.abs(Math.round(x.g.perMonth))))}/mes</span>` : `<span class="muted">${esc(fmtCompact(x.st.views30))} vistas 30 d</span>`;
        const spark = x.st.videos.slice(0, 12).reverse().map((v) => v.views);
        return `<tr><td><div class="t-ch">${avatar(x.channel, 32)}<a class="ch-link" href="#canal/${encodeURIComponent(x.channel.id)}">${esc(x.channel.title)}</a></div></td>
          <td class="n">${esc(x.channel.subs == null ? "Ocultos" : fmtCompact(x.channel.subs))}</td><td class="n">${gr}</td><td class="n">${esc(fmtCompact(x.st.avg20))}</td>
          <td class="n">${esc(freqLabel(x.st.perWeek))}</td><td class="n">${esc(fmtPct(x.st.eng, 2))}</td><td>${lineChart(spark, { w: 130, h: 36, label: "Vistas de los últimos 12 videos de " + x.channel.title })}</td><td class="n">${esc(x.st.lastUpload ? ago(x.st.lastUpload) : "—")}</td><td>${cmpLink(x.channel.id)}</td></tr>`;
      }).join("")}
    </tbody></table></div>${d.errors && d.errors.length ? `<p class="hint">No se pudieron cargar: ${esc(d.errors.join(", "))}.</p>` : ""}`
  });

  const all = items.flatMap((x) => x.st.videos.map((v) => ({ v, x, ratio: x.st.med > 0 ? v.views / x.st.med : null })));
  const feed = all.slice().sort((a, b) => new Date(b.v.published) - new Date(a.v.published)).slice(0, 24);
  const outs = all.filter((o) => daysSince(o.v.published) <= outPeriod && o.ratio >= 2).sort((a, b) => b.ratio - a.ratio).slice(0, 15);
  const row = (o) => `<div class="row-item">${thumb(o.v)}<div class="row-main"><a href="#video/${encodeURIComponent(o.v.id)}">${esc(o.v.title)}</a><small>${chLink(o.x.channel.id, o.x.channel.title)} · ${esc(ago(o.v.published))} · ${esc(fmtCompact(o.v.views))} vistas</small></div><div class="row-side">${medBadge(o.ratio)}</div></div>`;

  const feedCard = card({
    span: 7, title: "Últimos videos de la competencia", sub: "Del más nuevo al más viejo. El número compara cada video contra la mediana de su canal.",
    body: feed.length ? `<div class="list">${feed.map(row).join("")}</div>` : '<p class="muted">Sin videos recientes.</p>'
  });
  const outCard = card({
    span: 5, title: `Outliers de los últimos ${outPeriod} días`, sub: "Videos que superan 2× la mediana de su canal: buenas fuentes de ideas.",
    menu: outs.length ? [{ label: "Copiar como lista de ideas", fn: () => copyText(outs.map((o) => `${o.v.title} (${o.x.channel.title}, ${fmtRatio(o.ratio)})`).join("\n")) }] : null,
    body: outs.length ? `<div class="list">${outs.map(row).join("")}</div>` : empty("Sin outliers en este período", outPeriod === 30 ? "Probá con 90 días." : "Nadie superó 2× su mediana últimamente.")
  });

  const aiCtx = () => ({
    competidores: items.map((x) => ({ canal: x.channel.title, subs: x.channel.subs, vistas_prom_20: Math.round(x.st.avg20 || 0), videos_por_semana: x.st.perWeek ? +x.st.perWeek.toFixed(2) : null, engagement_pct: x.st.eng ? +x.st.eng.toFixed(2) : null, mejor_duracion: x.st.bestDur ? x.st.bestDur.label : null })),
    outliers: outs.slice(0, 12).map((o) => ({ canal: o.x.channel.title, titulo: o.v.title, veces_mediana: +o.ratio.toFixed(1), vistas: o.v.views })),
    ultimos: feed.slice(0, 15).map((o) => ({ canal: o.x.channel.title, titulo: o.v.title, vistas: o.v.views }))
  });
  const ai = aiCard({
    key: "comp:" + items.map((x) => x.channel.id).sort().join(",") + ":" + outPeriod, title: "Qué está haciendo bien la competencia",
    main: { label: "Analizar la competencia", prompt: () => buildPrompt(aiCtx(), "Analizá a estos competidores: qué están haciendo bien (con ejemplos de los datos), qué huecos dejan que yo pueda aprovechar y 5 ideas de videos concretas.", '{"lo_que_hacen_bien":["3 a 5"],"huecos":["3 a 5"],"ideas":["5 ideas de videos con título"]}') },
    context: aiCtx,
    suggestions: ["¿Quién está creciendo más rápido y por qué?", "¿Qué formato se repite en los outliers?", "¿Con qué frecuencia debería subir yo?"]
  });

  root.innerHTML = head + `<div class="grid">${addCard}${table}${feedCard}${outCard}${ai}</div>`;
}
