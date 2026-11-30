import crypto from 'node:crypto';
// Meta firma cada webhook con X-Hub-Signature-256 = sha256=HMAC(app_secret, cuerpo crudo).
export function firmaValida(cuerpoCrudo, cabecera, secreto) {
  if (!secreto) return true; // sin secreto configurado (solo en pruebas locales)
  if (!cabecera || !cabecera.startsWith('sha256=')) return false;
  const esperado = 'sha256=' + crypto.createHmac('sha256', secreto).update(cuerpoCrudo).digest('hex');
  const a = Buffer.from(esperado), b = Buffer.from(cabecera);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
