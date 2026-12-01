// Demo navegable del Copiloto Comercial de La Digital.
// Usa el MISMO motor (../shared/motor.js) que el servicio copiloto-core.
// Lo que en producción hacen Meta, Chatwoot, n8n y Contoda aquí se simula y se anota en el registro técnico.
import { SEDES, CATALOGO, RETOMA, money, nuevaConversacion, turno, ficha, eventoCompra, proximoSeguimiento, mensajeSeguimiento, decisionGerencia } from '../shared/motor.js';
import { ESCENARIOS, NOMBRES_LIBRES } from '../shared/escenarios.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hora = () => new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEBOUNCE_MS = 1300; // en producción ~3 s

const app = { convs: [], sel: null, gerencia: [], pendientes: [], ventas: [], libres: 0, reproduciendo: false, consecutivo: 0 };

// ---------------- registro técnico
function log(k, msg) {
  const el = $('#log');
  const d = document.createElement('div');
  d.className = 'l';
  d.innerHTML = `<span class="t">${new Date().toLocaleTimeString('es-CO')}</span> <span class="k k-${k}">[${k}]</span> ${esc(msg)}`;
  el.appendChild(d);
  el.scrollTop = el.scrollHeight;
}

// ---------------- conversaciones
function crearConv(datos) {
  const c = { s: nuevaConversacion(datos), ph: [], cw: [], buffer: [], timer: null, espera: null, escribiendo: false, venta: null, seguimientos: 0, atendido: false, alertado: false };
  app.convs.unshift(c);
  app.sel = c;
  log('webhook', `Nuevo contacto ${c.s.nombre} · origen: ${c.s.origen}`);
  return c;
}
const nombreAsesora = (c) => c.s.asesora && c.s.asesora !== 'Equipo (sin sede)' ? c.s.asesora : (c.s.sede ? SEDES[c.s.sede].asesora : 'Ana');

// El cliente escribe en su WhatsApp
function clienteEscribe(c, texto) {
  c.ph.push({ f: 'me', t: texto, h: hora() });
  c.cw.push({ k: 'in', t: texto, h: hora() });
  const primero = c.cw.filter((m) => m.k === 'in').length === 1;
  log('webhook', `POST /webhook/meta · messages · de ${c.s.telefono || c.s.nombre}: "${texto}"`);
  if (primero && c.s.ctwa_clid) log('webhook', `referral.ctwa_clid capturado y guardado en el contacto: ${c.s.ctwa_clid.slice(0, 18)}…`);
  log('chatwoot', `Mensaje entrante creado en la conversación #${c.s.id} (inbox WhatsApp)`);
  c.seguimientos = 0; // si el cliente vuelve a escribir, la secuencia arranca de nuevo
  c.buffer.push(texto);
  clearTimeout(c.timer);
  if (!c.espera) { let res; c.espera = new Promise((r) => (res = r)); c.espera.res = res; }
  const espera = c.espera;
  c.timer = setTimeout(() => procesar(c), DEBOUNCE_MS);
  render();
  return espera;
}

async function procesar(c) {
  const textos = c.buffer.splice(0);
  const fin = c.espera; c.espera = null;
  if (textos.length > 1) log('debounce', `Agrupé ${textos.length} mensajes seguidos en uno solo: "${textos.join(' / ')}"`);
  const texto = textos.join(' ');
  const r = turno(c.s, texto);
  const antes = c.s.fase;
  c.s = r.estado;
  for (const e of r.eventos) log(e.tipo, e.detalle);
  if (r.respuesta) {
    c.escribiendo = true; render();
    await sleep(Math.min(2200, 650 + r.respuesta.length * 12));
    c.escribiendo = false;
    c.ph.push({ f: 'them', t: r.respuesta, h: hora() });
    c.cw.push({ k: 'bot', t: r.respuesta, h: hora() });
    log('chatwoot', `Agent Bot → POST /conversations/${c.s.id}/messages (salida, ${r.respuesta.length} caracteres)`);
    log('whatsapp', `Cloud API → /messages · texto dentro de la ventana de 24 h (sin plantilla)`);
  }
  if (antes === 'BOT' && c.s.fase === 'TRASPASO') traspaso(c);
  render();
  if (fin) fin.res();
}

