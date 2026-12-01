// Motor del Copiloto Comercial de La Digital.
// Lo usan la demo del navegador y el servicio copiloto-core (Node), así la lógica
// que se ve en la demo es la misma que correría en producción.
// Datos del catálogo y precios: FICTICIOS (en producción vienen de Contoda).

export const SEDES = {
  'Cuarta Etapa': { asesora: 'Ana', direccion: 'CC Cuarta Etapa, piso 3, local 301-18' },
  Cabecera: { asesora: 'Sofía', direccion: 'nuestra sede de Cabecera' },
};

export const ENTIDADES = ['Addi', 'Su+ Pay', 'Banco de Bogotá', 'Sistecrédito', 'Estudio propio'];

// Catálogo simulado de Contoda: modelo, capacidad, estado, precio, colores y stock por sede.
export const CATALOGO = [
  { id: 'i17pm-256-n', modelo: 'iPhone 17 Pro Max', capacidad: '256 GB', estado: 'nuevo', precio: 4900000, colores: ['Azul', 'Naranja', 'Plata'], stock: { 'Cuarta Etapa': 3, Cabecera: 1 } },
  { id: 'i17pm-256-e', modelo: 'iPhone 17 Pro Max', capacidad: '256 GB', estado: 'exhibición', precio: 4300000, colores: ['Plata'], stock: { 'Cuarta Etapa': 1, Cabecera: 0 } },
  { id: 'i17-256-n', modelo: 'iPhone 17', capacidad: '256 GB', estado: 'nuevo', precio: 3900000, colores: ['Negro', 'Blanco', 'Lavanda'], stock: { 'Cuarta Etapa': 4, Cabecera: 2 } },
  { id: 'i16-128-n', modelo: 'iPhone 16', capacidad: '128 GB', estado: 'nuevo', precio: 3100000, colores: ['Negro', 'Rosa', 'Verde'], stock: { 'Cuarta Etapa': 5, Cabecera: 3 } },
  { id: 'i16-256-n', modelo: 'iPhone 16', capacidad: '256 GB', estado: 'nuevo', precio: 3500000, colores: ['Negro', 'Azul'], stock: { 'Cuarta Etapa': 2, Cabecera: 2 } },
  { id: 'i16-128-e', modelo: 'iPhone 16', capacidad: '128 GB', estado: 'exhibición', precio: 2700000, colores: ['Negro'], stock: { 'Cuarta Etapa': 1, Cabecera: 1 } },
  { id: 'i15-128-n', modelo: 'iPhone 15', capacidad: '128 GB', estado: 'nuevo', precio: 2700000, colores: ['Negro', 'Azul'], stock: { 'Cuarta Etapa': 2, Cabecera: 1 } },
  { id: 'i13-128-n', modelo: 'iPhone 13', capacidad: '128 GB', estado: 'nuevo', precio: 1900000, colores: ['Medianoche', 'Blanco'], stock: { 'Cuarta Etapa': 2, Cabecera: 2 } },
  { id: 'mba-m5', modelo: 'MacBook Air M5', capacidad: '256 GB', estado: 'nuevo', precio: 5400000, colores: ['Gris espacial', 'Plata'], stock: { 'Cuarta Etapa': 2, Cabecera: 0 } },
  { id: 'ipad11', modelo: 'iPad 11', capacidad: '128 GB', estado: 'nuevo', precio: 1900000, colores: ['Azul', 'Rosa'], stock: { 'Cuarta Etapa': 3, Cabecera: 1 } },
];

// Rango de referencia para retomas (ficticio). El valor final lo da la asesora tras el avalúo.
export const RETOMA = { '11': [700000, 950000], '12': [900000, 1200000], '13': [1300000, 1700000], '14': [1800000, 2300000], '15': [2300000, 2900000], '16': [2900000, 3500000] };

