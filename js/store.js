// Estado persistente (localStorage), caché con vencimiento, cupo diario y copias.
import { uid, ptDay } from "./util.js";

const KEY = "panel-de-cansi-v2";
const OLD_KEY = "panel-de-cansi-v1";
const CACHE_KEY = "panel-de-cansi-cache-v2";
export const MAX_COMPETITORS = 10;
export const DEFAULT_MODEL = "gemini-flash-latest";
export const QUOTA_LIMIT = 0; // ya no se usa: vidIQ funciona con créditos

function defaults() {
  return {
    config: { ytKey: "", geminiKey: "", model: DEFAULT_MODEL, region: "AR", lang: "es", myChannel: "" },
    ficha: { nombre: "", nicho: "", audiencia: "", pilares: "", objetivos: "" },
    search: { d: "30", o: "relevance", dur: "any", view: "cards" },
    competitors: [],
    saved: { videos: [], channels: [], topics: [], ideas: [] },
    recent: [],
    ai: {},
    measures: [],
    quota: { day: ptDay(), used: 0 }
  };
}

function migrateV1(old, base) {
  // Trae la ficha, las ideas y la clave de Gemini de la primera versión del panel.
  if (old.config) {
    if (old.config.geminiKey) base.config.geminiKey = old.config.geminiKey;
    if (old.config.model) base.config.model = old.config.model;
  }
  if (old.ficha) {
    const f = old.ficha;
    base.ficha = {
      nombre: f.nombre || "", nicho: f.nicho || "",
      audiencia: [f.audiencia, f.propuesta ? "Propuesta de valor: " + f.propuesta : ""].filter(Boolean).join("\n"),
      pilares: f.pilares || "", objetivos: f.objetivos || ""
    };
  }
  const STAGES = ["Idea", "Guion", "Grabación", "Edición", "Programado", "Publicado"];
  if (Array.isArray(old.ideas)) {
    base.saved.ideas = old.ideas.filter((i) => i && i.text).map((i) => {
      const notes = [];
      if (i.pilar) notes.push("Pilar: " + i.pilar);
      if (i.prio) notes.push("Prioridad: " + i.prio);
      if (STAGES[i.stage || 0]) notes.push("Etapa: " + STAGES[i.stage || 0]);
      const d = i.dev && i.dev.data;
      if (d && Array.isArray(d.titulos)) notes.push("Títulos: " + d.titulos.join(" / "));
      if (d && d.gancho) notes.push("Gancho: " + d.gancho);
      return { id: String(i.id || uid()), text: i.text, notes: notes.join("\n"), at: i.created || Date.now() };
    });
  }
  return base;
}

function load() {
  const base = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      const old = localStorage.getItem(OLD_KEY);
      return old ? migrateV1(JSON.parse(old), base) : base;
    }
    const s = JSON.parse(raw) || {};
    return {
      config: { ...base.config, ...(s.config || {}) },
      ficha: { ...base.ficha, ...(s.ficha || {}) },
      search: { ...base.search, ...(s.search || {}) },
      competitors: Array.isArray(s.competitors) ? s.competitors.slice(0, MAX_COMPETITORS) : [],
      saved: {
        videos: Array.isArray(s.saved?.videos) ? s.saved.videos : [],
        channels: Array.isArray(s.saved?.channels) ? s.saved.channels : [],
        topics: Array.isArray(s.saved?.topics) ? s.saved.topics : [],
        ideas: Array.isArray(s.saved?.ideas) ? s.saved.ideas : []
      },
      recent: Array.isArray(s.recent) ? s.recent.slice(0, 12) : [],
      ai: s.ai && typeof s.ai === "object" ? s.ai : {},
      measures: Array.isArray(s.measures) ? s.measures.slice(0, 50) : [],
      quota: s.quota && s.quota.day ? s.quota : base.quota
    };
  } catch (e) {
    return base;
  }
}

export const state = load();

let saveWarned = false;
export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    if (!saveWarned) {
      saveWarned = true;
      import("./util.js").then((u) => u.toast("No se pudo guardar en este navegador (¿sin espacio o en modo privado?)."));
    }
    return false;
  }
}
save();