function traspaso(c) {
  const f = ficha(c.s);
  const quien = nombreAsesora(c);
  c.cw.push({ k: 'note', t: f.texto, h: hora() });
  c.cw.push({ k: 'sys', t: `Conversación abierta y asignada a ${quien}${c.s.sede ? ' · equipo ' + c.s.sede : ''}. El bot ya no responde aquí.` });
  log('chatwoot', 'POST /messages {private:true} → ficha como nota privada');
  log('chatwoot', `POST /toggle_status {status:"open"} + POST /assignments {team: ${c.s.sede || 'sin sede'}}`);
  if (c.s.motivoTraspaso === 'Pidió hablar con gerencia') {
    const codigo = ++app.consecutivo;
    gerenciaMsg({ t: `⚠️ Solicitud #${codigo} · ${c.s.nombre} pidió hablar con gerencia.\nSede: ${c.s.sede || 'sin definir'}\nMensaje: "${c.cw.filter((m) => m.k === 'in').pop()?.t}"`, acts: [['La atiendo yo', () => escalacion(c, true)], ['Derivar a la asesora', () => escalacion(c, false)]] });
  }
}

// La asesora responde desde Chatwoot
function asesoraResponde(c, texto, desdeApp = false) {
  const quien = nombreAsesora(c);
  c.s.fase = 'ASESORA';
  c.s.asesora = quien;
  c.atendido = true;
  c.ph.push({ f: 'them', t: texto, h: hora(), who: `${quien} · La Digital` });
  c.cw.push({ k: 'out', t: texto, h: hora(), who: quien + (desdeApp ? ' (desde el celular)' : '') });
  if (desdeApp) {
    log('coexistencia', `Webhook smb_message_echoes: ${quien} escribió desde la app WhatsApp Business del celular`);
    log('bloqueo', 'Fase → ASESORA: el bot queda en pausa en esta conversación');
    log('chatwoot', 'El mensaje se copia a Chatwoot para que el historial quede completo');
  } else {
    log('chatwoot', `${quien} responde en Chatwoot → POST /messages (salida)`);
    log('whatsapp', 'Cloud API → /messages · mismo número, mismo chat del cliente');
  }
  render();
}

function sugerencia(c) {
  const n = c.s.nombre.split(' ')[0];
  const q = nombreAsesora(c);
  const d = c.s.d;
  if (c.s.motivoTraspaso?.startsWith('Crédito aprobado')) return `¡Hola ${n}! Soy ${q} de La Digital 😊 Qué bien lo de ${d.entidad || 'tu crédito'}. Te aparto el ${d.producto} ${d.capacidad || ''}. ¿A qué hora pasas?`;
  if (c.s.motivoTraspaso === 'Avalúo de retoma') return `¡Hola ${n}! Soy ${q} 😊 Para darte el valor exacto de tu ${d.retoma?.modelo}, ¿me mandas una foto de la pantalla de batería y de los bordes?`;
  if (c.s.motivoTraspaso === 'Requiere estudio de crédito') return `¡Hola ${n}! Soy ${q} 😊 Para el estudio solo necesito tu cédula y un número de contacto. ¿Te parece si lo hacemos ya?`;
  if (c.s.motivoTraspaso === 'Pidió hablar con gerencia') return `Hola ${n}, soy ${q}. Ya la gerencia está enterada; cuéntame qué pasó con la garantía y lo resolvemos hoy.`;
  return `¡Hola ${n}! Soy ${q} de La Digital 😊 Ya te tengo el ${d.producto || 'equipo'} listo. ¿Pasas hoy o mañana?`;
}

function registrarVenta(c) {
  const p = CATALOGO.find((x) => x.modelo === c.s.d.producto && (!c.s.d.capacidad || x.capacidad === c.s.d.capacidad) && (!c.s.d.estado || x.estado === c.s.d.estado));
  const valor = (p ? p.precio : 2500000) - (c.descuento || 0);
  c.s.fase = 'RESUELTO';
  c.s.etapa = 'Compra';
  c.venta = valor;
  app.ventas.push({ nombre: c.s.nombre, valor, origen: c.s.origen, sede: c.s.sede });
  c.cw.push({ k: 'sys', t: `Venta registrada en caja: ${money(valor)}. Conversación resuelta.` });
  log('contoda', `Venta en caja ${money(valor)} → n8n la cruza con el teléfono del cliente`);
  if (c.s.ctwa_clid) {
    log('capi', 'POST graph.facebook.com/v2X.0/<DATASET_ID>/events ' + JSON.stringify(eventoCompra(c.s, valor)));
    log('capi', 'Meta ya puede atribuir esta venta al anuncio: costo real por cliente = gasto del anuncio ÷ ventas atribuidas');
  } else log('capi', 'Cliente orgánico (sin ctwa_clid): la venta cuenta en el informe pero no se envía a Meta');
  render();
}

