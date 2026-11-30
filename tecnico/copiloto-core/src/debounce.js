// Agrupa los mensajes que un cliente manda seguidos ("hola" / "una pregunta" / "cuánto vale...")
// para responder una sola vez. En producción el buffer va en Redis; aquí, en memoria.
const buffers = new Map();

export function agrupar(clave, texto, ms, alTerminar) {
  const b = buffers.get(clave) || { textos: [], avisos: [], timer: null };
  b.textos.push(texto);
  b.avisos.push(alTerminar);
  clearTimeout(b.timer);
  b.timer = setTimeout(async () => {
    buffers.delete(clave);
    const r = await b.avisos[b.avisos.length - 1](b.textos); // se procesa una sola vez, con todos los textos
    for (const aviso of b.avisos.slice(0, -1)) aviso(null, r); // los anteriores solo se enteran de que terminó
  }, ms);
  buffers.set(clave, b);
}