export const money = (n) => '$' + Math.round(n).toLocaleString('es-CO');
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------- 1. Clasificación (reglas). En producción un LLM devuelve este mismo JSON y estas reglas quedan de respaldo.
export function clasificar(texto) {
  const t = norm(texto);
  const r = { texto };
  const retomaFrase = t.match(/(?:parte de pago|dar mi|entregar mi|recibir mi|reciben mi|retoma|cuanto me dan por mi|llevo mi)\s*(?:iphone\s*)?(1[1-8])?(?:\s*(pro max|pro|plus))?/);
  const mio = t.match(/\bmi (?:iphone\s*)?(1[1-8])(?:\s*(pro max|pro|plus))?/);
  if (retomaFrase || /parte de pago|retoma/.test(t)) {
    r.retoma = true;
    const m = (retomaFrase && retomaFrase[1]) ? retomaFrase : mio;
    if (m && m[1]) r.retomaModelo = 'iPhone ' + m[1] + (m[2] ? ' ' + m[2].replace(/\b\w/g, (c) => c.toUpperCase()) : '');
  }
  if (mio && !r.retomaModelo) r.mioModelo = 'iPhone ' + mio[1] + (mio[2] ? ' ' + mio[2].replace(/\b\w/g, (c) => c.toUpperCase()) : '');
  // producto que busca (se excluye el equipo que entrega en retoma)
  const quitaMio = t.replace(/\bmi (?:iphone\s*)?1[1-8](?:\s*(?:pro max|pro|plus))?/g, ' ');
  const p = quitaMio.match(/(?:iphone|el|al|del)\s*(1[1-8])\s*(pro max|pro|plus)?\b/);
  if (p) r.producto = 'iPhone ' + p[1] + (p[2] ? ' ' + p[2].replace(/\b\w/g, (c) => c.toUpperCase()) : '');
  if (/macbook/.test(t)) r.producto = 'MacBook Air M5';
  if (/ipad/.test(t)) r.producto = 'iPad 11';
  const cap = t.match(/\b(128|256|512)\s*(?:gb|g)?\b/);
  if (cap) r.capacidad = cap[1] + ' GB';
  const col = t.match(/\b(azul|negro|blanco|naranja|plata|rosa|verde|lavanda|medianoche|gris)\b/);
  if (col) r.color = col[1][0].toUpperCase() + col[1].slice(1);
  if (/exhibicion|seminuevo|usado|de muestra/.test(t)) r.estado = 'exhibición';
  else if (/\bnuevo\b|nuevecito|sellado/.test(t)) r.estado = 'nuevo';
  if (/contado|efectivo|transferencia|de una vez|tarjeta debito/.test(t)) r.pago = 'contado';
  if (/credito|cuotas|financ|addi|sistecredito|su\+?\s?pay|sumas pay|banco de bogota/.test(t)) r.pago = 'crédito';
  if (/addi/.test(t)) r.entidad = 'Addi';
  else if (/su\+?\s?pay|sumas pay/.test(t)) r.entidad = 'Su+ Pay';
  else if (/banco de bogota/.test(t)) r.entidad = 'Banco de Bogotá';
  else if (/sistecredito/.test(t)) r.entidad = 'Sistecrédito';
  if (/aprobaron|aprobado|ya me salio|ya tengo el credito|me salio el credito/.test(t)) { r.aprobado = true; r.pago = 'crédito'; }
  if (/sacarlo|estudio|no tengo credito|ayudame con el credito|ayudan a sacar|no me han aprobado/.test(t)) r.necesitaEstudio = true;
  const bat = t.match(/(\d{2})\s?%/);
  if (bat) r.bateria = bat[1] + '%';
  if (/lo quiero|lo compro|me lo llevo|como pago|apart|voy (hoy|manana)|paso (hoy|manana|por)|donde (estan|quedan)|quiero comprar/.test(t)) r.compra = true;
  if (/asesor|una persona|humano|alguien que me atienda/.test(t)) r.humano = true;
  if (/gerente|gerencia|duen[oa]|encargad|queja|reclamo/.test(t)) r.gerencia = true;
  if (/cuarta etapa/.test(t)) r.sede = 'Cuarta Etapa';
  else if (/cabecera/.test(t)) r.sede = 'Cabecera';
  if (/lo pienso|despues te|luego te|solo preguntaba|mas adelante|todavia no/.test(t)) r.enfriar = true;
  if (/^\s*(no|nop|no gracias|ninguno|no tengo)\b/.test(t)) r.negativo = true;
  if (/^\s*(si|sii|claro|dale|de una|listo)\b/.test(t)) r.afirmativo = true;
  return r;
}

// ---------- 2. Estado de la conversación
export function nuevaConversacion(datos = {}) {
  return {
    id: datos.id || 'c' + Math.random().toString(36).slice(2, 8),
    nombre: datos.nombre || 'Cliente',
    telefono: datos.telefono || '',
    origen: datos.origen || 'Orgánico (sin anuncio)',
    ctwa_clid: datos.ctwa_clid || null,
    fase: 'BOT', // BOT -> TRASPASO -> ASESORA -> RESUELTO (el bot solo envía en fase BOT)
    etapa: 'Cotización', // Cotización | Decisión | Compra
    temperatura: 'Frío',
    pregunta: null,
    turnos: 0,
    sede: datos.sede || null,
    d: { producto: null, capacidad: null, color: null, estado: null, pago: null, entidad: null, aprobado: false, retoma: null },
    dudas: [],
    motivoTraspaso: null,
    asesora: null,
  };
}

