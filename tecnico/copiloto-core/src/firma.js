import crypto from 'node:crypto';
// Meta firma cada webhook con X-Hub-Signature-256 = sha256=HMAC(app_secret, cuerpo crudo).
export function firmaValida(cuerpoCrudo, cabecera, secreto, { permitirSinSecreto = false } = {}) {
  if (!secreto) return permitirSinSecreto; // sin META_APP_SECRET solo se acepta en modo de prueba
  if (!cabecera || !cabecera.startsWith('sha256=')) return false;
  const esperado = 'sha256=' + crypto.createHmac('sha256', secreto).update(cuerpoCrudo).digest('hex');
  const a = Buffer.from(esperado), b = Buffer.from(cabecera);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
