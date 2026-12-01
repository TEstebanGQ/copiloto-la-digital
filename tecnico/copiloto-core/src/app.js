// Lógica del servicio, separada del servidor HTTP para poder probarla.
import { nuevaConversacion, turno, ficha, money, SEDES, proximoSeguimiento, mensajeSeguimiento, decisionGerencia } from '../../../shared/motor.js';
import { config } from './config.js';
import { store } from './store.js';
import { agrupar } from './debounce.js';
import { chatwoot } from './chatwoot.js';
import { whatsapp } from './whatsapp.js';
import { clasificarConIA } from './llm.js';
import { enviarCompra } from './meta-capi.js';
import { llamar } from './salida.js';

const digitos = (t) => String(t || '').replace(/\D/g, '');
const log = (...a) => { if (process.env.NODE_ENV !== 'test') console.log(new Date().toISOString(), ...a); };

// ---------- 1. Webhook de Meta (WhatsApp Cloud API)
// Se guarda el ctwa_clid del anuncio, se detecta cuando una asesora escribe desde la app (coexistencia),
// se atienden los mensajes de gerencia y el resto se reenvía tal cual a Chatwoot.
export async function webhookMeta(cuerpo, cuerpoCrudo, cabeceras = {}) {
  let paraChatwoot = false;
  for (const entry of cuerpo.entry || []) {
    for (const ch of entry.changes || []) {
      const v = ch.value || {};
      if (ch.field === 'messages') {
        for (const m of v.messages || []) {
          if (config.gerenciaWaId && digitos(m.from) === digitos(config.gerenciaWaId)) { await mensajeGerencia(m); continue; }
          paraChatwoot = true;
          if (m.referral && m.referral.ctwa_clid) {
            store.contacto.set(digitos(m.from), { ctwa_clid: m.referral.ctwa_clid, origen: `Anuncio Meta · ${m.referral.headline || m.referral.source_id || ''}`.trim() });
            log('[meta] ctwa_clid guardado para', digitos(m.from));
          }
        }
        if (v.statuses) paraChatwoot = true;
      } else if (ch.field === 'smb_message_echoes') {
        // La asesora escribió desde la app WhatsApp Business del celular: el bot se pausa en ese chat.
        for (const m of v.message_echoes || []) await pausarBotPorTelefono(digitos(m.to));
        paraChatwoot = true;
      } else {
        // history, smb_app_state_sync, etc. también los procesa Chatwoot
        paraChatwoot = true;
      }
    }
  }
  if (paraChatwoot && config.chatwootWebhookWhatsapp) {
    await llamar('chatwoot-reenvio', config.chatwootWebhookWhatsapp, { method: 'POST', headers: { 'X-Hub-Signature-256': cabeceras['x-hub-signature-256'] || '' }, body: cuerpoCrudo.toString() });
  }
}

async function pausarBotPorTelefono(tel) {
  store.contacto.set(tel, { pausadoPorAsesora: true });
  for (const c of store.conv.lista()) {
    if (digitos(c.estado.telefono) === tel && c.estado.fase === 'BOT') {
      c.estado.fase = 'ASESORA';
      store.conv.set(c.id, c);
      await chatwoot.abrir(c.id);
      log('[coexistencia] bot pausado en la conversación', c.id);
    }
  }
}

// ---------- 2. Agent Bot de Chatwoot
// Chatwoot avisa cada mensaje nuevo. El bot solo responde conversaciones en estado "pending" (las suyas).
export function webhookChatwoot(ev, { esperar = false } = {}) {
  if (ev.event !== 'message_created' || ev.private) return { ignorado: 'no es un mensaje del chat' };
  const conv = ev.conversation || {};
  const id = String(conv.id);
  registrarActividad(id, ev);
  if (ev.message_type !== 'incoming') return { ignorado: 'no es un mensaje entrante del cliente' };
  if (conv.status && conv.status !== 'pending') return { ignorado: `conversación en estado ${conv.status}: la atiende una persona` };
  const remitente = ev.sender || conv.meta?.sender || {};
  if (!store.conv.get(id)) {
    const tel = digitos(remitente.phone_number);
    const ct = store.contacto.get(tel);
    const estado = nuevaConversacion({ id, nombre: remitente.name, telefono: remitente.phone_number, origen: ct.origen || 'Orgánico (sin anuncio)', ctwa_clid: ct.ctwa_clid || null });
    if (ct.pausadoPorAsesora) estado.fase = 'ASESORA';
    const ahora = Date.now();
    store.conv.set(id, { estado, creado: ahora, ultimoMensaje: ahora, seguimientos: 0 });
  }
  const p = new Promise((res) => agrupar(id, ev.content || '', config.debounceMs, (textos, hecho) => (textos ? procesar(id, textos).then((r) => { res(r); return r; }) : res(hecho))));
  return esperar ? p : { encolado: true };
}

