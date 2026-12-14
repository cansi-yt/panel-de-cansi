// Capa de datos: arma cada pantalla. Modo híbrido:
// - Con YouTube conectado (YT_API_KEY), lo básico sale GRATIS de la YouTube Data API v3.
// - vidIQ se usa para lo exclusivo (palabras clave, outliers, puntajes…) y como respaldo si no hay YouTube.
// - Sin ninguna de las dos, datos de ejemplo.
// Cada resultado lleva su fuente: { source: "youtube" | "vidiq" | "demo", units | credits, cached }.
import { state, isDemo, hasYouTube } from "./store.js";
import * as vq from "./vidiq.js";
import * as yt from "./yt.js";
import * as demo from "./demo.js";
import { isShort } from "./analisis.js";
import { median } from "./util.js";

function filterDuration(vids, dur) {
  if (dur === "short") return vids.filter(isShort);
  if (dur === "long") return vids.filter((v) => !isShort(v));
  return vids;
}

// Convierte una referencia de canal del panel (UC…, @handle, user:x, c:x) en algo que vidIQ entiende.
export function vidiqRef(ref) {
  ref = String(ref || "").trim();
  if (/^UC[\w-]{22}$/.test(ref) || ref.startsWith("@")) return ref;
  return "@" + ref.replace(/^(user:|c:)/, "").replace(/^@/, "").replace(/\s+/g, "");
}

const toMap = (rows) => {
  const m = {};
  rows.forEach((r) => {
    if (r.video.channelId && !m[r.video.channelId]) m[r.video.channelId] = { id: r.video.channelId, title: r.video.channelTitle, subs: r.subs, thumb: "", country: r.country || "" };
  });
  return m;
};

// Búsqueda de tema: videos outlier de vidIQ sobre ese tema (5 créditos).
export async function searchTopic(p, o = {}) {
  if (isDemo()) {
    const r = demo.demoSearch(p.q, p);
    return { videos: filterDuration(r.videos, p.dur), channels: r.channels, demo: true, source: "demo" };
  }
  if (hasYouTube() && !o.vidiq) {
    // YouTube: search (100 unidades) + videos (1) + canales (1). Outlier = vistas ÷ subs del canal.
    const meta = yt.newMeta();
    const r = await yt.searchVideos({ q: p.q, days: Number(p.d) || 30, order: p.o, region: p.r, lang: p.l, duration: p.dur === "any" ? undefined : p.dur === "long" ? undefined : p.dur }, { ...o, meta });
    return { videos: filterDuration(r.videos, p.dur), channels: r.channels, demo: false, ...meta };
  }
  return vidiqOutliers(p, o);
}

// Outliers de vidIQ sobre el tema (5 créditos): videos que superan el promedio de su canal.
export async function vidiqOutliers(p, o = {}) {
  const rows = await vq.outliers({
    q: p.q, days: Number(p.d) || 30, lang: p.l, short: p.dur === "short", limit: 50,
    sort: p.o === "viewCount" ? "viewCount" : p.o === "date" ? "publishedAt" : undefined
  }, o);
  if (!rows) return null;
  const vids = filterDuration(rows.map((r) => r.video), p.dur === "short" ? "any" : p.dur);
  return { videos: vids, channels: toMap(rows), demo: false, source: "vidiq", credits: rows.cached ? 0 : 5, cached: !!rows.cached };
}

// Volumen, competencia y palabras relacionadas de vidIQ (5 créditos).
export async function keywordData(q, region, o = {}) {
  if (isDemo()) return null;
  const country = region && /^[A-Z]{2}$/i.test(region) ? region.toUpperCase() : undefined;
  return vq.keywords(q, { country, limit: 30 }, o);
}

// Canal + últimos videos: channel_stats (5) + channel_videos (5).
// Con YouTube: canal (1 unidad) + subidas (1) + videos (1). Con vidIQ: channel_stats (5) + channel_videos (5).
export async function channelDetail(ref, o = {}) {
  if (isDemo()) return { ...demo.demoChannel(ref), demo: true, source: "demo" };
  if (hasYouTube()) {
    const meta = yt.newMeta();
    const channel = await yt.ytChannelByRef(ref, { ...o, meta });
    const videos = await yt.channelUploads(channel.id, 50, { ...o, meta }, channel.uploads);
    return { channel, videos: videos.filter((v) => v.live === "none"), demo: false, ...meta };
  }
  const r = vidiqRef(ref);
  const channel = await vq.channelStats(r, o);
  const list = await vq.channelVideos(channel.id, { format: "long" }, o);
  return { channel, videos: list.videos, demo: false, source: "vidiq", credits: 10 };
}

