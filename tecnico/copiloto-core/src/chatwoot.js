// Cliente mínimo de la API de Chatwoot (Application API).
// Docs: https://developers.chatwoot.com/api-reference
import { config } from './config.js';
import { llamar } from './salida.js';

const base = () => `${config.chatwootUrl}/api/v1/accounts/${config.chatwootCuenta}/conversations`;
const token = () => process.env.CHATWOOT_ADMIN_TOKEN || config.chatwootBotToken; // asignar equipos puede requerir token de administrador
const post = (url, cuerpo, tk = config.chatwootBotToken) => llamar('chatwoot', url, { method: 'POST', headers: { api_access_token: tk }, body: JSON.stringify(cuerpo) });

export const chatwoot = {
  responder: (conv, content) => post(`${base()}/${conv}/messages`, { content, message_type: 'outgoing', private: false }),
  nota: (conv, content) => post(`${base()}/${conv}/messages`, { content, message_type: 'outgoing', private: true }),
  abrir: (conv) => post(`${base()}/${conv}/toggle_status`, { status: 'open' }), // sale del bot y entra a la bandeja de las asesoras
  asignarEquipo: (conv, teamId) => teamId ? post(`${base()}/${conv}/assignments`, { team_id: Number(teamId) }, token()) : null,
  etiquetas: (conv, labels) => post(`${base()}/${conv}/labels`, { labels }, token()),
  atributos: (conv, custom_attributes) => post(`${base()}/${conv}/custom_attributes`, { custom_attributes }, token()),
  // Plantilla aprobada por Meta, enviada a través de Chatwoot para que quede en el historial.
  // (Formato template_params de Chatwoot para WhatsApp: validar con la versión instalada.)
  plantilla: (conv, nombre, parametros, texto, categoria = 'MARKETING') => post(`${base()}/${conv}/messages`, {
    content: texto, message_type: 'outgoing',
    template_params: { name: nombre, category: categoria, language: 'es_CO', processed_params: Object.fromEntries(parametros.map((p, i) => [String(i + 1), p])) },
  }),
};
