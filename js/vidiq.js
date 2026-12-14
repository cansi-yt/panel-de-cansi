// Cliente de vidIQ: habla con el servidor local (server/server.js), que guarda la clave
// y hace de puente con el servidor MCP de vidIQ. Normaliza las respuestas al formato del panel.
import { conn, creditsAdd } from "./store.js";
import { parseISODur } from "./util.js";

export class YtError extends Error {
  constructor(msg, kind) { super(msg); this.kind = kind; }
}

export const COST = 5; // créditos por llamada (la mayoría de las herramientas)

export async function status() {
  try {
    const r = await fetch("/api/status", { cache: "no-store" });
    const j = await r.json().catch(() => null);
    if (j && typeof j === "object" && ("ok" in j || j.kind)) return { ok: !!j.ok && r.ok, ...j };
    return { ok: false, kind: "noserver" };
  } catch (e) {
    return { ok: false, kind: "noserver" };
  }
}

// Schema de cada herramienta (lo da el servidor desde tools/list, gratis). Se usa para mandar
// solo los parámetros que la herramienta acepta.
const schemas = new Map();
export async function schema(tool) {
  if (!schemas.has(tool)) {
    schemas.set(tool, fetch("/api/tools/schema/" + tool, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.inputSchema ? j.inputSchema : null)).catch(() => null));
  }
  return schemas.get(tool);
}
async function fit(tool, args) {
  const a = clean(args);
  const s = await schema(tool);
  const props = s && s.properties;
  if (!props) return a;
  const out = {}, dropped = [];
  for (const [k, v] of Object.entries(a)) (k in props ? (out[k] = v) : dropped.push(k));
  if (dropped.length) console.warn(`[vidIQ] ${tool} no acepta: ${dropped.join(", ")} (se omiten)`);
  return out;
}

const seenRaw = new Set();
// o.cacheOnly: devuelve null si no está en la caché del servidor (no gasta créditos).
export async function call(tool, args = {}, { fresh = false, cacheOnly = false } = {}) {
  if (!conn.ok) throw new YtError("El panel no está conectado a vidIQ. Abrilo con iniciar.bat (mirá Ajustes).", "nokey");
  let res;
  try {
    res = await fetch("/api/tool/" + tool, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ args: await fit(tool, args), fresh, cacheOnly })
    });
  } catch (e) {
    throw new YtError("Se cortó la conexión con el servidor del panel. ¿Cerraste la ventana de iniciar.bat?", "network");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const kind = body.kind || "other";
    let msg = body.error || "Error " + res.status;
    if (kind === "credits") msg = "Te quedaste sin créditos de vidIQ. Se renuevan con tu plan; mientras tanto podés ver lo que está en caché.";
    throw new YtError(msg, kind === "notfound" ? "notfound" : kind);
  }
  if (body.miss) return null;
  if (!body.cached) creditsAdd(body.credits != null ? body.credits : COST);
  console.info(`[vidIQ] ${tool}`, args, body.cached ? "(caché)" : `(${body.credits != null ? body.credits : "?"} créditos)`);
  if (!seenRaw.has(tool)) { seenRaw.add(tool); console.info(`[vidIQ] respuesta cruda de ${tool}:`, body); }
  return body;
}

// Busca en la caché del servidor una respuesta parecida (mismos args indicados). Nunca gasta créditos.
export async function peek(tool, args = {}, data = null) {
  if (!conn.ok) return null;
  try {
    const r = await fetch("/api/peek/" + tool, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ args, data }) });
    const b = await r.json();
    return b && !b.miss ? b : null;
  } catch (e) { return null; }
}

function clean(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") out[k] = v;
  return out;
}

/* ---------- Normalización ---------- */
const num = (v) => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));
export const thumbFor = (id, q = "mqdefault") => `https://i.ytimg.com/vi/${id}/${q}.jpg`;

function dur(d) {
  if (typeof d === "number") return d;
  if (typeof d === "string" && /^P/.test(d)) return parseISODur(d);
  if (typeof d === "string" && /^\d+(:\d+){1,2}$/.test(d)) return d.split(":").reduce((s, x) => s * 60 + Number(x), 0);
  return null;
}

