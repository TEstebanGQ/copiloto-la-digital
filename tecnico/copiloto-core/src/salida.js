// Todas las llamadas a servicios externos pasan por aquí.
// En DRY_RUN no salen a internet: quedan en `bandeja` para revisarlas (y para las pruebas).
import { DRY_RUN } from './config.js';

export const bandeja = [];

export async function llamar(servicio, url, opciones = {}) {
  const reg = { servicio, metodo: opciones.method || 'GET', url: url.replace(/access_token=[^&]*/, 'access_token=***'), cuerpo: opciones.body ? JSON.parse(opciones.body) : undefined };
  if (DRY_RUN) {
    bandeja.push(reg);
    return { ok: true, dryRun: true, json: async () => ({ dryRun: true }) };
  }
  const r = await fetch(url, { ...opciones, headers: { 'Content-Type': 'application/json', ...(opciones.headers || {}) } });
  if (!r.ok) console.error(`[${servicio}] ${reg.metodo} ${reg.url} → ${r.status} ${await r.text()}`);
  return r;
}