export function buscarProducto(d, sede) {
  if (!d.producto) return null;
  const c = CATALOGO.filter((x) => x.modelo === d.producto && (!d.estado || x.estado === d.estado) && (!d.capacidad || x.capacidad === d.capacidad));
  const conStock = c.filter((x) => (sede ? x.stock[sede] : x.stock['Cuarta Etapa'] + x.stock.Cabecera) > 0);
  return conStock[0] || c[0] || null;
}

export function temperatura(s) {
  if (s.etapa === 'Compra' || s.d.aprobado) return 'Caliente';
  if (s.etapa === 'Decisión') return 'Tibio';
  return 'Frío';
}

const nombre1 = (s) => (s.nombre && s.nombre !== 'Cliente' ? ' ' + s.nombre.split(' ')[0] : '');

// ---------- 3. Un turno: entra el mensaje del cliente, sale UNA respuesta corta y los eventos técnicos.
// clasif (opcional): clasificación ya hecha (por ejemplo IA + reglas). Si no llega, se usan solo las reglas.
export function turno(estado, texto, clasif = null) {
  const s = structuredClone(estado);
  const ev = [];
  if (s.fase !== 'BOT') {
    ev.push({ tipo: 'bloqueo', detalle: `Mensaje recibido en fase ${s.fase}: el bot no responde (lo atiende ${s.asesora || 'la asesora'}).` });
    return { estado: s, respuesta: null, eventos: ev };
  }
  s.turnos = (s.turnos || 0) + 1;
  const c = clasif ? { ...clasif } : clasificar(texto);
  ev.push({ tipo: 'clasificacion', detalle: JSON.stringify(sinTexto(c)) });

  // respuestas a la pregunta pendiente
  if (s.pregunta === 'credito' && c.negativo) c.necesitaEstudio = true;
  if (s.pregunta === 'retoma' && c.negativo) s.d.retoma = false;
  if (s.pregunta === 'retoma' && (c.afirmativo || c.mioModelo) && !c.retoma) c.retoma = true;
  if (c.retoma && !c.retomaModelo && c.mioModelo) c.retomaModelo = c.mioModelo;
  // si responde al modelo de la retoma, ese equipo NO es el que quiere comprar
  if (s.pregunta === 'retomaModelo' && c.producto && !c.retomaModelo) { c.retomaModelo = c.producto; delete c.producto; }

  for (const k of ['producto', 'capacidad', 'color', 'estado', 'pago', 'entidad']) if (c[k]) s.d[k] = c[k];
  if (c.aprobado) s.d.aprobado = true;
  if (c.sede) s.sede = c.sede;
  if (c.retoma) s.d.retoma = { modelo: c.retomaModelo || (s.d.retoma && s.d.retoma.modelo) || null, bateria: c.bateria || (s.d.retoma && s.d.retoma.bateria) || null };
  else if (s.d.retoma && c.bateria) s.d.retoma.bateria = c.bateria;
  else if (s.d.retoma && !s.d.retoma.modelo && c.retomaModelo) s.d.retoma.modelo = c.retomaModelo;
  if (/garantia/.test(norm(texto))) s.dudas.push('Preguntó por la garantía');
  if (/cargador/.test(norm(texto))) s.dudas.push('Preguntó si trae cargador');

  if (s.d.producto && (s.d.estado || s.d.pago || s.d.capacidad)) s.etapa = 'Decisión';
  const n = nombre1(s);

  // reglas de traspaso a la asesora (Etapa de Compra, crédito, retoma, pide persona o gerencia)
  const traspasar = (motivo, msg) => {
    s.fase = 'TRASPASO';
    s.motivoTraspaso = motivo;
    s.etapa = motivo === 'Pidió hablar con gerencia' ? s.etapa : 'Compra';
    s.temperatura = motivo === 'Pidió hablar con gerencia' ? temperatura(s) : 'Caliente';
    s.asesora = s.sede ? SEDES[s.sede].asesora : 'Equipo (sin sede)';
    ev.push({ tipo: 'traspaso', detalle: `BOT → TRASPASO · motivo: ${motivo} · asignada a ${s.asesora}${s.sede ? ' (' + s.sede + ')' : ''}` });
    if (motivo === 'Pidió hablar con gerencia') ev.push({ tipo: 'gerencia', detalle: 'Aviso al WhatsApp de gerencia: ¿lo atiende usted o una asesora?' });
    return { estado: s, respuesta: msg, eventos: ev };
  };
  const quien = s.sede ? `${SEDES[s.sede].asesora} (asesora de ${s.sede})` : 'una de nuestras asesoras';

  if (c.gerencia) return traspasar('Pidió hablar con gerencia', `Claro${n}, ya le aviso a la gerencia para que te contacten. Dame un momentico 🙏`);
  if (c.humano) return traspasar('Pidió una asesora', `¡Claro${n}! Ya te paso con ${quien} 😊`);
  if (s.d.aprobado) return traspasar(`Crédito aprobado${s.d.entidad ? ' (' + s.d.entidad + ')' : ''}`, `¡Qué buena noticia${n}! 🎉 Ya te paso con ${quien} para dejarte todo listo.`);
  if (c.necesitaEstudio && s.d.pago === 'crédito') return traspasar('Requiere estudio de crédito', `¡Listo${n}! Ya te paso con ${quien} para ayudarte con el estudio de crédito 🙌`);
  if (s.d.retoma && s.d.retoma.modelo && s.d.retoma.bateria) {
    const r = RETOMA[(s.d.retoma.modelo.match(/1[1-8]/) || [])[0]];
    return traspasar('Avalúo de retoma', `¡Gracias${n}! Un ${s.d.retoma.modelo} así lo estamos recibiendo${r ? ' entre ' + money(r[0]) + ' y ' + money(r[1]) : ''}, según el avalúo. Ya te paso con ${quien} para revisarlo.`);
  }
  if (c.compra && s.d.producto) return traspasar('Etapa de Compra', `¡Perfecto${n}! Ya te paso con ${quien} para apartártelo 😊`);

  if (c.enfriar) {
    s.temperatura = s.etapa === 'Decisión' ? 'Tibio' : 'Frío';
    s.pregunta = null;
    ev.push({ tipo: 'seguimiento', detalle: `Secuencia programada (${s.temperatura}): ${s.temperatura === 'Tibio' ? 'recordatorio a las 24 h y a los 3 días' : 'mensaje a los 7 días'}.` });
    return { estado: s, respuesta: `¡Claro${n}, con calma! Aquí estoy cuando lo decidas. Si quieres, mañana te cuento si sigue disponible 😉`, eventos: ev };
  }

  // siguiente pregunta (una sola a la vez)
  s.temperatura = temperatura(s);
  const ask = (pregunta, msg) => {
    s.pregunta = pregunta;
    if (s.turnos === 1 && !msg.startsWith('¡Hola')) msg = `¡Hola${n}! ` + msg; // saludo solo en el primer mensaje
    return { estado: s, respuesta: msg, eventos: ev };
  };
  if (s.d.retoma && !s.d.retoma.modelo) return ask('retomaModelo', '¡Claro que recibimos tu equipo como parte de pago! ¿Qué modelo es?');
  if (s.d.retoma && !s.d.retoma.bateria) return ask('retomaBateria', '¡Buenísimo! ¿Qué porcentaje de batería tiene? Lo ves en Ajustes > Batería.');
  if (!s.d.producto) return ask('producto', `¡Hola${n}! Qué bueno que nos escribes 😊 ¿Qué equipo estás buscando?`);
  const opciones = CATALOGO.filter((x) => x.modelo === s.d.producto);
  if (!opciones.length) return ask('producto', `Ese no lo tengo en este momento${n} 😕 ¿Te muestro otra opción parecida?`);
  const estados = [...new Set(opciones.map((x) => x.estado))];
  if (!s.d.estado && estados.length > 1) return ask('estado', `¡Sí lo tenemos! ¿Lo buscas nuevo o de exhibición?`);
  if (!s.d.estado) s.d.estado = estados[0];
  const caps = [...new Set(opciones.filter((x) => x.estado === s.d.estado).map((x) => x.capacidad))];
  if (!s.d.capacidad && caps.length > 1) return ask('capacidad', `¡Listo! ¿De qué capacidad lo quieres? Lo tengo en ${caps.join(' y ')}.`);
  if (!s.d.capacidad) s.d.capacidad = caps[0];
  s.etapa = 'Decisión';
  s.temperatura = temperatura(s);
  const prod = buscarProducto(s.d, s.sede);
  if (!s.d.pago) {
    ev.push({ tipo: 'contoda', detalle: prod ? `Consulta de catálogo (caché): ${prod.modelo} ${prod.capacidad} ${prod.estado} · ${money(prod.precio)} · stock CE ${prod.stock['Cuarta Etapa']} / Cab ${prod.stock.Cabecera}` : 'Sin coincidencia en el catálogo' });
    return ask('pago', `El ${s.d.producto} de ${s.d.capacidad} ${s.d.estado} está en ${prod ? money(prod.precio) : 'precio por confirmar'}, con garantía. ¿Lo pagarías de contado o a cuotas?`);
  }
  if (s.d.pago === 'crédito' && !s.d.aprobado) return ask('credito', '¿Ya tienes un crédito aprobado o te ayudamos a sacarlo? Trabajamos con Addi, Su+ Pay, Banco de Bogotá y Sistecrédito.');
  if (s.d.retoma === null) return ask('retoma', '¿Tienes algún equipo para dar como parte de pago?');
  if (!s.sede) return ask('sede', '¿Por cuál sede te queda mejor pasar: Cuarta Etapa o Cabecera?');
  return traspasar('Etapa de Compra', `¡Perfecto${n}! Ya te paso con ${quien} para apartártelo 😊`);
}