// Los tiempos del seguimiento se cuentan desde el último mensaje del cliente o de la asesora.
// Los mensajes del bot y las plantillas no cuentan. Si el cliente vuelve a escribir, la secuencia arranca de nuevo.
// (Chatwoot marca al remitente como sender.type "user" cuando es una asesora: validar con la versión instalada.)
function registrarActividad(id, ev) {
  const reg = store.conv.get(id);
  if (!reg) return;
  const ahora = Date.now();
  if (ev.message_type === 'incoming') store.conv.set(id, { ...reg, ultimoMensaje: ahora, seguimientos: 0 });
  else if (ev.message_type === 'outgoing' && ev.sender?.type === 'user') {
    const estado = reg.estado.fase === 'TRASPASO' ? { ...reg.estado, fase: 'ASESORA' } : reg.estado;
    store.conv.set(id, { ...reg, estado, ultimoMensaje: ahora, atendido: true });
  }
}

export async function procesar(id, textos) {
  const reg = store.conv.get(id);
  const texto = textos.join(' ');
  if (reg.estado.fase !== 'BOT') return { respuesta: null }; // guardia: el bot nunca escribe después del traspaso
  const clasif = await clasificarConIA(texto, { pregunta: reg.estado.pregunta });
  const r = turno(reg.estado, texto, clasif);
  const antes = reg.estado.fase;
  // se mezcla con lo último guardado: mientras la IA pensaba pudo llegar otro mensaje (registrarActividad)
  store.conv.set(id, { ...store.conv.get(id), estado: r.estado, ...(antes === 'BOT' && r.estado.fase === 'TRASPASO' ? { traspasoEn: Date.now() } : {}) });
  if (textos.length > 1) log('[debounce]', id, `agrupó ${textos.length} mensajes`);
  if (r.respuesta) await chatwoot.responder(id, r.respuesta);
  await chatwoot.atributos(id, { etapa: r.estado.etapa, temperatura: r.estado.temperatura, sede: r.estado.sede || '' });
  if (antes === 'BOT' && r.estado.fase === 'TRASPASO') await traspasar(id, r.estado);
  if (r.eventos.some((e) => e.tipo === 'seguimiento')) await chatwoot.etiquetas(id, ['seguimiento', r.estado.temperatura.toLowerCase()]);
  return r;
}

async function traspasar(id, s) {
  await chatwoot.nota(id, ficha(s).texto);
  await chatwoot.etiquetas(id, [s.temperatura.toLowerCase(), s.sede ? s.sede.toLowerCase().replace(/\s/g, '-') : 'sin-sede']);
  if (s.sede) await chatwoot.asignarEquipo(id, config.equipos[s.sede]);
  await chatwoot.abrir(id);
  if (s.motivoTraspaso === 'Pidió hablar con gerencia') {
    const codigo = nuevaSolicitud('e' + id, { tipo: 'escalacion', conversacion: id, nombre: s.nombre });
    await avisarGerencia(`⚠️ Solicitud #${codigo} · ${s.nombre} pidió hablar con gerencia (${s.sede || 'sin sede'}).\nResponda "yo" para atenderlo usted o "asesora" para derivarlo.`);
  }
  log('[traspaso]', id, s.motivoTraspaso, '→', s.asesora);
}

// ---------- 3. Canal de gerencia
// Cada solicitud (escalación o descuento) lleva un número. Si hay varias abiertas, gerencia responde "sí #3";
// si no dice cuál, se le pregunta en vez de adivinar.
let consecutivo = 0;
function nuevaSolicitud(id, datos) {
  const codigo = ++consecutivo;
  store.descuento.set(id, { ...datos, codigo, abierto: true });
  return codigo;
}
const describir = (p) => `#${p.codigo} · ${p.tipo === 'escalacion' ? `${p.nombre} pide hablar con gerencia` : `descuento de ${money(p.valor)} para ${p.nombre}`}`;

async function avisarGerencia(texto) {
  if (!config.gerenciaWaId) return;
  // Si gerencia no ha escrito en 24 h, Meta exige plantilla. Se usa siempre la plantilla "aviso_gerencia" para no fallar.
  await whatsapp.plantilla(config.gerenciaWaId, 'aviso_gerencia', [texto]);
}

