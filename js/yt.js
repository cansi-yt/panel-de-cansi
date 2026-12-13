// Cliente de la YouTube Data API v3 con clave de API, caché y contador de cupo.
import { state, quotaAdd, cacheGet, cacheSet } from "./store.js";
import { parseISODur } from "./util.js";

const BASE = "https://www.googleapis.com/youtube/v3/";
export const H = 3600000;
export const TTL = { search: 6 * H, channel: 6 * H, video: 6 * H, trending: 1 * H, categories: 7 * 24 * H };
export const COST = { search: 100, list: 1 };

export class YtError extends Error {
  constructor(msg, kind) { super(msg); this.kind = kind; }
}

function explain(status, body) {
  const err = (body && body.error) || {};
  const reasons = (err.errors || []).map((x) => x.reason);
  (err.details || []).forEach((d) => { if (d && d.reason) reasons.push(d.reason); });
  const msg = String(err.message || "");
  const r = reasons.join(" ") + " " + msg;
  const origin = location.origin && location.origin !== "null" ? location.origin : "este sitio";
  if (/keyInvalid|API_KEY_INVALID|API key not valid|API key expired/i.test(r)) {
    return new YtError("Tu clave de API de YouTube no es válida. Revisala en Ajustes.", "key");
  }
  if (/API_KEY_HTTP_REFERRER_BLOCKED|referer|referrer/i.test(r)) {
    return new YtError(`Tu clave de API está restringida y no acepta pedidos desde ${origin}. En Google Cloud, agregá ${origin}/* a las referencias HTTP permitidas.`, "referrer");
  }
  if (/API_KEY_SERVICE_BLOCKED/i.test(r)) {
    return new YtError("Tu clave de API no tiene permitida la YouTube Data API v3. En Google Cloud, editá la clave y agregala en «Restricciones de API».", "key");
  }
  if (/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(r)) {
    return new YtError("La YouTube Data API v3 no está activada en el proyecto de tu clave. Activala en Google Cloud → APIs y servicios → Biblioteca.", "api");
  }
  if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded|RATE_LIMIT/i.test(r)) {
    return new YtError("Se agotó el cupo gratis de hoy (10.000 unidades). Se renueva a la medianoche, hora del Pacífico (04:00 o 05:00 en Argentina). Mientras tanto podés ver lo que está en caché.", "quota");
  }
  if (status === 404 || /videoNotFound|channelNotFound|playlistNotFound|notFound/i.test(r)) {
    return new YtError("No se encontró ese canal o video. Revisá el link o el @usuario.", "notfound");
  }
  if (/invalidCategoryId|categoryNotFound|chartNotFound|invalidRegionCode/i.test(r)) {
    return new YtError("No hay tendencias para esa categoría en este país. Probá con otra.", "category");
  }
  return new YtError(`Error ${status} de YouTube${msg ? ": " + msg : "."}`, "other");
}

async function call(endpoint, params, { cost = COST.list, ttl = TTL.video, fresh = false } = {}) {
  const key = (state.config.ytKey || "").trim();
  if (!key) throw new YtError("Falta la clave de API de YouTube. Pegala en Ajustes.", "nokey");
  const qs = new URLSearchParams();
  Object.keys(params).sort().forEach((k) => {
    const v = params[k];
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  });
  const ck = endpoint + "?" + qs.toString();
  if (!fresh) {
    const hit = cacheGet(ck);
    if (hit) return hit;
  }
  qs.set("key", key);
  let res;
  try {
    res = await fetch(BASE + endpoint + "?" + qs.toString());
  } catch (e) {
    throw new YtError("No hay conexión con YouTube. Revisá internet y volvé a intentar.", "network");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status !== 403) quotaAdd(1);
    throw explain(res.status, body);
  }
  quotaAdd(cost);
  cacheSet(ck, body, ttl);
  return body;
}

const thumbOf = (s) => {
  const t = (s && s.thumbnails) || {};
  return (t.medium || t.high || t.default || {}).url || "";
};

export function normVideo(it) {
  const s = it.snippet || {}, st = it.statistics || {}, cd = it.contentDetails || {};
  return {
    id: it.id,
    title: s.title || "(sin título)",
    desc: s.description || "",
    channelId: s.channelId || "",
    channelTitle: s.channelTitle || "",
    published: s.publishedAt || "",
    thumb: thumbOf(s),
    tags: Array.isArray(s.tags) ? s.tags : [],
    categoryId: s.categoryId || "",
    live: s.liveBroadcastContent || "none",
    duration: parseISODur(cd.duration),
    views: st.viewCount != null ? Number(st.viewCount) : 0,
    likes: st.likeCount != null ? Number(st.likeCount) : null,
    comments: st.commentCount != null ? Number(st.commentCount) : null
  };
}

