// IA con la API de Gemini (plan gratis). Respuestas siempre en JSON.
import { state, DEFAULT_MODEL } from "./store.js";

export class AiError extends Error {
  constructor(msg, kind) { super(msg); this.kind = kind; }
}

export const hasGemini = () => !!(state.config.geminiKey || "").trim();

function explain(status, body, model) {
  const msg = String((body && body.error && body.error.message) || "");
  const st = String((body && body.error && body.error.status) || "");
  if (status === 429) return new AiError("Llegaste al límite gratis de Gemini por ahora. Esperá un minuto (o hasta mañana si es el límite diario) y volvé a probar.", "limit");
  if (status === 404 || /not found|is not supported/i.test(msg)) return new AiError(`El modelo «${model}» no existe o no está disponible. Cambialo en Ajustes (por ejemplo, ${DEFAULT_MODEL}).`, "model");
  if (/API key not valid|API_KEY_INVALID|invalid api key/i.test(msg) || (status === 400 && /key/i.test(msg)) || status === 401 || (status === 403 && /PERMISSION_DENIED/.test(st))) {
    return new AiError("La clave de Gemini no es válida o no tiene permiso. Revisala en Ajustes.", "key");
  }
  if (status >= 500) return new AiError(`Gemini está con problemas en este momento (error ${status}). Probá de nuevo en un rato.`, "server");
  return new AiError(`Error ${status} de Gemini${msg ? ": " + msg : "."}`, "other");
}

export function parseJSON(text) {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new AiError("La respuesta de la IA no vino en el formato esperado. Probá de nuevo.", "format");
  try { return JSON.parse(text.slice(a, b + 1)); } catch (e) {
    throw new AiError("La respuesta de la IA vino cortada o mal formada. Probá de nuevo.", "format");
  }
}

export async function askGemini(prompt) {
  const key = (state.config.geminiKey || "").trim();
  const model = (state.config.model || "").trim() || DEFAULT_MODEL;
  if (!key) throw new AiError("Falta la clave de Gemini. Pegala en Ajustes: es gratis y se crea en aistudio.google.com/apikey.", "nokey");
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent";
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      })
    });
  } catch (e) {
    throw new AiError("No hay conexión con Gemini. Revisá internet y volvé a intentar.", "network");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw explain(res.status, body, model);
  const c = body.candidates && body.candidates[0];
  const text = c && c.content && (c.content.parts || []).map((p) => p.text || "").join("");
  if (!text) {
    const why = (body.promptFeedback && body.promptFeedback.blockReason) || (c && c.finishReason) || "respuesta vacía";
    throw new AiError(`Gemini no devolvió texto (${why}). Probá de nuevo.`, "empty");
  }
  return parseJSON(text);
}

const PREAMBLE = "Sos un estratega de YouTube experto en crecimiento, SEO y análisis de competencia. " +
  "Respondés en español rioplatense (voseo), concreto, sin relleno, con recomendaciones accionables y específicas. " +
  "Basate solo en los datos que te paso; si algo no se puede saber con ellos, decilo. " +
  "Respondé SOLO con JSON válido, sin texto antes ni después.\n\n";

function fichaCtx() {
  const f = state.ficha;
  const has = Object.values(f).some((v) => String(v || "").trim());
  return has ? "Ficha de MI canal (usala para adaptar las recomendaciones):\n" + JSON.stringify(f) + "\n\n" : "";
}

export function buildPrompt(context, instruction, shape) {
  return PREAMBLE + fichaCtx() + "Datos:\n" + JSON.stringify(context) + "\n\n" + instruction +
    "\nRespondé con este JSON exacto:\n" + shape;
}

// Pregunta libre desde la barra ✦ de cualquier tarjeta.
export function freePrompt(context, question) {
  return buildPrompt(context, "Pregunta del usuario: " + question,
    '{"respuesta":"respuesta directa en 2 a 5 oraciones","puntos":["3 a 6 puntos concretos y accionables"]}');
}
