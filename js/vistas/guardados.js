// Guardados: videos, canales, temas e ideas, cada uno con notas.
import { esc, fmtCompact, ago, debounce, toast } from "../util.js";
import { state, removeSaved, setNotes, addIdea } from "../store.js";
import { sectionHead, card, act, seg, thumb, avatar, empty, go } from "../ui.js";
import { searchHash } from "./buscar.js";
import { downloadBackup, restoreInput } from "./ajustes.js";

const TABS = [["videos", "Videos"], ["channels", "Canales"], ["topics", "Temas"], ["ideas", "Ideas"]];
let armed = null;

export async function render(root, r, ctx) {
  const tab = TABS.some((t) => t[0] === r.params.t) ? r.params.t : "videos";
  const counts = Object.fromEntries(TABS.map(([k]) => [k, state.saved[k].length]));
  const tabs = seg("Tipo", TABS.map(([k, t]) => [k, `${t} (${counts[k]})`]), tab, (v) => go("#guardados?t=" + v));
  const tools = `<button type="button" class="btn btn-ghost" data-act="${act(downloadBackup)}">Exportar copia</button>${restoreInput(() => ctx.rerender())}`;
  const head = sectionHead("Guardados", "Lo que guardaste para no perderlo, con tus notas. Se incluye en la copia de seguridad.", tools);

  const keyOf = (it) => (tab === "topics" ? it.q : it.id);
  const notesBox = (it) => {
    const save = debounce((v) => { setNotes(tab, keyOf(it), v); }, 400);
    return `<label class="field"><span class="sr-only">Notas</span><textarea class="input" rows="2" placeholder="Notas…" data-act-input="${act((el) => save(el.value))}">${esc(it.notes || "")}</textarea></label>`;
  };
  const removeBtn = (it) => {
    const k = tab + ":" + keyOf(it);
    const id = act(() => {
      if (armed !== k) { armed = k; ctx.rerender(); return; }
      armed = null; removeSaved(tab, keyOf(it)); toast("Quitado."); ctx.rerender();
    });
    return `<button type="button" class="btn btn-ghost btn-sm btn-danger" data-act="${id}">${armed === k ? "¿Seguro? Quitar" : "Quitar"}</button>`;
  };

  const list = state.saved[tab];
  let body;
  if (tab === "ideas") {
    const add = act((form, ev) => {
      ev.preventDefault();
      const t = form.elements.text.value.trim();
      if (!t) return;
      addIdea(t, form.elements.notes.value.trim());
      toast("Idea guardada.");
      ctx.rerender();
    });
    body = `<form class="form-grid" data-act-submit="${add}">
        <label class="field"><span>Idea</span><input name="text" type="text" maxlength="200" required placeholder="Ej.: Probé 7 días seguidos de…"></label>
        <label class="field"><span>Notas</span><input name="notes" type="text" maxlength="500" placeholder="Ángulo, referencias, pilar…"></label>
        <div class="wide btn-row"><button class="btn btn-primary" type="submit">Agregar idea</button></div>
      </form>` +
      (list.length ? list.map((it) => `<div class="saved-item"><span aria-hidden="true" class="spark" style="font-size:22px">✦</span><div class="saved-main"><b>${esc(it.text)}</b><small>${esc(ago(it.at))}</small>${notesBox(it)}</div><div class="btn-row"><a class="btn btn-ghost btn-sm" href="${esc(searchHash(it.text))}">Buscar tema</a>${removeBtn(it)}</div></div>`).join("")
        : empty("Sin ideas", "Anotá ideas acá o guardá las que te propone la IA."));
  } else if (!list.length) {
    const how = { videos: "Tocá la estrella ☆ en cualquier video.", channels: "Usá «Guardar canal» en la sección Canal.", topics: "Usá «Guardar tema» en los resultados de una búsqueda." }[tab];
    body = empty("Nada guardado todavía", how);
  } else if (tab === "videos") {
    body = list.map((it) => `<div class="saved-item"><a href="#video/${encodeURIComponent(it.id)}" tabindex="-1" aria-hidden="true">${thumb(it)}</a><div class="saved-main"><a href="#video/${encodeURIComponent(it.id)}">${esc(it.title)}</a><small>${esc(it.channelTitle || "")}${it.views ? " · " + esc(fmtCompact(it.views)) + " vistas" : ""} · guardado ${esc(ago(it.at))}</small>${notesBox(it)}</div><div class="btn-row">${removeBtn(it)}</div></div>`).join("");
  } else if (tab === "channels") {
    body = list.map((it) => `<div class="saved-item">${avatar(it, 56)}<div class="saved-main"><a href="#canal/${encodeURIComponent(it.id)}">${esc(it.title)}</a><small>${esc(it.handle || "")}${it.subs != null ? " · " + esc(fmtCompact(it.subs)) + " subs" : ""} · guardado ${esc(ago(it.at))}</small>${notesBox(it)}</div><div class="btn-row">${removeBtn(it)}</div></div>`).join("");
  } else {
    body = list.map((it) => `<div class="saved-item"><span aria-hidden="true" style="font-size:22px">🔎</span><div class="saved-main"><a href="${esc(searchHash(it.q, it.params || {}))}">${esc(it.q)}</a><small>guardado ${esc(ago(it.at))}</small>${notesBox(it)}</div><div class="btn-row">${removeBtn(it)}</div></div>`).join("");
  }

  root.innerHTML = head + `<div class="tabs-row">${tabs}</div><div class="grid">${card({ span: 12, body: `<div class="list" style="gap:10px">${body}</div>` })}</div>`;
}
