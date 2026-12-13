// Ajustes: claves, preferencias, ficha para la IA, cupo, caché y copias de seguridad.
import { esc, fmtInt, toast, $ } from "../util.js";
import { state, save, quotaUsed, QUOTA_LIMIT, cacheClear, cacheSize, backupData, restoreData, resetAll, DEFAULT_MODEL } from "../store.js";
import { sectionHead, card, act } from "../ui.js";
import { testKey } from "../yt.js";
import { askGemini } from "../gemini.js";

export const REGIONS = [
  ["AR", "Argentina"], ["UY", "Uruguay"], ["CL", "Chile"], ["MX", "México"], ["CO", "Colombia"], ["PE", "Perú"],
  ["ES", "España"], ["US", "Estados Unidos"], ["BR", "Brasil"], ["EC", "Ecuador"], ["PY", "Paraguay"], ["BO", "Bolivia"],
  ["VE", "Venezuela"], ["CR", "Costa Rica"], ["GT", "Guatemala"], ["DO", "Rep. Dominicana"], ["GB", "Reino Unido"],
  ["CA", "Canadá"], ["FR", "Francia"], ["IT", "Italia"], ["DE", "Alemania"]
];
export const LANGS = [["es", "Español"], ["en", "Inglés"], ["pt", "Portugués"]];
export const regionName = (c) => (REGIONS.find((r) => r[0] === c) || [c, c])[1];

