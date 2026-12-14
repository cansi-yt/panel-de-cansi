// Datos de ejemplo (ficticios) para cuando todavía no hay clave de API.
import { normalize } from "./util.js";

function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
const DAY = 86400000;

export const DEMO_CHANNELS = [
  { id: "UCdemo00000000000000001", title: "Lucía Explica", handle: "@luciaexplica", subs: 412000 },
  { id: "UCdemo00000000000000002", title: "Taller del Sur", handle: "@tallerdelsur", subs: 86300 },
  { id: "UCdemo00000000000000003", title: "Mate y Código", handle: "@mateycodigo", subs: 23800 },
  { id: "UCdemo00000000000000004", title: "Ruta Barata", handle: "@rutabarata", subs: 1240000 },
  { id: "UCdemo00000000000000005", title: "Nico Prueba Todo", handle: "@nicopruebatodo", subs: 2870000 },
  { id: "UCdemo00000000000000006", title: "La Cocina de Vero", handle: "@lacocinadevero", subs: 158000 },
  { id: "UCdemo00000000000000007", title: "Plata Clara", handle: "@plataclara", subs: 9400 },
  { id: "UCdemo00000000000000008", title: "Pixel Criollo", handle: "@pixelcriollo", subs: 534000 },
  { id: "UCdemo00000000000000009", title: "Entrená en Casa", handle: "@entrenaencasa", subs: 71200 },
  { id: "UCdemo00000000000000010", title: "Historias de Barrio", handle: "@historiasdebarrio", subs: 4300 }
].map((c, i) => ({
  ...c, thumb: "", desc: "Canal de ejemplo.", country: "AR",
  created: new Date(Date.now() - (900 + i * 210) * DAY).toISOString(),
  views: Math.round(c.subs * (55 + i * 9)), videoCount: 120 + i * 37, uploads: "UUdemo" + i
}));

const TOPIC_TPL = [
  "{Q}: guía completa para principiantes", "Probé {q} durante 30 días y esto pasó", "{Q} en 2026: lo que nadie te cuenta",
  "5 errores con {q} que tenés que evitar", "¿Vale la pena {q}? Mi opinión sincera", "{Q} explicado en 10 minutos",
  "Cómo empezar con {q} sin gastar plata", "{Q} vs la alternativa más barata", "El truco de {q} que me cambió todo",
  "Los peores consejos sobre {q}", "{Q}: todo lo que aprendí en un año", "Nadie habla de esto sobre {q}",
  "{Q} paso a paso (fácil)", "Hice {q} con $10.000 y me sorprendió", "Por qué {q} no te funciona", "{Q}: mitos y verdades",
  "Mi rutina de {q} para principiantes", "{Q} para gente ocupada", "Reaccionando a expertos en {q}", "¿{Q} todavía sirve en 2026?"
];
const GENERIC_TITLES = [
  "Armé un setup completo con muy poca plata", "Probé vivir una semana sin redes", "Reaccionando a los peores consejos de internet",
  "Lo que nadie te dice antes de mudarte solo", "Cociné la receta más pedida en 20 minutos", "Viajé 1.000 km con el presupuesto mínimo",
  "Entrené 30 días sin gimnasio: resultados reales", "Cómo ahorrar sin dejar de vivir", "Arreglé mi compu vieja y quedó como nueva",
  "El desafío más difícil que hice en el canal", "Respondí sus preguntas más raras", "Así se hace un asado para 20 personas",
  "Probé las apps más descargadas del año", "Contamos la historia del barrio más antiguo", "Hice mi primera venta online: cómo fue",
  "Mi escritorio después de 5 años de YouTube", "Lo más barato vs lo más caro: ¿se nota?", "Tutorial rápido para editar en el celular",
  "Construí un mueble con palets", "Un día entero hablando solo en inglés", "La verdad sobre trabajar desde casa",
  "Recorrí la costa en bici", "5 juegos que nadie conoce y valen la pena", "Pedí comida de todos los lugares de la cuadra"
];
const TAGS_POOL = ["tutorial", "principiantes", "2026", "argentina", "paso a paso", "consejos", "tips", "fácil", "económico", "review", "opinión", "guía completa", "cómo hacer", "desde cero", "en español"];

function fillTpl(t, q) {
  const Q = q.charAt(0).toUpperCase() + q.slice(1);
  return t.replace(/\{Q\}/g, Q).replace(/\{q\}/g, q);
}

