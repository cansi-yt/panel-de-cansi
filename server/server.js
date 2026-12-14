// Servidor local de YouTube Strategy Hub.
// Sirve la página y hace de puente con el servidor MCP de vidIQ, guardando tu clave en .env
// (nunca llega al navegador). Sin dependencias: solo Node 18 o más nuevo.
//
// Uso: node server/server.js   (o doble clic en iniciar.bat)

"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ENV_FILE = path.join(ROOT, ".env");
const CACHE_FILE = path.join(__dirname, "cache.json");

/* ---------- .env ---------- */
function loadEnv() {
  const out = {};
  try {
    for (const line of fs.readFileSync(ENV_FILE, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
    }
  } catch (e) { /* sin .env */ }
  return out;
}
const env = { ...loadEnv(), ...process.env };
const PORT = Number(env.PORT) || 3000;
const MCP_URL = env.VIDIQ_MCP_URL || "https://mcp.vidiq.com/mcp";
const API_KEY = (env.VIDIQ_API_KEY || "").trim();
// Por defecto "Authorization: Bearer <clave>". Si vidIQ te indica otro encabezado, poné VIDIQ_AUTH_HEADER=Nombre-Del-Header en .env
const AUTH_HEADER = (env.VIDIQ_AUTH_HEADER || "Authorization").trim();
const OFFLINE = env.VIDIQ_OFFLINE === "1";

/* ---------- Herramientas permitidas (solo lectura) ---------- */
const H = 3600000;
const ALLOWED = {
  vidiq_balance: 0,
  vidiq_trend_categories: 24 * H,
  vidiq_keyword_research: 24 * H,
  vidiq_outliers: 12 * H,
  vidiq_trending_videos: 1 * H,
  vidiq_youtube_search: 12 * H,
  vidiq_channel_search: 24 * H,
  vidiq_channel_stats: 12 * H,
  vidiq_channel_videos: 12 * H,
  vidiq_get_channels_by_ids: 12 * H,
  vidiq_get_videos_by_ids: 12 * H,
  vidiq_video_stats: 6 * H,
  vidiq_video_comments: 24 * H,
  vidiq_similar_channels: 24 * H,
  vidiq_similar_thumbnails: 24 * H,
  vidiq_title_thumbnail_wins: 24 * H,
  vidiq_score_thumbnail: 7 * 24 * H,
  vidiq_score_title: 7 * 24 * H,
  vidiq_get_images: 24 * H,
  // Análisis profundo (solo lectura: ninguna publica, sube, edita ni borra nada).
  vidiq_generate_titles: 24 * H,
  vidiq_comment_insights: 24 * H,
  vidiq_youtube_video_idea: 24 * H
};

/* ---------- Caché en disco ---------- */
let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")) || {}; } catch (e) { cache = {}; }
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const now = Date.now();
    for (const k of Object.keys(cache)) if (now > cache[k].t + cache[k].ttl) delete cache[k];
    fs.writeFile(CACHE_FILE, JSON.stringify(cache), () => {});
  }, 300);
}
const stable = (o) => JSON.stringify(o, Object.keys(o || {}).sort());

/* ---------- Cliente MCP (Streamable HTTP) ---------- */
let sessionId = null;
let protocolVersion = "2025-06-18";
let initPromise = null;
let rpcId = 1;
let lastCall = 0;

class McpError extends Error {
  constructor(msg, kind, status) { super(msg); this.kind = kind; this.status = status; }
}

function headers() {
  const h = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": protocolVersion
  };
  if (API_KEY) h[AUTH_HEADER] = AUTH_HEADER.toLowerCase() === "authorization" ? "Bearer " + API_KEY : API_KEY;
  if (sessionId) h["Mcp-Session-Id"] = sessionId;
  return h;
}

async function readRpc(res, id) {
  const type = res.headers.get("content-type") || "";
  const text = await res.text();
  if (type.includes("text/event-stream")) {
    let found = null;
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
      if (!data) continue;
      try {
        const msg = JSON.parse(data);
        if (msg && (msg.id === id || (Array.isArray(msg) && msg.some((m) => m.id === id)))) found = Array.isArray(msg) ? msg.find((m) => m.id === id) : msg;
      } catch (e) { /* línea no JSON */ }
    }
    return found;
  }
  if (!text) return null;
  try { return JSON.parse(text); } catch (e) { throw new McpError("vidIQ respondió algo que no se pudo leer.", "other", res.status); }
}

