// Servidor HTTP sin dependencias externas (solo Node 20+).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { config, DRY_RUN } from './config.js';
import { firmaValida } from './firma.js';
import { contoda } from './contoda.js';
import { bandeja } from './salida.js';
import * as app from './app.js';

const PANEL = new URL('./panel.html', import.meta.url);

const enviar = (res, codigo, cuerpo, tipo = 'application/json') => {
  res.writeHead(codigo, { 'Content-Type': tipo + '; charset=utf-8' });
  res.end(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo));
};
const leer = (req) => new Promise((ok, mal) => { const t = []; req.on('data', (c) => t.push(c)); req.on('end', () => ok(Buffer.concat(t))); req.on('error', mal); });
// Endpoints internos (n8n, panel): Authorization: Bearer <INTERNAL_API_TOKEN>
// Sin INTERNAL_API_TOKEN solo se permite en modo de prueba; en producción se rechaza todo.
const autorizado = (req, url) => (!config.internoToken ? DRY_RUN : req.headers.authorization === `Bearer ${config.internoToken}` || url.searchParams.get('k') === config.internoToken);

export const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ruta = `${req.method} ${url.pathname}`;
  try {
    if (ruta === 'GET /health') return enviar(res, 200, { ok: true, dryRun: DRY_RUN });

    // Verificación del webhook al configurarlo en Meta
    if (ruta === 'GET /webhook/meta') {
      const ok = url.searchParams.get('hub.mode') === 'subscribe' && config.metaVerifyToken && url.searchParams.get('hub.verify_token') === config.metaVerifyToken;
      return ok ? enviar(res, 200, url.searchParams.get('hub.challenge'), 'text/plain') : enviar(res, 403, { error: 'token de verificación inválido' });
    }
    if (ruta === 'POST /webhook/meta') {
      const crudo = await leer(req);
      if (!firmaValida(crudo, req.headers['x-hub-signature-256'], config.metaAppSecret, { permitirSinSecreto: DRY_RUN })) return enviar(res, 401, { error: 'firma inválida' });
      enviar(res, 200, { ok: true }); // Meta exige respuesta rápida; se procesa después
      return app.webhookMeta(JSON.parse(crudo.toString() || '{}'), crudo, req.headers).catch((e) => console.error('[meta]', e));
    }

    // Chatwoot → Agent Bot (configurar la URL en Ajustes > Bots con ?k=<INTERNAL_API_TOKEN>)
    if (ruta === 'POST /webhook/chatwoot') {
      if (!autorizado(req, url)) return enviar(res, 401, { error: 'no autorizado' });
      const ev = JSON.parse((await leer(req)).toString() || '{}');
      return enviar(res, 200, app.webhookChatwoot(ev));
    }

    // Panel del Copiloto (Dashboard App dentro de Chatwoot)
    if (ruta === 'GET /panel') return enviar(res, 200, await readFile(PANEL, 'utf8'), 'text/html');

    if (!autorizado(req, url)) return enviar(res, 401, { error: 'no autorizado' });
    const m = url.pathname.match(/^\/api\/(ficha|seguimiento)\/([\w-]+)$/);
    if (req.method === 'GET' && m && m[1] === 'ficha') { const f = app.fichaDe(m[2]); return f ? enviar(res, 200, f) : enviar(res, 404, { error: 'sin ficha' }); }
    if (req.method === 'POST' && m && m[1] === 'seguimiento') return enviar(res, 200, await app.enviarSeguimiento(m[2]));
    if (ruta === 'GET /api/catalogo') return enviar(res, 200, contoda.catalogo());
    if (ruta === 'POST /api/catalogo') { const b = JSON.parse((await leer(req)).toString()); return enviar(res, 200, contoda.actualizar(b.items, b.fuente || 'n8n')); }
    if (ruta === 'GET /api/seguimiento/pendientes') return enviar(res, 200, app.pendientesSeguimiento());
    if (ruta === 'GET /api/informe') return enviar(res, 200, app.informe());
    if (ruta === 'POST /api/informe/enviar') return enviar(res, 200, await app.enviarInforme());
    if (ruta === 'POST /api/descuento') return enviar(res, 200, await app.pedirDescuento(JSON.parse((await leer(req)).toString())));
    if (ruta === 'POST /api/venta') return enviar(res, 200, app.registrarVenta(JSON.parse((await leer(req)).toString())));
    if (ruta === 'GET /api/dry-run' && DRY_RUN) return enviar(res, 200, bandeja.slice(-50));
    return enviar(res, 404, { error: 'ruta no encontrada' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) enviar(res, 500, { error: e.message });
  }
});

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  if (!DRY_RUN && (!config.metaAppSecret || !config.internoToken)) console.warn('⚠️ Falta META_APP_SECRET o INTERNAL_API_TOKEN: se rechazarán los webhooks y las llamadas internas.');
  servidor.listen(config.puerto, () => console.log(`copiloto-core en :${config.puerto}${DRY_RUN ? ' (modo de prueba: no envía nada a Meta ni a Chatwoot)' : ''}`));
}
