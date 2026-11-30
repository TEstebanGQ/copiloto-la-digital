// La IA solo ENTIENDE el mensaje (devuelve un JSON con lo que dijo el cliente).
// Qué preguntar, precios y traspasos los deciden las reglas del motor: así el bot no inventa precios.
// Si no hay clave, la IA falla o tarda más de 6 s, se usan solo las reglas.
import { config } from './config.js';
import { clasificar } from '../../../shared/motor.js';

const CAMPOS = ['producto', 'capacidad', 'color', 'estado', 'pago', 'entidad', 'aprobado', 'necesitaEstudio', 'bateria', 'compra', 'humano', 'gerencia', 'sede', 'enfriar', 'negativo', 'afirmativo', 'retoma', 'retomaModelo'];

export const PROMPT = `Eres el clasificador de mensajes de La Digital, tienda de iPhone y Apple en Bucaramanga (sedes Cuarta Etapa y Cabecera).
Lee el mensaje del cliente y responde SOLO un JSON con estos campos (omite los que no apliquen):
producto ("iPhone 16", "iPhone 17 Pro Max", "MacBook Air M5", "iPad 11"...), capacidad ("128 GB"), color, estado ("nuevo"|"exhibición"),
pago ("contado"|"crédito"), entidad ("Addi"|"Su+ Pay"|"Banco de Bogotá"|"Sistecrédito"), aprobado (bool), necesitaEstudio (bool),
retoma (bool, si ofrece su equipo como parte de pago), retomaModelo, bateria ("85%"), compra (bool, quiere comprar o apartar ya),
humano (bool, pide una persona), gerencia (bool, pide al dueño/gerente o es un reclamo), sede, enfriar (bool, "lo pienso"),
afirmativo (bool), negativo (bool), fueraDeAlcance (bool: pregunta algo que una tienda no puede responder con el catálogo, p. ej. garantías especiales, envíos a otra ciudad, casos raros).
No inventes datos que el cliente no dijo.`;

export function mezclar(reglas, ia = {}) {
  const r = { ...reglas };
  for (const k of CAMPOS) if (r[k] === undefined && ia[k] !== undefined && ia[k] !== null && ia[k] !== false) r[k] = ia[k];
  if (ia.fueraDeAlcance) r.humano = true; // lo que el bot no sabe, lo responde una persona
  return r;
}

export async function clasificarConIA(texto, contexto = {}) {
  const reglas = clasificar(texto);
  if (!config.openrouterKey) return reglas;
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(6000),
      headers: { Authorization: `Bearer ${config.openrouterKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.openrouterModelo,
        response_format: { type: 'json_object' },
        temperature: 0,
        messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: `Pregunta pendiente del bot: ${contexto.pregunta || 'ninguna'}\nMensaje: ${texto}` }],
      }),
    });
    const j = await r.json();
    return mezclar(reglas, JSON.parse(j.choices[0].message.content));
  } catch (e) {
    console.warn('[llm] sin respuesta de la IA, sigo con reglas:', e.message);
    return reglas;
  }
}
