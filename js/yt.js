// Cliente de la YouTube Data API v3 (gratis, con cupo diario). Todas las llamadas pasan por el
// servidor local (/api/yt/...), que guarda la clave: el navegador nunca la ve.
// Devuelve videos y canales en EXACTAMENTE el mismo formato que vidIQ (normVideo / normChannel).
import * as vq from "./vidiq.js";
import { conn } from "./store.js";
import { parseInput } from "./util.js";
export { YtError } from "./vidiq.js";

export const hasYt = () => !!(conn.yt && conn.yt.ok);

// Suma unidades y si todo vino de caché, para el indicador de cada tarjeta.
export const newMeta = () => ({ source: "youtube", units: 0, cached: true });

export async function callYt(endpoint, params = {}, { fresh = false, meta = null } = {}) {
  let res;
  try {
    res = await fetch("/api/yt/" + endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ params, fresh })
    });
  } catch (e) {
    throw new vq.YtError("Se cortó la conexión con el servidor del panel. ¿Cerraste la ventana de iniciar.bat?", "network");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new vq.YtError(body.error || "Error de YouTube " + res.status, body.kind || "other");
  if (body.quota && conn.yt) conn.yt.quota = body.quota;
  if (meta) { meta.units += body.units || 0; if (!body.cached) meta.cached = false; }
  console.info(`[YouTube] ${endpoint}`, body.cached ? "(caché)" : `(${body.units} unidad${body.units === 1 ? "" : "es"})`);
  return body.data || {};
}

/* ---------- Normalización al formato común ---------- */
const best = (th) => (th && (th.high || th.medium || th.default || {}).url) || "";
export function fromYtVideo(it) {
  const sn = it.snippet || {}, st = it.statistics || {}, cd = it.contentDetails || {};
  const v = vq.normVideo({
    id: it.id, title: sn.title, description: sn.description, channelId: sn.channelId, channelTitle: sn.channelTitle,
    publishedAt: sn.publishedAt, thumbnail: best(sn.thumbnails), tags: sn.tags || [], duration: cd.duration,
    viewCount: st.viewCount, likeCount: st.likeCount, commentCount: st.commentCount
  });
  v.categoryId = sn.categoryId || "";
  v.live = sn.liveBroadcastContent || "none";
  return v;
}
export function fromYtChannel(it) {
  const sn = it.snippet || {}, st = it.statistics || {}, cd = it.contentDetails || {};
  const ch = vq.normChannel({
    id: it.id, title: sn.title, customUrl: sn.customUrl, description: sn.description, thumbnail: best(sn.thumbnails),
    country: sn.country, publishedAt: sn.publishedAt,
    subscriberCount: st.hiddenSubscriberCount ? null : st.subscriberCount, viewCount: st.viewCount, videoCount: st.videoCount
  });
  ch.uploads = (cd.relatedPlaylists && cd.relatedPlaylists.uploads) || "";
  return ch;
}

/* ---------- Llamadas ---------- */
// Videos por ID, en lotes de 50 (1 unidad por lote). Respeta el orden pedido.
export async function videosByIds(ids, o = {}) {
  const list = Array.from(new Set((ids || []).filter(Boolean)));
  const out = new Map();
  for (let i = 0; i < list.length; i += 50) {
    const d = await callYt("videos", { part: "snippet,statistics,contentDetails", id: list.slice(i, i + 50).join(","), maxResults: 50 }, o);
    (d.items || []).forEach((it) => out.set(it.id, fromYtVideo(it)));
  }
  return list.map((id) => out.get(id)).filter(Boolean);
}

// Canales por ID, en lotes de 50 (1 unidad por lote).
export async function channelsByIds(ids, o = {}) {
  const list = Array.from(new Set((ids || []).filter(Boolean)));
  const out = {};
  for (let i = 0; i < list.length; i += 50) {
    const d = await callYt("channels", { part: "snippet,statistics,contentDetails", id: list.slice(i, i + 50).join(","), maxResults: 50 }, o);
    (d.items || []).forEach((it) => { out[it.id] = fromYtChannel(it); });
  }
  return out;
}

