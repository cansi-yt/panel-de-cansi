// Capa de datos: arma cada pantalla con datos de vidIQ (o datos de ejemplo si el panel no está conectado).
import { state, isDemo } from "./store.js";
import * as vq from "./vidiq.js";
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
    return { videos: filterDuration(r.videos, p.dur), channels: r.channels, demo: true };
  }
  const rows = await vq.outliers({
    q: p.q, days: Number(p.d) || 30, lang: p.l, short: p.dur === "short", limit: 50,
    sort: p.o === "viewCount" ? "viewCount" : p.o === "date" ? "publishedAt" : undefined
  }, o);
  const vids = filterDuration(rows.map((r) => r.video), p.dur === "short" ? "any" : p.dur);
  return { videos: vids, channels: toMap(rows), demo: false };
}

// Volumen, competencia y palabras relacionadas de vidIQ (5 créditos).
export async function keywordData(q, region, o = {}) {
  if (isDemo()) return null;
  const country = region && /^[A-Z]{2}$/i.test(region) ? region.toUpperCase() : undefined;
  return vq.keywords(q, { country, limit: 30 }, o);
}

// Canal + últimos videos: channel_stats (5) + channel_videos (5).
export async function channelDetail(ref, o = {}) {
  if (isDemo()) return { ...demo.demoChannel(ref), demo: true };
  const r = vidiqRef(ref);
  const channel = await vq.channelStats(r, o);
  const list = await vq.channelVideos(channel.id, { format: "long" }, o);
  return { channel, videos: list.videos, demo: false };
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
  return { video, channel, channelVideos, demo: false };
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
  return { list, errors, demo: false };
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
  if (isDemo()) return { videos: demo.demoTrending(region, category), demo: true };
  const t = TREND_TOPICS.find((x) => x[0] === category);
  const rows = await vq.trendingVideos({ q: t && t[2] ? t[2] : undefined, region, format: format === "short" ? "short" : "long", sortBy: "recentVph", limit: 50 }, o);
  return { videos: rows.map((r) => r.video), channels: toMap(rows), demo: false };
}

export async function categories() {
  return TREND_TOPICS.slice(1).map(([id, title]) => ({ id, title }));
}

// Tendencias de nicho: lo que más rápido crece sobre un tema en los últimos 7 días.
export async function nicheTrends(q, region, o = {}) {
  if (isDemo()) return searchTopic({ q, d: "7", o: "viewCount", r: region, l: state.config.lang, dur: "any" }, o);
  const after = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const rows = await vq.trendingVideos({ q, format: "long", sortBy: "vph", limit: 30, after, lang: state.config.lang || "es" }, o);
  return { videos: rows.map((r) => r.video), channels: toMap(rows), demo: false };
}

export const channelMedian = (vids) => median(vids.map((v) => v.views)) || 0;

// Canal + últimos videos SOLO desde la caché del servidor (gratis). Devuelve null si falta algo.
export async function channelCached(ref) {
  if (isDemo()) return { ...demo.demoChannel(ref), demo: true };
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
