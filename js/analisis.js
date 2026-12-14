// Cálculos: outliers, puntaje del tema, SEO, palabras relacionadas y patrones de canal.
import { clamp, mean, median, sum, normalize, daysSince, hoursSince, arParts, isNum } from "./util.js";

export const SHORT_MAX = 180; // YouTube acepta Shorts de hasta 3 minutos.
export const isShort = (v) => isNum(v.duration) && v.duration > 0 && v.duration <= SHORT_MAX;

export const vpd = (v) => v.views / daysSince(v.published);
export const vph = (v) => (isNum(v.vphApi) && v.vphApi > 0 ? v.vphApi : v.views / hoursSince(v.published));
// Con datos de vidIQ se usa su "breakout score" (vistas contra el promedio del canal); si no, vistas ÷ subs.
export const outlierScore = (v, ch) => (isNum(v.breakout) && v.breakout > 0 ? v.breakout : ch && ch.subs > 0 ? v.views / ch.subs : null);

export function outlierTier(x) {
  if (!isNum(x)) return "none";
  if (x >= 3) return "hot";
  if (x >= 1) return "good";
  return "low";
}

export function engagement(v) {
  if (!v.views) return null;
  const l = v.likes || 0, c = v.comments || 0;
  if (v.likes == null && v.comments == null) return null;
  return ((l + c) / v.views) * 100;
}

/* ---------- Puntaje del tema ---------- */
// Demanda: vistas medianas de los resultados. Competencia: subs medianos de los canales que rankean
// y cuántos canales grandes aparecen. Bonus si canales chicos logran outliers.
export function topicScore(vids, chMap) {
  if (!vids.length) return null;
  const views = vids.map((v) => v.views);
  const chans = Array.from(new Set(vids.map((v) => v.channelId))).map((id) => chMap[id]).filter(Boolean);
  const subs = chans.map((c) => c.subs).filter(isNum);
  const medViews = median(views) || 0;
  const avgViews = mean(views) || 0;
  const medSubs = median(subs) || 0;
  const big = chans.filter((c) => c.subs >= 1000000).length;
  const bigShare = chans.length ? big / chans.length : 0;
  const outl = vids.filter((v) => { const o = outlierScore(v, chMap[v.channelId]); return isNum(o) && o >= 1; }).length / vids.length;

  const demand = clamp((Math.log10(Math.max(medViews, 1)) - 3) / 3);       // 1 k → 0, 1 M → 1
  const comp = clamp((Math.log10(Math.max(medSubs, 1)) - 3) / 3.5);        // 1 k → 0, ~3 M → 1
  const score = Math.round(100 * clamp(0.45 * demand + 0.25 * (1 - comp) + 0.15 * (1 - bigShare) + 0.15 * outl));
  const label = score >= 65 ? "Alta oportunidad" : score >= 40 ? "Oportunidad media" : "Saturado";
  const tone = score >= 65 ? "pos" : score >= 40 ? "mid" : "neg";
  return { score, label, tone, demand, comp, bigShare, outlierShare: outl, medViews, avgViews, medSubs, big, channels: chans.length };
}

/* ---------- Palabras relacionadas ---------- */
const STOP = new Set(("a al algo alguien and are as at be but by como con cual cuando de del desde donde el ella ellos en entre era es esa ese eso esta este esto for from fue ha hay he how i in is it la las le les lo los mas me mi mis muy my ni no nos o of on or para pero por porque que se ser si sin sobre son su sus te the this tiene to todo todos tu tus un una unas uno unos vs was we what why with y ya yo you your " +
  "video videos shorts short youtube parte capitulo ep episodio nuevo nueva hoy aca asi ahora mejor mejores 2024 2025 2026 vez veces cosas hice hago como hacer " +
  "durante nadie alguien tenes tiene tengo dias dia probe cada esto estos estas otra otro otros mismo siempre nunca solo sola aqui alli despues antes mientras hace quiero puedo podes debes " +
  "nuestro nuestra nuestros nuestras vuestro cosa forma manera gente pasa vas voy van todo toda todas mucho muchos mucha poco hasta mas menos vos usted ustedes ellas sera seria fue fueron eso aquello cual cuales quien").split(" "));