async function post(body, { expectReply = true } = {}) {
  let res;
  try {
    res = await fetch(MCP_URL, { method: "POST", headers: headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  } catch (e) {
    throw new McpError("No se pudo conectar con vidIQ. Revisá tu conexión a internet.", "network");
  }
  const sid = res.headers.get("mcp-session-id");
  if (sid) sessionId = sid;
  if (res.status === 401 || res.status === 403) {
    const detail = ((await res.text().catch(() => "")) || "").replace(/\s+/g, " ").slice(0, 200);
    const www = res.headers.get("www-authenticate") || "";
    console.error(`[vidIQ] respuesta ${res.status}${www ? " · WWW-Authenticate: " + www.slice(0, 200) : ""}${detail ? " · " + detail : ""}`);
    console.error(`[vidIQ] clave leída de .env: ${API_KEY.length} caracteres, empieza con "${API_KEY.slice(0, 4)}…"${/\s|["']/.test(API_KEY) ? " · ¡tiene espacios o comillas!" : ""}`);
    throw new McpError("vidIQ rechazó la clave. Revisá VIDIQ_API_KEY en el archivo .env (se genera en app.vidiq.com → Account Settings → MCP).", "key", res.status);
  }
  if (res.status === 404 && sessionId && body.method !== "initialize") {
    sessionId = null; initPromise = null;
    throw new McpError("Sesión vencida", "session", 404);
  }
  if (!res.ok && res.status !== 202) {
    const t = await res.text().catch(() => "");
    throw new McpError(`vidIQ devolvió el error ${res.status}${t ? ": " + t.slice(0, 200) : ""}`, "other", res.status);
  }
  if (!expectReply) { await res.text().catch(() => {}); return null; }
  const msg = await readRpc(res, body.id);
  if (!msg) throw new McpError("vidIQ no respondió.", "other");
  if (msg.error) throw new McpError("vidIQ: " + (msg.error.message || "error"), /credit/i.test(msg.error.message || "") ? "credits" : "other");
  return msg.result;
}

function init() {
  if (!API_KEY) return Promise.reject(new McpError("Falta tu clave de vidIQ. Creá el archivo .env con VIDIQ_API_KEY=tu_clave (o usá iniciar.bat, que te la pide).", "nokey"));
  if (!initPromise) {
    initPromise = (async () => {
      sessionId = null;
      const r = await post({
        jsonrpc: "2.0", id: rpcId++, method: "initialize",
        params: { protocolVersion, capabilities: {}, clientInfo: { name: "panel-de-cansi", version: "3.0.0" } }
      });
      if (r && r.protocolVersion) protocolVersion = r.protocolVersion;
      await post({ jsonrpc: "2.0", method: "notifications/initialized" }, { expectReply: false });
      return r;
    })().catch((e) => { initPromise = null; throw e; });
  }
  return initPromise;
}

async function rpc(method, params) {
  for (let attempt = 0; attempt < 2; attempt++) {
    await init();
    try {
      return await post({ jsonrpc: "2.0", id: rpcId++, method, params });
    } catch (e) {
      if (e.kind === "session" && attempt === 0) continue;
      throw e;
    }
  }
}

// Una llamada por vez y como mucho una por segundo.
let queue = Promise.resolve();
function throttled(fn) {
  const run = queue.then(async () => {
    const wait = lastCall + 1000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    return fn();
  });
  queue = run.catch(() => {});
  return run;
}

let toolList = null;
async function listTools() {
  if (toolList) return toolList;
  const r = await rpc("tools/list", {});
  toolList = (r && r.tools) || [];
  return toolList;
}

function unpack(result) {
  const content = (result && result.content) || [];
  const text = content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  let data = result && result.structuredContent ? result.structuredContent : null;
  if (!data && text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
  return { text, data, isError: !!(result && result.isError) };
}

// Busca en la caché la respuesta más nueva de una herramienta cuyos argumentos coincidan con `args`
// (solo los que se pasan) y, si se pide, cuyo resultado tenga ciertos campos (`data`). No gasta créditos.
function peek(name, args, data) {
  const pre = name + ":";
  const same = (a, b) => String(a == null ? "" : a).toLowerCase() === String(b).toLowerCase();
  let best = null;
  for (const [k, e] of Object.entries(cache)) {
    if (!k.startsWith(pre) || Date.now() > e.t + e.ttl) continue;
    let a;
    try { a = JSON.parse(k.slice(pre.length)); } catch (err) { continue; }
    if (!Object.entries(args || {}).every(([kk, vv]) => same(a[kk], vv))) continue;
    if (data && !Object.entries(data).every(([kk, vv]) => e.v.data && same(e.v.data[kk], vv))) continue;
    if (!best || e.t > best.e.t) best = { e, a };
  }
  return best ? { ...best.e.v, args: best.a, cached: true, at: best.e.t } : { miss: true };
}

async function callTool(name, args, fresh, cacheOnly) {
  if (!(name in ALLOWED)) throw new McpError("Esa herramienta no está permitida en el panel.", "forbidden", 403);
  const ttl = ALLOWED[name];
  const key = name + ":" + stable(args || {});
  const hit = cache[key];
  if (!fresh && ttl && hit && Date.now() < hit.t + hit.ttl) return { ...hit.v, cached: true, at: hit.t };
  if (cacheOnly) return { miss: true };
  // Modo de prueba: con VIDIQ_OFFLINE=1 solo se responde desde la caché (nunca gasta créditos).
  if (OFFLINE) throw new McpError("Modo sin conexión (VIDIQ_OFFLINE): esto no está en la caché.", "offline", 503);
  const result = await throttled(() => rpc("tools/call", { name, arguments: args || {} }));
  const out = unpack(result);
  if (out.isError) {
    const kind = /credit|insufficient|balance/i.test(out.text) ? "credits" : "tool";
    throw new McpError(out.text || "vidIQ devolvió un error.", kind, 400);
  }
  const used = out.data && out.data._credits && typeof out.data._credits.used === "number" ? out.data._credits.used : null;
  const v = { text: out.text, data: out.data, credits: used };
  console.log(`[vidIQ] ${name} ${JSON.stringify(args || {}).slice(0, 120)}${used != null ? " · " + used + " créditos" : ""}`);
  if (ttl) { cache[key] = { t: Date.now(), ttl, v }; persist(); }
  return { ...v, cached: false, at: Date.now() };
}

/* ---------- HTTP ---------- */
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".md": "text/markdown; charset=utf-8"
};
const BLOCKED = /(^|[\\/])(\.env|\.git|server|node_modules)([\\/]|$)/i;

function send(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = "";
    req.on("data", (c) => { s += c; if (s.length > 2e6) { reject(new Error("too big")); req.destroy(); } });
    req.on("end", () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = decodeURIComponent(url.pathname);

  // Solo se aceptan pedidos desde esta misma página.
  if (p.startsWith("/api/")) {
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return send(res, 403, { error: "Origen no permitido", kind: "forbidden" });
    try {
      if (p === "/api/status" && req.method === "GET") {
        if (!API_KEY) return send(res, 200, { ok: false, kind: "nokey", error: "Falta tu clave de vidIQ en el archivo .env." });
        let tools;
        try { tools = await listTools(); }
        catch (e) { return send(res, 200, { ok: false, kind: e.kind || "other", error: e.message }); }
        let balance = null;
        try { balance = (await callTool("vidiq_balance", {}, true)).data; } catch (e) { /* sin balance */ }
        return send(res, 200, { ok: true, tools: tools.map((t) => t.name).filter((n) => n in ALLOWED), balance });
      }
      const sm = p.match(/^\/api\/tools\/schema\/([a-z_]+)$/);
      if (sm && req.method === "GET") {
        if (!API_KEY) return send(res, 200, { ok: false, kind: "nokey" });
        if (!(sm[1] in ALLOWED)) return send(res, 403, { error: "Esa herramienta no está permitida en el panel.", kind: "forbidden" });
        const t = (await listTools()).find((x) => x.name === sm[1]);
        if (!t) return send(res, 404, { error: "vidIQ no tiene esa herramienta en tu plan.", kind: "notfound" });
        return send(res, 200, { name: t.name, description: t.description || "", inputSchema: t.inputSchema || {} });
      }
      const m = p.match(/^\/api\/tool\/([a-z_]+)$/);
      if (m && req.method === "POST") {
        const body = await readBody(req);
        const r = await callTool(m[1], body.args || {}, !!body.fresh, !!body.cacheOnly);
        return send(res, 200, r);
      }
      const pm = p.match(/^\/api\/peek\/([a-z_]+)$/);
      if (pm && req.method === "POST") {
        if (!(pm[1] in ALLOWED)) return send(res, 403, { error: "Esa herramienta no está permitida en el panel.", kind: "forbidden" });
        const body = await readBody(req);
        return send(res, 200, peek(pm[1], body.args || {}, body.data || null));
      }
      if (p === "/api/cache/clear" && req.method === "POST") {
        cache = {}; persist();
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: "No existe", kind: "notfound" });
    } catch (e) {
      console.error("[vidIQ] error:", e.message);
      return send(res, e.status && e.status >= 400 && e.status < 600 ? e.status : 502, { error: e.message, kind: e.kind || "other" });
    }
  }

  // Archivos estáticos
  let rel = p === "/" ? "/index.html" : p;
  const file = path.resolve(ROOT, "." + rel);
  if (!file.startsWith(ROOT) || BLOCKED.test(path.relative(ROOT, file))) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("No encontrado"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(buf);
  });
});

