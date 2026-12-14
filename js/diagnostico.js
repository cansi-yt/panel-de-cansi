// Análisis profundo: reglas y puntajes PUROS (sin DOM). Todo se calcula con datos ya cargados, así que es gratis.
// Si falta un dato, las funciones devuelven null y la vista muestra "—": nunca se inventan números.
import { median, mean, isNum, clamp, normalize, hoursSince, daysSince, arParts, fmtRatio, fmtCompact, fmtPct, fmtInt, fmtDur } from "./util.js";
import { vph, engagement, isShort, relatedKeywords, DAYS_LONG, BANDS, DUR_BUCKETS } from "./analisis.js";

/* ====================================================================================
   Utilidades de texto
   ==================================================================================== */
const STOPS = new Set("a al de del el la las los lo un una unos unas y o en con por para que se su sus mi mis tu tus es son como mas the and of to in for on with is are this that vs".split(" "));
const words = (s) => normalize(s).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
const meaningful = (s) => words(s).filter((w) => w.length > 2 && !STOPS.has(w));
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// Palabras que suelen funcionar como gancho (curiosidad, resultado, emoción). Sin tildes (se compara normalizado).
const HOOK = /\b(secreto|secretos|nadie|verdad|realmente|por que|como|asi|error|errores|trampa|nunca|jamas|increible|sorpren\w*|impact\w*|clave|truco|trucos|peor|evita\w*|cuidado|deberias|probe|prueba|antes|despues|resultado|resultados|gane|perdi|ganar|perder|rapido|facil|gratis|urgente|cambio|cambia|explota\w*|mito|mitos|real|funciona|vale la pena|nadie te dice|lo que)\b/;
// Palabras de poder o emoción para el puntaje de títulos (más estrictas que el gancho).
const POWER = /\b(secreto|nadie|verdad|error|errores|trampa|nunca|increible|sorpren\w*|impact\w*|peor|mejor|cuidado|urgente|explota\w*|mito|gratis|facil|rapido|probe|real|brutal|insolito|clave|definitiv\w*|prohibid\w*|nadie te dice)\b/;

// Título "en mayúsculas": más del 60 % de sus letras son mayúsculas (algunas palabras en mayúscula están bien).
export function capsShare(title) {
  const letters = String(title || "").replace(/[^\p{L}]/gu, "");
  if (!letters.length) return 0;
  return letters.replace(/[^\p{Lu}]/gu, "").length / letters.length;
}
const hasCapsWord = (t) => /\b\p{Lu}{4,}\b/u.test(String(t || "")); // al menos una palabra de 4+ letras en mayúsculas
const hasNumber = (t) => /\d/.test(String(t || ""));
const isQuestion = (t) => /[?¿]/.test(String(t || ""));

// Posición (en palabras) de la palabra clave dentro del título; -1 si no está.
// Se ignoran artículos y preposiciones: «mueble palets» se encuentra en «un mueble con palets».
export function keywordPos(title, keyword) {
  const kw = words(keyword).filter((w) => !STOPS.has(w));
  if (!kw.length) return -1;
  const all = words(title);
  const tw = all.map((w, i) => ({ w, i })).filter((x) => !STOPS.has(x.w));
  for (let i = 0; i <= tw.length - kw.length; i++) if (kw.every((w, j) => tw[i + j].w === w)) return tw[i].i;
  return -1;
}