const ETIQUETA_SEGUIMIENTO = {
  tibio: 'Simular 24 h sin respuesta', 'tibio-objecion': 'Simular 3 días sin respuesta', frio: 'Simular 7 días sin respuesta',
  'alerta-asesora': 'Simular 2 h sin respuesta de la asesora', credito: 'Simular 24 h sin cerrar el crédito',
};
// Próximo paso de seguimiento que se puede simular en esta conversación (mismas reglas que el servicio).
function pasoSimulable(c) {
  if (c.s.fase === 'BOT' && (c.s.pregunta !== null || !c.s.turnos)) return null; // solo cuando el cliente dejó de responder
  return proximoSeguimiento(c.s, { enviados: c.seguimientos, atendido: c.atendido, alertado: c.alertado });
}
function seguimiento(c) {
  const p = pasoSimulable(c); if (!p) return;
  const m = mensajeSeguimiento(c.s, p.tipo);
  log('seguimiento', `n8n (cada hora) → GET /api/seguimiento/pendientes → ${p.tipo} (${p.horas} h) → POST /api/seguimiento/${c.s.id}`);
  if (p.tipo === 'alerta-asesora') {
    c.alertado = true;
    c.cw.push({ k: 'note', t: m.nota, h: hora() });
    log('chatwoot', 'Nota privada + etiqueta "sin-respuesta": la ve todo el equipo de la sede');
  } else {
    c.seguimientos++;
    c.ph.push({ f: 'them', t: m.texto, h: hora() });
    c.cw.push({ k: 'bot', t: `${m.texto}\n(plantilla ${m.plantilla} · seguimiento automático)`, h: hora() });
    log('whatsapp', `Fuera de la ventana de 24 h: se envía como PLANTILLA aprobada por Meta (${m.plantilla}, ${m.categoria})`);
    if (p.tipo === 'credito') c.cw.push({ k: 'sys', t: `Recordatorio de crédito enviado. Si responde, le llega a ${nombreAsesora(c)}.` });
  }
  render();
}

// ---------------- gerencia
function gerenciaMsg(m) {
  app.gerencia.push({ ...m, h: hora() });
  log('gerencia', 'Mensaje al WhatsApp de gerencia: ' + m.t.split('\n')[0]);
  renderGerencia();
}
function escalacion(c, yo) {
  c.cw.push({ k: 'note', t: yo ? 'Gerencia: "La atiendo yo personalmente."' : `Gerencia: "Que la atienda ${nombreAsesora(c)}."`, h: hora() });
  if (yo) c.s.asesora = 'Gerencia';
  app.gerencia.push({ f: 'me', t: yo ? 'La atiendo yo' : 'Derivar a la asesora', h: hora() });
  log('gerencia', `Decisión de gerencia: ${yo ? 'la atiende directamente' : 'deriva a ' + nombreAsesora(c)}`);
  render();
}
function pedirDescuento(c, valor) {
  const id = Math.random().toString(36).slice(2, 7);
  const p = { id, codigo: ++app.consecutivo, c, valor, abierto: true };
  app.pendientes.push(p);
  c.cw.push({ k: 'sys', t: `${nombreAsesora(c)} pidió a gerencia un descuento de ${money(valor)}.` });
  gerenciaMsg({ t: `💸 Solicitud #${p.codigo} · descuento pedido por ${nombreAsesora(c)}\nCliente: ${c.s.nombre}\nEquipo: ${[c.s.d.producto, c.s.d.capacidad].filter(Boolean).join(' ') || '—'}\nPide: ${money(valor)}`, acts: [['Aprobar', () => decidir(p, true, 'texto')], ['Rechazar', () => decidir(p, false, 'texto')], ['🎤 Nota de voz', () => decidir(p, true, 'voz')]], pid: id });
  render();
}
function decidir(p, ok, via, textoLibre) {
  if (!p.abierto) return;
  p.abierto = false;
  const transcrito = textoLibre || (via === 'voz' ? 'Dale los cien mil, pero que se lleve el forro.' : ok ? 'Aprobado' : 'No, ese precio no se puede');
  const condicion = ok ? decisionGerencia(transcrito).condicion : null;
  if (via === 'voz') { app.gerencia.push({ f: 'me', t: '🎤 Nota de voz · 0:04', h: hora() }); log('llm', `Nota de voz transcrita: "${transcrito}" → ${JSON.stringify({ solicitud: p.codigo, aprobado: ok, monto: p.valor, condicion })}`); }
  else app.gerencia.push({ f: 'me', t: transcrito, h: hora() });
  if (ok) p.c.descuento = p.valor;
  p.c.cw.push({ k: 'note', t: `Gerencia ${ok ? 'APROBÓ' : 'no aprobó'} el descuento de ${money(p.valor)}${condicion ? `. Condición: ${condicion}` : ''}${via === 'voz' ? ' (nota de voz: "' + transcrito + '")' : ''}.`, h: hora() });
  app.gerencia.push({ t: `Listo ✅ Le aviso a ${nombreAsesora(p.c)}: descuento ${ok ? 'aprobado' : 'no aprobado'} para ${p.c.s.nombre}${condicion ? `, con la condición: ${condicion}` : ''}.`, h: hora() });
  log('gerencia', `Solicitud #${p.codigo}: descuento ${ok ? 'aprobado' : 'rechazado'} → nota privada en la conversación de ${p.c.s.nombre}`);
  render();
}
function informe() {
  const base = { chats: 64, ce: 38, cab: 26, ventas: 7 };
  const v = base.ventas + app.ventas.length;
  const ch = base.chats + app.convs.length;
  const calientes = app.convs.filter((c) => c.s.temperatura === 'Caliente' && c.s.fase !== 'RESUELTO').length + 2;
  gerenciaMsg({ t: `📊 Informe de hoy (7:00 p. m.)\nChats: ${ch} (Cuarta Etapa ${base.ce} · Cabecera ${base.cab + app.convs.length})\nVentas: ${v} → conversión ${((v / ch) * 100).toFixed(1).replace('.', ',')} % (meta 12 %)\nCalientes sin cerrar: ${calientes}\nCréditos en estudio: 3\nPor anuncio: "iPhone 17 Pro Max a cuotas" 4 ventas\n\n(Datos de ejemplo)` });
}

