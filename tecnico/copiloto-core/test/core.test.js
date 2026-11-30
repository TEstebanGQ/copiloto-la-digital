// Pruebas del servicio en modo de prueba (DRY_RUN): no sale nada a internet,
// las llamadas a Chatwoot, WhatsApp y Meta quedan en `bandeja` y se revisan aquí.
process.env.NODE_ENV = 'test';
process.env.DRY_RUN = '1';
process.env.DEBOUNCE_MS = '30';
process.env.META_VERIFY_TOKEN = 'verificar-123';
process.env.META_APP_SECRET = 'secreto-de-prueba';
process.env.GERENCIA_WA_ID = '573000000000';
process.env.CHATWOOT_URL = 'https://chatwoot.ejemplo';
process.env.CHATWOOT_TEAM_CABECERA = '2';

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const { servidor } = await import('../src/server.js');
const app = await import('../src/app.js');
const { bandeja } = await import('../src/salida.js');
const { store } = await import('../src/store.js');
const { mezclar } = await import('../src/llm.js');
const { clasificar } = await import('../../../shared/motor.js');

await new Promise((r) => servidor.listen(0, r));
const base = `http://localhost:${servidor.address().port}`;
test.after(() => servidor.close());
test.beforeEach(() => { bandeja.length = 0; store.limpiar(); });

const evento = (conv, content, extra = {}) => ({ event: 'message_created', message_type: 'incoming', content, conversation: { id: conv, status: 'pending' }, sender: { name: 'Laura Rincón', phone_number: '+573001114411' }, ...extra });
const charla = async (conv, msgs) => { for (const m of msgs) await app.webhookChatwoot(evento(conv, m), { esperar: true }); };
const firmar = (cuerpo) => 'sha256=' + crypto.createHmac('sha256', 'secreto-de-prueba').update(cuerpo).digest('hex');

test('verificación del webhook de Meta', async () => {
  const ok = await fetch(`${base}/webhook/meta?hub.mode=subscribe&hub.verify_token=verificar-123&hub.challenge=777`);
  assert.equal(await ok.text(), '777');
  const mal = await fetch(`${base}/webhook/meta?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=777`);
  assert.equal(mal.status, 403);
});

test('rechaza webhooks sin firma válida de Meta', async () => {
  const r = await fetch(`${base}/webhook/meta`, { method: 'POST', body: '{}', headers: { 'X-Hub-Signature-256': 'sha256=falsa' } });
  assert.equal(r.status, 401);
});

test('guarda el ctwa_clid del anuncio y lo usa en la venta (Conversions API)', async () => {
  const cuerpo = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { messages: [{ from: '573001114411', type: 'text', text: { body: 'Hola' }, referral: { ctwa_clid: 'CLID-123', headline: 'iPhone 17 Pro Max a cuotas' } }] } }] }] });
  const r = await fetch(`${base}/webhook/meta`, { method: 'POST', body: cuerpo, headers: { 'X-Hub-Signature-256': firmar(cuerpo) } });
  assert.equal(r.status, 200);
  await new Promise((ok) => setTimeout(ok, 20));
  await charla(7, ['Hola, vi el anuncio del iPhone 17 Pro Max']);
  assert.equal(store.conv.get(7).estado.ctwa_clid, 'CLID-123');
  const v = app.registrarVenta({ conversacion: 7, valor: 4900000 });
  assert.equal(v.enviado, true);
  const capi = bandeja.find((x) => x.servicio === 'meta-capi');
  assert.equal(capi.cuerpo.data[0].event_name, 'Purchase');
  assert.equal(capi.cuerpo.data[0].user_data.ctwa_clid, 'CLID-123');
  assert.equal(capi.cuerpo.data[0].custom_data.value, 4900000);
  assert.ok(!capi.url.includes('access_token=') || capi.url.includes('access_token=***'));
});

test('Agent Bot: una pregunta por mensaje y traspaso con ficha, etiqueta, equipo y estado abierto', async () => {
  await charla(10, ['Hola, vi el anuncio del iPhone 17 Pro Max', 'Nuevo', 'A cuotas con Addi', 'Ya me aprobaron con Addi, paso hoy por Cabecera']);
  const cw = bandeja.filter((x) => x.servicio === 'chatwoot');
  const respuestas = cw.filter((x) => x.url.endsWith('/messages') && x.cuerpo.private === false);
  assert.equal(respuestas.length, 4);
  for (const r of respuestas) assert.ok((r.cuerpo.content.match(/\?/g) || []).length <= 1, 'máximo una pregunta: ' + r.cuerpo.content);
  assert.ok(cw.some((x) => x.cuerpo?.private === true && x.cuerpo.content.includes('FICHA')));
  assert.ok(cw.some((x) => x.url.endsWith('/assignments') && x.cuerpo.team_id === 2));
  assert.ok(cw.some((x) => x.url.endsWith('/toggle_status') && x.cuerpo.status === 'open'));
  assert.equal(store.conv.get(10).estado.fase, 'TRASPASO');
});