const sinTexto = (o) => { const { texto, ...r } = o; return r; };

// ---------- 4. Ficha técnica para la asesora (nota privada en Chatwoot / panel del Copiloto)
export function ficha(s) {
  const p = buscarProducto(s.d, s.sede);
  const r = s.d.retoma && s.d.retoma.modelo ? RETOMA[(s.d.retoma.modelo.match(/1[1-8]/) || [])[0]] : null;
  const filas = [
    ['Cliente', `${s.nombre}${s.telefono ? ' · ' + s.telefono : ''}`],
    ['Sede', s.sede || 'Sin definir'],
    ['Etapa / temperatura', `${s.etapa} · ${s.temperatura}`],
    ['Motivo del traspaso', s.motivoTraspaso || '—'],
    ['Equipo', [s.d.producto, s.d.capacidad, s.d.color, s.d.estado].filter(Boolean).join(' · ') || 'Sin definir'],
    ['Precio y stock (Contoda)', p ? `${money(p.precio)} · CE ${p.stock['Cuarta Etapa']} / Cab ${p.stock.Cabecera}` : '—'],
    ['Pago', s.d.pago ? `${s.d.pago}${s.d.entidad ? ' · ' + s.d.entidad : ''}${s.d.aprobado ? ' · APROBADO' : ''}` : 'Sin definir'],
    ['Retoma', s.d.retoma ? `${s.d.retoma.modelo || '?'} · batería ${s.d.retoma.bateria || '?'}${r ? ' · ref. ' + money(r[0]) + '–' + money(r[1]) : ''}` : s.d.retoma === false ? 'No' : 'Sin preguntar'],
    ['Dudas abiertas', s.dudas.length ? [...new Set(s.dudas)].join('; ') : 'Ninguna'],
    ['Origen', `${s.origen}${s.ctwa_clid ? ' (clic guardado)' : ''}`],
  ];
  const texto = '🔥 FICHA PARA LA ASESORA\n' + filas.map(([k, v]) => `${k}: ${v}`).join('\n');
  return { filas, texto };
}