// ---------------- render
const tempTag = (t) => `<span class="tag ${t === 'Caliente' ? 'hot' : t === 'Tibio' ? 'warm' : 'cold'}">${t}</span>`;
const faseTag = (c) => ({ BOT: '<span class="tag">🤖 Bot</span>', TRASPASO: `<span class="tag dark">Abierta · ${esc(nombreAsesora(c))}</span>`, ASESORA: `<span class="tag dark">Atiende ${esc(nombreAsesora(c))}</span>`, RESUELTO: '<span class="tag ok">Venta ✓</span>' }[c.s.fase]);

function render() { renderPhone(); renderCW(); renderPanel(); renderDash(); }

function renderPhone() {
  const c = app.sel;
  const box = $('#phMsgs');
  if (!c) { box.innerHTML = '<div class="wsys">Elige un escenario arriba o "Cliente nuevo" para empezar.</div>'; $('#chips').innerHTML = ''; return; }
  $('#phSub').textContent = `Viendo el celular de ${c.s.nombre}`;
  box.innerHTML = '<div class="wsys">Los mensajes están cifrados de extremo a extremo.</div>' + c.ph.map((m) => `<div class="wb ${m.f === 'me' ? 'me' : ''}">${m.who ? `<span class="who">${esc(m.who)}</span>` : ''}${esc(m.t)}<small>${m.h}</small></div>`).join('') + (c.escribiendo ? '<div class="typing">escribiendo…</div>' : '');
  box.scrollTop = box.scrollHeight;
  const ops = {
    producto: ['Busco un iPhone 16', 'El iPhone 17 Pro Max', 'Una MacBook Air'], estado: ['Nuevo', 'Exhibición'],
    capacidad: ['128', '256'], pago: ['De contado', 'A cuotas'], credito: ['Ya me aprobaron con Addi', 'No, ayúdenme a sacarlo'],
    retoma: ['No', 'Sí, mi iPhone 13'], retomaModelo: ['iPhone 13', 'iPhone 14'], retomaBateria: ['85%', '78%'], sede: ['Cuarta Etapa', 'Cabecera'],
  }[c.s.fase === 'BOT' ? c.s.pregunta : '_'] || (c.s.fase === 'BOT' ? ['Hola'] : ['¿Trae cargador?', '¡Gracias!']);
  const extra = c.s.fase === 'BOT' ? ['Quiero hablar con una asesora', 'Lo pienso'] : [];
  $('#chips').innerHTML = [...ops, ...extra].map((t) => `<button type="button" data-chip="${esc(t)}">${esc(t)}</button>`).join('');
}