/* ---------- Diagnóstico: node server/server.js --test ---------- */
// Hace solo el "initialize" contra vidIQ y muestra la respuesta, sin mostrar nunca la clave.
async function testConnection() {
  const hide = (t) => (API_KEY ? String(t).split(API_KEY).join("<clave>") : String(t));
  console.log("\n  Prueba de conexión con vidIQ");
  console.log("  URL: " + MCP_URL);
  console.log(`  Clave: ${API_KEY ? API_KEY.length + " caracteres, empieza con \"" + API_KEY.slice(0, 4) + "\"" : "FALTA (no hay VIDIQ_API_KEY en .env)"}`);
  console.log(`  Encabezado: ${AUTH_HEADER}: ${AUTH_HEADER.toLowerCase() === "authorization" ? "Bearer <clave>" : "<clave>"}`);
  if (!API_KEY) return 1;
  try {
    const res = await fetch(MCP_URL, {
      method: "POST", headers: headers(), signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion, capabilities: {}, clientInfo: { name: "panel-de-cansi", version: "3.0.0" } } })
    });
    const body = await res.text().catch(() => "");
    console.log("\n  Código HTTP: " + res.status + " " + res.statusText);
    console.log("  WWW-Authenticate: " + hide(res.headers.get("www-authenticate") || "(no vino)"));
    console.log("  Content-Type: " + (res.headers.get("content-type") || "(no vino)"));
    console.log("  Cuerpo (primeros 300 caracteres):\n  " + hide(body.slice(0, 300)).replace(/\n/g, "\n  "));
    console.log(res.ok ? "\n  ✓ vidIQ aceptó la conexión.\n" : "\n  ✗ vidIQ no aceptó la conexión.\n");
    return res.ok ? 0 : 1;
  } catch (e) {
    console.log("\n  No se pudo conectar: " + hide(e.message) + "\n");
    return 1;
  }
}
if (process.argv.includes("--test")) {
  testConnection().then((code) => process.exit(code));
} else server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  YouTube Strategy Hub en http://localhost:${PORT}`);
  console.log(API_KEY ? "  Clave de vidIQ cargada desde .env ✓" : "  ⚠ Falta VIDIQ_API_KEY en .env: el panel va a mostrar datos de ejemplo.");
  console.log("  Para cortar: Ctrl+C\n");
});
server.on("error", (e) => {
  if (e.code === "EADDRINUSE") console.error(`El puerto ${PORT} está ocupado. Cerrá la otra ventana del panel o poné PORT=3001 en .env.`);
  else console.error(e);
  process.exit(1);
});