// Palabra clave probable de un video: un tag que aparezca en el título, o una palabra relacionada del tema
// que aparezca en el título, o las 2–3 primeras palabras con contenido (sin verbos en primera persona
// como «probé» o «construí», que no se buscan).
// Formas verbales comunes (gerundios, infinitivos, «estás», «probé») y palabras genéricas: no sirven como palabra clave.
const VERBISH = /(ando|iendo|yendo|ar|er|ir|ás|á|é|í|ó|aste|iste|amos|emos|imos)$/;
const GENERIC = new Set("plan planes millones mil miles cosas cosa forma manera vida mes meses ano anos dia dias semana semanas gente mundo hoy nuevo nueva mejor peor todo nada algo parte real verdad historia video videos minutos horas vez veces asi aca alla".split(" "));
export function bestKeyword(v, related = []) {
  const title = String(v.title || "");
  const nt = normalize(title);
  const tag = (v.tags || []).filter((x) => normalize(x).trim().length > 2 && keywordPos(title, x) >= 0).sort((a, b) => b.length - a.length)[0];
  if (tag) return tag.toLowerCase();
  const rel = related.filter((x) => normalize(x).length > 3 && nt.includes(normalize(x))).sort((a, b) => b.length - a.length)[0];
  if (rel) return rel.toLowerCase();
  const head = title.replace(/\s[|–—]\s.*$/, "").replace(/[(\[].*$/, "");
  const raw = head.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean).map((o, i) => ({ o, n: normalize(o), i }));
  const lettered = raw.filter((x) => /\p{L}{3,}/u.test(x.o));
  const capitalized = lettered.filter((x) => /^\p{Lu}/u.test(x.o) && !/^\p{Lu}+$/u.test(x.o));
  // Nombres propios y marcas: palabras con mayúscula inicial (sin ser la primera) en un título que no está en «Formato Título»,
  // o palabras con mayúsculas en el medio (iPhone, YouTube). Se suma el número que las sigue (iPhone 17).
  const titleCase = lettered.length >= 3 && capitalized.length / lettered.length > 0.6;
  const proper = raw.find((x) => x.n.length > 2 && !STOPS.has(x.n) && ((/\p{Ll}\p{Lu}/u.test(x.o)) || (!titleCase && x.i > 0 && /^\p{Lu}\p{Ll}/u.test(x.o))));
  if (proper) {
    const nx = raw[proper.i + 1];
    return (proper.o + (nx && /^\d+$/.test(nx.o) ? " " + nx.o : "")).toLowerCase();
  }
  const keep = raw.filter((x) => x.n.length > 2 && !STOPS.has(x.n) && !GENERIC.has(x.n) && !VERBISH.test(x.o.toLowerCase()) && !/^\d+$/.test(x.n));
  if (!keep.length) return words(title).filter((w) => !STOPS.has(w)).slice(0, 2).join(" ");
  const a = keep[0], b2 = keep[1];
  // Si la segunda palabra está a 1 o 2 lugares, se incluye lo del medio («mueble con palets»).
  if (b2 && b2.i - a.i <= 2) return raw.slice(a.i, b2.i + 1).map((x) => x.o).join(" ").toLowerCase();
  return a.o.toLowerCase();
}

// Días en plural para frases como «publicá los domingos».
export const dayPlural = (i) => (DAYS_LONG[i].endsWith("s") ? DAYS_LONG[i] : DAYS_LONG[i] + "s");

const jaccard = (a, b) => {
  const A = new Set(a), B = new Set(b);
  if (!A.size || !B.size) return 0;
  let n = 0; A.forEach((x) => { if (B.has(x)) n++; });
  return n / (A.size + B.size - n);
};

/* ====================================================================================
   1) Diagnóstico de un video
   ==================================================================================== */
export const EARLY_HOURS = 72; // Antes de 3 días los números todavía se mueven mucho: no se penaliza.

// Referencias del canal: medianas de los otros videos (sin el analizado).
export function baseline(v, channelVideos) {
  const others = (channelVideos || []).filter((x) => x.id !== v.id && x.views > 0);
  const likeR = (x) => (x.likes != null && x.views ? x.likes / x.views : null);
  const comR = (x) => (x.comments != null && x.views ? x.comments / x.views : null);
  return {
    n: others.length,
    medViews: median(others.map((x) => x.views)),
    // Velocidad: se compara contra los 10 videos más recientes (los viejos casi no suman vistas por hora).
    medVph: median(others.slice().sort((a, b) => new Date(b.published) - new Date(a.published)).slice(0, 10).map(vph)),
    medEng: median(others.map(engagement)),
    medLike: median(others.map(likeR)),
    medCom: median(others.map(comR)),
    // Vistas por día de los otros videos: para estimar "vistas a la misma edad".
    medVpd: median(others.map((x) => x.views / daysSince(x.published))),
    others
  };
}

// Convierte un multiplicador (1× = igual que el canal) en 0–100: 1× → 50, 2× → 75, 4× → 100, 0,5× → 25, 0,25× → 0.
export const ratioScore = (r) => (isNum(r) && r > 0 ? Math.round(100 * clamp(0.5 + Math.log2(r) / 4)) : null);

export function verdict(v, b) {
  const ageH = hoursSince(v.published);
  const early = ageH < EARLY_HOURS;
  const perf = isNum(v.breakout) && v.breakout > 0 ? v.breakout : isNum(b.medViews) && b.medViews > 0 ? v.views / b.medViews : null;
  const vel = isNum(b.medVph) && b.medVph > 0 ? vph(v) / b.medVph : null;
  const eng = engagement(v);
  const engR = isNum(eng) && isNum(b.medEng) && b.medEng > 0 ? eng / b.medEng : null;
  const likeR = v.likes != null && v.views ? v.likes / v.views : null;
  const comR = v.comments != null && v.views ? v.comments / v.views : null;

  const parts = [
    {
      k: "perf", label: "Rendimiento vs su canal", w: 0.4, ratio: perf, score: early ? null : ratioScore(perf),
      detail: perf == null ? "Falta la mediana del canal (cargá el canal)." : early ? "Todavía es temprano: no se cuenta." :
        `${fmtRatio(perf)} ${isNum(v.breakout) ? "según el breakout de vidIQ" : `la mediana de ${fmtCompact(b.medViews)} vistas`}`
    },
    {
      k: "vel", label: "Velocidad (vistas por hora)", w: 0.3, ratio: vel, score: ratioScore(vel),
      detail: vel == null ? "Falta la mediana de vistas por hora del canal." : `${fmtCompact(Math.round(vph(v)))} por hora contra ${b.medVph < 10 ? b.medVph.toLocaleString("es-AR", { maximumFractionDigits: 1 }) : fmtCompact(Math.round(b.medVph))} de mediana de sus 10 videos más recientes (${fmtRatio(vel)})${early ? ". En las primeras horas siempre es más alta." : ""}`
    },
    {
      k: "eng", label: "Engagement", w: 0.3, ratio: engR, score: ratioScore(engR),
      detail: engR == null ? "Faltan likes o comentarios." : `${fmtPct(eng, 2)} contra ${fmtPct(b.medEng, 2)} del canal (${fmtRatio(engR)})`,
      sub: `Likes/vistas ${fmtPct(likeR != null ? likeR * 100 : null, 2)} (canal ${fmtPct(b.medLike != null ? b.medLike * 100 : null, 2)}) · Comentarios/vistas ${fmtPct(comR != null ? comR * 100 : null, 3)} (canal ${fmtPct(b.medCom != null ? b.medCom * 100 : null, 3)})`
    }
  ];
  const used = parts.filter((p) => isNum(p.score));
  const wsum = used.reduce((s, p) => s + p.w, 0);
  const score = used.length ? Math.round(used.reduce((s, p) => s + p.score * p.w, 0) / wsum) : null;
  // Cortes de la etiqueta: 70+ claramente arriba de lo normal del canal; 45–69 dentro de lo esperable.
  const label = score == null ? "Sin datos suficientes" : early ? "Todavía es temprano" : score >= 70 ? "Funciona muy bien" : score >= 45 ? "Normal" : score >= 25 ? "Por debajo" : "No está funcionando";
  const tone = score == null || early ? "mid" : score >= 70 ? "pos" : score >= 45 ? "mid" : "neg";
  return { score, label, tone, parts, early, ageH, perf, vel, engR, eng, likeR, comR };
}

// Datos del título, descripción y tags que usan las reglas.
export function titleFacts(title, keyword) {
  const t = String(title || "");
  return {
    len: t.length,
    kwPos: keywordPos(t, keyword),
    num: hasNumber(t),
    hook: HOOK.test(normalize(t)),
    power: POWER.test(normalize(t)),
    caps: capsShare(t),
    meaningful: meaningful(t).length,
    question: isQuestion(t)
  };
}
export function descFacts(desc, keyword) {
  const d = String(desc || "");
  const lines = d.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const first2 = normalize(lines.slice(0, 2).join(" "));
  const kw = normalize(keyword || "").trim();
  return {
    len: d.length,
    kwTop: !!kw && first2.includes(kw),
    kwAny: !!kw && normalize(d).includes(kw),
    chapters: (d.match(/^\s*\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s+\S/gm) || []).length,
    hashtags: (d.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length,
    links: (d.match(/https?:\/\/\S+/g) || []).length
  };
}

const PRIO_W = { alta: 3, media: 2, baja: 1 };

// Causas detectadas por reglas. Cada una: {id, title, evidence, prio, action, impact}.
// opts: {keyword, st (channelStats), kw (fila de keyword research de vidIQ), bestTitle}
export function causes(v, b, d, opts = {}) {
  const out = [];
  const add = (id, prio, title, evidence, action, impact) => out.push({ id, prio, title, evidence, action, impact: impact != null ? impact : PRIO_W[prio] * 10 });
  const kw = opts.keyword || "";
  const tf = titleFacts(v.title, kw);
  const df = descFacts(v.desc, kw);
  const tags = v.tags || [];

  // --- Distribución vs contenido (cruzando rendimiento y engagement) ---
  // Umbrales: "vistas bajas" = menos de 0,7× lo normal del canal; "engagement alto" = 1,2× o más; "bajo" = menos de 0,7×.
  const perf = d.early ? d.vel : d.perf;
  if (isNum(perf) && isNum(d.engR)) {
    if (perf < 0.7 && d.engR >= 1.2) {
      add("dist", "alta", "Poca distribución: el contenido gusta, pero el empaque no atrae clics",
        `Rinde ${fmtRatio(perf)} de lo normal pero el engagement es ${fmtRatio(d.engR)} del canal.`,
        opts.bestTitle ? `Cambiá el título a «${opts.bestTitle}» y probá otra miniatura.` : "Cambiá el título y la miniatura: el video ya convence a quien lo ve.", 40);
    } else if (perf >= 1 && d.engR < 0.7) {
      add("promesa", "alta", "El empaque promete más de lo que da",
        `Rinde ${fmtRatio(perf)} de lo normal pero el engagement cae a ${fmtRatio(d.engR)} del canal.`,
        "Revisá el gancho de los primeros 30 segundos y que cumpla lo que dice el título.", 32);
    } else if (perf < 0.7 && d.engR < 0.8) {
      add("tema", "alta", "Tema flojo para tu audiencia",
        `Vistas (${fmtRatio(perf)}) y engagement (${fmtRatio(d.engR)}) por debajo del canal.`,
        "Repensá el tema o el ángulo: buscá outliers del tema antes del próximo video.", 30);
    }
  }

  // --- Título ---
  if (tf.len > 70) add("t-largo", "media", "Título demasiado largo", `${tf.len} caracteres: en celulares se corta cerca de los 60–70.`, `Acortá el título a menos de 70 caracteres (hoy tiene ${tf.len}).`, 18);
  if (kw && tf.kwPos < 0) add("t-kw", "media", "La palabra clave no está en el título", `«${kw}» no aparece en el título.`, `Poné «${kw}» al principio del título.`, 17);
  else if (kw && tf.kwPos > 3) add("t-kwpos", "baja", "La palabra clave está lejos del principio", `«${kw}» aparece recién en la palabra ${tf.kwPos + 1}.`, `Mové «${kw}» a las primeras 4 palabras del título.`, 9);
  if (!tf.num && !tf.hook) add("t-gancho", "media", "El título no tiene número ni gancho", "No promete un resultado, no genera curiosidad y no tiene cifras.", opts.bestTitle ? `Probá un título con gancho, por ejemplo: «${opts.bestTitle}».` : "Sumá un número, un resultado concreto o una pregunta al título.", 16);
  if (tf.caps > 0.6) add("t-caps", "baja", "Título todo en mayúsculas", `${Math.round(tf.caps * 100)} % de las letras en mayúscula: se lee como grito y cansa.`, "Escribí el título en minúsculas y dejá en mayúscula solo 1 o 2 palabras clave.", 8);
  if (tf.meaningful < 3) add("t-generico", "media", "Título demasiado genérico", `Solo ${tf.meaningful} palabras con contenido: no dice de qué trata ni por qué verlo.`, "Hacé el título más específico: qué va a lograr o descubrir quien lo mire.", 14);
  const twin = (b.others || []).find((x) => jaccard(meaningful(x.title), meaningful(v.title)) >= 0.6); // 60 % de palabras en común = casi el mismo título
  if (twin) add("t-repetido", "baja", "Muy parecido a otro título del canal", `Se parece a «${twin.title}».`, "Diferenciá el título de tus videos anteriores para que no compitan entre sí.", 7);

  // --- Descripción ---
  if (df.len < 200) add("d-corta", "media", "Descripción muy corta", `${df.len} caracteres (conviene 200 o más).`, "Escribí una descripción de al menos 200 caracteres con la palabra clave arriba.", 12);
  if (kw && !df.kwTop) add("d-kw", "baja", "La palabra clave no está en las 2 primeras líneas", df.kwAny ? "Aparece más abajo, donde casi nadie lee." : "No aparece en la descripción.", `Usá «${kw}» en las 2 primeras líneas de la descripción.`, 10);
  if (df.chapters < 3 && (v.duration || 0) > 240) add("d-cap", "baja", "Sin capítulos", df.chapters ? `Solo ${df.chapters} marcas de tiempo (hacen falta 3 o más, empezando en 0:00).` : "No hay marcas de tiempo.", "Agregá capítulos (0:00 Intro, …) en la descripción.", 9);
  if (!df.hashtags) add("d-hash", "baja", "Sin hashtags", "La descripción no tiene hashtags.", "Agregá 3 hashtags al final de la descripción.", 6);
  if (!df.links) add("d-link", "baja", "Sin links", "No hay links a otros videos, listas o redes.", "Sumá un link a un video relacionado o a una lista de reproducción.", 5);

  // --- Tags ---
  if (tags.length < 5) add("tags", "baja", "Pocos tags", tags.length ? `Solo ${tags.length} tags.` : "No tiene tags públicos.", "Cargá entre 10 y 15 tags, empezando por la palabra clave.", 6);
  else if (kw && !tags.some((t) => normalize(t).includes(normalize(kw)))) add("tags-kw", "baja", "Los tags no incluyen la palabra clave", `Ningún tag contiene «${kw}».`, `Agregá «${kw}» como primer tag.`, 6);

  // --- Formato y momento (según lo que mejor le funciona al canal) ---
  const st = opts.st;
  if (st) {
    const bucket = DUR_BUCKETS.find((x) => isNum(v.duration) && v.duration > 0 && x.test(v.duration));
    const mine = bucket && st.durations.find((x) => x.k === bucket.k);
    // Duración: se marca si la franja que mejor rinde tiene 1,3× más vistas medianas que la del video.
    if (st.bestDur && bucket && st.bestDur.k !== bucket.k && (!mine || !isNum(mine.med) || st.bestDur.med >= 1.3 * mine.med)) {
      add("dur", "media", "Duración fuera de lo que mejor le funciona al canal", `Dura ${fmtDur(v.duration)} (${bucket.label.toLowerCase()}); al canal le rinde más ${st.bestDur.label.toLowerCase()} (mediana ${fmtCompact(st.bestDur.med)} contra ${mine ? fmtCompact(mine.med) : "—"}).`, `Apuntá a ${st.bestDur.label.toLowerCase()} en el próximo video.`, 12);
    }
    if (v.published) {
      const p = arParts(v.published);
      const dayRow = st.byDay.find((x) => x.day === p.day);
      // Día: el mejor día tiene que rendir al menos 1,3× el día en que se publicó (con 2+ videos de muestra).
      if (st.bestDay && st.bestDay.day !== p.day && (!dayRow || !isNum(dayRow.med) || st.bestDay.med >= 1.3 * dayRow.med)) {
        add("dia", "baja", "Publicado en un día que no es el mejor del canal", `Salió un ${DAYS_LONG[p.day]}; los ${dayPlural(st.bestDay.day)} rinden una mediana de ${fmtCompact(st.bestDay.med)} vistas${dayRow && isNum(dayRow.med) ? ` contra ${fmtCompact(dayRow.med)}` : ""}.`, `Publicá los ${dayPlural(st.bestDay.day)}.`, 7);
      }
      const band = Math.floor(p.hour / 4);
      const bandRow = st.byBand.find((x) => x.band === band);
      if (st.bestBand && st.bestBand.band !== band && (!bandRow || !isNum(bandRow.med) || st.bestBand.med >= 1.3 * bandRow.med)) {
        add("hora", "baja", "Horario distinto del que mejor rinde", `Salió en la franja ${BANDS[band]} (hora de Argentina); la mejor es ${BANDS[st.bestBand.band]}.`, `Programá la publicación en la franja ${BANDS[st.bestBand.band]} (hora de Argentina).`, 6);
      }
    }
    // Frecuencia: menos de 1 video cada 2 semanas (0,5 por semana) es baja para crecer.
    if (isNum(st.perWeek) && st.perWeek < 0.5) {
      add("freq", "media", "Frecuencia de subida baja", `Sube ${(st.perWeek * 4.345).toLocaleString("es-AR", { maximumFractionDigits: 1 })} videos por mes.`, "Subí al menos 1 video por semana con un día fijo.", 11);
    } else {
      const reg = regularity(st.videos);
      // Irregular: la variación entre los días que pasan entre videos es mayor que el promedio (coeficiente > 0,9).
      if (reg && reg.cv > 0.9) add("freq-irr", "baja", "Frecuencia irregular", `Entre videos pasan de ${fmtInt(reg.min)} a ${fmtInt(reg.max)} días.`, "Elegí un día fijo de publicación y respetalo.", 7);
    }
  }

  // --- Competencia de la palabra clave (vidIQ) ---
  // vidIQ puntúa volumen y competencia de 0 a 100. Competencia 60+ con volumen 30 o menos = mucho esfuerzo para poca demanda.
  const k = opts.kw;
  if (k && isNum(k.competition) && isNum(k.volume)) {
    if (k.competition >= 60 && k.volume <= 30) add("kw-comp", "alta", "Palabra clave con mucha competencia y poca búsqueda", `«${k.keyword}»: competencia ${k.competition}/100, volumen ${k.volume}/100 (vidIQ).`, "Cambiá la palabra clave por una relacionada con más volumen y menos competencia.", 25);
    else if (k.competition >= 70) add("kw-comp2", "media", "Palabra clave muy disputada", `«${k.keyword}»: competencia ${k.competition}/100 (vidIQ).`, "Sumá un ángulo más específico (long tail) a la palabra clave.", 13);
  }

  return out.sort((a, b2) => b2.impact - a.impact);
}

// Días entre videos (los últimos 12). cv = desvío ÷ promedio.
export function regularity(videos) {
  const ds = (videos || []).map((x) => new Date(x.published).getTime()).filter(isNum).sort((a, b) => b - a).slice(0, 12);
  if (ds.length < 4) return null;
  const gaps = ds.slice(0, -1).map((t, i) => (t - ds[i + 1]) / 86400000);
  const m = mean(gaps);
  if (!m) return null;
  const sd = Math.sqrt(mean(gaps.map((g) => (g - m) ** 2)));
  return { cv: sd / m, min: Math.min(...gaps), max: Math.max(...gaps), mean: m };
}

// Las 5 acciones de mayor impacto, una por causa.
export const topActions = (list, n = 5) => list.slice(0, n).map((c) => c.action);

/* ====================================================================================
   2) Títulos: generador con plantillas y puntaje local
   ==================================================================================== */
// Puntaje 0–100: largo 40–65 (25), palabra clave en las primeras 4 palabras (25), número (15),
// palabra de poder o emoción (20), no todo en mayúsculas (10) y que no repita el texto de la miniatura (5).
export function scoreTitleLocal(title, keyword, thumbText = "") {
  const f = titleFacts(title, keyword);
  const rep = thumbText && jaccard(meaningful(thumbText), meaningful(title)) >= 0.5;
  const checks = [
    { label: "Largo de 40 a 65 caracteres", pts: 25, got: f.len >= 40 && f.len <= 65 ? 25 : f.len >= 30 && f.len <= 75 ? 12 : 0 },
    { label: "Palabra clave en las primeras 4 palabras", pts: 25, got: !keyword ? 0 : f.kwPos >= 0 && f.kwPos <= 3 ? 25 : f.kwPos >= 0 ? 12 : 0 },
    { label: "Tiene un número", pts: 15, got: f.num ? 15 : 0 },
    { label: "Palabra de poder o emoción", pts: 20, got: f.power ? 20 : f.hook ? 10 : 0 },
    { label: "No está todo en mayúsculas", pts: 10, got: f.caps <= 0.6 ? 10 : 0 },
    { label: "No repite el texto de la miniatura", pts: 5, got: rep ? 0 : 5 }
  ];
  return { score: checks.reduce((s, c) => s + c.got, 0), checks, len: f.len };
}

// Patrones de los títulos outlier del tema (cuántos llevan número, pregunta, mayúsculas, largo).
export function titlePattern(titles) {
  const t = (titles || []).filter(Boolean);
  if (!t.length) return null;
  const share = (fn) => t.filter(fn).length / t.length;
  return {
    n: t.length, num: share(hasNumber), question: share(isQuestion), caps: share(hasCapsWord),
    avgLen: Math.round(mean(t.map((x) => x.length))),
    starts: topStarts(t)
  };
}
function topStarts(titles) {
  const c = new Map();
  titles.forEach((t) => { const w = words(t)[0]; if (w && w.length > 2) c.set(w, (c.get(w) || 0) + 1); });
  return Array.from(c.entries()).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w);
}

// 10 títulos a partir de la palabra clave, el video y (si hay) los títulos outlier del tema.
export function titleIdeas(v, keyword, { outlierTitles = [], related = [], thumbText = "" } = {}) {
  const kw = (keyword || "").trim() || meaningful(v.title).slice(0, 2).join(" ");
  if (!kw) return [];
  const K = cap(kw);
  const year = new Date().getFullYear();
  const numInTitle = (String(v.title).match(/\b\d{1,3}\b/) || [])[0];
  const n = numInTitle && Number(numInTitle) <= 20 ? numInTitle : "5";
  // Una palabra relacionada (de outliers o tags) para plantillas "X vs Y" y combinaciones.
  const alt = (related.find((r) => !normalize(r).includes(normalize(kw)) && normalize(kw).indexOf(normalize(r)) < 0) || "").trim();
  // La segunda mitad del título actual (después de ":" o "|") suele ser el gancho: se reutiliza.
  const tail = (String(v.title).split(/\s[|:–—-]\s|:\s/)[1] || "").trim();
  const pat = titlePattern(outlierTitles);
  const ideas = [
    `${n} errores con ${kw} que te están costando caro`,
    `Probé ${kw} durante 30 días: esto pasó`,
    `Cómo empezar con ${kw} sin cometer errores (${year})`,
    alt ? `${K} vs ${alt}: cuál conviene en ${year}` : `${K}: lo bueno, lo malo y lo que nadie ve`,
    `Lo que nadie te dice de ${kw}`,
    `${K}: de cero a resultados en 7 días`,
    `¿Vale la pena ${kw} en ${year}?`,
    `${K} en ${year}: qué cambió y qué hacer ahora`,
    `La verdad sobre ${kw} (explicado fácil)`,
    `${n} trucos de ${kw} que casi nadie usa`
  ];
  if (tail && tail.length > 10) ideas.push(`${K}: ${tail}`);
  if (pat && pat.question >= 0.3) ideas.push(`¿Por qué ${kw} ${alt ? "y " + alt + " " : ""}está cambiando todo?`);
  if (pat && pat.starts.length && !["como", "probe"].includes(pat.starts[0])) ideas.push(`${cap(pat.starts[0])} ${kw}: lo que tenés que saber`);
  const seen = new Set([normalize(v.title)]);
  return ideas
    .map((t) => t.replace(/\s+/g, " ").trim().slice(0, 100))
    .filter((t) => { const k = normalize(t); if (seen.has(k)) return false; seen.add(k); return true; })
    .map((t) => ({ title: t, ...scoreTitleLocal(t, kw, thumbText) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}

/* ====================================================================================
   3) Hashtags, tags y descripción sugerida
   ==================================================================================== */
// Hashtag: sin espacios ni tildes, en minúsculas, solo letras y números.
export const toHashtag = (s) => "#" + normalize(s).replace(/[^a-z0-9ñ]/g, "");

// sources: listas de palabras (de outliers del tema, del canal, etc.). Devuelve 3 hashtags y 10–15 tags.
export function hashtagPlan(v, keyword, sources = [], vidiqRows = null) {
  const kw = (keyword || "").trim();
  const pool = [];
  const push = (s, from) => {
    s = String(s || "").trim().toLowerCase();
    if (s.length < 3 || s.length > 40) return;
    const k = normalize(s);
    if (pool.some((x) => normalize(x.t) === k)) return;
    pool.push({ t: s, from });
  };
  if (kw) push(kw, "Palabra clave");
  if (vidiqRows && vidiqRows.length) {
    // Con vidIQ: se ordena por "overall" (su puntaje que combina volumen y competencia).
    vidiqRows.slice().sort((a, b) => (b.overall || 0) - (a.overall || 0)).forEach((r) => push(r.keyword, "vidIQ"));
  }
  (v.tags || []).forEach((t) => push(t, "Tags del video"));
  sources.forEach((src) => (src.list || []).forEach((t) => push(t, src.from)));

  // Máximo 500 caracteres en total (límite de YouTube) y 15 tags.
  const tags = [];
  let chars = 0;
  for (const p of pool) {
    if (tags.length >= 15) break;
    if (chars + p.t.length + 1 > 500) continue;
    tags.push(p); chars += p.t.length + 1;
  }
  // Hashtags: palabra clave + los 2 tags más cortos de una o dos palabras (los largos no se usan como hashtag).
  const hashtags = [];
  const addH = (s) => { const h = toHashtag(s); if (h.length > 3 && h.length <= 26 && !hashtags.includes(h)) hashtags.push(h); };
  if (kw) addH(kw);
  tags.filter((p) => p.t.split(/\s+/).length <= 2).forEach((p) => { if (hashtags.length < 3) addH(p.t); });
  return { hashtags: hashtags.slice(0, 3), tags, chars };
}

export function suggestedDescription(v, keyword, hashtags) {
  const kw = (keyword || "").trim();
  const K = cap(kw || v.title);
  const tail = (String(v.title).split(/\s[|:–—-]\s|:\s/)[1] || "").trim();
  return [
    `${K}: ${tail ? tail.charAt(0).toLowerCase() + tail.slice(1) : "todo lo que tenés que saber"}.`,
    `En este video te muestro ${kw || "el tema"} paso a paso: [completá con lo que va a aprender quien lo mire].`,
    "",
    "Capítulos:",
    "0:00 Intro",
    "0:30 [Primer tema]",
    "2:00 [Segundo tema]",
    "4:00 [Tercer tema]",
    "6:00 Conclusión",
    "",
    "🔗 Videos y links mencionados:",
    "[link a un video relacionado o lista de reproducción]",
    "",
    (hashtags || []).join(" ")
  ].join("\n");
}

/* ====================================================================================
   4) Miniatura recomendada
   ==================================================================================== */
// Colores candidatos con mucho impacto en miniaturas. Se elige el más distinto a los de la competencia.
const ACCENTS = [
  { hex: "#FFD400", name: "amarillo" }, { hex: "#FF2E2E", name: "rojo" }, { hex: "#00E5FF", name: "celeste eléctrico" },
  { hex: "#39FF14", name: "verde neón" }, { hex: "#FF00C8", name: "magenta" }, { hex: "#FF7A00", name: "naranja" }
];
const hexRgb = (h) => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
const cdist = (a, b) => Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);

const TYPES = {
  cara: { label: "Cara con emoción", why: "Una cara expresiva es lo que más rápido se lee en miniatura.", texts: ["NO LO SABÍAS", "¿EN SERIO?", "CUIDADO", "ESTO CAMBIA TODO"] },
  resultado: { label: "Resultado o número grande", why: "El título promete un resultado: mostralo en grande.", texts: ["FUNCIONÓ", "MIRÁ ESTO", "RESULTADO REAL"] },
  antes: { label: "Antes y después", why: "El título habla de un cambio: dos mitades lo cuentan sin palabras.", texts: ["ANTES / DESPUÉS", "DE 0 A…", "MIRÁ EL CAMBIO"] },
  objeto: { label: "Objeto o producto", why: "El video gira alrededor de algo concreto: que sea el protagonista.", texts: ["¿VALE LA PENA?", "LA VERDAD", "NO LO COMPRES"] },
  comparacion: { label: "Comparación lado a lado", why: "El título enfrenta dos opciones: mostralas una al lado de la otra.", texts: ["¿CUÁL GANA?", "NO ES LO QUE CREÉS", "GANADOR"] }
};

// pattern: patrón de color de las miniaturas outlier (de la sección Miniaturas), o null.
export function thumbConcept(v, keyword, { pattern = null, outlierTitles = [] } = {}) {
  const t = normalize(v.title);
  const type = /\bvs\.?\b|\bversus\b|\bo\b.*\?|cual (es mejor|conviene|gana)/.test(t) ? "comparacion"
    : /\b(antes y despues|antes\/despues|transforma\w*|cambie mi|cambio mi|de \d+ a \d+|de cero a|me cambio)\b/.test(t) ? "antes"
      : /(\d+\s*%|\$\s*\d|\d+\s*(mil|k|usd|dolares|pesos|kg|dias))/.test(t) ? "resultado"
        : /\b(review|unboxing|probe|prueba|celular|producto|compre|setup|vale la pena)\b/.test(t) ? "objeto" : "cara";
  const T = TYPES[type];
  // Texto: el primero de la lista cuyas palabras no estén ya en el título (completa la idea, no la repite).
  const titleWords = new Set(meaningful(v.title));
  const text = T.texts.find((x) => !meaningful(x).some((w) => titleWords.has(w))) || T.texts[0];
  // Color de acento: el que más se aleja de los colores más usados por las miniaturas que mejor rinden.
  let accent = ACCENTS[0], fromData = false;
  if (pattern && pattern.colors && pattern.colors.length) {
    const comp = pattern.colors.slice(0, 5);
    accent = ACCENTS.map((a) => ({ ...a, d: Math.min(...comp.map((c) => cdist(hexRgb(a.hex), c))) })).sort((a, b) => b.d - a.d)[0];
    fromData = true;
  }
  // Fondo: oscuro si la competencia usa miniaturas claras (brillo > 55 %), claro si no.
  const bg = pattern && isNum(pattern.brightness) && pattern.brightness > 0.55 ? "#101018" : pattern ? "#F2F2F2" : "#101018";
  const textColor = bg === "#F2F2F2" ? "#101018" : "#FFFFFF";
  const words2 = text.split(/\s+/).length;
  // Composición: con texto, el sujeto va a la izquierda y el texto a la derecha arriba; sin texto, al centro.
  const layout = words2 ? "left" : "center";
  const pat = titlePattern(outlierTitles);
  return {
    type, label: T.label, why: T.why, text, words: words2,
    palette: { bg, accent: accent.hex, accentName: accent.name, text: textColor, fromData },
    layout,
    composition: layout === "left"
      ? "Sujeto grande a la izquierda (ocupa casi la mitad), texto arriba a la derecha y la esquina inferior derecha libre para la duración."
      : "Sujeto al centro, fondo simple y la esquina inferior derecha libre para la duración.",
    note: pat ? `En los outliers del tema: ${Math.round(pat.num * 100)} % usa números en el título y ${Math.round(pat.caps * 100)} % alguna palabra en mayúsculas.` : ""
  };
}

/* ====================================================================================
   6) Comparar canales
   ==================================================================================== */
export function channelProfile(ch, st) {
  const vids = st.videos;
  const titles = vids.map((x) => x.title);
  const share = (fn) => (titles.length ? titles.filter(fn).length / titles.length : null);
  const last20 = vids.slice(0, 20);
  return {
    ch, st,
    subs: isNum(ch && ch.subs) ? ch.subs : null,
    avg20: mean(last20.map((x) => x.views)),
    med20: median(last20.map((x) => x.views)),
    perWeek: st.perWeek,
    eng: st.eng,
    bestDur: st.bestDur ? st.bestDur.label : null,
    bestDay: st.bestDay ? dayPlural(st.bestDay.day) : null,
    bestBand: st.bestBand ? BANDS[st.bestBand.band] : null,
    outlierShare: vids.length ? st.outliers.length / vids.length : null,
    titleLen: titles.length ? Math.round(mean(titles.map((t) => t.length))) : null,
    numShare: share(hasNumber),
    qShare: share(isQuestion),
    capsShare: share(hasCapsWord),
    keywords: relatedKeywords(vids, "", 40)
  };
}

// Rendimiento relativo de un rasgo dentro del mismo canal: mediana de vistas de los que lo tienen ÷ los que no.
function traitLift(vids, fn) {
  const yes = vids.filter((x) => fn(x)), no = vids.filter((x) => !fn(x));
  if (yes.length < 3 || no.length < 3) return null; // con menos de 3 por grupo no hay muestra
  const a = median(yes.map((x) => x.views)), b = median(no.map((x) => x.views));
  return a && b ? { lift: a / b, n: yes.length } : null;
}

export function compareChannels(me, them) {
  const common = [], onlyThem = [];
  const mine = new Set(me.keywords.map((k) => k.n));
  them.keywords.forEach((k) => (mine.has(k.n) ? common : onlyThem).push(k.k));

  const recent = them.st.videos.slice(0, 30);
  const best = recent.map((x) => ({ v: x, ratio: isNum(x.breakout) && x.breakout > 0 ? x.breakout : them.st.med ? x.views / them.st.med : null }))
    .filter((x) => isNum(x.ratio)).sort((a, b) => b.ratio - a.ratio).slice(0, 5)
    .map((x) => ({ ...x, pattern: [hasNumber(x.v.title) ? "con número" : "", isQuestion(x.v.title) ? "pregunta" : "", hasCapsWord(x.v.title) ? "palabra en MAYÚSCULAS" : "", `${x.v.title.length} caracteres`, isShort(x.v) ? "Short" : fmtDur(x.v.duration)].filter(Boolean).join(" · ") }));

  // Qué copiar: rasgos que a ELLOS les rinden ≥1,3× dentro de su canal, y diferencias de ritmo o formato donde rinden más.
  const copy = [], avoid = [];
  const traits = [
    { fn: (x) => hasNumber(x.title), name: "títulos con número" },
    { fn: (x) => isQuestion(x.title), name: "títulos en pregunta" },
    { fn: (x) => hasCapsWord(x.title), name: "alguna palabra en MAYÚSCULAS en el título" },
    { fn: (x) => x.title.length <= 55, name: "títulos cortos (55 caracteres o menos)" },
    { fn: (x) => isNum(x.duration) && x.duration > 900, name: "videos de más de 15 minutos" }
  ];
  traits.forEach((t) => {
    const l = traitLift(them.st.videos, t.fn);
    if (!l) return;
    // 1,3× o más = les funciona claramente; 0,75× o menos = les juega en contra.
    if (l.lift >= 1.3) copy.push({ w: l.lift, text: `Usá ${t.name}: a ellos les rinden ${fmtRatio(l.lift)} más (${l.n} videos).` });
    else if (l.lift <= 0.75) avoid.push({ w: 1 / l.lift, text: `Evitá ${t.name}: en su canal rinden ${fmtRatio(l.lift)} (${l.n} videos).` });
  });
  if (isNum(them.perWeek) && isNum(me.perWeek) && them.perWeek >= me.perWeek * 1.5 && (them.med20 || 0) >= (me.med20 || 0)) copy.push({ w: 1.4, text: `Subí más seguido: publican ${fmtRatio(them.perWeek / me.perWeek)} lo que publicás vos sin perder vistas.` });
  if (them.bestDur && them.bestDur !== me.bestDur) copy.push({ w: 1.2, text: `Probá ${them.bestDur.toLowerCase()}: es la duración que mejor les rinde.` });
  if (them.bestDay && them.bestDay !== me.bestDay) copy.push({ w: 1.1, text: `Probá publicar los ${them.bestDay}: es su mejor día.` });
  if (isNum(them.eng) && isNum(me.eng) && them.eng < me.eng * 0.7) avoid.push({ w: 1.3, text: `No copies su estilo de cierre: su engagement (${fmtPct(them.eng, 2)}) es bastante menor que el tuyo (${fmtPct(me.eng, 2)}).` });
  if (isNum(them.capsShare) && them.capsShare > 0.6 && !avoid.some((x) => x.text.includes("MAYÚSCULAS"))) avoid.push({ w: 1, text: "No llenes todos los títulos de MAYÚSCULAS como ellos: usalas solo en 1 o 2 palabras." });
  if (onlyThem.length) copy.push({ w: 1, text: `Cubrí temas que vos no tocás: ${onlyThem.slice(0, 3).join(", ")}.` });
  if (isNum(them.outlierShare) && them.outlierShare < 0.05) avoid.push({ w: 0.9, text: "No copies su calendario al pie de la letra: casi no tienen outliers, suben mucho sin destacar." });

  return {
    common: common.slice(0, 12), onlyThem: onlyThem.slice(0, 12), best,
    copy: copy.sort((a, b) => b.w - a.w).slice(0, 3).map((x) => x.text),
    avoid: avoid.sort((a, b) => b.w - a.w).slice(0, 3).map((x) => x.text)
  };
}

/* ====================================================================================
   7) Relanzar videos
   ==================================================================================== */
// trendWords: Set de palabras normalizadas que hoy son tendencia u outlier en el nicho (o null).
export function relaunchCandidates(st, trendWords = null) {
  const vids = st.videos.filter((x) => x.views > 0);
  const medEng = median(vids.map(engagement));
  // Referencia de demanda: vistas por hora (dato de vidIQ) de los 10 videos más recientes.
  const recent = vids.slice().sort((a, b) => new Date(b.published) - new Date(a.published)).slice(0, 10);
  const medVph = median(recent.filter((x) => isNum(x.vphApi)).map((x) => x.vphApi));
  const fmtV = (x) => (x < 10 ? x.toLocaleString("es-AR", { maximumFractionDigits: 1 }) : fmtCompact(Math.round(x)));
  const out = new Map();
  const add = (v, reason, action, w) => {
    const e = out.get(v.id) || { v, reasons: [], actions: [], w: 0 };
    if (!e.reasons.includes(reason)) e.reasons.push(reason); if (!e.actions.includes(action)) e.actions.push(action); e.w += w;
    out.set(v.id, e);
  };
  vids.forEach((v) => {
    const age = daysSince(v.published), eng = engagement(v);
    // A) Contenido bueno, empaque flojo: engagement 1,3× la mediana del canal y vistas debajo de la mediana (con 7+ días).
    if (age >= 7 && isNum(eng) && isNum(medEng) && medEng > 0 && eng >= 1.3 * medEng && v.views < st.med) {
      add(v, `Engagement ${fmtRatio(eng / medEng)} del canal pero vistas ${fmtRatio(v.views / st.med)} la mediana: falla el empaque.`, "Cambiar título y miniatura", 3);
    }
    // B) Demanda constante: más de 60 días y todavía suma al menos la mitad de las vistas por hora
    //    que tus 10 videos más recientes (y como mínimo 1 por hora).
    if (age > 60 && isNum(v.vphApi) && isNum(medVph) && v.vphApi >= Math.max(1, medVph * 0.5)) {
      add(v, `Tiene ${Math.round(age)} días y todavía suma ${fmtV(v.vphApi)} vistas por hora (tus 10 videos más recientes: ${fmtV(medVph)}).`, "Hacer secuela", 2.5);
      if ((v.comments || 0) / Math.max(1, v.views) > 0.002) add(v, "Sigue recibiendo comentarios: conviene guiar a esa gente a otro video.", "Fijar un comentario y agregarlo a una lista de reproducción", 0.5);
    }
    // C) Tema que hoy está en tendencia u outlier en el nicho (2+ palabras en común, o 1 si es larga).
    if (trendWords && trendWords.size) {
      const hit = meaningful(v.title).filter((w) => trendWords.has(w));
      if (hit.length >= 2 || hit.some((w) => w.length >= 7)) add(v, `Su tema está en tendencia ahora (${hit.slice(0, 3).join(", ")}).`, "Sacar un Short que lleve al video", 2);
    }
  });
  return Array.from(out.values()).sort((a, b) => b.w - a.w).slice(0, 8);
}

/* ====================================================================================
   8) Tu último video contra los 10 anteriores
   ==================================================================================== */
export function lastVideoReport(st) {
  const vids = st.videos;
  if (vids.length < 3) return null;
  const last = vids[0], prev = vids.slice(1, 11);
  const age = daysSince(last.published);
  // Vistas a la misma edad: vistas por día de cada video anterior × la edad del último (supone ritmo parejo; es una estimación).
  const sameAge = median(prev.map((x) => (x.views / daysSince(x.published)) * age));
  const likeR = (x) => (x.likes != null && x.views ? (x.likes / x.views) * 100 : null);
  const comR = (x) => (x.comments != null && x.views ? (x.comments / x.views) * 100 : null);
  const row = (label, val, ref, fmt, hint) => ({ label, val, ref, fmt, hint, up: isNum(val) && isNum(ref) ? val >= ref : null, ratio: isNum(val) && isNum(ref) && ref > 0 ? val / ref : null });
  const rows = [
    row("Vistas (contra lo esperado a la misma edad)", last.views, sameAge, fmtCompact, "Estimado con las vistas por día de los 10 anteriores."),
    // Las vistas por hora de un video de menos de 3 días siempre son más altas: no se comparan.
    age >= 3 ? row("Vistas por hora", vph(last), median(prev.map(vph)), (x) => fmtCompact(Math.round(x))) : row("Vistas por hora (se compara desde el día 3)", vph(last), null, (x) => fmtCompact(Math.round(x))),
    row("Engagement", engagement(last), median(prev.map(engagement)), (x) => fmtPct(x, 2)),
    row("Likes / vistas", likeR(last), median(prev.map(likeR)), (x) => fmtPct(x, 2)),
    row("Comentarios / vistas", comR(last), median(prev.map(comR)), (x) => fmtPct(x, 3))
  ];
  const bucket = DUR_BUCKETS.find((x) => isNum(last.duration) && last.duration > 0 && x.test(last.duration));
  const durOk = st.bestDur && bucket ? st.bestDur.k === bucket.k : null;
  const day = last.published ? arParts(last.published).day : null;
  const dayOk = st.bestDay && day != null ? st.bestDay.day === day : null;
  const good = rows.filter((r) => r.up === true), bad = rows.filter((r) => r.up === false);
  const repeat = [];
  if (good.length) {
    if (durOk) repeat.push(`la duración (${fmtDur(last.duration)})`);
    if (dayOk) repeat.push(`publicar los ${dayPlural(day)}`);
    if (isShort(last)) repeat.push("el formato Short");
    if (!repeat.length) repeat.push(`el formato de este video (${fmtDur(last.duration)}, ${day != null ? DAYS_LONG[day] : "—"})`);
  }
  return { last, prev, age, early: age < 3, rows, good, bad, durOk, dayOk, bucket, repeat, bestDur: st.bestDur, bestDay: st.bestDay };
}

/* ====================================================================================
   5) Comentarios
   ==================================================================================== */
const Q_START = /^(como|que|cual|cuales|cuando|donde|por que|porque|quien|cuanto|cuanta|podes|puedes|podrias|hay|sabes|se puede|me recomendas|vale)\b/;
const NEG = /\b(malo|mala|horrible|no sirve|no funciona|mentira|clickbait|aburrido|aburre|muy largo|audio|volumen|no se escucha|engano|decepcion\w*|odio|peor|basura|no entendi|no explica|relleno|publicidad|spam|lento)\b/;
const POS = /\b(excelente|genial|gracias|buenisimo|buenisima|crack|me encanta|increible|muy bueno|muy buena|top|aprendi|sos el mejor|buen video|me sirvio|claro|bien explicado|capo|idolo|grande)\b/;

export function analyzeComments(list) {
  const items = (list || []).map((c) => ({ ...c, n: normalize(c.text) })).filter((c) => c.text.length > 3);
  const byLikes = (a, b) => (b.likes || 0) - (a.likes || 0);
  const questions = items.filter((c) => c.text.length > 15 && (/[?¿]/.test(c.text) || Q_START.test(c.n))).sort(byLikes).slice(0, 10);
  const complaints = items.filter((c) => NEG.test(c.n)).sort(byLikes).slice(0, 8);
  const praise = items.filter((c) => POS.test(c.n) && !NEG.test(c.n)).sort(byLikes).slice(0, 8);
  const topics = relatedKeywords(items.map((c) => ({ title: c.text, tags: [] })), "", 15);
  return { total: items.length, questions, complaints, praise, topics, praiseShare: items.length ? praise.length / items.length : null, complaintShare: items.length ? complaints.length / items.length : null };
}

// Palabras (normalizadas) que se repiten en 2 o más títulos: sirve para detectar temas en tendencia.
export function wordSet(titles, min = 2) {
  const c = new Map();
  (titles || []).forEach((t) => new Set(meaningful(t)).forEach((w) => c.set(w, (c.get(w) || 0) + 1)));
  return new Set(Array.from(c.entries()).filter(([, n]) => n >= min).map(([w]) => w));
}