// Conexión con vidIQ (la decide app.js al arrancar, preguntándole al servidor local).
// conn.ok = vidIQ conectado; conn.yt = estado de la YouTube Data API (gratis).
export const conn = { ok: false, kind: "noserver", error: "", balance: null, tools: [], yt: { ok: false, kind: "noserver", error: "", quota: { used: 0, limit: 10000 } } };
export const hasVidiq = () => conn.ok;
export const hasYouTube = () => !!(conn.yt && conn.yt.ok);
export const hasYtKey = () => conn.ok || hasYouTube();
// Datos de ejemplo solo si no hay ninguna de las dos fuentes.
export const isDemo = () => !conn.ok && !hasYouTube();

/* ---------- Créditos de vidIQ usados hoy ---------- */
function rollQuota() {
  const day = ptDay();
  if (state.quota.day !== day) state.quota = { day, used: 0 };
}
export function creditsAdd(n) {
  rollQuota(); state.quota.used += n; save();
  if (conn.balance && typeof conn.balance.totalCredits === "number") conn.balance.totalCredits = Math.max(0, conn.balance.totalCredits - n);
}
export const quotaAdd = creditsAdd;
export function quotaUsed() { rollQuota(); return state.quota.used; }
export function creditsLeft() { return conn.balance && typeof conn.balance.totalCredits === "number" ? conn.balance.totalCredits : null; }

/* ---------- Caché ---------- */
let cache = {};
try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") || {}; } catch (e) { cache = {}; }

function persistCache() {
  for (let i = 0; i < 6; i++) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); return; } catch (e) {
      // Sin espacio: tirar la mitad más vieja y reintentar.
      const keys = Object.keys(cache).sort((a, b) => cache[a].t - cache[b].t);
      if (!keys.length) return;
      keys.slice(0, Math.ceil(keys.length / 2)).forEach((k) => delete cache[k]);
    }
  }
}

export function cacheGet(k) {
  const e = cache[k];
  if (!e) return null;
  if (Date.now() > e.t + e.ttl) { delete cache[k]; return null; }
  return e.v;
}
export function cacheAge(k) { const e = cache[k]; return e ? e.t : 0; }
export function cacheSet(k, v, ttl) {
  const now = Date.now();
  Object.keys(cache).forEach((key) => { if (now > cache[key].t + cache[key].ttl) delete cache[key]; });
  cache[k] = { t: now, ttl, v };
  persistCache();
}
export function cacheClear() { cache = {}; try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* nada */ } }
export function cacheSize() { return Object.keys(cache).length; }

/* ---------- Búsquedas recientes ---------- */
export function addRecent(q) {
  const k = q.trim().toLowerCase();
  state.recent = [{ q: q.trim(), at: Date.now() }].concat(state.recent.filter((r) => r.q.toLowerCase() !== k)).slice(0, 12);
  save();
}

/* ---------- Guardados ---------- */
const SAVED_KEY = { videos: "id", channels: "id", topics: "q", ideas: "id" };
export function isSaved(kind, key) {
  const f = SAVED_KEY[kind];
  return state.saved[kind].some((x) => String(x[f]).toLowerCase() === String(key).toLowerCase());
}
export function toggleSaved(kind, item) {
  const f = SAVED_KEY[kind];
  if (isSaved(kind, item[f])) {
    state.saved[kind] = state.saved[kind].filter((x) => String(x[f]).toLowerCase() !== String(item[f]).toLowerCase());
    save();
    return false;
  }
  state.saved[kind].unshift({ ...item, notes: item.notes || "", at: Date.now() });
  save();
  return true;
}
export function removeSaved(kind, key) {
  const f = SAVED_KEY[kind];
  state.saved[kind] = state.saved[kind].filter((x) => String(x[f]) !== String(key));
  save();
}
export function setNotes(kind, key, notes) {
  const f = SAVED_KEY[kind];
  const it = state.saved[kind].find((x) => String(x[f]) === String(key));
  if (it) { it.notes = notes; save(); }
}
export function addIdea(text, notes) {
  state.saved.ideas.unshift({ id: uid(), text, notes: notes || "", at: Date.now() });
  save();
}

