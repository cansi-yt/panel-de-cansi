// Inicio: insight principal, tendencias de hoy, competidores y búsquedas recientes.
import { esc, fmtCompact, fmtInt, fmtRatio, ago } from "../util.js";
import { state, isDemo, quotaUsed, creditsLeft, conn, hasYouTube } from "../store.js";
import { trending, competitorsData } from "../data.js";
import { vph, channelStats } from "../analisis.js";
import { sectionHead, card, skeleton, errorBox, kpi, demoBadge, avatar, thumb, medBadge, empty } from "../ui.js";
import { searchHash } from "./buscar.js";
import { regionName } from "./ajustes.js";

export async function render(root, r, ctx) {
  const region = state.config.region;
  const today = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  const savedCount = Object.values(state.saved).reduce((a, l) => a + l.length, 0);
  const used = quotaUsed();

  const head = sectionHead("Inicio", `${demoBadge()} ${esc(today.charAt(0).toUpperCase() + today.slice(1))} · ${esc(regionName(region))}`,
    `<a class="btn btn-ghost" href="#tendencias">Tendencias</a><a class="btn btn-primary" href="#buscar">Buscar un tema</a>`);

  const recentChips = state.recent.length
    ? `<div class="chips">${state.recent.map((x) => `<a class="chip" href="${esc(searchHash(x.q))}">${esc(x.q)}<small>${esc(ago(x.at).replace("hace ", ""))}</small></a>`).join("")}</div>`
    : '<p class="muted">Todavía no buscaste nada. Probá con el buscador de arriba.</p>';
  const topics = state.saved.topics.length
    ? `<div class="chips">${state.saved.topics.map((t) => `<a class="chip" href="${esc(searchHash(t.q, t.params || {}))}">★ ${esc(t.q)}</a>`).join("")}</div>` : "";

  root.innerHTML = head + `<div class="grid">
    <section class="card span-8 hero" id="hero"><div class="card-body">${skeleton("card")}</div></section>
    ${card({
      span: 4, title: "Tu actividad",
      body: `<div class="kpi-row">
        ${kpi("Créditos vidIQ", creditsLeft() == null ? "—" : fmtInt(creditsLeft()), { sub: `quedan · ${fmtInt(used)} usados hoy` })}
        ${kpi("Cupo YouTube", hasYouTube() ? fmtInt(conn.yt.quota.used) : "—", { sub: hasYouTube() ? `de ${fmtInt(conn.yt.quota.limit)} unidades hoy` : '<a href="#ajustes">conectar</a>' })}
        ${kpi("Competidores", fmtInt(state.competitors.length), { sub: '<a href="#competencia">ver</a>' })}
        ${kpi("Guardados", fmtInt(savedCount), { sub: '<a href="#guardados">ver</a>' })}
        ${kpi("Búsquedas", fmtInt(state.recent.length), { sub: "recientes" })}
      </div>`
    })}
    <section class="card span-7" id="trendCard"><div class="card-head"><div class="card-titles"><h2 class="card-title">Tendencias de hoy en ${esc(regionName(region))}</h2><p class="card-sub">Lo que más rápido está sumando vistas.</p></div><a class="btn btn-ghost btn-sm" href="#tendencias">Ver todas</a></div><div class="card-body">${skeleton("card", 2)}</div></section>
    <section class="card span-5" id="compCard"><div class="card-head"><div class="card-titles"><h2 class="card-title">Tus competidores</h2><p class="card-sub">Su último video, comparado con su mediana.</p></div><a class="btn btn-ghost btn-sm" href="#competencia">Ver todo</a></div><div class="card-body">${skeleton("card", 2)}</div></section>
    ${card({ span: 12, title: "Búsquedas recientes", body: recentChips + (topics ? `<p class="card-sub">Temas guardados</p>${topics}` : "") })}
  </div>`;

  const [tr, cp] = await Promise.allSettled([
    trending(region, "0"),
    isDemo() || state.competitors.length ? competitorsData() : Promise.resolve({ list: [], demo: false })
  ]);
  if (!ctx.alive()) return;

  // Tendencias
  const tBody = document.querySelector("#trendCard .card-body");
  let trendVids = [];
  if (tr.status === "fulfilled") {
    trendVids = tr.value.videos.slice().sort((a, b) => vph(b) - vph(a)).slice(0, 6);
    tBody.innerHTML = trendVids.length ? `<div class="list">${trendVids.map((v) => `<div class="row-item">${thumb(v)}<div class="row-main"><a href="#video/${encodeURIComponent(v.id)}">${esc(v.title)}</a><small>${esc(v.channelTitle)} · ${esc(ago(v.published))}</small></div><div class="row-side"><b>${esc(fmtCompact(Math.round(vph(v))))}/h</b><small class="muted">${esc(fmtCompact(v.views))} vistas</small></div></div>`).join("")}</div>` : '<p class="muted">Sin tendencias.</p>';
  } else tBody.innerHTML = errorBox(tr.reason, { retry: ctx.rerender });

  // Competidores
  const cBody = document.querySelector("#compCard .card-body");
  let bestOut = null;
  if (cp.status === "fulfilled") {
    const list = cp.value.list;
    if (!list.length) {
      cBody.innerHTML = empty("Sin competidores", 'Agregalos en <a href="#competencia">Competencia</a> para ver acá su último video.');
    } else {
      cBody.innerHTML = `<div class="list">${list.map((x) => {
        const st = channelStats(x.channel, x.videos);
        st.videos.slice(0, 10).forEach((v) => {
          const ratio = st.med ? v.views / st.med : 0;
          if (!bestOut || ratio > bestOut.ratio) bestOut = { v, ratio, ch: x.channel };
        });
        const last = st.videos[0];
        return `<div class="row-item">${avatar(x.channel, 40)}<div class="row-main"><a href="#canal/${encodeURIComponent(x.channel.id)}" class="ch-link"><b>${esc(x.channel.title)}</b></a>${last ? `<a href="#video/${encodeURIComponent(last.id)}">${esc(last.title)}</a><small>${esc(ago(last.published))} · ${esc(fmtCompact(last.views))} vistas</small>` : "<small>Sin videos</small>"}</div><div class="row-side">${last ? medBadge(st.med ? last.views / st.med : null) : ""}</div></div>`;
      }).join("")}</div>`;
    }
  } else cBody.innerHTML = errorBox(cp.reason, { retry: ctx.rerender });

  // Insight principal
  const hero = document.getElementById("hero");
  if (bestOut && bestOut.ratio >= 1.5) {
    hero.innerHTML = `<div class="card-body"><div class="hero-eyebrow">Outlier de tu competencia</div>
      <p class="hero-big">${esc(fmtRatio(bestOut.ratio))}</p>
      <p class="hero-title"><a href="#video/${encodeURIComponent(bestOut.v.id)}">${esc(bestOut.v.title)}</a></p>
      <p class="muted">${esc(bestOut.ch.title)} sacó ${esc(fmtCompact(bestOut.v.views))} vistas, ${esc(fmtRatio(bestOut.ratio))} su mediana, ${esc(ago(bestOut.v.published))}. Es una buena pista de qué quiere ver tu audiencia.</p>
      <a class="btn btn-light" href="#video/${encodeURIComponent(bestOut.v.id)}">Analizar este video</a></div>`;
  } else if (trendVids.length) {
    const v = trendVids[0];
    hero.innerHTML = `<div class="card-body"><div class="hero-eyebrow">El video que más rápido crece hoy</div>
      <p class="hero-big">${esc(fmtCompact(Math.round(vph(v))))}<span style="font-size:.4em;font-weight:500"> vistas/hora</span></p>
      <p class="hero-title"><a href="#video/${encodeURIComponent(v.id)}">${esc(v.title)}</a></p>
      <p class="muted">${esc(v.channelTitle)} · ${esc(fmtCompact(v.views))} vistas ${esc(ago(v.published))}.</p>
      <a class="btn btn-light" href="#video/${encodeURIComponent(v.id)}">Analizar este video</a></div>`;
  } else {
    hero.innerHTML = `<div class="card-body"><div class="hero-eyebrow">Empezá por acá</div><p class="hero-title">Buscá un tema y te decimos si hay oportunidad, quién compite y qué títulos funcionan.</p><a class="btn btn-light" href="#buscar">Buscar un tema</a></div>`;
  }
}
