// Conversions API para mensajería de negocios: la venta hecha en caja vuelve a Meta como Purchase,
// con el ctwa_clid del clic en el anuncio. Así Meta calcula el costo real por venta.
import { config } from './config.js';
import { llamar } from './salida.js';
import { eventoCompra } from '../../../shared/motor.js';

export function enviarCompra(estado, valor) {
  if (!estado.ctwa_clid) return { enviado: false, motivo: 'Cliente orgánico: sin ctwa_clid no hay clic que atribuir' };
  const cuerpo = eventoCompra(estado, valor);
  cuerpo.data[0].user_data.whatsapp_business_account_id = config.wabaId || '<WABA_ID>';
  llamar('meta-capi', `https://graph.facebook.com/${config.graphVersion}/${config.datasetId}/events?access_token=${config.metaToken}`, { method: 'POST', body: JSON.stringify(cuerpo) });
  return { enviado: true, evento: cuerpo };
}
