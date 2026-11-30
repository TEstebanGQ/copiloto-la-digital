// Adaptador de Contoda. No encontramos API pública documentada, así que el orden es:
//   1) API de Contoda (si La Digital la tiene habilitada) → 2) su catálogo web → 3) exportación programada (CSV/Excel).
// Lo que se obtenga se guarda en caché (n8n la refresca cada 15–30 min) y el bot SIEMPRE lee la caché,
// así una caída de Contoda no deja al bot sin precios.
// En esta prueba la caché arranca con el catálogo ficticio del motor.
import { CATALOGO } from '../../../shared/motor.js';

let cache = { items: CATALOGO, fuente: 'ficticio', actualizado: new Date().toISOString() };

export const contoda = {
  catalogo: () => cache,
  actualizar(items, fuente) {
    if (!Array.isArray(items) || !items.length) throw new Error('Catálogo vacío: se conserva la caché anterior');
    cache = { items, fuente, actualizado: new Date().toISOString() };
    return cache;
  },
};
