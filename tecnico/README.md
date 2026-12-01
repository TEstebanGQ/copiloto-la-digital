# Base técnica

Así se pone en marcha el Copiloto en un servidor de La Digital.

## 1. Servidor

- Un VPS Linux con Docker. Se sugieren 4 GB de RAM para Chatwoot, n8n, PostgreSQL y Redis.
- Un dominio con HTTPS delante (Caddy, Nginx o Traefik), con tres subdominios:
  - `chat.` → Chatwoot (puerto 3000)
  - `n8n.` → n8n (puerto 5678)
  - `core.` → copiloto-core (puerto 8080)

## 2. Levantar el stack

```bash
cd tecnico
cp .env.example .env        # completar claves (openssl rand -hex 32)
docker compose up -d postgres redis
docker compose run --rm chatwoot bundle exec rails db:chatwoot_prepare
docker compose up -d
```

Sin `META_ACCESS_TOKEN` o sin `CHATWOOT_BOT_TOKEN`, copiloto-core arranca en **modo de prueba**: no envía nada y deja las llamadas en `GET /api/dry-run`.

## 3. Meta (WhatsApp Cloud API con coexistencia)

1. En Meta for Developers, cree la app tipo Business y agregue WhatsApp.
2. Registre el número **con coexistencia**: en el flujo de registro se escanea un QR desde la app WhatsApp Business del celular. Tenga en cuenta:
   - se sincronizan 6 meses de chats;
   - los grupos no se sincronizan;
   - hay que abrir la app al menos cada 13 días.
3. Configure el webhook:
   - URL: `https://core.<dominio>/webhook/meta`
   - Verify token: el valor de `META_VERIFY_TOKEN`
   - Campos: `messages`, `history`, `smb_app_state_sync`, `smb_message_echoes`
4. Cree un **usuario del sistema** con un token permanente para `META_ACCESS_TOKEN`.
5. Pida la aprobación de las plantillas:
   - `seguimiento_disponible` (marketing; parámetros: nombre, equipo)
   - `seguimiento_objecion` (marketing; parámetros: nombre, ayuda)
   - `credito_aprobado_recordatorio` (utilidad; parámetros: nombre, entidad, equipo, sede)
   - `credito_estudio_recordatorio` (utilidad; parámetros: nombre, equipo)
   - `aviso_gerencia` (parámetro: texto)
6. Para la atribución, cree un dataset en Events Manager enlazado a la cuenta de WhatsApp (`META_DATASET_ID`).

## 4. Chatwoot

1. Cree el inbox **WhatsApp → WhatsApp Cloud** con el mismo número.
2. Copie la URL de webhook que muestra Chatwoot en `CHATWOOT_WHATSAPP_WEBHOOK_URL`. Meta le habla a copiloto-core, y copiloto-core reenvía a Chatwoot.
3. Cree los equipos **Cuarta Etapa** (Ana) y **Cabecera** (Sofía) y anote sus ids.
4. En **Ajustes → Bots**, cree el Agent Bot:
   - URL: `https://core.<dominio>/webhook/chatwoot?k=<INTERNAL_API_TOKEN>`
   - Asígnelo al inbox.
   - Copie su token en `CHATWOOT_BOT_TOKEN`.
5. En **Ajustes → Integraciones → Dashboard Apps**, agregue "Copiloto" con la URL `https://core.<dominio>/panel?k=<INTERNAL_API_TOKEN>`.
6. Cree los atributos personalizados de conversación `etapa`, `temperatura` y `sede`.

## 5. n8n

1. Importe los tres flujos de `n8n/`.
2. Cree una credencial **Header Auth** con `Authorization: Bearer <INTERNAL_API_TOKEN>`.
3. En el flujo del catálogo, reemplace `REEMPLAZAR_POR_FUENTE_CONTODA` por la fuente real.

## Endpoints de copiloto-core

| Ruta | Para qué |
|---|---|
| `GET/POST /webhook/meta` | Verificación y eventos de WhatsApp (firma `X-Hub-Signature-256`) |
| `POST /webhook/chatwoot` | Agent Bot |
| `GET /panel` | Dashboard App dentro de Chatwoot |
| `GET /api/ficha/:conv` | Ficha de una conversación |
| `POST /api/descuento` | La asesora pide descuento a gerencia |
| `POST /api/venta` | Venta en caja → Conversions API |
| `GET /api/seguimiento/pendientes`, `POST /api/seguimiento/:conv` | Seguimientos (n8n) |
| `POST /api/informe/enviar` | Informe diario (n8n) |
| `GET/POST /api/catalogo` | Caché de Contoda |
| `GET /health` | Estado |

## Producción: pendientes conocidos

- `store.js` guarda en memoria. Para producción se pasa a Redis con la misma interfaz, para que el estado sobreviva reinicios.
- El motor lee precios del catálogo de ejemplo. Hay que conectarlo a la caché de `contoda.js` cuando exista la fuente real.
- Fijar las versiones de las imágenes de Chatwoot y n8n, y hacer copias de seguridad diarias de PostgreSQL.
