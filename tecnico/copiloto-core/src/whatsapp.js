// Envíos directos por WhatsApp Cloud API. Solo se usan para el canal privado de gerencia,
// que no pasa por la bandeja de Chatwoot. Los mensajes a clientes salen por Chatwoot.
import { config } from './config.js';
import { llamar } from './salida.js';

const url = () => `https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/messages`;
const auth = () => ({ Authorization: `Bearer ${config.metaToken}` });

export const whatsapp = {
  texto: (to, body) => llamar('whatsapp', url(), { method: 'POST', headers: auth(), body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body } }) }),
  // Fuera de la ventana de 24 h solo se puede escribir con plantilla aprobada.
  plantilla: (to, name, parametros) => llamar('whatsapp', url(), { method: 'POST', headers: auth(), body: JSON.stringify({
    messaging_product: 'whatsapp', to, type: 'template',
    template: { name, language: { code: 'es_CO' }, components: [{ type: 'body', parameters: parametros.map((text) => ({ type: 'text', text: String(text) })) }] },
  }) }),
};