// Canal por referencia: UC…, @handle, user:nombre, c:nombre o un link (1 unidad).
export async function ytChannelByRef(ref, o = {}) {
  let r = String(ref || "").trim();
  if (/youtu/.test(r)) { const p = parseInput(r); if (p && p.type === "channel") r = p.ref; }
  let params;
  if (/^UC[\w-]{22}$/.test(r)) params = { id: r };
  else if (r.startsWith("user:")) params = { forUsername: r.slice(5) };
  else params = { forHandle: "@" + r.replace(/^(c:|@)/, "") };
  const d = await callYt("channels", { part: "snippet,statistics,contentDetails", ...params }, o);
  const it = (d.items || [])[0];
  if (!it) throw new vq.YtError("No se encontró ese canal. Revisá el link o el @usuario.", "notfound");
  return fromYtChannel(it);
}

// Últimos videos de un canal: playlist de subidas (1) + videos (1).
export async function channelUploads(channelId, max = 50, o = {}, uploads = "") {
  const pl = uploads || (/^UC/.test(channelId) ? "UU" + channelId.slice(2) : "");
  if (!pl) return [];
  const d = await callYt("playlistItems", { part: "contentDetails", playlistId: pl, maxResults: Math.min(50, max) }, o);
  const ids = (d.items || []).map((it) => it.contentDetails && it.contentDetails.videoId).filter(Boolean);
  return videosByIds(ids, o);
}

const DUR = { short: "short", medium: "medium", long: "long" };
// Búsqueda de videos: search (100) + videos (1) + canales para los subs (1).
export async function searchVideos({ q, days = 30, order = "relevance", region, lang, duration, max = 50 }, o = {}) {
  const now = new Date();
  // Se redondea al comienzo del día (UTC) para que la búsqueda pueda salir de la caché.
  const after = days ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Number(days) * 86400000).toISOString() : undefined;
  const d = await callYt("search", {
    part: "snippet", type: "video", q, maxResults: Math.min(50, max), order: ["date", "viewCount", "relevance", "rating"].includes(order) ? order : "relevance",
    publishedAfter: after, regionCode: region, relevanceLanguage: lang, videoDuration: DUR[duration] || undefined
  }, o);
  const ids = (d.items || []).map((it) => it.id && it.id.videoId).filter(Boolean);
  const videos = await videosByIds(ids, o);
  const channels = await channelsByIds(videos.map((v) => v.channelId), o);
  return { videos, channels };
}

// Lo más popular del país (1 unidad, caché 1 h).
export async function mostPopular(region, categoryId, max = 50, o = {}) {
  const d = await callYt("videos", {
    part: "snippet,statistics,contentDetails", chart: "mostPopular", regionCode: region || "AR",
    videoCategoryId: categoryId && categoryId !== "0" ? categoryId : undefined, maxResults: Math.min(50, max)
  }, o);
  return (d.items || []).map(fromYtVideo);
}

// Categorías de YouTube del país (1 unidad, caché 7 días). Solo las que se pueden asignar a videos.
export async function categories(region, o = {}) {
  const d = await callYt("videoCategories", { part: "snippet", regionCode: region || "AR", hl: "es" }, o);
  return (d.items || []).filter((it) => it.snippet && it.snippet.assignable).map((it) => ({ id: it.id, title: it.snippet.title }));
}

// Comentarios más relevantes de un video (1 unidad, caché 12 h). Mismo formato que vidiq.videoComments.
export async function comments(videoId, max = 100, o = {}) {
  const meta = o.meta || newMeta();
  const d = await callYt("commentThreads", { part: "snippet", videoId, order: "relevance", maxResults: Math.min(100, max), textFormat: "plainText" }, { ...o, meta });
  const list = (d.items || []).map((it) => {
    const c = (it.snippet && it.snippet.topLevelComment && it.snippet.topLevelComment.snippet) || {};
    return { text: String(c.textOriginal || c.textDisplay || "").trim(), likes: Number(c.likeCount) || 0, replies: Number(it.snippet.totalReplyCount) || 0, author: c.authorDisplayName || "" };
  }).filter((x) => x.text);
  return { comments: list, text: "", cached: meta.cached, credits: 0, units: meta.units, source: "youtube" };
}

/* ---------- Compatibilidad (las vistas importan esto) ---------- */
// Con YouTube conectado sale gratis; si no, usa vidIQ (5 créditos).
export async function channelByRef(ref, o = {}) {
  if (hasYt()) return ytChannelByRef(ref, o);
  const { vidiqRef } = await import("./data.js");
  return vq.channelStats(vidiqRef(ref), o);
}

export async function testKey() {
  const s = await vq.status();
  if (!s.ok && !(s.yt && s.yt.ok)) throw new vq.YtError(s.error || "El panel no está conectado.", s.kind || "nokey");
  return s;
}