// Video + su canal + últimos videos del canal (para la mediana): get_videos_by_ids (5) + channel_videos (5).
export async function videoDetail(id, o = {}) {
  if (isDemo()) {
    const v = demo.DEMO_INDEX.get(id);
    if (v) {
      const d = demo.demoChannel(v.channelId);
      return { video: v, channel: d.channel, channelVideos: d.videos.concat(d.videos.some((x) => x.id === v.id) ? [] : [v]), demo: true };
    }
    return { ...demo.demoVideo(), demo: true };
  }
  if (hasYouTube()) {
    // YouTube: video (1) + canal (1) + subidas del canal (1) + sus videos (1).
    const meta = yt.newMeta();
    const [video] = await yt.videosByIds([id], { ...o, meta });
    if (!video) throw new vq.YtError("No se encontró ese video. Puede ser privado, estar borrado o el link estar mal.", "notfound");
    let channel = null, channelVideos = [];
    if (video.channelId) {
      const chs = await yt.channelsByIds([video.channelId], { ...o, meta });
      channel = chs[video.channelId] || null;
      const all = await yt.channelUploads(video.channelId, 50, { ...o, meta }, channel && channel.uploads);
      // Para la mediana se comparan videos del mismo formato (Shorts con Shorts, largos con largos).
      channelVideos = all.filter((x) => x.live === "none" && isShort(x) === isShort(video));
    }
    return { video, channel, channelVideos, demo: false, ...meta };
  }
  const [video] = await vq.videosByIds([id], o);
  if (!video) throw new vq.YtError("No se encontró ese video. Puede ser privado, estar borrado o el link estar mal.", "notfound");
  let channelVideos = [], channel = null;
  if (video.channelId) {
    try {
      const list = await vq.channelVideos(video.channelId, { format: isShort(video) ? "short" : "long" }, o);
      channelVideos = list.videos;
      channel = { id: video.channelId, title: list.channelTitle || video.channelTitle, thumb: list.channelThumb, subs: null, handle: "", country: "", views: 0, videoCount: 0 };
    } catch (e) {
      if (e.kind === "credits" || e.kind === "nokey") throw e;
    }
  }
  return { video, channel, channelVideos, demo: false, source: "vidiq", credits: 10 };
}

// Competidores: channel_videos de cada uno (5 créditos por canal, queda en caché 12 h).
export async function competitorsData(o = {}) {
  if (isDemo() && !state.competitors.length) {
    return {
      list: demo.DEMO_COMPETITORS.map((c) => { const d = demo.demoChannel(c.id); return { channel: d.channel, videos: d.videos, comp: { id: c.id, snaps: [] } }; }),
      demo: true
    };
  }
  if (isDemo()) {
    return {
      list: state.competitors.map((c) => { const d = demo.demoChannel(c.id); return { channel: d.channel, videos: d.videos, comp: c }; }),
      demo: true
    };
  }
  if (!state.competitors.length) return { list: [], demo: false };
  const list = [];
  const errors = [];
  if (hasYouTube()) {
    // YouTube: canales de todos juntos (1 unidad) + subidas (1) y videos (1) de cada uno.
    const meta = yt.newMeta();
    const chs = await yt.channelsByIds(state.competitors.map((c) => c.id), { ...o, meta });
    for (const c of state.competitors) {
      try {
        const ch = chs[c.id] || { id: c.id, title: c.title, handle: c.handle || "", thumb: c.thumb, subs: null, views: 0, videoCount: 0, country: "", created: "" };
        const videos = await yt.channelUploads(c.id, 50, { ...o, meta }, ch.uploads);
        list.push({ channel: ch, videos: videos.filter((v) => v.live === "none" && !isShort(v)), comp: c });
      } catch (e) {
        if (e.kind === "quota" || e.kind === "key") throw e;
        errors.push(c.title);
      }
    }
    return { list, errors, demo: false, ...meta };
  }
  for (const c of state.competitors) {
    try {
      const r = await vq.channelVideos(c.id, { format: "long" }, o);
      const last = c.snaps && c.snaps[c.snaps.length - 1];
      const channel = { id: c.id, title: r.channelTitle || c.title, handle: c.handle || "", thumb: r.channelThumb || c.thumb, subs: last ? last.subs : null, views: last ? last.views : 0, videoCount: 0, country: "", created: "" };
      list.push({ channel, videos: r.videos, comp: c });
    } catch (e) {
      if (e.kind === "credits" || e.kind === "nokey") throw e;
      errors.push(c.title);
    }
  }
  return { list, errors, demo: false, source: "vidiq", credits: 5 * state.competitors.length };
}

