// Capa de datos: arma cada pantalla con llamadas a la API (o datos de ejemplo si no hay clave).
import { state, isDemo } from "./store.js";
import * as yt from "./yt.js";
import * as demo from "./demo.js";
import { isShort } from "./analisis.js";
import { median } from "./util.js";

const dayMs = 86400000;

function filterDuration(vids, dur) {
  if (dur === "short") return vids.filter(isShort);
  if (dur === "long") return vids.filter((v) => !isShort(v));
  return vids;
}
const notLive = (v) => !v.live || v.live === "none";

// Búsqueda de tema: search (100) + videos (1) + channels (1).
export async function searchTopic(p, o = {}) {
  if (isDemo()) {
    const r = demo.demoSearch(p.q, p);
    return { videos: filterDuration(r.videos, p.dur), channels: r.channels, demo: true };
  }
  const days = Number(p.d) || 30;
  // Redondeado al inicio del día (UTC) para que la misma búsqueda use la caché.
  const now = new Date();
  const after = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - days * dayMs);
  const ids = await yt.searchVideos({
    q: p.q, order: p.o, region: p.r, lang: p.l,
    publishedAfter: after.toISOString(),
    videoDuration: p.dur === "short" ? "short" : "any"
  }, o);
  const vids = filterDuration((await yt.videos(ids, o)).filter(notLive), p.dur);
  const chans = await yt.channels(vids.map((v) => v.channelId), o);
  return { videos: vids, channels: Object.fromEntries(chans.map((c) => [c.id, c])), demo: false };
}

// Canal + últimos 50 videos: channels (1) + playlistItems (1) + videos (1).
export async function channelDetail(ref, o = {}) {
  if (isDemo()) return { ...demo.demoChannel(ref), demo: true };
  const channel = await yt.channelByRef(ref, o);
  const ids = await yt.uploadIds(channel.uploads, o);
  const videos = (await yt.videos(ids, o)).filter(notLive);
  return { channel, videos, demo: false };
}

// Video + su canal + últimos videos del canal (para la mediana).
export async function videoDetail(id, o = {}) {
  if (isDemo()) {
    const v = demo.DEMO_INDEX.get(id);
    if (v) {
      const d = demo.demoChannel(v.channelId);
      return { video: v, channel: d.channel, channelVideos: d.videos.concat(d.videos.some((x) => x.id === v.id) ? [] : [v]), demo: true };
    }
    return { ...demo.demoVideo(), demo: true };
  }
  const [video] = await yt.videos([id], o);
  if (!video) throw new yt.YtError("No se encontró ese video. Puede ser privado, estar borrado o el link estar mal.", "notfound");
  const [channel] = await yt.channels([video.channelId], o);
  let channelVideos = [];
  if (channel && channel.uploads) {
    const ids = await yt.uploadIds(channel.uploads, o);
    channelVideos = (await yt.videos(ids, o)).filter(notLive);
  }
  return { video, channel: channel || null, channelVideos, demo: false };
}

// Competidores: un channels.list para todos + playlistItems y videos por cada uno.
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
  const chans = await yt.channels(state.competitors.map((c) => c.id), o);
  const list = [];
  const errors = [];
  for (const ch of chans) {
    try {
      const ids = await yt.uploadIds(ch.uploads, o);
      const vids = (await yt.videos(ids, o)).filter(notLive);
      list.push({ channel: ch, videos: vids, comp: state.competitors.find((c) => c.id === ch.id) });
    } catch (e) {
      if (e.kind === "quota" || e.kind === "key" || e.kind === "nokey") throw e;
      errors.push(ch.title);
    }
  }
  return { list, errors, demo: false };
}

export async function trending(region, category, o = {}) {
  if (isDemo()) return { videos: demo.demoTrending(region, category), demo: true };
  return { videos: (await yt.trending({ region, category }, o)).filter(notLive), demo: false };
}

export async function categories(region) {
  if (isDemo()) return demo.DEMO_CATEGORIES.slice(1);
  try { return await yt.categories(region); } catch (e) { return demo.DEMO_CATEGORIES.slice(1); }
}

// Tendencias de nicho: búsqueda de los últimos 7 días ordenada por vistas.
export async function nicheTrends(q, region, o = {}) {
  return searchTopic({ q, d: "7", o: "viewCount", r: region, l: state.config.lang, dur: "any" }, o);
}

export const channelMedian = (vids) => median(vids.map((v) => v.views)) || 0;