export async function pedirDescuento({ conversacion, valor, asesora }) {
  const reg = store.conv.get(conversacion);
  const s = reg?.estado;
  const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const codigo = nuevaSolicitud(id, { tipo: 'descuento', conversacion: String(conversacion), valor: Number(valor), asesora, nombre: s ? s.nombre : 'conversación ' + conversacion });
  await avisarGerencia(`💸 Solicitud #${codigo} · ${asesora || 'La asesora'} pide descuento de ${money(valor)} para ${s ? s.nombre + ' · ' + [s.d.producto, s.d.capacidad].filter(Boolean).join(' ') : 'conversación ' + conversacion}. Responda "sí" o "no" (texto o nota de voz).`);
  await chatwoot.nota(conversacion, `Se pidió a gerencia un descuento de ${money(valor)} (solicitud #${codigo}).`);
  return { id, codigo };
}

export async function mensajeGerencia(m) {
  let texto = m.text?.body || '';
  if (m.type === 'audio') texto = (await transcribir(m.audio?.id)) || '';
  const abiertas = store.descuento.abiertos();
  if (!abiertas.length) return whatsapp.texto(config.gerenciaWaId, 'Anotado 👍 No hay solicitudes pendientes.');
  const d = decisionGerencia(texto);
  const pend = d.codigo ? abiertas.find((p) => p.codigo === d.codigo) : abiertas.length === 1 ? abiertas[0] : null;
  if (!pend) return whatsapp.texto(config.gerenciaWaId, `Tengo ${abiertas.length} solicitudes abiertas:\n${abiertas.map(describir).join('\n')}\n¿A cuál responde? Por ejemplo: "sí #${abiertas[0].codigo}".`);
  if (pend.tipo === 'escalacion') {
    if (!d.yo && !d.asesora) return whatsapp.texto(config.gerenciaWaId, `Solicitud #${pend.codigo}: ¿lo atiende usted ("yo") o una asesora ("asesora")?`);
    store.descuento.set(pend.id, { ...pend, abierto: false });
    await chatwoot.nota(pend.conversacion, d.yo ? 'Gerencia: "La atiendo yo personalmente."' : 'Gerencia: "Que la atienda la asesora."');
    return whatsapp.texto(config.gerenciaWaId, d.yo ? 'Listo, quedó a su nombre.' : 'Listo, se lo paso a la asesora.');
  }
  if (!d.aprueba && !d.rechaza) return whatsapp.texto(config.gerenciaWaId, `¿Aprueba el descuento de ${money(pend.valor)} (solicitud #${pend.codigo})? Responda sí o no.`);
  store.descuento.set(pend.id, { ...pend, abierto: false, aprobado: d.aprueba, condicion: d.condicion });
  await chatwoot.nota(pend.conversacion, `Gerencia ${d.aprueba ? 'APROBÓ' : 'no aprobó'} el descuento de ${money(pend.valor)}${d.condicion ? `. Condición: ${d.condicion}` : ''}${m.type === 'audio' ? ` (nota de voz: "${texto}")` : ''}.`);
  return whatsapp.texto(config.gerenciaWaId, `Listo ✅ Descuento ${d.aprueba ? 'aprobado' : 'no aprobado'}${d.condicion ? `, con la condición: ${d.condicion}` : ''}. Ya le avisé a la asesora.`);
}

// Nota de voz → texto. Paso 1 (descargar el audio de Meta) está hecho; paso 2 depende del proveedor
// de voz a texto que elija La Digital (p. ej. Whisper). En modo de prueba devuelve null.
export async function transcribir(mediaId) {
  if (!mediaId) return null;
  const meta = await llamar('whatsapp-media', `https://graph.facebook.com/${config.graphVersion}/${mediaId}`, { headers: { Authorization: `Bearer ${config.metaToken}` } });
  if (meta.dryRun || !process.env.STT_URL) return null;
  const { url } = await meta.json();
  const audio = await fetch(url, { headers: { Authorization: `Bearer ${config.metaToken}` } });
  const r = await fetch(process.env.STT_URL, { method: 'POST', headers: { Authorization: `Bearer ${process.env.STT_API_KEY || ''}`, 'Content-Type': 'audio/ogg' }, body: await audio.arrayBuffer() });
  return (await r.json()).text || null;
}