test('después del traspaso el bot no vuelve a escribir', async () => {
  await charla(11, ['quiero hablar con una asesora']);
  bandeja.length = 0;
  await app.procesar('11', ['¿y trae cargador?']);
  assert.equal(bandeja.filter((x) => x.cuerpo?.private === false).length, 0);
  assert.equal(app.webhookChatwoot({ ...evento(11, 'hola'), conversation: { id: 11, status: 'open' } }).ignorado.includes('open'), true);
});

test('agrupa mensajes seguidos y responde una sola vez', async () => {
  const p1 = app.webhookChatwoot(evento(12, 'Buenas'), { esperar: true });
  const p2 = app.webhookChatwoot(evento(12, 'quiero el iPhone 16 y dar mi 13 como parte de pago'), { esperar: true });
  await Promise.all([p1, p2]);
  const respuestas = bandeja.filter((x) => x.cuerpo?.private === false);
  assert.equal(respuestas.length, 1);
  assert.equal(store.conv.get(12).estado.d.retoma.modelo, 'iPhone 13');
});

test('coexistencia: si la asesora escribe desde el celular, el bot se pausa', async () => {
  await charla(13, ['hola cuánto vale el iPhone 15']);
  const cuerpo = JSON.stringify({ entry: [{ changes: [{ field: 'smb_message_echoes', value: { message_echoes: [{ from: '57318', to: '573001114411', type: 'text', text: { body: 'Hola, soy Ana' } }] } }] }] });
  await fetch(`${base}/webhook/meta`, { method: 'POST', body: cuerpo, headers: { 'X-Hub-Signature-256': firmar(cuerpo) } });
  await new Promise((ok) => setTimeout(ok, 30));
  assert.equal(store.conv.get(13).estado.fase, 'ASESORA');
  bandeja.length = 0;
  await app.procesar('13', ['de contado']);
  assert.equal(bandeja.filter((x) => x.cuerpo?.private === false).length, 0);
});

test('gerencia: escalación y aprobación de descuento por WhatsApp', async () => {
  await charla(14, ['necesito hablar con el gerente, tengo un reclamo']);
  assert.ok(bandeja.some((x) => x.servicio === 'whatsapp' && x.cuerpo.to === '573000000000'));
  await app.mensajeGerencia({ from: '573000000000', type: 'text', text: { body: 'yo la atiendo' } });
  await charla(15, ['quiero el iphone 16', 'nuevo', '128', 'de contado', 'no', 'Cabecera']);
  await app.pedirDescuento({ conversacion: '15', valor: 100000, asesora: 'Sofía' });
  bandeja.length = 0;
  await app.mensajeGerencia({ from: '573000000000', type: 'text', text: { body: 'Sí, dale' } });
  assert.ok(bandeja.some((x) => x.cuerpo?.private === true && x.cuerpo.content.includes('APROBÓ')));
});

test('seguimiento: un Tibio sin respuesta por 24 h queda en la lista de n8n y sale con plantilla', async () => {
  await charla(16, ['hola cuánto vale el iPhone 15', 'de contado', 'lo pienso']);
  assert.equal(app.pendientesSeguimiento().length, 0);
  const lista = app.pendientesSeguimiento(Date.now() + 25 * 3600e3);
  assert.equal(lista[0].id, '16');
  bandeja.length = 0;
  await app.enviarSeguimiento('16');
  assert.equal(bandeja[0].cuerpo.template_params.name, 'seguimiento_disponible');
});

test('el informe diario cuenta chats, ventas y conversión', async () => {
  await charla(17, ['quiero el iphone 16', 'nuevo', '128', 'de contado', 'no', 'Cabecera']);
  app.registrarVenta({ conversacion: '17', valor: 3100000 });
  const r = await (await fetch(`${base}/api/informe`)).json();
  assert.equal(r.datos.ventas, 1);
  assert.match(r.texto, /Ventas: 1/);
});

test('IA: completa lo que las reglas no entendieron y lo que no sabe lo pasa a una persona', () => {
  const reglas = clasificar('me interesa el más nuevo, el pro max');
  const m = mezclar(reglas, { producto: 'iPhone 17 Pro Max', pago: null });
  assert.equal(m.producto, 'iPhone 17 Pro Max');
  assert.equal(mezclar(clasificar('¿hacen envíos a Cúcuta?'), { fueraDeAlcance: true }).humano, true);
  // las reglas mandan sobre la IA cuando ya entendieron algo
  assert.equal(mezclar(clasificar('quiero el iphone 16'), { producto: 'iPhone 15' }).producto, 'iPhone 16');
});