function renderCW() {
  $('#cwList').innerHTML = app.convs.length ? app.convs.map((c, i) => {
    const last = [...c.cw].reverse().find((m) => m.k !== 'sys' && m.k !== 'note');
    return `<button class="cw-item" data-conv="${i}" aria-current="${c === app.sel}"><div class="n">${esc(c.s.nombre)}</div><div class="p">${esc(last ? last.t : '…')}</div><div style="display:flex;gap:4px;margin-top:4px;flex-wrap:wrap">${faseTag(c)} ${tempTag(c.s.temperatura)}</div></button>`;
  }).join('') : '<div class="empty" style="padding:14px">Sin conversaciones todavía.</div>';
  const c = app.sel;
  if (!c) { $('#cwHead').innerHTML = '<b>Bandeja · Chatwoot</b>'; $('#cwMsgs').innerHTML = ''; $('#cwReply').innerHTML = ''; return; }
  $('#cwHead').innerHTML = `<div><b>${esc(c.s.nombre)}</b> <span class="muted" style="font-size:12.5px">${esc(c.s.telefono)} · ${esc(c.s.origen)}</span></div><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${faseTag(c)} <span class="tag">${esc(c.s.etapa)}</span> ${tempTag(c.s.temperatura)}</div>`;
  $('#cwMsgs').innerHTML = c.cw.map((m) => m.k === 'sys' ? `<div class="cw-sys">${esc(m.t)}</div>`
    : `<div class="cb ${m.k === 'in' ? '' : m.k}">${m.k === 'note' ? '<b>🔒 Nota privada</b> (solo la ve el equipo)<br>' : ''}${esc(m.t)}<small>${m.k === 'bot' ? 'Copiloto (bot)' : m.k === 'out' ? esc(m.who) : m.k === 'note' ? 'Copiloto' : esc(c.s.nombre)} · ${m.h || ''}</small></div>`).join('');
  $('#cwMsgs').scrollTop = 1e6;
  const q = nombreAsesora(c);
  if (c.s.fase === 'BOT') {
    $('#cwReply').innerHTML = `<div class="lock">🤖 El bot está atendiendo. Pasa sola a la asesora en la Etapa de Compra, con crédito, retoma o si el cliente lo pide.<div class="row" style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">${botonSeguimiento(c)}<button data-act="coex">${esc(q)} responde desde su celular (coexistencia)</button></div></div>`;
  } else if (c.s.fase === 'RESUELTO') {
    $('#cwReply').innerHTML = `<div class="lock">✅ Venta registrada por ${money(c.venta)}${c.s.ctwa_clid ? ' y enviada a Meta como compra del anuncio.' : '.'}</div>`;
  } else {
    $('#cwReply').innerHTML = `<form class="cw-reply" id="agForm"><label class="muted" style="font-size:12.5px" for="agTxt">Responder como <b>${esc(q)}</b> (sugerencia del Copiloto, edítala si quieres)</label><textarea id="agTxt">${esc(c.borrador ?? sugerencia(c))}</textarea><div class="row"><button class="pri">Enviar como ${esc(q)}</button><button type="button" data-act="venta">Registrar venta en caja</button>${botonSeguimiento(c, 'type="button" ')}</div></form>`;
  }
}

function botonSeguimiento(c, attr = '') {
  const p = pasoSimulable(c);
  return p ? `<button ${attr}data-act="seguir">${esc(ETIQUETA_SEGUIMIENTO[p.tipo])}</button>` : '';
}

