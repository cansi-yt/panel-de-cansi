// Compatibilidad: las vistas viejas importaban de acá. Ahora todo sale de vidIQ.
import * as vq from "./vidiq.js";
import { vidiqRef } from "./data.js";
export { YtError } from "./vidiq.js";

export async function channelByRef(ref, o = {}) {
  return vq.channelStats(vidiqRef(ref), o);
}

export async function testKey() {
  const s = await vq.status();
  if (!s.ok) throw new vq.YtError(s.error || "El panel no está conectado a vidIQ.", s.kind || "nokey");
  return s;
}