export function normVideo(x, extra = {}) {
  const id = x.videoId || x.id;
  return {
    id,
    title: x.videoTitle || x.title || "(sin título)",
    desc: x.description || "",
    channelId: x.channelId || extra.channelId || "",
    channelTitle: x.channelTitle || extra.channelTitle || "",
    published: x.videoPublishedAt || x.publishedAt || "",
    thumb: thumbFor(id),
    thumbHi: x.thumbnail || thumbFor(id, "hqdefault"),
    tags: x.videoTags || x.tags || [],
    categoryId: "",
    live: "none",
    duration: dur(x.videoDuration != null ? x.videoDuration : x.duration),
    views: num(x.viewCount) || 0,
    likes: num(x.likeCount),
    comments: num(x.commentCount),
    vphApi: num(x.vph),
    breakout: num(x.breakoutScore != null ? x.breakoutScore : x.outlierScore),
    engagementApi: num(x.engagementRate)
  };
}

export function normChannel(x) {
  const cs = x.currentStats || {};
  return {
    id: x.channelId || x.id,
    title: x.title || x.channelTitle || "(sin nombre)",
    handle: x.handle || x.customUrl || "",
    desc: x.description || "",
    thumb: x.thumbnail || x.channelThumbnail || "",
    country: x.country || "",
    created: x.publishedAt || "",
    subs: num(cs.subscribers != null ? cs.subscribers : x.subscriberCount),
    views: num(cs.views != null ? cs.views : x.viewCount) || 0,
    videoCount: num(cs.videos != null ? cs.videos : x.videoCount) || 0,
    uploads: "",
    growth: x.growth || null,
    daily: Array.isArray(x.dailyStats) ? x.dailyStats : []
  };
}

// Valores tipo "102.6K", "2.3M", "8.8K subscribers"
function compact(s) {
  const m = String(s || "").replace(/,/g, "").match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || "").toUpperCase()] || 1;
  return Math.round(parseFloat(m[1]) * mult);
}

