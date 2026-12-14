// Ajustes: conexión con vidIQ, créditos, preferencias, ficha, caché y copias de seguridad.
import { esc, fmtInt, toast, $ } from "../util.js";
import { state, save, quotaUsed, creditsLeft, conn, cacheClear, cacheSize, backupData, restoreData, resetAll, hasYouTube as hasYt } from "../store.js";
import { sectionHead, card, act } from "../ui.js";
import { status, balance } from "../vidiq.js";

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
    try { restoreData(JSON.parse(String(reader.result))); toast("Copia restaurada."); if (after) after(); } catch (e) { toast("Ese archivo no es una copia válida de YouTube Strategy Hub."); }
  };
  reader.onerror = () => toast("No se pudo leer el archivo.");
  reader.readAsText(file);
}

export const restoreInput = (after) => `<label class="btn btn-ghost file-btn">Restaurar copia<input type="file" accept="application/json,.json" class="sr-only" data-act-change="${act((el) => { restoreFromFile(el.files && el.files[0], after); el.value = ""; })}"></label>`;

// [qué, unidades de YouTube (gratis, cupo de 10.000 por día), créditos de vidIQ]. "—" = no se puede con esa fuente.
const COSTS = [
  ["Buscar un tema (videos)", "102", "5"], ["Palabras clave (volumen y competencia)", "—", "5"],
  ["Tendencias del país", "1", "5"], ["Tendencias de tu nicho", "102", "5"],
  ["Análisis de video", "4", "10"], ["Comentarios de un video", "1", "5"], ["Canal (ficha + últimos 50)", "3", "10"],
  ["Competidores", "1 + 2 por canal", "5 por canal"], ["Agregar un competidor", "1", "5"],
  ["Outliers de vidIQ, parecidas, cambios que funcionaron", "—", "5"], ["Puntaje de miniatura o título", "—", "5"],
  ["Títulos de vidIQ", "—", "5 a 10"], ["Verificar la clave de YouTube", "1 (cada 7 días)", "—"]
];