function renderPanel() {
  const c = app.sel;
  if (!c) { $('#panel').innerHTML = '<div class="empty">Abre una conversación para ver su ficha.</div>'; return; }
  const f = ficha(c.s);
  const variantes = CATALOGO.filter((x) => x.modelo === c.s.d.producto);
  $('#panel').innerHTML = `
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${faseTag(c)} <span class="tag">${esc(c.s.etapa)}</span> ${tempTag(c.s.temperatura)}</div>
    <dl>${f.filas.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="box"><h4>Inventario Contoda (caché)</h4>${variantes.length ? `<table><tr><th>Variante</th><th>Precio</th><th>CE</th><th>Cab</th></tr>${variantes.map((x) => `<tr><td>${x.capacidad} · ${x.estado}<br><span class="muted" style="font-size:12px">${x.colores.join(', ')}</span></td><td class="num">${money(x.precio)}</td><td class="num">${x.stock['Cuarta Etapa']}</td><td class="num">${x.stock.Cabecera}</td></tr>`).join('')}</table>` : '<div class="empty">Aún no sabemos qué equipo busca.</div>'}</div>
    <div class="box"><h4>Calculadora de retoma</h4>
      <div class="row"><select id="rtM" aria-label="Modelo">${Object.keys(RETOMA).map((k) => `<option ${c.s.d.retoma?.modelo?.includes(k) ? 'selected' : ''}>iPhone ${k}</option>`).join('')}</select><input id="rtB" type="number" min="50" max="100" value="${parseInt(c.s.d.retoma?.bateria) || 85}" aria-label="Batería %" style="width:90px"></div>
      <div id="rtOut" style="margin-top:6px"></div></div>
    <div class="box"><h4>Descuento con gerencia</h4>
      <div class="row"><input id="dsV" type="number" step="10000" value="100000" aria-label="Valor del descuento"><button id="dsB" ${c.s.fase === 'BOT' || c.s.fase === 'RESUELTO' ? 'disabled' : ''}>Pedir</button></div>
      <div class="muted" style="font-size:12px;margin-top:6px">${c.descuento ? 'Aprobado: ' + money(c.descuento) : c.s.fase === 'BOT' ? 'Disponible cuando la asesora toma el chat.' : 'Llega al WhatsApp de gerencia.'}</div></div>`;
  calcRetoma();
}
function calcRetoma() {
  const m = $('#rtM'); if (!m) return;
  const r = RETOMA[m.value.match(/1\d/)[0]];
  const b = Number($('#rtB').value) || 0;
  const f = b >= 90 ? 1 : b >= 80 ? 0.9 : 0.75;
  $('#rtOut').innerHTML = `Referencia: <b>${money(r[0] * f)} – ${money(r[1] * f)}</b><br><span class="muted" style="font-size:12px">${b < 80 ? 'Batería bajo 80 %: se descuenta el cambio de batería. ' : ''}El valor final sale del avalúo en tienda.</span>`;
}

function renderGerencia() {
  $('#gerMsgs').innerHTML = (app.gerencia.length ? '' : '<div class="wsys">Aquí llegan informes, escalaciones y descuentos.</div>') + app.gerencia.map((m, i) => `<div class="wb ${m.f === 'me' ? 'me' : ''}">${esc(m.t)}${m.acts ? `<div class="acts">${m.acts.map((a, j) => `<button data-ger="${i}:${j}">${esc(a[0])}</button>`).join('')}</div>` : ''}<small>${m.h}</small></div>`).join('');
  $('#gerMsgs').scrollTop = 1e6;
  const n = app.pendientes.filter((p) => p.abierto).length + app.convs.filter((c) => c.s.motivoTraspaso === 'Pidió hablar con gerencia' && !c.cw.some((m) => m.t.startsWith('Gerencia:'))).length;
  $('#gerBadge').innerHTML = n ? `<span class="tag hot" style="margin-left:4px">${n}</span>` : '';
}