// ---------- 5. Evento de compra para la Conversions API de Meta (se envía al registrar la venta en caja)
export function eventoCompra(s, valor, ahora = Math.floor(Date.now() / 1000)) {
  return {
    data: [{
      event_name: 'Purchase',
      event_time: ahora,
      action_source: 'business_messaging',
      messaging_channel: 'whatsapp',
      user_data: { whatsapp_business_account_id: '<WABA_ID>', ctwa_clid: s.ctwa_clid },
      custom_data: { currency: 'COP', value: valor },
    }],
  };
}

// ---------- 6. Seguimiento por temperatura
//   Tibio: plantilla a las 24 h y otra a los 3 días que ataca la objeción que dejó abierta.
//   Frío (ya cotizó un equipo): plantilla a los 7 días.
//   Caliente: si la asesora no responde en 2 h, alerta interna en la bandeja.
//   Crédito (aprobado o en estudio) sin cerrar: recordatorio al cliente tras 24 h de silencio.
// Devuelve el próximo paso y desde cuántas horas aplica. Quien llama decide desde qué momento cuenta.
export function proximoSeguimiento(s, { enviados = 0, atendido = false, alertado = false } = {}) {
  if (s.fase === 'RESUELTO') return null;
  if (s.fase === 'BOT') {
    if (s.temperatura === 'Tibio' && enviados === 0) return { tipo: 'tibio', horas: 24 };
    if (s.temperatura === 'Tibio' && enviados === 1) return { tipo: 'tibio-objecion', horas: 72 };
    if (s.temperatura === 'Frío' && s.d.producto && enviados === 0) return { tipo: 'frio', horas: 24 * 7 };
    return null;
  }
  if (s.fase === 'TRASPASO' && !atendido && !alertado) return { tipo: 'alerta-asesora', horas: 2 };
  if (/crédito/i.test(s.motivoTraspaso || '') && enviados === 0) return { tipo: 'credito', horas: 24 };
  return null;
}