// Palabras significativas: n = forma normalizada (para contar), o = forma original en minúscula (para mostrar).
function words(s) {
  return String(s || "").toLowerCase().replace(/#\S+/g, " ").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)
    .map((o) => ({ o, n: normalize(o) }))
    .filter((w) => w.n.length > 2 && !STOP.has(w.n) && !/^\d+$/.test(w.n));
}
function tokens(s) { return words(s).map((w) => w.n); }

export function relatedKeywords(vids, query, max = 24) {
  const qWords = new Set(tokens(query || ""));
  const qNorm = normalize(query || "").trim();
  const counts = new Map();   // clave normalizada → puntaje
  const display = new Map();  // clave normalizada → {forma original: veces}
  const add = (k, o, w) => {
    counts.set(k, (counts.get(k) || 0) + w);
    const m = display.get(k) || {};
    m[o] = (m[o] || 0) + 1;
    display.set(k, m);
  };
  vids.forEach((v) => {
    const t = words(v.title);
    const seen = new Set();
    t.forEach((w, i) => {
      if (!qWords.has(w.n) && !seen.has(w.n)) { add(w.n, w.o, 1); seen.add(w.n); }
      const nx = t[i + 1];
      if (nx && !(qWords.has(w.n) && qWords.has(nx.n))) {
        const k = w.n + " " + nx.n;
        if (!seen.has(k)) { add(k, w.o + " " + nx.o, 1); seen.add(k); }
      }
    });
    (v.tags || []).slice(0, 25).forEach((tag) => {
      const o = tag.toLowerCase().trim(), k = normalize(o);
      if (k.length < 3 || k.length > 40 || seen.has(k) || qNorm === k) return;
      const tw = tokens(k);
      if (!tw.length || tw.every((w) => qWords.has(w))) return;
      add(k, o, 1.5); seen.add(k);
    });
  });
  const best = (k) => Object.entries(display.get(k)).sort((a, b) => b[1] - a[1])[0][0];
  return Array.from(counts.entries())
    // Las frases de dos palabras sacadas de títulos tienen que repetirse más para no meter ruido.
    .filter(([k, c]) => c >= (k.includes(" ") ? 3 : 2))
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .reduce((acc, [k, c]) => {
      // Evitar repetir una palabra suelta si ya está dentro de una frase más fuerte.
      if (!k.includes(" ") && acc.some((x) => x.n.includes(" ") && x.n.split(" ").includes(k) && x.c >= c)) return acc;
      acc.push({ n: k, k: best(k), c: Math.round(c) });
      return acc;
    }, [])
    .slice(0, max);
}

/* ---------- Puntaje SEO ---------- */
export function guessKeyword(v) {
  const t = normalize(v.title);
  const tag = (v.tags || []).find((x) => { const n = normalize(x); return n.length > 2 && t.includes(n); });
  if (tag) return tag;
  return words(v.title).slice(0, 2).map((w) => w.o).join(" ");
}

export function seoScore(v, keyword) {
  const kw = normalize(keyword || "").trim();
  const title = v.title || "", desc = v.desc || "", tags = v.tags || [];
  const nt = normalize(title), nd = normalize(desc);
  const head = nd.slice(0, 200);
  const tagChars = tags.join(",").length;
  const chapters = (desc.match(/^\s*\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s+\S/gm) || []).length;
  const hasZero = /^\s*\(?0{1,2}:00/m.test(desc);
  const hashtags = (desc.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length + (title.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length;
  const links = (desc.match(/https?:\/\/\S+/g) || []).length;
  const multiTags = tags.filter((x) => x.trim().includes(" ")).length;

  const checks = [
    { id: "len", label: "Largo del título", pts: 10, ok: title.length >= 30 && title.length <= 70, half: title.length >= 20 && title.length <= 90, detail: `${title.length} caracteres (ideal: 30 a 70)` },
    { id: "kwt", label: "Palabra clave en el título", pts: 15, ok: !!kw && nt.includes(kw), half: !!kw && kw.split(" ").some((w) => w.length > 2 && nt.includes(w)), detail: kw ? (nt.startsWith(kw) ? "Está al principio: perfecto" : "Mejor si va al principio") : "Definí una palabra clave" },
    { id: "kwd", label: "Palabra clave en la descripción", pts: 15, ok: !!kw && head.includes(kw), half: !!kw && nd.includes(kw), detail: !kw ? "Definí una palabra clave" : head.includes(kw) ? "Aparece en las primeras líneas" : nd.includes(kw) ? "Aparece, pero no al principio" : "No aparece" },
    { id: "kwg", label: "Palabra clave en los tags", pts: 10, ok: !!kw && tags.some((x) => normalize(x) === kw), half: !!kw && tags.some((x) => normalize(x).includes(kw)), detail: tags.length ? "" : "El video no tiene tags públicos" },
    { id: "ntag", label: "Cantidad de tags", pts: 10, ok: tags.length >= 5 && tags.length <= 20 && tagChars <= 500, half: tags.length >= 2, detail: `${tags.length} tags, ${tagChars} de 500 caracteres` },
    { id: "vtag", label: "Tags de frases largas", pts: 5, ok: multiTags >= 3, half: multiTags >= 1, detail: `${multiTags} tags de más de una palabra` },
    { id: "desc", label: "Largo de la descripción", pts: 10, ok: desc.length >= 250, half: desc.length >= 100, detail: `${desc.length} caracteres (ideal: 250 o más)` },
    { id: "chap", label: "Capítulos (marcas de tiempo)", pts: 10, ok: chapters >= 3 && hasZero, half: chapters >= 2, detail: chapters ? `${chapters} marcas${hasZero ? "" : ", falta la de 0:00"}` : "Sin capítulos" },
    { id: "hash", label: "Hashtags", pts: 10, ok: hashtags >= 1 && hashtags <= 5, half: hashtags > 5 && hashtags <= 15, detail: `${hashtags} hashtags (ideal: 1 a 5)` },
    { id: "link", label: "Links en la descripción", pts: 5, ok: links >= 1, half: false, detail: `${links} links` }
  ];
  let total = 0;
  checks.forEach((c) => {
    c.state = c.ok ? "ok" : c.half ? "half" : "no";
    c.got = c.ok ? c.pts : c.half ? Math.round(c.pts / 2) : 0;
    total += c.got;
  });
  const label = total >= 75 ? "Muy bien optimizado" : total >= 50 ? "Se puede mejorar" : "Poco optimizado";
  const tone = total >= 75 ? "pos" : total >= 50 ? "mid" : "neg";
  return { score: total, label, tone, checks };
}

/* ---------- Estadísticas de canal ---------- */
export const DUR_BUCKETS = [
  { k: "short", label: "Shorts (≤3 min)", test: (d) => d <= SHORT_MAX },
  { k: "3-8", label: "3 a 8 min", test: (d) => d > SHORT_MAX && d <= 480 },
  { k: "8-15", label: "8 a 15 min", test: (d) => d > 480 && d <= 900 },
  { k: "15-30", label: "15 a 30 min", test: (d) => d > 900 && d <= 1800 },
  { k: "30+", label: "Más de 30 min", test: (d) => d > 1800 }
];
export const DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
export const DAYS_LONG = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const BANDS = ["0–4 h", "4–8 h", "8–12 h", "12–16 h", "16–20 h", "20–24 h"];

export function channelStats(ch, vids) {
  vids = vids.filter((v) => v.live === "none" || !v.live);
  const byDate = vids.slice().sort((a, b) => new Date(b.published) - new Date(a.published));
  const med = median(byDate.map((v) => v.views)) || 0;
  const last20 = byDate.slice(0, 20);
  const avg20 = mean(last20.map((v) => v.views));
  let perWeek = null;
  if (byDate.length >= 2) {
    const span = (new Date(byDate[0].published) - new Date(byDate[byDate.length - 1].published)) / 86400000;
    perWeek = span > 0 ? ((byDate.length - 1) / span) * 7 : null;
  }
  const lastUpload = byDate[0] ? byDate[0].published : null;
  const eng = mean(byDate.map(engagement));
  const outliers = byDate.filter((v) => med > 0 && v.views >= 2 * med);

  // Matriz día × franja horaria (hora de Argentina).
  const grid = DAYS.map(() => BANDS.map(() => ({ n: 0, views: [] })));
  byDate.forEach((v) => {
    const p = arParts(v.published);
    const cell = grid[p.day][Math.floor(p.hour / 4)];
    cell.n++; cell.views.push(v.views);
  });
  grid.forEach((row) => row.forEach((c) => { c.med = median(c.views); c.perf = med > 0 && c.med != null ? c.med / med : null; }));
  const byDay = DAYS.map((d, i) => {
    const vs = grid[i].flatMap((c) => c.views);
    return { day: i, n: vs.length, med: median(vs) };
  });
  const bestDay = byDay.filter((d) => d.n >= 2).sort((a, b) => b.med - a.med)[0] || null;
  const byBand = BANDS.map((b, j) => {
    const vs = grid.flatMap((row) => row[j].views);
    return { band: j, n: vs.length, med: median(vs) };
  });
  const bestBand = byBand.filter((b) => b.n >= 2).sort((a, b) => b.med - a.med)[0] || null;

  const durations = DUR_BUCKETS.map((b) => {
    const vs = byDate.filter((v) => isNum(v.duration) && v.duration > 0 && b.test(v.duration));
    return { k: b.k, label: b.label, n: vs.length, med: median(vs.map((v) => v.views)) };
  }).filter((b) => b.n > 0);
  const bestDur = durations.filter((d) => d.n >= 2).sort((a, b) => b.med - a.med)[0] || null;

  const top = byDate.slice().sort((a, b) => b.views - a.views).slice(0, 6);
  const shortsShare = byDate.length ? byDate.filter(isShort).length / byDate.length : 0;
  const views30 = sum(byDate.filter((v) => daysSince(v.published) <= 30).map((v) => v.views));

  return { videos: byDate, med, avg20, perWeek, lastUpload, eng, outliers, grid, byDay, bestDay, byBand, bestBand, durations, bestDur, top, shortsShare, views30 };
}

export function freqLabel(perWeek) {
  if (!isNum(perWeek)) return "—";
  if (perWeek >= 1) return `${perWeek.toLocaleString("es-AR", { maximumFractionDigits: 1 })} por semana`;
  const perMonth = perWeek * 4.345;
  if (perMonth >= 1) return `${perMonth.toLocaleString("es-AR", { maximumFractionDigits: 1 })} por mes`;
  return "menos de 1 por mes";
}

// Crecimiento con las fotos guardadas de suscriptores (subs por mes).
export function growth(comp) {
  const s = (comp && comp.snaps) || [];
  if (s.length < 2) return null;
  const a = s[0], b = s[s.length - 1];
  const days = (b.t - a.t) / 86400000;
  if (days < 2 || !isNum(a.subs) || !isNum(b.subs)) return null;
  return { perMonth: ((b.subs - a.subs) / days) * 30, days: Math.round(days) };
}