function bars(rows, fmt = (v) => v) {
  const max = Math.max(...rows.map((r) => r[1]), 1);
  return `<div class="bars">${rows.map(([k, v]) => `<div class="br"><div class="t"><span>${esc(k)}</span><b>${fmt(v)}</b></div><div class="tr"><div class="f" style="width:${(v / max) * 100}%"></div></div></div>`).join('')}</div>`;
}
function renderDash() {
  const conv = app.convs.length;
  const temp = (t) => app.convs.filter((c) => c.s.temperatura === t).length;
  $('#kpis').innerHTML = [['65', 'chats al día hoy (proyección 120–200)'], ['7 %', 'conversión actual'], ['12 %', 'meta mínima de la Fase 1'], ['234', 'ventas al mes con 65 chats/día al 12 %']].map(([v, l]) => `<div class="card kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
  $('#dashGrid').innerHTML = `
    <div class="card"><div class="h">VENTAS DEL MES POR SEDE <span class="sm">ejemplo</span></div>${bars([['Cuarta Etapa', 92], ['Cabecera', 61]])}</div>
    <div class="card"><div class="h">PROSPECTOS POR TEMPERATURA <span class="sm">ejemplo + esta sesión</span></div>${bars([['Calientes', 14 + temp('Caliente')], ['Tibios', 31 + temp('Tibio')], ['Fríos', 48 + temp('Frío')]])}</div>
    <div class="card"><div class="h">COSTO REAL POR VENTA, POR ANUNCIO <span class="sm">ejemplo</span></div>${bars([['iPhone 17 Pro Max a cuotas', 38000], ['iPhone 15 desde $2,7 M', 52000], ['Retoma tu iPhone', 61000]], money)}</div>`;
  $('#tbl').innerHTML = conv ? `<tr><th>Cliente</th><th>Origen</th><th>Etapa</th><th>Temperatura</th><th>Estado</th><th>Motivo del traspaso</th><th class="num">Venta</th></tr>` + app.convs.map((c) => `<tr><td>${esc(c.s.nombre)}</td><td>${esc(c.s.origen)}</td><td>${esc(c.s.etapa)}</td><td>${tempTag(c.s.temperatura)}</td><td>${faseTag(c)}</td><td>${esc(c.s.motivoTraspaso || '—')}</td><td class="num">${c.venta ? money(c.venta) : '—'}</td></tr>`).join('') : '<tr><td class="muted">Prueba un escenario en "En vivo" y vuelve aquí.</td></tr>';
}

const PILARES = [
  ['1. Auditoría de chats', 'Se exportan los chats reales y se sacan objeciones, palabras de los clientes y respuestas que sí venden. Eso alimenta las reglas y el prompt.', 'Las respuestas del bot y las respuestas rápidas usan ese lenguaje.'],
  ['2. CRM + API oficial', 'Chatwoot (código abierto, en su servidor) con WhatsApp Cloud API en coexistencia: mismo número, historial de 6 meses.', 'Bandeja del centro + botón de coexistencia.'],
  ['3. Contoda', 'Precio, color y stock en caché: API si existe, si no el catálogo web o una exportación programada.', 'Tabla "Inventario Contoda" del panel.'],
  ['4. Pregunta a pregunta', 'Una pregunta por mensaje, tono cálido. Etapas Cotización, Decisión y Compra; en Compra pasa a la asesora con ficha.', 'Escenario Camila.'],
  ['5. Seguimiento', 'Tibio: plantilla a las 24 h y a los 3 días. Frío: a los 7 días. Caliente: alerta si la asesora no responde en 2 h. Crédito sin cerrar: recordatorio a las 24 h.', 'Julián + "Simular 24 h" y "3 días"; Laura + "2 h sin respuesta" y "24 h sin cerrar el crédito".'],
  ['6. Atribución', 'Se guarda el ctwa_clid del anuncio y la venta en caja vuelve a Meta como Purchase.', 'Escenario Laura + "Registrar venta en caja".'],
  ['7. Asistente gerencial', 'WhatsApp privado del dueño: informe diario, escalaciones y descuentos por texto o nota de voz.', 'Pestaña Gerencia.'],
];
$('#pilares').innerHTML = PILARES.map(([t, d, v]) => `<div class="card"><div class="h">${esc(t.toUpperCase())}</div><div class="prose"><p>${esc(d)}</p><p class="muted">En la demo: ${esc(v)}</p></div></div>`).join('')
  + `<div class="card wide"><div class="h">LAS 9 PREGUNTAS DEL RETO</div><div class="prose"><p>Herramientas · Contoda · Atención humanizada · Créditos y retomas · Seguimiento · Atribución · Asistente gerencial · Pauta · Cronograma y propiedad: cada una tiene su respuesta en el README del repositorio, con el archivo del código donde se ve.</p><p class="muted">Todo el código, los flujos y los datos quedan a nombre de La Digital (su GitHub, su servidor, sus cuentas de Meta).</p></div></div>`;

// ---------------- escenarios
async function reproducir(clave) {
  if (app.reproduciendo) return;
  if (clave === 'libre') {
    const nombre = NOMBRES_LIBRES[app.libres++ % NOMBRES_LIBRES.length];
    crearConv({ nombre, telefono: '+57 3•• ••• ' + (1000 + Math.floor(Math.random() * 8999)), origen: 'Orgánico (sin anuncio)' });
    vista('vivo'); render(); $('#phInput').focus();
    return;
  }
  const e = ESCENARIOS[clave];
  app.reproduciendo = true;
  document.querySelectorAll('[data-esc]').forEach((b) => (b.disabled = true));
  const c = crearConv(e.datos);
  vista('vivo'); render();
  let pendiente = null;
  for (const m of e.msgs) {
    const o = typeof m === 'string' ? { t: m } : m;
    if (!o.rapido) { if (pendiente) await pendiente; await sleep(700); }
    else await sleep(350);
    if (app.sel !== c) { app.sel = c; render(); }
    pendiente = clienteEscribe(c, o.t);
  }
  await pendiente;
  app.reproduciendo = false;
  document.querySelectorAll('[data-esc]').forEach((b) => (b.disabled = false));
}

// ---------------- eventos
function vista(v) {
  document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.view === v));
  document.querySelectorAll('.view').forEach((s) => s.classList.toggle('on', s.id === 'v-' + v));
  $('#escenarios').style.display = v === 'vivo' ? '' : 'none';
  if (v === 'gerencia') renderGerencia();
}
document.querySelector('nav').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) vista(b.dataset.view); });
$('#escenarios').addEventListener('click', (e) => { const b = e.target.closest('[data-esc]'); if (b) reproducir(b.dataset.esc); });
$('#phForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('#phInput').value.trim(); if (!t || app.reproduciendo) return;
  if (!app.sel) reproducir('libre');
  clienteEscribe(app.sel, t); $('#phInput').value = '';
});
$('#chips').addEventListener('click', (e) => { const b = e.target.closest('[data-chip]'); if (b && app.sel && !app.reproduciendo) clienteEscribe(app.sel, b.dataset.chip); });
$('#cwList').addEventListener('click', (e) => { const b = e.target.closest('[data-conv]'); if (b) { app.sel = app.convs[+b.dataset.conv]; render(); } });
$('#cwReply').addEventListener('input', (e) => { if (e.target.id === 'agTxt') app.sel.borrador = e.target.value; });
$('#cwReply').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('#agTxt').value.trim(); if (!t) return;
  app.sel.borrador = '';
  asesoraResponde(app.sel, t);
});
$('#cwReply').addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]')?.dataset.act; const c = app.sel; if (!a || !c) return;
  if (a === 'venta') registrarVenta(c);
  if (a === 'seguir') seguimiento(c);
  if (a === 'coex') asesoraResponde(c, `Hola ${c.s.nombre.split(' ')[0]}, soy ${nombreAsesora(c)} 😊 ya te atiendo yo.`, true);
});
$('#panel').addEventListener('input', (e) => { if (e.target.id === 'rtM' || e.target.id === 'rtB') calcRetoma(); });
$('#panel').addEventListener('click', (e) => { if (e.target.id === 'dsB') { pedirDescuento(app.sel, Number($('#dsV').value) || 0); } });
$('#gerMsgs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ger]'); if (!b) return;
  const [i, j] = b.dataset.ger.split(':').map(Number);
  const m = app.gerencia[i]; if (m.usado) return;
  m.usado = true; m.acts[j][1](); delete m.acts; renderGerencia();
});
$('#gerForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('#gerInput').value.trim(); if (!t) return;
  $('#gerInput').value = '';
  const abiertas = app.pendientes.filter((x) => x.abierto);
  const d = decisionGerencia(t);
  const p = d.codigo ? abiertas.find((x) => x.codigo === d.codigo) : abiertas.length === 1 ? abiertas[0] : null;
  if (!abiertas.length || (!d.aprueba && !d.rechaza)) {
    app.gerencia.push({ f: 'me', t, h: hora() });
    app.gerencia.push({ t: abiertas.length ? `¿Aprueba el descuento? Responda sí o no${abiertas.length > 1 ? ' con el número, por ejemplo "sí #' + abiertas[0].codigo + '"' : ''}.` : 'Anotado 👍 No hay solicitudes pendientes en este momento.', h: hora() });
  } else if (!p) {
    app.gerencia.push({ f: 'me', t, h: hora() });
    app.gerencia.push({ t: `Tengo ${abiertas.length} solicitudes abiertas:\n${abiertas.map((x) => `#${x.codigo} · ${money(x.valor)} para ${x.c.s.nombre}`).join('\n')}\n¿A cuál responde? Por ejemplo: "sí #${abiertas[0].codigo}".`, h: hora() });
    log('gerencia', 'Varias solicitudes abiertas y la respuesta no dice cuál: se le pregunta a gerencia en vez de adivinar');
  } else {
    const m = app.gerencia.find((x) => x.pid === p.id); if (m) { m.usado = true; delete m.acts; }
    decidir(p, d.aprueba, 'texto', t);
    log('llm', `Texto de gerencia interpretado: "${t}" → ${JSON.stringify({ solicitud: p.codigo, aprobado: d.aprueba, condicion: d.condicion })}`);
  }
  renderGerencia();
});
$('#btnInforme').addEventListener('click', informe);

render();
renderGerencia();