// Temas para filtrar tendencias (vidIQ busca por título).
export const TREND_TOPICS = [
  ["0", "Todos los temas", ""], ["gaming", "Gaming", "gameplay juego gaming"], ["futbol", "Fútbol", "fútbol"],
  ["musica", "Música", "música canción"], ["humor", "Humor", "humor comedia"], ["tecno", "Tecnología", "tecnología celular review"],
  ["cocina", "Cocina", "receta cocina"], ["fitness", "Fitness", "entrenamiento gym"], ["plata", "Finanzas", "dinero finanzas inversiones"],
  ["educacion", "Educación", "cómo explicado"], ["vlogs", "Vlogs", "vlog"], ["belleza", "Belleza y moda", "maquillaje moda"],
  ["autos", "Autos", "autos auto"], ["viajes", "Viajes", "viaje viajar"]
];

export async function trending(region, category, o = {}, format = "long") {
  if (isDemo()) return { videos: demo.demoTrending(region, category), demo: true, source: "demo" };
  if (hasYouTube()) {
    // YouTube: lo más popular del país con su categoría real (1 unidad, caché 1 h).
    const meta = yt.newMeta();
    const videos = await yt.mostPopular(region, /^\d+$/.test(String(category)) ? category : undefined, 50, { ...o, meta });
    return { videos, channels: {}, demo: false, ...meta };
  }
  const t = TREND_TOPICS.find((x) => x[0] === category);
  const rows = await vq.trendingVideos({ q: t && t[2] ? t[2] : undefined, region, format: format === "short" ? "short" : "long", sortBy: "recentVph", limit: 50 }, o);
  return { videos: rows.map((r) => r.video), channels: toMap(rows), demo: false, source: "vidiq", credits: 5 };
}

// Con YouTube: categorías reales del país (1 unidad, caché 7 días). Con vidIQ: temas por título.
export async function categories(region) {
  if (hasYouTube()) return yt.categories(region || state.config.region);
  return TREND_TOPICS.slice(1).map(([id, title]) => ({ id, title }));
}

// Tendencias de nicho: lo que más rápido crece sobre un tema en los últimos 7 días.
export async function nicheTrends(q, region, o = {}) {
  if (isDemo() || hasYouTube()) return searchTopic({ q, d: "7", o: "viewCount", r: region, l: state.config.lang, dur: "any" }, o);
  const after = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const rows = await vq.trendingVideos({ q, format: "long", sortBy: "vph", limit: 30, after, lang: state.config.lang || "es" }, o);
  return { videos: rows.map((r) => r.video), channels: toMap(rows), demo: false, source: "vidiq", credits: 5 };
}

// Comentarios de un video: YouTube (1 unidad) o vidIQ (5 créditos).
export async function videoComments(videoId, o = {}) {
  if (hasYouTube() && !o.vidiq) return yt.comments(videoId, 100, o);
  const r = await vq.videoComments(videoId, o);
  return r ? { ...r, source: "vidiq" } : null;
}

export const channelMedian = (vids) => median(vids.map((v) => v.views)) || 0;

// Canal + últimos videos SOLO desde la caché del servidor (gratis). Devuelve null si falta algo.
export async function channelCached(ref) {
  if (isDemo()) return { ...demo.demoChannel(ref), demo: true };
  if (hasYouTube()) return channelDetail(ref); // con YouTube cuesta 3 unidades, sin créditos
  const r = vidiqRef(ref);
  const isId = /^UC[\w-]{22}$/.test(r);
  const s = (await vq.peek("vidiq_channel_stats", { channelId: r })) || (isId ? await vq.peek("vidiq_channel_stats", {}, { channelId: r }) : null);
  const id = s && s.data ? (s.data.channelId || s.data.id) : isId ? r : null;
  if (!id) return null;
  const vids = await vq.peek("vidiq_channel_videos", { channelId: id, videoFormat: "long" });
  if (!vids) return null;
  const list = vq.channelVideosResult(vids);
  const comp = state.competitors.find((c) => c.id === id);
  const snap = comp && comp.snaps && comp.snaps[comp.snaps.length - 1];
  const channel = s && s.data ? vq.normChannel(s.data)
    : { id, title: list.channelTitle || (comp && comp.title) || id, handle: (comp && comp.handle) || "", thumb: list.channelThumb, subs: snap ? snap.subs : null, views: snap ? snap.views : 0, videoCount: 0, country: "", created: "" };
  return { channel, videos: list.videos, demo: false };
}
