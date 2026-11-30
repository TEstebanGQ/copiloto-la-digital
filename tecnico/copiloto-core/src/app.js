// Lógica del servicio, separada del servidor HTTP para poder probarla.
import { nuevaConversacion, turno, ficha, money, SEDES } from '../../../shared/motor.js';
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
  if (ev.event !== 'message_created' || ev.message_type !== 'incoming' || ev.private) return { ignorado: 'no es un mensaje entrante del cliente' };
  const conv = ev.conversation || {};
  if (conv.status && conv.status !== 'pending') return { ignorado: `conversación en estado ${conv.status}: la atiende una persona` };
  const id = String(conv.id);
  const remitente = ev.sender || conv.meta?.sender || {};
  if (!store.conv.get(id)) {
    const tel = digitos(remitente.phone_number);
    const ct = store.contacto.get(tel);
    const estado = nuevaConversacion({ id, nombre: remitente.name, telefono: remitente.phone_number, origen: ct.origen || 'Orgánico (sin anuncio)', ctwa_clid: ct.ctwa_clid || null });
    if (ct.pausadoPorAsesora) estado.fase = 'ASESORA';
    store.conv.set(id, { estado });
  }
  const p = new Promise((res) => agrupar(id, ev.content || '', config.debounceMs, (textos, hecho) => (textos ? procesar(id, textos).then((r) => { res(r); return r; }) : res(hecho))));
  return esperar ? p : { encolado: true };
}

export async function procesar(id, textos) {
  const reg = store.conv.get(id);
  const texto = textos.join(' ');
  if (reg.estado.fase !== 'BOT') return { respuesta: null }; // guardia: el bot nunca escribe después del traspaso
  const clasif = await clasificarConIA(texto, { pregunta: reg.estado.pregunta });
  const r = turno(reg.estado, texto, clasif);
  const antes = reg.estado.fase;
  reg.estado = r.estado;
  store.conv.set(id, reg);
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
    const pid = 'e' + id;
    store.descuento.set(pid, { tipo: 'escalacion', conversacion: id, abierto: true });
    await avisarGerencia(`⚠️ ${s.nombre} pidió hablar con gerencia (${s.sede || 'sin sede'}).\nResponda "yo" para atenderlo usted o "asesora" para derivarlo.`);
  }
  log('[traspaso]', id, s.motivoTraspaso, '→', s.asesora);
}

// ---------- 3. Canal de gerencia
async function avisarGerencia(texto) {
  if (!config.gerenciaWaId) return;
  // Si gerencia no ha escrito en 24 h, Meta exige plantilla. Se usa siempre la plantilla "aviso_gerencia" para no fallar.
  await whatsapp.plantilla(config.gerenciaWaId, 'aviso_gerencia', [texto]);
}

export async function pedirDescuento({ conversacion, valor, asesora }) {
  const reg = store.conv.get(conversacion);
  const id = 'd' + Date.now().toString(36);
  store.descuento.set(id, { tipo: 'descuento', conversacion: String(conversacion), valor: Number(valor), asesora, abierto: true });
  const s = reg?.estado;
  await avisarGerencia(`💸 ${asesora || 'La asesora'} pide descuento de ${money(valor)} para ${s ? s.nombre + ' · ' + [s.d.producto, s.d.capacidad].filter(Boolean).join(' ') : 'conversación ' + conversacion}. Responda "sí" o "no" (texto o nota de voz).`);
  await chatwoot.nota(conversacion, `Se pidió a gerencia un descuento de ${money(valor)}.`);
  return { id };
}