/* ---------- Competidores ---------- */
export function isCompetitor(id) { return state.competitors.some((c) => c.id === id); }
export function addCompetitor(ch) {
  if (isCompetitor(ch.id)) return "dup";
  if (state.competitors.length >= MAX_COMPETITORS) return "full";
  state.competitors.push({ id: ch.id, title: ch.title, handle: ch.handle || "", thumb: ch.thumb || "", addedAt: Date.now(), snaps: [] });
  snapshot(ch);
  save();
  return "ok";
}
export function removeCompetitor(id) {
  state.competitors = state.competitors.filter((c) => c.id !== id);
  save();
}
// Guarda una foto de los suscriptores para estimar crecimiento con el tiempo.
export function snapshot(ch) {
  const c = state.competitors.find((x) => x.id === ch.id);
  if (!c || ch.subs == null) return;
  c.title = ch.title; c.thumb = ch.thumb || c.thumb; c.handle = ch.handle || c.handle;
  const last = c.snaps[c.snaps.length - 1];
  if (!last || Date.now() - last.t > 20 * 3600000) {
    c.snaps.push({ t: Date.now(), subs: ch.subs, views: ch.views });
    if (c.snaps.length > 90) c.snaps.shift();
    save();
  }
}

/* ---------- Mediciones de relanzamiento ---------- */
// Guarda las vistas por hora de un video antes de cambiarle título o miniatura, para comparar después.
export function addMeasure(v, vphNow) {
  state.measures = [{ id: v.id, title: v.title, channelId: v.channelId || "", vph: vphNow, at: Date.now() }].concat(state.measures.filter((m) => m.id !== v.id)).slice(0, 50);
  save();
}
export function getMeasure(id) { return state.measures.find((m) => m.id === id) || null; }
export function removeMeasure(id) { state.measures = state.measures.filter((m) => m.id !== id); save(); }

/* ---------- Resultados de IA ---------- */
export function aiGet(k) { return state.ai[k] || null; }
export function aiSet(k, v) {
  state.ai[k] = { ...v, at: Date.now() };
  const keys = Object.keys(state.ai).sort((a, b) => state.ai[b].at - state.ai[a].at);
  keys.slice(40).forEach((x) => delete state.ai[x]);
  save();
}

/* ---------- Copias de seguridad ---------- */
export function backupData() {
  return {
    app: "panel-de-cansi", version: 2, exportedAt: new Date().toISOString(),
    ficha: state.ficha, competitors: state.competitors, saved: state.saved,
    recent: state.recent, ai: state.ai, measures: state.measures,
    prefs: { region: state.config.region, lang: state.config.lang, myChannel: state.config.myChannel, model: state.config.model }
  };
}

export function restoreData(d) {
  if (!d || d.app !== "panel-de-cansi") throw new Error("formato");
  if (d.version === 1 || (!d.version && Array.isArray(d.ideas))) {
    const m = migrateV1(d, defaults());
    state.ficha = m.ficha;
    state.saved.ideas = m.saved.ideas.concat(state.saved.ideas.filter((x) => !m.saved.ideas.some((y) => y.id === x.id)));
    save();
    return;
  }
  if (d.ficha && typeof d.ficha === "object") state.ficha = { ...defaults().ficha, ...d.ficha };
  if (Array.isArray(d.competitors)) {
    state.competitors = d.competitors.filter((c) => c && typeof c.id === "string").slice(0, MAX_COMPETITORS)
      .map((c) => ({ id: c.id, title: String(c.title || ""), handle: String(c.handle || ""), thumb: String(c.thumb || ""), addedAt: +c.addedAt || Date.now(), snaps: Array.isArray(c.snaps) ? c.snaps : [] }));
  }
  if (d.saved && typeof d.saved === "object") {
    ["videos", "channels", "topics", "ideas"].forEach((k) => { if (Array.isArray(d.saved[k])) state.saved[k] = d.saved[k].filter((x) => x && typeof x === "object"); });
  }
  if (Array.isArray(d.recent)) state.recent = d.recent.slice(0, 12);
  if (d.ai && typeof d.ai === "object") state.ai = d.ai;
  if (Array.isArray(d.measures)) state.measures = d.measures.filter((m) => m && typeof m.id === "string").slice(0, 50);
  if (d.prefs) {
    ["region", "lang", "myChannel", "model"].forEach((k) => { if (typeof d.prefs[k] === "string" && d.prefs[k]) state.config[k] = d.prefs[k]; });
  }
  save();
}

export function resetAll() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); localStorage.removeItem(CACHE_KEY); } catch (e) { /* nada */ }
}