export async function render(root, r, ctx) {
  const c = state.config, f = state.ficha;
  const origin = location.origin && location.origin !== "null" ? location.origin : "https://cansi-yt.github.io";

  const recheck = act(async (btn) => {
    btn.classList.add("is-loading"); btn.disabled = true;
    const st = await status();
    Object.assign(conn, { ok: !!st.ok, kind: st.kind || "", error: st.error || "", balance: st.balance || null, tools: st.tools || [], yt: st.yt || { ok: false, kind: st.kind || "noserver", error: "", quota: { used: 0, limit: 10000 } } });
    btn.classList.remove("is-loading"); btn.disabled = false;
    toast([conn.ok ? "vidIQ conectado" : "vidIQ sin conexión", conn.yt.ok ? "YouTube conectado" : "YouTube sin conexión"].join(" · ") + ".");
    ctx.rerender();
  });
  const refreshBal = act(async (btn) => {
    btn.classList.add("is-loading"); btn.disabled = true;
    try { conn.balance = await balance(); toast("Créditos actualizados."); } catch (e) { toast(e.message); }
    btn.classList.remove("is-loading"); btn.disabled = false;
    renderQuota();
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

  const stateTxt = conn.ok
    ? `<p class="conn ok"><b>● Conectado a vidIQ.</b> ${conn.tools.length} herramientas disponibles.</p>`
    : conn.kind === "noserver"
      ? `<p class="conn bad"><b>● Sin conexión.</b> Estás abriendo la página sin el servidor del panel (por ejemplo desde GitHub Pages o con doble clic), así que solo se ven datos de ejemplo.</p>`
      : `<p class="conn bad"><b>● Sin conexión.</b> ${esc(conn.error || "El servidor del panel no pudo hablar con vidIQ.")}</p>`;
  const keys = card({
    title: "Conexión con vidIQ", span: 6,
    sub: "Los datos salen de tu cuenta de vidIQ. Tu clave vive solo en el archivo .env de la carpeta del panel, nunca en el navegador ni en GitHub.",
    body: `${stateTxt}
      <ol class="steps">
        <li>Instalá <a href="https://nodejs.org" target="_blank" rel="noopener">Node.js</a> (versión LTS), una sola vez.</li>
        <li>Generá tu clave en <a href="https://app.vidiq.com" target="_blank" rel="noopener">app.vidiq.com</a> → Account Settings → MCP.</li>
        <li>En la carpeta del panel, hacé doble clic en <b>iniciar.bat</b>. La primera vez te pide la clave y la guarda en <code>.env</code>.</li>
        <li>Se abre <code>http://localhost:3000</code> con datos reales. Dejá abierta la ventana negra mientras lo usás.</li>
      </ol>
      <div class="btn-row"><button type="button" class="btn btn-primary" data-act="${recheck}"><span class="spinner" aria-hidden="true"></span>Volver a probar la conexión</button></div>
      <small class="hint">Para cambiar la clave, editá el archivo <code>.env</code> (o borralo y abrí iniciar.bat de nuevo) y reiniciá el panel.</small>`
  });

  // YouTube Data API v3: gratis, con un cupo de 10.000 unidades por día.
  const y = conn.yt || {};
  const yq = y.quota || { used: 0, limit: 10000 };
  const yp = Math.min(100, (yq.used / (yq.limit || 10000)) * 100);
  const ytTxt = y.ok
    ? `<p class="conn ok"><b>● Conectada.</b> Lo básico (canales, videos, búsquedas, tendencias y comentarios) sale gratis de YouTube.</p>
       <div class="quota"><div class="kpi-value num">${esc(fmtInt(yq.used))} <span class="muted" style="font-size:15px">de ${esc(fmtInt(yq.limit))} unidades usadas hoy</span></div>
       <div class="quota-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${yq.limit}" aria-valuenow="${yq.used}" aria-label="Cupo de YouTube usado hoy"><i class="${yp > 80 ? "warn" : ""}" style="width:${Math.max(yq.used ? 1 : 0, yp).toFixed(1)}%"></i></div>
       <small class="hint">El cupo se renueva a la medianoche hora del Pacífico (las 4 o 5 de la mañana en Argentina). Lo que ya consultaste sale de la caché y no gasta.</small></div>`
    : `<p class="conn bad"><b>● Sin conexión.</b> ${esc(conn.kind === "noserver" ? "Abrí el panel con iniciar.bat para usar YouTube." : y.error || "No hay clave de YouTube.")}</p>
       <p class="muted">Es opcional, pero con ella casi todo sale gratis y tus créditos de vidIQ quedan para lo exclusivo.</p>
       <ol class="steps">
         <li>Entrá a <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">Google Cloud</a> y habilitá la <b>YouTube Data API v3</b> en un proyecto.</li>
         <li>Andá a <b>APIs y servicios → Credenciales → Crear credenciales → Clave de API</b>.</li>
         <li>En la clave, elegí <b>Restringir clave → YouTube Data API v3</b> y guardá.</li>
         <li>Abrí el archivo <code>.env</code> de la carpeta del panel con el Bloc de notas y agregá una línea <code>YT_API_KEY=tu_clave</code> (sin espacios ni comillas).</li>
         <li>Cerrá la ventana negra y volvé a abrir <b>iniciar.bat</b>.</li>
       </ol>`;
  const ytCard = card({
    title: "Conexión con YouTube", span: 6,
    sub: "YouTube Data API v3: gratis, con un cupo de 10.000 unidades por día. La clave vive solo en .env.",
    body: ytTxt + `<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="${recheck}"><span class="spinner" aria-hidden="true"></span>Volver a probar</button></div>`
  });

  const costs = card({
    title: "Qué gasta cada cosa", span: 6,
    sub: hasYt() ? "Con YouTube conectado, el panel usa la columna de YouTube siempre que puede." : "Sin YouTube, todo sale de vidIQ.",
    body: `<div class="table-wrap"><table class="t t-mini cost-table"><thead><tr><th scope="col">Acción</th><th scope="col" class="n">YouTube<br><small>unidades</small></th><th scope="col" class="n">vidIQ<br><small>créditos</small></th></tr></thead><tbody>
      ${COSTS.map(([a, yu, vc]) => `<tr><th scope="row">${esc(a)}</th><td class="n">${esc(yu)}</td><td class="n">${esc(vc)}</td></tr>`).join("")}
    </tbody></table></div><small class="hint">YouTube: 10.000 unidades gratis por día. vidIQ: según tu plan. Repetir una consulta en caché no gasta nada.</small>`
  });

  const quota = card({
    title: "Créditos de vidIQ", span: 6, id: "quotaCard",
    sub: "Cada consulta nueva gasta créditos de tu plan. Lo que ya consultaste queda en caché y no vuelve a gastar.",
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
    title: "Ficha de tu canal", span: 6, sub: "Tu nicho se usa como sugerencia en Tendencias y Miniaturas.",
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
    sub: "Incluye guardados, competidores, búsquedas y ficha. No incluye tu clave.",
    body: `<div class="btn-row"><button type="button" class="btn btn-primary" data-act="${act(downloadBackup)}">Descargar copia</button>${restoreInput(() => ctx.rerender())}</div>
      <small class="hint">También sirve para pasar tus datos a otro navegador. Acepta copias de la versión anterior del panel.</small>`
  });

  const danger = card({
    title: "Borrar todo", span: 6, sub: "Borra guardados, competidores y caché de este navegador. Tu clave de vidIQ (.env) no se toca.",
    body: `<div class="btn-row"><button type="button" class="btn btn-ghost btn-danger" data-act="${wipe}">Borrar todos los datos</button></div>`
  });

  root.innerHTML = sectionHead("Ajustes", "Conexiones con vidIQ y YouTube, créditos, preferencias y copias de seguridad.") +
    `<div class="grid">${keys}${ytCard}${quota}${costs}${prefs}${ficha}${backup}${danger}</div>`;

  function renderQuota() {
    const u = quotaUsed();
    const left = creditsLeft();
    const bal = conn.balance || {};
    const max = (bal.maxRenewableCredits || 0) + (bal.maxAddOnCredits || 0);
    const p = left != null && max ? Math.min(100, (left / max) * 100) : 0;
    const el = document.getElementById("quotaBody");
    if (!el) return;
    el.innerHTML = `<div class="quota">
        <div class="kpi-value num">${left == null ? "—" : esc(fmtInt(left))} <span class="muted" style="font-size:15px">créditos disponibles</span></div>
        ${left != null && max ? `<div class="quota-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${left}" aria-label="Créditos disponibles"><i class="${p < 20 ? "warn" : ""}" style="width:${p.toFixed(1)}%"></i></div>` : ""}
        <small class="hint">${esc(fmtInt(u))} usados hoy desde este panel.${bal.renewableResetsAt ? " Se renuevan el " + esc(new Date(bal.renewableResetsAt).toLocaleDateString("es-AR", { day: "numeric", month: "long" })) + "." : ""}</small>
      </div>
      <div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="${refreshBal}"${conn.ok ? "" : " disabled"}><span class="spinner" aria-hidden="true"></span>Actualizar créditos</button>
      <button type="button" class="btn btn-ghost btn-sm" data-act="${clearC}">Vaciar caché del navegador (${cacheSize()})</button></div>
      <small class="hint">El servidor guarda búsquedas, canales y videos 12 a 24 h, y tendencias 1 h: repetir una consulta no gasta créditos.</small>`;
  }
  renderQuota();
}
