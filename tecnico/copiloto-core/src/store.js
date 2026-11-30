// Estado de las conversaciones del bot.
// Implementación en memoria para la prueba. En producción se reemplaza por Redis con la misma interfaz
// (get/set/lista) para que sobreviva reinicios y lo compartan varias instancias.
const conversaciones = new Map(); // id de conversación de Chatwoot -> { estado, ctwa_clid, telefono, actualizado }
const contactos = new Map(); // wa_id -> { ctwa_clid, origen, pausadoHasta }
const descuentos = new Map(); // id -> { conversacion, valor, asesora, abierto }

export const store = {
  conv: {
    get: (id) => conversaciones.get(String(id)),
    set: (id, v) => conversaciones.set(String(id), { ...v, actualizado: Date.now() }),
    lista: () => [...conversaciones.entries()].map(([id, v]) => ({ id, ...v })),
  },
  contacto: {
    get: (wa) => contactos.get(String(wa)) || {},
    set: (wa, v) => contactos.set(String(wa), { ...contactos.get(String(wa)), ...v }),
  },
  descuento: {
    get: (id) => descuentos.get(id),
    set: (id, v) => descuentos.set(id, v),
    abiertos: () => [...descuentos.entries()].filter(([, v]) => v.abierto).map(([id, v]) => ({ id, ...v })),
  },
  limpiar() { conversaciones.clear(); contactos.clear(); descuentos.clear(); },
};