export function downloadBackup() {
  const blob = new Blob([JSON.stringify(backupData(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `panel-de-cansi-copia-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Copia descargada.");
}

export function restoreFromFile(file, after) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try { restoreData(JSON.parse(String(reader.result))); toast("Copia restaurada."); if (after) after(); } catch (e) { toast("Ese archivo no es una copia válida del Panel de Cansi."); }
  };
  reader.onerror = () => toast("No se pudo leer el archivo.");
  reader.readAsText(file);
}

export const restoreInput = (after) => `<label class="btn btn-ghost file-btn">Restaurar copia<input type="file" accept="application/json,.json" class="sr-only" data-act-change="${act((el) => { restoreFromFile(el.files && el.files[0], after); el.value = ""; })}"></label>`;

const COSTS = [
  ["Buscar un tema", "≈ 102"], ["Tendencias de tu nicho", "≈ 102"], ["Análisis de video", "≈ 4"], ["Canal", "≈ 3"],
  ["Competidores (por canal)", "≈ 2 + 1 total"], ["Tendencias del país", "1"], ["Agregar un competidor", "1"], ["Probar la clave", "1"]
];

export async function render(root, r, ctx) {
  const c = state.config, f = state.ficha;
  const origin = location.origin && location.origin !== "null" ? location.origin : "https://cansi-yt.github.io";

  const saveKeys = act(async (form, ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    c.ytKey = String(fd.get("ytKey") || "").trim();
    c.geminiKey = String(fd.get("geminiKey") || "").trim();
    c.model = String(fd.get("model") || "").trim() || DEFAULT_MODEL;
    save();
    $("#demoBar").hidden = true;
    toast("Claves guardadas.");
  });
  const testYt = act(async (btn) => {
    const inp = $("#cfgYt");
    const prev = c.ytKey;
    c.ytKey = inp.value.trim();
    btn.classList.add("is-loading"); btn.disabled = true;
    try { await testKey(); toast("La clave de YouTube funciona."); save(); }
    catch (e) { toast(e.message); c.ytKey = prev; }
    finally { btn.classList.remove("is-loading"); btn.disabled = false; renderQuota(); }
  });
  const testAi = act(async (btn) => {
    const prevK = c.geminiKey, prevM = c.model;
    c.geminiKey = $("#cfgGem").value.trim(); c.model = $("#cfgModel").value.trim() || DEFAULT_MODEL;
    btn.classList.add("is-loading"); btn.disabled = true;
    try { await askGemini('Respondé exactamente {"ok":true}'); toast("La clave de Gemini funciona."); save(); }
    catch (e) { toast(e.message); c.geminiKey = prevK; c.model = prevM; }
    finally { btn.classList.remove("is-loading"); btn.disabled = false; }
  });
  const togglePw = (id) => act((btn) => {
    const i = document.getElementById(id);
    const show = i.type === "password";
    i.type = show ? "text" : "password";
    btn.textContent = show ? "Ocultar" : "Mostrar";
    btn.setAttribute("aria-pressed", String(show));
  });

  const savePrefs = act((form, ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    c.region = String(fd.get("region") || "AR");
    c.lang = String(fd.get("lang") || "es");
    c.myChannel = String(fd.get("myChannel") || "").trim();
    save(); toast("Preferencias guardadas.");
  });
  const saveFicha = act((form, ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    ["nombre", "nicho", "audiencia", "pilares", "objetivos"].forEach((k) => { f[k] = String(fd.get(k) || "").trim(); });
    save(); toast("Ficha guardada.");
  });
  let wipeArmed = false;
  const wipe = act((btn) => {
    if (!wipeArmed) { wipeArmed = true; btn.textContent = "¿Seguro? Tocá de nuevo para borrar todo"; return; }
    resetAll();
    location.hash = "#inicio";
    location.reload();
  });
  const clearC = act(() => { cacheClear(); toast("Caché vaciada."); renderQuota(); });

  const keys = card({
    title: "Claves", span: 7,
    sub: "Se guardan solo en este navegador. Nunca se suben al repositorio.",
    body: `<form class="form-grid" data-act-submit="${saveKeys}" autocomplete="off">
      <label class="field wide"><span>Clave de API de YouTube</span>
        <div class="inline-form"><input id="cfgYt" class="input" name="ytKey" type="password" spellcheck="false" autocomplete="off" placeholder="AIza…" value="${esc(c.ytKey)}">
        <button type="button" class="btn btn-ghost" data-act="${togglePw("cfgYt")}" aria-pressed="false">Mostrar</button>
        <button type="button" class="btn btn-ghost" data-act="${testYt}"><span class="spinner" aria-hidden="true"></span>Probar</button></div>
        <small>Creala en Google Cloud → APIs y servicios → Credenciales. Restringila a «YouTube Data API v3» y a <code>${esc(origin)}/*</code>. Guía paso a paso en el README.</small>
      </label>
      <label class="field wide"><span>Clave de la API de Gemini</span>
        <div class="inline-form"><input id="cfgGem" class="input" name="geminiKey" type="password" spellcheck="false" autocomplete="off" placeholder="AIza…" value="${esc(c.geminiKey)}">
        <button type="button" class="btn btn-ghost" data-act="${togglePw("cfgGem")}" aria-pressed="false">Mostrar</button>
        <button type="button" class="btn btn-ghost" data-act="${testAi}"><span class="spinner" aria-hidden="true"></span>Probar</button></div>
        <small>Gratis en <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>. En el plan gratis, Google puede usar lo que enviás para mejorar sus productos.</small>
      </label>
      <label class="field wide"><span>Modelo de Gemini</span>
        <input id="cfgModel" name="model" type="text" spellcheck="false" placeholder="${DEFAULT_MODEL}" value="${esc(c.model)}">
        <small><code>${DEFAULT_MODEL}</code> siempre apunta al Flash más nuevo con plan gratis.</small>
      </label>
      <div class="wide btn-row"><button type="submit" class="btn btn-primary">Guardar claves</button></div>
    </form>`
  });

  const quota = card({
    title: "Cupo de hoy", span: 5, id: "quotaCard",
    sub: "10.000 unidades por día. Se renueva a la medianoche, hora del Pacífico (04:00 o 05:00 en Argentina).",
    body: `<div id="quotaBody"></div>`
  });

  const prefs = card({
    title: "Preferencias", span: 6,
    body: `<form class="form-grid" data-act-submit="${savePrefs}">
      <label class="field"><span>País por defecto</span><select name="region">${REGIONS.map(([v, t]) => `<option value="${v}"${v === c.region ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
      <label class="field"><span>Idioma de búsqueda</span><select name="lang">${LANGS.map(([v, t]) => `<option value="${v}"${v === c.lang ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
      <label class="field wide"><span>Mi canal (@usuario o link)</span><input name="myChannel" type="text" spellcheck="false" placeholder="@micanal" value="${esc(c.myChannel)}"><small>Aparece como atajo en la sección Canal.</small></label>
      <div class="wide btn-row"><button type="submit" class="btn btn-primary">Guardar preferencias</button></div>
    </form>`
  });

  const ficha = card({
    title: "Ficha de tu canal", span: 6, sub: "La IA la usa para adaptar cada recomendación a vos.",
    body: `<form class="form-grid" data-act-submit="${saveFicha}">
      <label class="field"><span>Nombre del canal</span><input name="nombre" type="text" maxlength="100" value="${esc(f.nombre)}"></label>
      <label class="field"><span>Nicho en una frase</span><input name="nicho" type="text" maxlength="200" value="${esc(f.nicho)}" placeholder="Ej.: tecnología útil sin vueltas"></label>
      <label class="field wide"><span>Audiencia ideal</span><textarea name="audiencia" rows="2" maxlength="800">${esc(f.audiencia)}</textarea></label>
      <label class="field"><span>Pilares de contenido</span><input name="pilares" type="text" maxlength="300" value="${esc(f.pilares)}" placeholder="Tutoriales, reviews, desafíos"></label>
      <label class="field"><span>Objetivos del trimestre</span><input name="objetivos" type="text" maxlength="400" value="${esc(f.objetivos)}"></label>
      <div class="wide btn-row"><button type="submit" class="btn btn-primary">Guardar ficha</button></div>
    </form>`
  });

  const backup = card({
    title: "Copia de seguridad", span: 6,
    sub: "Incluye guardados, competidores, búsquedas, ficha y respuestas de la IA. No incluye tus claves.",
    body: `<div class="btn-row"><button type="button" class="btn btn-primary" data-act="${act(downloadBackup)}">Descargar copia</button>${restoreInput(() => ctx.rerender())}</div>
      <small class="hint">También sirve para pasar tus datos a otro navegador. Acepta copias de la versión anterior del panel.</small>`
  });

  const danger = card({
    title: "Borrar todo", span: 6, sub: "Borra claves, guardados, competidores y caché de este navegador.",
    body: `<div class="btn-row"><button type="button" class="btn btn-ghost btn-danger" data-act="${wipe}">Borrar todos los datos</button></div>`
  });

  root.innerHTML = sectionHead("Ajustes", "Claves, preferencias y copias de seguridad.") +
    `<div class="grid">${keys}${quota}${prefs}${ficha}${backup}${danger}</div>`;

  function renderQuota() {
    const u = quotaUsed();
    const p = Math.min(100, (u / QUOTA_LIMIT) * 100);
    const el = document.getElementById("quotaBody");
    if (!el) return;
    el.innerHTML = `<div class="quota">
        <div class="kpi-value num">${esc(fmtInt(u))} <span class="muted" style="font-size:15px">/ ${fmtInt(QUOTA_LIMIT)} unidades usadas hoy</span></div>
        <div class="quota-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${QUOTA_LIMIT}" aria-valuenow="${u}" aria-label="Cupo usado hoy"><i class="${p > 80 ? "warn" : ""}" style="width:${p.toFixed(1)}%"></i></div>
        <small class="hint">Cuenta lo que gastó este navegador. Si usás la misma clave en otro lado, el cupo real puede ser menor.</small>
      </div>
      <ul class="cost-list">${COSTS.map(([a, b]) => `<li><span>${esc(a)}</span><b>${esc(b)}</b></li>`).join("")}</ul>
      <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="${clearC}">Vaciar caché (${cacheSize()} consultas guardadas)</button></div>
      <small class="hint">La caché guarda búsquedas y canales 6 h y tendencias 1 h: repetir una consulta no gasta cupo.</small>`;
  }
  renderQuota();
}
