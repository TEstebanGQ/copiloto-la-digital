// Configuración por variables de entorno. Ninguna clave va en el código ni en el repositorio.
const e = process.env;
export const config = {
  puerto: Number(e.PORT || 8080),
  // WhatsApp Cloud API (Meta)
  metaVerifyToken: e.META_VERIFY_TOKEN || '',
  metaAppSecret: e.META_APP_SECRET || '',
  metaToken: e.META_ACCESS_TOKEN || '',
  phoneNumberId: e.META_PHONE_NUMBER_ID || '',
  wabaId: e.META_WABA_ID || '',
  datasetId: e.META_DATASET_ID || '',
  graphVersion: e.META_GRAPH_VERSION || 'v23.0',
  gerenciaWaId: e.GERENCIA_WA_ID || '', // número del dueño, solo dígitos con indicativo (57...)
  // Chatwoot
  chatwootUrl: (e.CHATWOOT_URL || '').replace(/\/$/, ''),
  chatwootCuenta: e.CHATWOOT_ACCOUNT_ID || '1',
  chatwootBotToken: e.CHATWOOT_BOT_TOKEN || '',
  chatwootWebhookWhatsapp: e.CHATWOOT_WHATSAPP_WEBHOOK_URL || '', // a donde se reenvía el webhook de Meta
  equipos: { 'Cuarta Etapa': e.CHATWOOT_TEAM_CUARTA || '', Cabecera: e.CHATWOOT_TEAM_CABECERA || '' },
  // IA (opcional): si no hay clave, el bot funciona solo con reglas
  openrouterKey: e.OPENROUTER_API_KEY || '',
  openrouterModelo: e.OPENROUTER_MODEL || 'openai/gpt-4o-mini',
  debounceMs: Number(e.DEBOUNCE_MS || 3000),
  // Seguridad de los endpoints que llama n8n
  internoToken: e.INTERNAL_API_TOKEN || '',
};
// Sin credenciales de Meta o Chatwoot no se envía nada: las llamadas quedan en un registro (modo de prueba).
export const DRY_RUN = e.DRY_RUN === '1' || !config.metaToken || !config.chatwootBotToken;
