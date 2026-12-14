// Arranque, navegación por hash y eventos globales.
import { $, $$, parseInput, toast } from "./util.js";
import { isDemo, state, conn } from "./store.js";
import { status } from "./vidiq.js";
import { resetActions, runAction, closeMenu, errorBox, go } from "./ui.js";
import { searchHash } from "./vistas/buscar.js";
import * as inicio from "./vistas/inicio.js";
import * as buscar from "./vistas/buscar.js";
import * as video from "./vistas/video.js";
import * as canal from "./vistas/canal.js";
import * as competencia from "./vistas/competencia.js";
import * as tendencias from "./vistas/tendencias.js";
import * as guardados from "./vistas/guardados.js";
import * as ajustes from "./vistas/ajustes.js";
import * as miniaturas from "./vistas/miniaturas.js";

const VIEWS = { inicio, buscar, video, miniaturas, canal, competencia, tendencias, guardados, ajustes };
const TITLES = { inicio: "Inicio", buscar: "Buscar tema", video: "Video", miniaturas: "Miniaturas", canal: "Canal", competencia: "Competencia", tendencias: "Tendencias", guardados: "Guardados", ajustes: "Ajustes" };

export function parseHash() {
  const [path, qs] = location.hash.slice(1).split("?");
  const [name, ...rest] = path.split("/");
  let arg = rest.join("/");
  try { arg = decodeURIComponent(arg); } catch (e) { /* se usa tal cual */ }
  return {
    name: VIEWS[name] ? name : "inicio",
    arg,
    params: Object.fromEntries(new URLSearchParams(qs || ""))
  };
}

let token = 0;
let lastView = "";

async function route() {
  closeMenu();
  resetActions();
  const r = parseHash();
  const my = ++token;
  $$(".pills a").forEach((a) => {
    if (a.dataset.view === r.name) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  $("#demoBar").hidden = !isDemo() || r.name === "ajustes";
  if (r.name !== "buscar") $("#gq").value = "";
  document.title = TITLES[r.name] + " · YouTube Strategy Hub";
  if (lastView !== r.name) { window.scrollTo(0, 0); lastView = r.name; }
  const root = $("#view");
  root.innerHTML = "";
  // Re-dispara la animación de entrada.
  root.style.animation = "none"; void root.offsetWidth; root.style.animation = "";
  const ctx = { alive: () => my === token, rerender: () => route() };
  try {
    await VIEWS[r.name].render(root, r, ctx);
  } catch (e) {
    console.error(e);
    if (ctx.alive()) root.innerHTML = errorBox(e, { retry: ctx.rerender });
  }
}

function onSearch(ev) {
  ev.preventDefault();
  const q = $("#gq").value;
  const p = parseInput(q);
  if (!p) { $("#gq").focus(); return; }
  if (p.type === "video") go("#video/" + p.id);
  else if (p.type === "channel") go("#canal/" + encodeURIComponent(p.ref));
  else go(searchHash(p.q));
  $("#gq").blur();
}

function bind() {
  window.addEventListener("hashchange", route);
  $("#globalSearch").addEventListener("submit", onSearch);

  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-act]");
    if (el && !el.disabled) runAction(el.dataset.act, el, ev);
    if (!ev.target.closest(".menu") && !ev.target.closest(".menu-btn")) closeMenu();
  });
  document.addEventListener("submit", (ev) => {
    const f = ev.target.closest("form[data-act-submit]");
    if (f) { ev.preventDefault(); runAction(f.dataset.actSubmit, f, ev); }
  });
  document.addEventListener("change", (ev) => {
    const el = ev.target.closest("[data-act-change]");
    if (el) runAction(el.dataset.actChange, el, ev);
  });
  document.addEventListener("input", (ev) => {
    const el = ev.target.closest("[data-act-input]");
    if (el) runAction(el.dataset.actInput, el, ev);
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeMenu();
    if (ev.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { ev.preventDefault(); $("#gq").focus(); }
  });
  window.addEventListener("resize", closeMenu);
}

export async function connect() {
  const s = await status();
  Object.assign(conn, { ok: !!s.ok, kind: s.kind || "", error: s.error || "", balance: s.balance || null, tools: s.tools || [], yt: s.yt || { ok: false, kind: s.kind || "noserver", error: "", quota: { used: 0, limit: 10000 } } });
  return conn;
}

bind();
connect().then(() => {
  route();
  if (isDemo() && !location.hash) toast(conn.kind === "noserver" ? "Datos de ejemplo: abrí el panel con iniciar.bat para ver datos de vidIQ." : "Datos de ejemplo: " + (conn.error || "revisá la conexión en Ajustes."));
});