export function normChannel(it) {
  const s = it.snippet || {}, st = it.statistics || {}, cd = it.contentDetails || {};
  return {
    id: it.id,
    title: s.title || "(sin nombre)",
    handle: s.customUrl || "",
    desc: s.description || "",
    thumb: thumbOf(s),
    country: s.country || "",
    created: s.publishedAt || "",
    subs: st.hiddenSubscriberCount || st.subscriberCount == null ? null : Number(st.subscriberCount),
    views: Number(st.viewCount) || 0,
    videoCount: Number(st.videoCount) || 0,
    uploads: (cd.relatedPlaylists && cd.relatedPlaylists.uploads) || ""
  };
}

function chunks(a, n) { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; }

// search.list (100 unidades). Devuelve ids de videos.
export async function searchVideos(p, o = {}) {
  const body = await call("search", {
    part: "snippet", type: "video", maxResults: 50, q: p.q,
    order: p.order || "relevance", publishedAfter: p.publishedAfter,
    regionCode: p.region, relevanceLanguage: p.lang, videoDuration: p.videoDuration || "any"
  }, { cost: COST.search, ttl: TTL.search, ...o });
  return (body.items || []).map((x) => x.id && x.id.videoId).filter(Boolean);
}

export async function searchChannel(q, o = {}) {
  const body = await call("search", { part: "snippet", type: "channel", maxResults: 1, q }, { cost: COST.search, ttl: TTL.search, ...o });
  const it = (body.items || [])[0];
  return it && it.id ? it.id.channelId : null;
}

export async function videos(ids, o = {}) {
  ids = Array.from(new Set(ids.filter(Boolean)));
  const out = [];
  for (const part of chunks(ids, 50)) {
    const body = await call("videos", { part: "snippet,statistics,contentDetails", id: part.join(","), maxResults: 50 }, { ttl: TTL.video, ...o });
    (body.items || []).forEach((it) => out.push(normVideo(it)));
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  return out.sort((a, b) => order.get(a.id) - order.get(b.id));
}

export async function channels(ids, o = {}) {
  ids = Array.from(new Set(ids.filter(Boolean)));
  const out = [];
  for (const part of chunks(ids, 50)) {
    const body = await call("channels", { part: "snippet,statistics,contentDetails", id: part.join(","), maxResults: 50 }, { ttl: TTL.channel, ...o });
    (body.items || []).forEach((it) => out.push(normChannel(it)));
  }
  return out;
}

// Resuelve un canal a partir de id (UC…), @handle, user:nombre o c:nombre.
export async function channelByRef(ref, o = {}) {
  let params;
  if (/^UC[\w-]{22}$/.test(ref)) params = { id: ref };
  else if (ref.startsWith("@")) params = { forHandle: ref };
  else if (ref.startsWith("user:")) params = { forUsername: ref.slice(5) };
  else if (ref.startsWith("c:")) {
    const id = await searchChannel(ref.slice(2), o);
    if (!id) throw new YtError("No se encontró ese canal. Probá con el @usuario.", "notfound");
    params = { id };
  } else params = { forHandle: "@" + ref.replace(/^@/, "") };
  const body = await call("channels", { part: "snippet,statistics,contentDetails", ...params }, { ttl: TTL.channel, ...o });
  const it = (body.items || [])[0];
  if (!it) throw new YtError("No se encontró ese canal. Revisá el link o el @usuario.", "notfound");
  return normChannel(it);
}

export async function uploadIds(playlistId, o = {}) {
  if (!playlistId) return [];
  try {
    const body = await call("playlistItems", { part: "contentDetails", playlistId, maxResults: 50 }, { ttl: TTL.channel, ...o });
    return (body.items || []).map((x) => x.contentDetails && x.contentDetails.videoId).filter(Boolean);
  } catch (e) {
    if (e.kind === "notfound") return [];
    throw e;
  }
}

export async function trending({ region, category }, o = {}) {
  const body = await call("videos", {
    part: "snippet,statistics,contentDetails", chart: "mostPopular", regionCode: region || "AR",
    videoCategoryId: category && category !== "0" ? category : undefined, maxResults: 50, hl: "es"
  }, { ttl: TTL.trending, ...o });
  return (body.items || []).map(normVideo);
}

export async function categories(region, o = {}) {
  const body = await call("videoCategories", { part: "snippet", regionCode: region || "AR", hl: "es" }, { ttl: TTL.categories, ...o });
  return (body.items || []).filter((c) => c.snippet && c.snippet.assignable).map((c) => ({ id: c.id, title: c.snippet.title }));
}

// Llamada barata (1 unidad) para probar la clave.
export async function testKey() {
  await call("videoCategories", { part: "snippet", regionCode: "AR", hl: "es" }, { ttl: 1, fresh: true });
}
