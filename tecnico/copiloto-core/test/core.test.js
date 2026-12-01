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

const H = 3600e3;
const plantillas = () => bandeja.filter((x) => x.cuerpo?.template_params).map((x) => x.cuerpo.template_params);

test('seguimiento Tibio: plantilla a las 24 h, otra a los 3 días con la objeción, y nada más', async () => {
  await charla(16, ['hola cuánto vale el iPhone 15', 'de contado', 'lo pienso']);
  const t0 = Date.now();
  assert.equal(app.pendientesSeguimiento(t0).length, 0);
  assert.deepEqual(app.pendientesSeguimiento(t0 + 25 * H).map((x) => [x.id, x.tipo]), [['16', 'tibio']]);
  bandeja.length = 0;
  await app.enviarSeguimiento('16', t0 + 25 * H);
  assert.equal(plantillas()[0].name, 'seguimiento_disponible');
  assert.equal(app.pendientesSeguimiento(t0 + 48 * H).length, 0, 'el segundo espera hasta el día 3');
  await app.enviarSeguimiento('16', t0 + 73 * H);
  assert.equal(plantillas()[1].name, 'seguimiento_objecion');
  assert.equal(app.pendientesSeguimiento(t0 + 30 * 24 * H).length, 0, 'después de dos recordatorios no se insiste');
});

test('seguimiento Frío: si ya cotizó un equipo, plantilla a los 7 días (no antes)', async () => {
  await charla(18, ['busco un iPhone 16', 'lo pienso']);
  const s = store.conv.get(18).estado;
  assert.equal(s.temperatura, 'Frío');
  const t0 = Date.now();
  assert.equal(app.pendientesSeguimiento(t0 + 6 * 24 * H).length, 0);
  assert.equal(app.pendientesSeguimiento(t0 + 7 * 24 * H + H)[0].tipo, 'frio');
  bandeja.length = 0;
  await app.enviarSeguimiento('18', t0 + 7 * 24 * H + H);
  assert.equal(plantillas()[0].name, 'seguimiento_disponible');
});

test('seguimiento Caliente: alerta interna si la asesora no responde en 2 h', async () => {
  await charla(19, ['Ya me aprobaron con Addi el iPhone 16, paso por Cabecera']);
  const t0 = Date.now();
  assert.equal(app.pendientesSeguimiento(t0 + H).length, 0);
  assert.equal(app.pendientesSeguimiento(t0 + 2 * H + 60e3)[0].tipo, 'alerta-asesora');
  bandeja.length = 0;
  await app.enviarSeguimiento('19', t0 + 2 * H + 60e3);
  assert.ok(bandeja.some((x) => x.cuerpo?.private === true && x.cuerpo.content.includes('ALERTA')));
  assert.equal(bandeja.filter((x) => x.cuerpo?.private === false).length, 0, 'la alerta no le escribe al cliente');
});

test('si la asesora ya respondió no hay alerta, y el crédito sin cerrar recibe recordatorio a las 24 h', async () => {
  await charla(20, ['Ya me aprobaron con Addi el iPhone 16, paso por Cabecera']);
  app.webhookChatwoot({ event: 'message_created', message_type: 'outgoing', content: 'Hola, soy Sofía', conversation: { id: 20, status: 'open' }, sender: { type: 'user', name: 'Sofía' } });
  const t0 = Date.now();
  assert.equal(store.conv.get(20).estado.fase, 'ASESORA');
  assert.equal(app.pendientesSeguimiento(t0 + 3 * H).length, 0);
  bandeja.length = 0;
  await app.enviarSeguimiento('20', t0 + 25 * H);
  const p = plantillas()[0];
  assert.equal(p.name, 'credito_aprobado_recordatorio');
  assert.equal(p.category, 'UTILITY');
  assert.equal(p.processed_params['2'], 'Addi');
});

test('el informe diario cuenta chats, ventas y conversión de hoy', async () => {
  await charla(17, ['quiero el iphone 16', 'nuevo', '128', 'de contado', 'no', 'Cabecera']);
  app.registrarVenta({ conversacion: '17', valor: 3100000 });
  const r = await (await fetch(`${base}/api/informe`)).json();
  assert.equal(r.datos.ventas, 1);
  assert.match(r.texto, /Ventas: 1/);
  const manana = app.informe(Date.now() + 26 * H);
  assert.equal(manana.datos.chats, 0, 'los chats de ayer no cuentan en el informe de hoy');
  assert.equal(manana.datos.ventas, 0);
});

test('gerencia: con dos solicitudes abiertas pregunta cuál, y "sí #N" aprueba la correcta con su condición', async () => {
  await charla(21, ['quiero el iphone 16', 'nuevo', '128', 'de contado', 'no', 'Cabecera']);
  await charla(22, ['quiero el iphone 15', 'de contado', 'no', 'Cuarta Etapa']);
  const a = await app.pedirDescuento({ conversacion: '21', valor: 100000, asesora: 'Sofía' });
  const b = await app.pedirDescuento({ conversacion: '22', valor: 50000, asesora: 'Ana' });
  bandeja.length = 0;
  await app.mensajeGerencia({ from: '573000000000', type: 'text', text: { body: 'Sí, dale' } });
  assert.equal(bandeja.filter((x) => x.cuerpo?.private === true).length, 0, 'no adivina');
  assert.match(bandeja.find((x) => x.servicio === 'whatsapp').cuerpo.text.body, /2 solicitudes abiertas/);
  bandeja.length = 0;
  await app.mensajeGerencia({ from: '573000000000', type: 'text', text: { body: `Dale el #${b.codigo}, pero que se lleve el forro` } });
  const nota = bandeja.find((x) => x.cuerpo?.private === true);
  assert.ok(nota.url.includes('/conversations/22/'), 'se aplica a la solicitud que dijo');
  assert.match(nota.cuerpo.content, /APROBÓ.*Condición: que se lleve el forro/);
  assert.equal(store.descuento.abiertos().map((x) => x.codigo).join(), String(a.codigo));
});

test('seguridad: sin META_APP_SECRET la firma solo se acepta en modo de prueba', async () => {
  const { firmaValida } = await import('../src/firma.js');
  assert.equal(firmaValida(Buffer.from('{}'), undefined, ''), false);
  assert.equal(firmaValida(Buffer.from('{}'), undefined, '', { permitirSinSecreto: true }), true);
});

test('IA: completa lo que las reglas no entendieron y lo que no sabe lo pasa a una persona', () => {
  const reglas = clasificar('me interesa el más nuevo, el pro max');
  const m = mezclar(reglas, { producto: 'iPhone 17 Pro Max', pago: null });
  assert.equal(m.producto, 'iPhone 17 Pro Max');
  assert.equal(mezclar(clasificar('¿hacen envíos a Cúcuta?'), { fueraDeAlcance: true }).humano, true);
  // las reglas mandan sobre la IA cuando ya entendieron algo
  assert.equal(mezclar(clasificar('quiero el iphone 16'), { producto: 'iPhone 15' }).producto, 'iPhone 16');
});