export async function mensajeGerencia(m) {
  let texto = m.text?.body || '';
  if (m.type === 'audio') texto = (await transcribir(m.audio?.id)) || '';
  const pend = store.descuento.abiertos().at(-1);
  if (!pend) return whatsapp.texto(config.gerenciaWaId, 'Anotado 👍 No hay solicitudes pendientes.');
  const t = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (pend.tipo === 'escalacion') {
    const yo = /\b(yo|la atiendo|lo atiendo)\b/.test(t);
    store.descuento.set(pend.id, { ...pend, abierto: false });
    await chatwoot.nota(pend.conversacion, yo ? 'Gerencia: "La atiendo yo personalmente."' : 'Gerencia: "Que la atienda la asesora."');
    return whatsapp.texto(config.gerenciaWaId, yo ? 'Listo, quedó a su nombre.' : 'Listo, se lo paso a la asesora.');
  }
  const ok = /\b(si|dale|aprob\w*|ok|listo|hagale)\b/.test(t) && !/^\s*no\b/.test(t);
  const no = /^\s*no\b/.test(t);
  if (!ok && !no) return whatsapp.texto(config.gerenciaWaId, `¿Aprueba el descuento de ${money(pend.valor)}? Responda sí o no.`);
  store.descuento.set(pend.id, { ...pend, abierto: false, aprobado: ok });
  await chatwoot.nota(pend.conversacion, `Gerencia ${ok ? 'APROBÓ' : 'no aprobó'} el descuento de ${money(pend.valor)}${m.type === 'audio' ? ` (nota de voz: "${texto}")` : ''}.`);
  return whatsapp.texto(config.gerenciaWaId, `Listo ✅ Descuento ${ok ? 'aprobado' : 'no aprobado'}. Ya le avisé a la asesora.`);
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

// ---------- 4. Seguimiento (lo llama n8n) e informe diario
const H = 3600e3;
export function pendientesSeguimiento(ahora = Date.now()) {
  return store.conv.lista().filter((c) => {
    const s = c.estado;
    if (s.fase !== 'BOT' || c.seguido) return false;
    const horas = (ahora - c.actualizado) / H;
    return (s.temperatura === 'Tibio' && horas >= 24) || (s.temperatura === 'Frío' && s.etapa !== 'Cotización' && horas >= 24 * 7);
  }).map((c) => ({ id: c.id, nombre: c.estado.nombre, temperatura: c.estado.temperatura, producto: c.estado.d.producto }));
}

export async function enviarSeguimiento(id) {
  const reg = store.conv.get(id);
  if (!reg) return { error: 'no existe' };
  const s = reg.estado;
  const n = (s.nombre || '').split(' ')[0];
  await chatwoot.plantilla(id, 'seguimiento_disponible', [n, s.d.producto || 'equipo'], `¡Hola ${n}! El ${s.d.producto || 'equipo'} que viste sigue disponible. ¿Te lo aparto?`);
  store.conv.set(id, { ...reg, seguido: true });
  return { enviado: true };
}

export function informe() {
  const l = store.conv.lista();
  const ventas = l.filter((c) => c.venta);
  const cuenta = (f) => l.filter(f).length;
  const datos = {
    chats: l.length,
    porSede: Object.fromEntries(Object.keys(SEDES).map((k) => [k, cuenta((c) => c.estado.sede === k)])),
    ventas: ventas.length,
    valorVentas: ventas.reduce((a, c) => a + c.venta, 0),
    conversion: l.length ? +(ventas.length / l.length * 100).toFixed(1) : 0,
    calientesSinCerrar: cuenta((c) => c.estado.temperatura === 'Caliente' && !c.venta),
    tibios: cuenta((c) => c.estado.temperatura === 'Tibio'),
    deAnuncio: cuenta((c) => c.estado.ctwa_clid),
  };
  const texto = `📊 Informe de hoy\nChats: ${datos.chats} (Cuarta Etapa ${datos.porSede['Cuarta Etapa']} · Cabecera ${datos.porSede.Cabecera})\nVentas: ${datos.ventas} (${money(datos.valorVentas)}) → conversión ${datos.conversion} % (meta 12 %)\nCalientes sin cerrar: ${datos.calientesSinCerrar} · Tibios: ${datos.tibios}\nLlegaron por anuncio: ${datos.deAnuncio}`;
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
  reg.estado.fase = 'RESUELTO';
  store.conv.set(conversacion, reg);
  return enviarCompra(reg.estado, Number(valor));
}

export function fichaDe(id) {
  const reg = store.conv.get(id);
  return reg ? { ...ficha(reg.estado), estado: reg.estado } : null;
}