// ---------- 4. Seguimiento (lo llama n8n cada hora) e informe diario
// Las reglas (Tibio 24 h y 3 días, Frío 7 días, alerta de 2 h, crédito sin cerrar) están en el motor compartido.
const H = 3600e3;
function pasoPendiente(c, ahora) {
  if (c.venta) return null;
  const p = proximoSeguimiento(c.estado, { enviados: c.seguimientos || 0, atendido: c.atendido, alertado: c.alertado });
  if (!p) return null;
  const desde = p.tipo === 'alerta-asesora' ? c.traspasoEn : (c.ultimoMensaje || c.actualizado);
  return desde && (ahora - desde) / H >= p.horas ? p : null;
}

export function pendientesSeguimiento(ahora = Date.now()) {
  return store.conv.lista()
    .map((c) => ({ c, p: pasoPendiente(c, ahora) }))
    .filter((x) => x.p)
    .map(({ c, p }) => ({ id: c.id, tipo: p.tipo, nombre: c.estado.nombre, temperatura: c.estado.temperatura, producto: c.estado.d.producto }));
}

export async function enviarSeguimiento(id, ahora = Date.now()) {
  const reg = store.conv.get(id);
  if (!reg) return { error: 'no existe' };
  const p = pasoPendiente(reg, ahora); // se recalcula al enviar: el cliente pudo haber escrito mientras tanto
  if (!p) return { enviado: false, motivo: 'no hay seguimiento pendiente' };
  const m = mensajeSeguimiento(reg.estado, p.tipo);
  if (p.tipo === 'alerta-asesora') {
    await chatwoot.nota(id, m.nota);
    await chatwoot.etiquetas(id, ['sin-respuesta', 'caliente']);
    store.conv.set(id, { ...reg, alertado: true });
  } else {
    await chatwoot.plantilla(id, m.plantilla, m.parametros, m.texto, m.categoria);
    store.conv.set(id, { ...reg, seguimientos: (reg.seguimientos || 0) + 1 });
  }
  return { enviado: true, tipo: p.tipo };
}

// Informe del día (hora de Colombia): chats nuevos y ventas registradas hoy, más lo que sigue abierto.
const dia = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
export function informe(ahora = Date.now()) {
  const hoy = dia(ahora);
  const todas = store.conv.lista();
  const l = todas.filter((c) => dia(c.creado || c.actualizado) === hoy);
  const ventas = todas.filter((c) => c.venta && dia(c.ventaEn || c.actualizado) === hoy);
  const cuenta = (lista, f) => lista.filter(f).length;
  const datos = {
    chats: l.length,
    porSede: Object.fromEntries(Object.keys(SEDES).map((k) => [k, cuenta(l, (c) => c.estado.sede === k)])),
    ventas: ventas.length,
    valorVentas: ventas.reduce((a, c) => a + c.venta, 0),
    conversion: l.length ? +(ventas.length / l.length * 100).toFixed(1) : 0,
    calientesSinCerrar: cuenta(todas, (c) => c.estado.temperatura === 'Caliente' && !c.venta),
    creditosAbiertos: cuenta(todas, (c) => /crédito/i.test(c.estado.motivoTraspaso || '') && !c.venta),
    tibios: cuenta(todas, (c) => c.estado.temperatura === 'Tibio' && c.estado.fase === 'BOT'),
    deAnuncio: cuenta(l, (c) => c.estado.ctwa_clid),
  };
  const texto = `📊 Informe de hoy\nChats nuevos: ${datos.chats} (Cuarta Etapa ${datos.porSede['Cuarta Etapa']} · Cabecera ${datos.porSede.Cabecera})\nVentas: ${datos.ventas} (${money(datos.valorVentas)}) → conversión ${datos.conversion} % (meta 12 %)\nCalientes sin cerrar: ${datos.calientesSinCerrar} · Créditos abiertos: ${datos.creditosAbiertos} · Tibios: ${datos.tibios}\nLlegaron por anuncio: ${datos.deAnuncio}`;
  return { datos, texto };
}

export async function enviarInforme() {
  const r = informe();
  await avisarGerencia(r.texto);
  return r;
}

// ---------- 5. Venta registrada en caja → Meta
export function registrarVenta({ conversacion, valor }) {
  const reg = store.conv.get(conversacion);
  if (!reg) return { error: 'conversación no encontrada' };
  reg.venta = Number(valor);
  reg.ventaEn = Date.now();
  reg.estado.fase = 'RESUELTO';
  store.conv.set(conversacion, reg);
  return enviarCompra(reg.estado, Number(valor));
}

export function fichaDe(id) {
  const reg = store.conv.get(id);
  return reg ? { ...ficha(reg.estado), estado: reg.estado } : null;
}