// Parser de las listas en texto de vidiq_outliers / vidiq_similar_thumbnails.
export function parseVideoList(text) {
  const out = [];
  const blocks = String(text || "").split(/\n(?=###\s)/);
  for (const b of blocks) {
    const idm = b.match(/videoId\s+`([\w-]{11})`/) || b.match(/watch\?v=([\w-]{11})/);
    if (!idm) continue;
    const title = (b.match(/^###\s*\d+\.\s*(.+)$/m) || [])[1] || "";
    const chLine = (b.match(/\*\*Channel:\*\*\s*(.+)/) || [])[1] || "";
    const perf = (b.match(/\*\*Performance:\*\*\s*(.+)/) || [])[1] || "";
    const det = (b.match(/\*\*Details:\*\*\s*(.+)/) || [])[1] || "";
    const chParts = chLine.split("·").map((s) => s.trim());
    const subsPart = chParts.find((s) => /subscriber/i.test(s));
    const views = compact((perf.match(/([\d.,]+[KMB]?)\s*views/i) || [])[1]);
    const v = {
      videoId: idm[1],
      title: title.trim(),
      channelTitle: chParts[0] || "",
      channelId: (chLine.match(/channelId\s+`(UC[\w-]{22})`/) || [])[1] || "",
      subscriberCount: subsPart ? compact(subsPart) : null,
      channelCountry: (chParts.find((s) => /^[A-Z]{2}$/.test(s)) || ""),
      viewCount: views,
      breakoutScore: parseFloat((perf.match(/([\d.]+)x\s*breakout/i) || [])[1]),
      vph: parseFloat(String((perf.match(/([\d.,]+)\s*views\/hour/i) || [])[1] || "").replace(/,/g, "")),
      engagementRate: (() => { const e = parseFloat((perf.match(/([\d.]+)%\s*engagement/i) || [])[1]); return isNaN(e) ? null : e / 100; })(),
      publishedAt: (det.match(/published\s+(\d{4}-\d{2}-\d{2})/) || [])[1] || "",
      duration: (det.match(/·\s*(\d+:\d{2}(?::\d{2})?)\s*$/) || det.match(/(\d+:\d{2}(?::\d{2})?)/) || [])[1] || null,
      thumbnail: (b.match(/thumbnail\s+(https:\/\/\S+)/) || [])[1] || ""
    };
    out.push(v);
  }
  return out;
}

// Parser de tablas markdown (keyword research). Devuelve { seccion: [filas] }.
export function parseTables(text) {
  const out = {};
  let section = "tabla", headers = null;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    const h = line.match(/^#{2,4}\s*(.+)$/);
    if (h) { section = h[1].replace(/\s*\(\d+\)\s*$/, "").trim(); headers = null; continue; }
    if (!line.startsWith("|")) { headers = null; continue; }
    const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    if (!headers) { headers = cells; out[section] = out[section] || []; continue; }
    const row = {};
    headers.forEach((k, i) => { row[k] = cells[i]; });
    out[section].push(row);
  }
  return out;
}

export function notes(text) {
  return String(text || "").split(/\r?\n/).filter((l) => /^Note:/.test(l.trim())).map((l) => l.trim().slice(5).trim());
}

/* ---------- Llamadas de alto nivel ---------- */
const WITHIN = { 7: "thisWeek", 30: "thisMonth", 90: "threeMonths", 365: "oneYear" };
const OUT_LANGS = ["en", "es", "ko", "de", "hi", "ar", "th", "pl", "it", "ja", "fr", "tr", "ru", "pt", "uk"];

export async function outliers({ q, days, lang, short, channelIds, seedVideoId, limit = 50, sort }, o = {}) {
  const r = await call("vidiq_outliers", {
    keyword: q || undefined, seedVideoId, channelIds,
    language: OUT_LANGS.includes(lang) ? lang : undefined,
    publishedWithin: days ? WITHIN[days] : undefined,
    contentType: short ? "short" : "long", limit, sort
  }, o);
  if (!r) return null;
  return outlierRows(r);
}
export function outlierRows(r) {
  const list = Array.isArray(r.data && r.data.videos) ? r.data.videos : parseVideoList(r.text);
  const rows = list.map((x) => ({ video: normVideo(x), subs: num(x.subscriberCount), country: x.channelCountry || "" }));
  rows.cached = !!r.cached;
  return rows;
}

export async function trendingVideos({ q, region, format = "long", lang, sortBy = "recentVph", limit = 50, after }, o = {}) {
  const r = await call("vidiq_trending_videos", {
    titleQuery: q || undefined, channelCountry: region || undefined, includeUnknownCountry: region ? false : undefined,
    videoFormat: format, videoTitleLanguage: lang || "all", sortBy, limit, videoPublishedAfter: after
  }, o);
  if (!r) return null;
  const list = (r.data && r.data.videos) || [];
  return list.map((x) => ({ video: normVideo(x), subs: num(x.subscriberCount) }));
}

export function keywordResult(r) {
  if (!r) return null;
  if (r.data && !Array.isArray(r.data)) return { tables: r.data, notes: [], raw: r.text, cached: !!r.cached, credits: r.credits };
  return { tables: parseTables(r.text), notes: notes(r.text), raw: r.text, cached: !!r.cached, credits: r.credits };
}
export async function keywords(keyword, { country, mode = "research", limit = 30 } = {}, o = {}) {
  return keywordResult(await call("vidiq_keyword_research", { keyword, country, mode, limit }, o));
}
// Filas de keyword research como objetos con números: {keyword, volume, competition, overall}.
export function keywordRows(k) {
  if (!k || !k.tables) return [];
  const out = [];
  for (const [sec, rows] of Object.entries(k.tables)) {
    if (!Array.isArray(rows)) continue;
    rows.forEach((row) => {
      if (!row || !row.keyword) return;
      out.push({ keyword: String(row.keyword), volume: num(row.volume), competition: num(row.competition), overall: num(row.overall), monthly: num(row.estimatedMonthlySearch), seed: /seed/i.test(sec) });
    });
  }
  return out;
}

export async function channelStats(ref, o = {}) {
  const r = await call("vidiq_channel_stats", { channelId: ref }, o);
  if (!r) return null;
  if (!r.data || !(r.data.channelId || r.data.id)) throw new YtError("No se encontró ese canal. Revisá el link o el @usuario.", "notfound");
  return normChannel(r.data);
}

export function channelVideosResult(r) {
  const d = (r && r.data) || {};
  const extra = { channelId: d.channelId, channelTitle: d.channelTitle };
  return {
    channelId: d.channelId || "", channelTitle: d.channelTitle || "", channelThumb: d.channelThumbnail || "",
    videos: (d.videos || []).map((x) => normVideo(x, extra)), cached: !!(r && r.cached)
  };
}
export async function channelVideos(ref, { format = "long", popular = false } = {}, o = {}) {
  const r = await call("vidiq_channel_videos", { channelId: ref, videoFormat: format, popular }, o);
  return r ? channelVideosResult(r) : null;
}

export async function videosByIds(ids, o = {}) {
  const r = await call("vidiq_get_videos_by_ids", { videoIds: ids.slice(0, 50) }, o);
  if (!r) return null;
  return ((r.data && r.data.videos) || []).map((x) => normVideo(x));
}

export async function similarThumbnails({ videoId, description, days }, o = {}) {
  const r = await call("vidiq_similar_thumbnails", { videoId, description, publishedWithin: days ? WITHIN[days] : undefined, limit: 30 }, o);
  if (!r) return null;
  const list = Array.isArray(r.data && r.data.videos) ? r.data.videos : parseVideoList(r.text);
  const rows = list.map((x) => ({ video: normVideo(x), subs: num(x.subscriberCount) }));
  rows.cached = !!r.cached;
  return rows;
}

export async function titleThumbWins({ topic, changeType, lang }, o = {}) {
  const r = await call("vidiq_title_thumbnail_wins", { summary: topic || undefined, changeType, language: lang, limit: 10, sort: "views_ratio" }, o);
  return r ? { data: r.data, text: r.text, cached: !!r.cached, credits: r.credits } : null;
}

export async function scoreThumbnail({ videoId, image, title }, o = {}) {
  const r = await call("vidiq_score_thumbnail", { videoId, image, title }, o);
  return r ? { data: r.data, text: r.text, cached: !!r.cached, credits: r.credits } : null;
}

/* ---------- Herramientas del análisis profundo ---------- */
// Busca dentro de una respuesta (JSON de forma desconocida) el primer arreglo de objetos que tenga alguno de esos campos.
export function findList(data, keys, depth = 0) {
  if (!data || depth > 5) return null;
  if (Array.isArray(data)) {
    if (data.length && data.every((x) => x && typeof x === "object") && data.some((x) => keys.some((k) => k in x))) return data;
    for (const x of data) { const f = findList(x, keys, depth + 1); if (f) return f; }
    return null;
  }
  if (typeof data === "object") for (const v of Object.values(data)) { const f = findList(v, keys, depth + 1); if (f) return f; }
  return null;
}
// Primer número dentro de un campo con alguno de esos nombres.
export function findNum(data, keys, depth = 0) {
  if (!data || typeof data !== "object" || depth > 5) return null;
  for (const k of keys) if (k in data && isFinite(Number(data[k])) && data[k] !== null && data[k] !== "") return Number(data[k]);
  for (const v of Object.values(data)) { const f = findNum(v, keys, depth + 1); if (f != null) return f; }
  return null;
}

// Títulos de vidIQ: devuelve [{title, score, why}] (5 créditos).
export async function generateTitles({ videoId, title, description, type, lang, region, previousTitles, competitorTitles }, o = {}) {
  const r = await call("vidiq_generate_titles", {
    videoId, title, description: description ? description.slice(0, 5000) : undefined, numTitles: 10, type,
    language: lang || "es", regionCode: region, previousTitles: previousTitles && previousTitles.slice(0, 20).map((t) => t.slice(0, 200)),
    competitorTitles: competitorTitles && competitorTitles.length ? competitorTitles.slice(0, 20).map((t) => t.slice(0, 200)) : undefined
  }, o);
  if (!r) return null;
  let list = findList(r.data, ["title", "text", "suggestion"]);
  let titles = list ? list.map((x) => ({ title: String(x.title || x.text || x.suggestion || "").trim(), score: num(x.score != null ? x.score : x.overallScore), why: x.reason || x.rationale || x.explanation || "" })) : [];
  if (!titles.length && r.text) {
    // Texto: líneas numeradas o con viñeta, con un "score: 72" o "(72)" opcional.
    titles = r.text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(\d+[.)]|[-*•])\s+/.test(l))
      .map((l) => {
        const sc = l.match(/(?:score|puntaje)\W*(\d{1,3})/i) || l.match(/\((\d{1,3})(?:\/100)?\)\s*$/);
        const t = l.replace(/^(\d+[.)]|[-*•])\s+/, "").replace(/\*\*/g, "").replace(/[—–-]\s*(score|puntaje).*$/i, "").replace(/\((\d{1,3})(?:\/100)?\)\s*$/, "").replace(/^["“]|["”]$/g, "").trim();
        return { title: t, score: sc ? Number(sc[1]) : null, why: "" };
      }).filter((x) => x.title.length > 5 && x.title.length <= 120);
  }
  return { titles: titles.filter((x) => x.title), text: r.text, cached: !!r.cached, credits: r.credits };
}

// Puntaje de vidIQ para un título (5 créditos).
export async function scoreTitle({ title, type = "long", videoId, channelId }, o = {}) {
  const r = await call("vidiq_score_title", { title, type, videoId, channelId }, o);
  if (!r) return null;
  let score = findNum(r.data, ["score", "overallScore", "titleScore"]);
  if (score == null && r.text) { const m = r.text.match(/(?:score|puntaje)\W*(\d{1,3})/i) || r.text.match(/(\d{1,3})\s*\/\s*100/); if (m) score = Number(m[1]); }
  return { score, data: r.data, text: r.text, cached: !!r.cached, credits: r.credits };
}

// Comentarios de un video (5 créditos). Devuelve [{text, likes, replies, author}].
export async function videoComments(videoId, o = {}) {
  const r = await call("vidiq_video_comments", { videoId, order: "relevance", maxResult: 100 }, o);
  if (!r) return null;
  const list = findList(r.data, ["textDisplay", "textOriginal", "text", "comment", "topLevelComment"]) || [];
  let out = list.map((x) => {
    const c = x.topLevelComment ? (x.topLevelComment.snippet || x.topLevelComment) : x.snippet ? (x.snippet.topLevelComment ? (x.snippet.topLevelComment.snippet || x.snippet.topLevelComment) : x.snippet) : x;
    const text = String(c.textOriginal || c.textDisplay || c.text || c.comment || "").replace(/<[^>]+>/g, " ").trim();
    return { text, likes: num(c.likeCount != null ? c.likeCount : c.likes) || 0, replies: num(x.totalReplyCount != null ? x.totalReplyCount : x.replyCount) || 0, author: c.authorDisplayName || c.author || "" };
  }).filter((x) => x.text);
  if (!out.length && r.text) {
    // Texto: cada comentario en una línea con viñeta, opcionalmente con "(12 likes)".
    out = r.text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^([-*•]|\d+[.)])\s+/.test(l)).map((l) => {
      const lk = l.match(/(\d[\d.,]*)\s*likes?/i);
      return { text: l.replace(/^([-*•]|\d+[.)])\s+/, "").replace(/\*\*[^*]+\*\*:?/g, "").replace(/\(?\d[\d.,]*\s*likes?\)?/i, "").trim(), likes: lk ? Number(lk[1].replace(/[.,]/g, "")) : 0, replies: 0, author: "" };
    }).filter((x) => x.text.length > 3);
  }
  return { comments: out, text: r.text, cached: !!r.cached, credits: r.credits };
}

export async function balance() {
  const r = await call("vidiq_balance", {}, { fresh: true });
  return r.data;
}
