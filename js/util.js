// Utilidades generales: DOM, formato, fechas, texto y detección de entradas.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

export function esc(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export const isNum = (v) => typeof v === "number" && isFinite(v);
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const sum = (a) => a.reduce((s, x) => s + (isNum(x) ? x : 0), 0);
export function mean(a) { a = a.filter(isNum); return a.length ? sum(a) / a.length : null; }
export function median(a) {
  a = a.filter(isNum).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const nf0 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nfc = new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 });

export const fmtInt = (v) => (isNum(v) ? nf0.format(v) : "—");
export const fmtCompact = (v) => (isNum(v) ? (Math.abs(v) < 10000 ? nf0.format(v) : nfc.format(v)) : "—");
export const fmtPct = (v, d = 1) => (isNum(v) ? new Intl.NumberFormat("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(v) + "%" : "—");
const nf2 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtRatio = (v) => (isNum(v) ? (v >= 100 ? nf0.format(v) : v > 0 && v < 0.1 ? nf2.format(v) : nf1.format(v)) + "×" : "—");
export const fmtDec = (v) => (isNum(v) ? nf1.format(v) : "—");

export function fmtDur(sec) {
  if (!isNum(sec)) return "—";
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function fmtDate(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d)) return "—";
  return d.toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });
}

export function ago(t) {
  if (!t) return "";
  const ms = typeof t === "number" ? t : new Date(t).getTime();
  const diff = Math.max(0, Date.now() - ms), min = Math.round(diff / 60000);
  if (min < 1) return "hace instantes";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `hace ${d} ${d === 1 ? "día" : "días"}`;
  const mo = Math.round(d / 30.4);
  if (mo < 12) return `hace ${mo} ${mo === 1 ? "mes" : "meses"}`;
  const y = Math.round(d / 365);
  return `hace ${y} ${y === 1 ? "año" : "años"}`;
}

export const hoursSince = (iso) => Math.max(1, (Date.now() - new Date(iso).getTime()) / 3600000);
export const daysSince = (iso) => Math.max(1, hoursSince(iso) / 24);

// Duración ISO 8601 (PT1H2M3S) a segundos.
export function parseISODur(s) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s || "");
  if (!m) return null;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

// Día actual en la hora del Pacífico (cuando se renueva el cupo de YouTube).
export function ptDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
}

// Fecha/hora en Argentina (UTC−3 fijo, sin horario de verano).
export function arParts(iso) {
  const d = new Date(new Date(iso).getTime() - 3 * 3600000);
  return { day: d.getUTCDay(), hour: d.getUTCHours() };
}

export function normalize(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

const VID = /^[A-Za-z0-9_-]{11}$/;
export const isVideoId = (id) => VID.test(id || "");

// Detecta si lo escrito es un video, un canal o un tema.
export function parseInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^@[\w.\-À-ÿ]{2,}$/.test(s)) return { type: "channel", ref: s };
  if (/^UC[\w-]{22}$/.test(s)) return { type: "channel", ref: s };
  let url = null;
  if (/^(https?:\/\/)?([\w-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(s)) {
    try { url = new URL(/^https?:/i.test(s) ? s : "https://" + s); } catch (e) { url = null; }
  }
  if (url) {
    const host = url.hostname.replace(/^www\.|^m\./, "");
    const parts = url.pathname.split("/").filter(Boolean);
    if (host === "youtu.be" && isVideoId(parts[0])) return { type: "video", id: parts[0] };
    const v = url.searchParams.get("v");
    if (v && isVideoId(v)) return { type: "video", id: v };
    if (["shorts", "live", "embed", "v"].includes(parts[0]) && isVideoId(parts[1])) return { type: "video", id: parts[1] };
    if (parts[0] && parts[0].startsWith("@")) return { type: "channel", ref: decodeURIComponent(parts[0]) };
    if (parts[0] === "channel" && /^UC[\w-]{22}$/.test(parts[1] || "")) return { type: "channel", ref: parts[1] };
    if (parts[0] === "user" && parts[1]) return { type: "channel", ref: "user:" + parts[1] };
    if (parts[0] === "c" && parts[1]) return { type: "channel", ref: "c:" + decodeURIComponent(parts[1]) };
  }
  return { type: "topic", q: s };
}

let toastTimer;
export function toast(msg) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-on"), 3600);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e2) { /* nada */ }
    ta.remove();
  }
  toast("Copiado al portapapeles.");
}