function makeVideo(r, ch, title, ageDays, mult, extraTags) {
  const base = ch.subs * (0.04 + r() * 0.18);
  const views = Math.max(120, Math.round(base * mult));
  const short = r() < 0.22;
  const duration = short ? 25 + Math.floor(r() * 150) : 240 + Math.floor(r() * 1500);
  const tags = Array.from(new Set((extraTags || []).concat([pick(r, TAGS_POOL), pick(r, TAGS_POOL), pick(r, TAGS_POOL)])));
  const id = "demo" + Math.floor(r() * 1e9).toString(36).padStart(7, "x").slice(0, 7);
  const desc = `${title}.\n\nEn este video te cuento todo lo que aprendí, con ejemplos reales y sin vueltas.\n\n` +
    (r() < 0.7 ? "0:00 Introducción\n1:12 Lo que tenés que saber\n4:30 Errores comunes\n8:05 Mi recomendación\n\n" : "") +
    (r() < 0.6 ? "Seguime en redes: https://ejemplo.com/redes\n\n" : "") +
    (r() < 0.75 ? "#" + normalize(tags[0]).replace(/\s+/g, "") + " #youtube" : "");
  const v = {
    id, title, desc, channelId: ch.id, channelTitle: ch.title,
    published: new Date(Date.now() - ageDays * DAY - Math.floor(r() * 20) * 3600000).toISOString(),
    thumb: "", tags, categoryId: "22", live: "none", duration, views,
    likes: Math.round(views * (0.02 + r() * 0.04)), comments: Math.round(views * (0.001 + r() * 0.004))
  };
  DEMO_INDEX.set(id, v);
  return v;
}

// Índice de los videos de ejemplo generados, para poder abrir su análisis.
export const DEMO_INDEX = new Map();
export const isDemoId = (id) => /^demo/.test(id || "");

export function demoSearch(q, p) {
  const r = rng("search:" + normalize(q) + p.d);
  const maxAge = Number(p.d) || 30;
  const qn = q.toLowerCase();
  const words = normalize(q).split(/\s+/).filter((w) => w.length > 2);
  const vids = [];
  for (let i = 0; i < 24; i++) {
    const ch = pick(r, DEMO_CHANNELS);
    const mult = r() < 0.18 ? 4 + r() * 10 : 0.4 + r() * 1.8;
    vids.push(makeVideo(r, ch, fillTpl(TOPIC_TPL[i % TOPIC_TPL.length], qn), 1 + r() * (maxAge - 1), mult, [qn, ...words.slice(0, 2), qn + " tutorial", qn + " 2026"]));
  }
  return { videos: vids, channels: Object.fromEntries(DEMO_CHANNELS.map((c) => [c.id, c])) };
}

export function demoChannel(ref) {
  // Si no es un canal de ejemplo conocido, se elige uno según el nombre (así cada @usuario muestra uno distinto).
  const hash = Array.from(String(ref || "")).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const ch = DEMO_CHANNELS.find((c) => c.id === ref || c.handle.toLowerCase() === String(ref).toLowerCase()) || DEMO_CHANNELS[hash % DEMO_CHANNELS.length];
  const r = rng("channel:" + ch.id);
  const vids = [];
  let age = 1 + r() * 3;
  const step = 1 + (DEMO_CHANNELS.indexOf(ch) % 5) * 2.2; // cada canal sube a su ritmo
  for (let i = 0; i < 50; i++) {
    const mult = r() < 0.12 ? 3 + r() * 6 : 0.35 + r() * 1.4;
    vids.push(makeVideo(r, ch, GENERIC_TITLES[(i + ch.title.length) % GENERIC_TITLES.length], age, mult));
    age += step * (0.5 + r());
  }
  return { channel: ch, videos: vids };
}

export function demoVideo() {
  const { channel, videos } = demoChannel(DEMO_CHANNELS[0].id);
  const v = videos.slice().sort((a, b) => b.views - a.views)[1];
  return { video: v, channel, channelVideos: videos };
}

export function demoTrending(region, cat) {
  const r = rng("trend:" + region + ":" + cat);
  const vids = [];
  for (let i = 0; i < 24; i++) {
    const ch = pick(r, DEMO_CHANNELS);
    vids.push(makeVideo(r, ch, GENERIC_TITLES[(i * 7 + Math.floor(r() * 5)) % GENERIC_TITLES.length], 0.3 + r() * 4, 2 + r() * 8));
  }
  return vids.sort((a, b) => b.views / (Date.now() - new Date(b.published)) - a.views / (Date.now() - new Date(a.published)));
}

export const DEMO_COMPETITORS = [DEMO_CHANNELS[1], DEMO_CHANNELS[2], DEMO_CHANNELS[7], DEMO_CHANNELS[8]];

export const DEMO_CATEGORIES = [
  { id: "0", title: "Todas" }, { id: "10", title: "Música" }, { id: "17", title: "Deportes" }, { id: "20", title: "Videojuegos" },
  { id: "22", title: "Gente y blogs" }, { id: "23", title: "Comedia" }, { id: "24", title: "Entretenimiento" },
  { id: "26", title: "Consejos y estilo" }, { id: "27", title: "Educación" }, { id: "28", title: "Ciencia y tecnología" }
];