function objecion(s) {
  if (s.d.pago === 'crédito' && !s.d.aprobado) return 'el pago, te ayudamos a sacar el crédito con Addi, Su+ Pay, Banco de Bogotá o Sistecrédito';
  if (s.d.retoma === null) return 'el precio, también recibimos tu equipo actual como parte de pago';
  return 'el precio, también lo puedes llevar a cuotas';
}

// Mensaje de cada paso. Fuera de la ventana de 24 h Meta solo deja escribir con plantillas aprobadas.
export function mensajeSeguimiento(s, tipo) {
  const n = (s.nombre && s.nombre !== 'Cliente' ? s.nombre.split(' ')[0] : '') || 'cliente'; // Meta no acepta parámetros vacíos
  const hola = n === 'cliente' ? '¡Hola!' : `¡Hola ${n}!`;
  const prod = [s.d.producto, s.d.capacidad].filter(Boolean).join(' ') || 'equipo';
  if (tipo === 'tibio' || tipo === 'frio') return { plantilla: 'seguimiento_disponible', categoria: 'MARKETING', parametros: [n, prod], texto: `${hola} El ${prod} que viste sigue disponible. ¿Te lo aparto?` };
  if (tipo === 'tibio-objecion') { const o = objecion(s); return { plantilla: 'seguimiento_objecion', categoria: 'MARKETING', parametros: [n, o], texto: `${hola} Sigo pendiente del ${prod}. Si lo que te frena es ${o}. ¿Te cuento cómo?` }; }
  if (tipo === 'credito' && s.d.aprobado) {
    const ent = s.d.entidad || 'la financiera';
    const sede = s.sede || 'la tienda';
    return { plantilla: 'credito_aprobado_recordatorio', categoria: 'UTILITY', parametros: [n, ent, prod, sede], texto: `${hola} Tu crédito con ${ent} sigue aprobado y el ${prod} te está esperando en ${sede}. ¿A qué hora te queda bien pasar?` };
  }
  if (tipo === 'credito') return { plantilla: 'credito_estudio_recordatorio', categoria: 'UTILITY', parametros: [n, prod], texto: `${hola} ¿Cómo vas con el estudio de crédito para el ${prod}? Si te falta algún documento, te ayudo por aquí.` };
  if (tipo === 'alerta-asesora') return { nota: `⏰ ALERTA: ${s.nombre} (Caliente) lleva 2 h esperando respuesta de ${s.asesora || 'la asesora'}. Motivo: ${s.motivoTraspaso || '—'}.` };
  return null;
}

// ---------- 7. Respuesta de gerencia (texto o nota de voz ya transcrita)
// "Dale el 5%, pero que se lleve el forro" → { aprueba: true, condicion: 'que se lleve el forro' }
// "sí #3" responde la solicitud número 3 cuando hay varias abiertas.
export function decisionGerencia(texto) {
  const t = norm(texto);
  const ref = t.match(/(?:#|solicitud\s*|numero\s*)(\d+)/);
  const rechaza = /^\s*no\b/.test(t) || /\b(no se puede|rechaz\w*|no aprueb\w*)\b/.test(t);
  const aprueba = !rechaza && /\b(si|dale|aprob\w*|ok|listo|hagale|de una)\b/.test(t);
  const cond = String(texto).match(/,?\s*pero\s+(.+?)[.!]*\s*$/i);
  return {
    aprueba, rechaza,
    yo: /\b(yo|la atiendo|lo atiendo)\b/.test(t),
    asesora: /\b(asesora|deriva\w*)\b/.test(t),
    codigo: ref ? Number(ref[1]) : null,
    condicion: aprueba && cond ? cond[1].trim() : null,
  };
}
