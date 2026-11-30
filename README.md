# Copiloto Comercial · La Digital

Prototipo para el reto de selección técnica de **La Digital**, tienda Apple y de celulares en Bucaramanga con dos sedes (Cuarta Etapa y Cabecera). Fue preparado por Tomas Esteban González Quintero para Campuslands.

**Meta del reto:** pasar del 7 % al **12 % de conversión** en WhatsApp, con atención humana "pregunta a pregunta". El bot traspasa a la asesora en la Etapa de Compra y le entrega la ficha del cliente.

> Todos los clientes, precios y cifras de este repositorio son **ficticios**. Ninguna clave ni token está en el código.

## Qué hay aquí

| Carpeta | Qué es |
|---|---|
| [`demo/`](demo/) | Demo navegable con cuatro vistas:<br>• el WhatsApp del cliente,<br>• la bandeja de las asesoras (estilo Chatwoot),<br>• el panel del Copiloto,<br>• el WhatsApp de gerencia.<br>También tiene un dashboard y el registro técnico de cada paso. |
| [`shared/motor.js`](shared/motor.js) | El motor de la conversación: clasificación, una pregunta a la vez, etapas, temperatura, traspaso, ficha y evento de compra. **Lo usan la demo y el servicio real.** |
| [`tecnico/`](tecnico/) | La arquitectura real:<br>• `docker-compose` con Chatwoot, n8n en modo cola, PostgreSQL y Redis,<br>• el servicio `copiloto-core` (Node, sin dependencias),<br>• los flujos de n8n. |
| [`tests/`](tests/) y `tecnico/copiloto-core/test/` | 20 pruebas automáticas (`npm test`). |

## Ver la demo

- **En línea:** `https://<su-usuario>.github.io/copiloto-la-digital/demo/` (GitHub Pages; ver abajo cómo activarlo).
- **En su computador:** los módulos de JavaScript no abren con doble clic. Hay que servirlos:

```bash
python -m http.server 8000     # o: npx serve .
# abrir http://localhost:8000/demo/
```

### Escenarios para mostrar

| Escenario | Qué demuestra |
|---|---|
| **Laura · crédito aprobado (anuncio)** | Llega desde un anuncio. Se guarda el `ctwa_clid`, le aprobaron con Addi y se traspasa a Sofía (Cabecera) con la ficha. Luego "Registrar venta en caja" envía el **Purchase** a Meta. |
| **Andrés · retoma** | Manda dos mensajes seguidos y se **agrupan** en una sola respuesta. Se piden el modelo y la batería, se da el rango de retoma y pasa a Ana (Cuarta Etapa). |
| **Julián · "lo pienso"** | Queda **Tibio**. "Simular 24 h después" envía el seguimiento de n8n con plantilla aprobada. |
| **Camila · contado** | El flujo completo **una pregunta a la vez**: equipo → estado → capacidad → precio y pago → retoma → sede → asesora. |
| **Pide hablar con gerencia** | Llega la escalación al WhatsApp de gerencia: "la atiendo yo" o "derivar a la asesora". |
| **Cliente nuevo** | Usted escribe libre como cliente. |

Hay tres acciones más dentro de la demo:

- **"Ana responde desde su celular (coexistencia)"**: la asesora contesta desde la app y el bot se pausa en ese chat.
- **Panel → "Pedir" descuento**: la solicitud llega a la pestaña Gerencia, que la aprueba con texto o nota de voz. La decisión vuelve como nota privada.
- **Gerencia → "Enviar informe del día"**: envía el informe de las 7:00 p. m.

## Arquitectura

```mermaid
flowchart LR
  C[Cliente en WhatsApp] -->|mensaje| M[WhatsApp Cloud API<br/>coexistencia, mismo número]
  M -->|webhook| K[copiloto-core<br/>ctwa_clid · ecos · gerencia]
  K -->|reenvía| W[Chatwoot<br/>bandeja de asesoras]
  W -->|Agent Bot| K
  K -->|IA + reglas: responde<br/>o traspasa con ficha| W
  N[n8n modo cola] -->|seguimientos · informe · catálogo| K
  CT[Contoda] -->|caché| N
  K -->|Purchase + ctwa_clid| CAPI[Meta Conversions API]
  K -->|plantillas| G[WhatsApp de gerencia]
```

1. El cliente escribe al **mismo número** de siempre. Con la coexistencia de WhatsApp Business, el número sigue en la app del celular y además queda en la API oficial.
2. `copiloto-core` recibe el webhook de Meta y verifica la firma. Además:
   - guarda el **`ctwa_clid`** del anuncio;
   - detecta cuando una asesora escribe desde la app (`smb_message_echoes`) y pausa el bot en ese chat;
   - atiende los mensajes de gerencia.

   Todo lo demás se lo reenvía a Chatwoot.
3. Chatwoot le pasa al **Agent Bot** los mensajes de las conversaciones "pendientes". El bot hace tres cosas:
   - agrupa los mensajes seguidos;
   - la IA **entiende** el mensaje;
   - las **reglas** deciden qué preguntar, con precios de la caché de Contoda. Así el bot no inventa precios.
4. En la Etapa de Compra, con crédito o retoma, o si el cliente lo pide, el bot hace el traspaso:
   - deja la **ficha** como nota privada;
   - etiqueta la temperatura;
   - asigna el equipo de la sede;
   - pasa la conversación a "abierta".

   Desde ese momento **el bot no vuelve a escribir** en esa conversación.
5. n8n se encarga de las tareas programadas:
   - los seguimientos de Tibios y Fríos con plantillas;
   - el informe diario a gerencia;
   - la actualización del catálogo de Contoda.
6. Cuando la venta se registra en caja, se envía a Meta como **Purchase** con el `ctwa_clid`. Así Meta mide el costo real por venta de cada anuncio.

## Las 9 preguntas del reto

| # | Pregunta | Respuesta corta | Dónde se ve |
|---|---|---|---|
| 1 | Herramientas | **Chatwoot** (open source, en su servidor, sin costo por asesora), **WhatsApp Cloud API** oficial, **n8n** y un LLM vía **OpenRouter**, que permite cambiar de modelo sin reescribir. Si no quieren mantener servidor, el plan B es Chatwoot Cloud. | `tecnico/docker-compose.yml` |
| 2 | Contoda | No encontramos API pública documentada. El orden es: **API → catálogo web → exportación programada**, siempre hacia una **caché**. Si Contoda falla, el bot sigue con la última caché. | `src/contoda.js`, `n8n/catalogo-contoda.json` |
| 3 | Atención humanizada | Tono colombiano y cálido. **Una sola pregunta por mensaje**, con etapas Cotización → Decisión → Compra. Traspaso con ficha. | `shared/motor.js` → `turno()`, escenario Camila |
| 4 | Créditos y retomas | **Crédito:** se pregunta si ya está aprobado (Addi, Su+ Pay, Banco de Bogotá, Sistecrédito). Si lo está, pasa a la asesora; si no, pasa a estudio.<br>**Retoma:** se piden el modelo y el % de batería, se da un rango de referencia y pasa a la asesora para el avalúo. | escenarios Laura y Andrés, calculadora del panel |
| 5 | Seguimiento | **Caliente** = Compra o crédito aprobado. **Tibio** = Decisión. **Frío** = Cotización. n8n recuerda a los Tibios a las 24 h y a los Fríos a los 7 días, con plantillas aprobadas. | `pendientesSeguimiento()`, `n8n/seguimiento.json` |
| 6 | Atribución | Se guarda el `ctwa_clid` del primer mensaje. La venta en caja se envía a la **Conversions API** (`action_source: business_messaging`). | `meta-capi.js`, escenario Laura |
| 7 | Asistente gerencial | WhatsApp privado del dueño con:<br>• informe diario;<br>• escalaciones ("yo" / "asesora");<br>• descuentos por texto o nota de voz, que llegan como nota privada a la asesora. | pestaña Gerencia, `mensajeGerencia()` |
| 8 | Pauta | Mi recomendación es **no optimizarla todavía**. Primero hay que llegar al 12 % y tener la atribución hasta la caja; después se decide con ventas reales y no con chats. | — |
| 9 | Cronograma y propiedad | **12 semanas**, con piloto midiendo desde la semana 6 (detalle abajo). Los costos de operación son el servidor, el uso de la IA y los mensajes de WhatsApp según la tarifa vigente de Meta, sin licencias. **100 % de la IP es de La Digital:** repositorio, servidor, cuentas de Meta y datos a su nombre. | este README |

### Cronograma propuesto

| Semanas | Entrega |
|---|---|
| 1–2 | Auditoría de chats, base de conocimiento y links con origen de anuncio |
| 3–5 | API en coexistencia, Chatwoot por sede y conexión con Contoda |
| 6–8 | Asistente pregunta a pregunta con traspaso y ficha; piloto con una asesora |
| 9–10 | Temperatura, seguimientos y asistente gerencial |
| 11–12 | Atribución hasta la caja y despliegue en las dos sedes |

## Qué está probado y qué falta validar

**Probado aquí**

- El motor tiene 10 pruebas.
- `copiloto-core` tiene 11 pruebas en modo de prueba (`DRY_RUN`). Cubren:
  - la firma y la verificación del webhook de Meta;
  - el `ctwa_clid` y el evento Purchase;
  - una pregunta por mensaje y el traspaso con ficha, equipo y estado;
  - que el bot no escriba después del traspaso;
  - la agrupación de mensajes y la pausa por coexistencia;
  - la gerencia y los seguimientos.
- La demo se probó en Chrome, en escritorio y en celular.
- La sintaxis de `docker compose` está validada.

**Falta validar con las cuentas reales de La Digital**

- Que el número sea **elegible para coexistencia**: Meta lo revisa en el registro. El plan B es un número nuevo solo para el bot.
- El reenvío del webhook de Meta al inbox de WhatsApp de Chatwoot, y cómo muestra Chatwoot los ecos de coexistencia en la versión instalada.
- El formato `template_params` de Chatwoot para plantillas, y la aprobación de las plantillas `seguimiento_disponible` y `aviso_gerencia` en Meta.
- El acceso real a Contoda (API, catálogo web o exportación).
- El proveedor de voz a texto para las notas de voz de gerencia (`STT_URL`).
- Levantar el stack completo con Docker en un servidor con HTTPS.

## Cómo publicar en GitHub

1. Cree el repositorio vacío en GitHub (por ejemplo `copiloto-la-digital`).
2. Súbalo:

```bash
git init
git add .
git commit -m "Copiloto Comercial La Digital: demo y base técnica"
git branch -M main
git remote add origin https://github.com/<su-usuario>/copiloto-la-digital.git
git push -u origin main
```

3. Active GitHub Pages: **Settings → Pages → Deploy from a branch → `main` / root**. La demo queda en `/demo/`.

Para autenticarse, use `gh auth login` o un token **solo en su terminal**. Nunca pegue un token en un chat ni en un archivo del repo.

## Seguridad

- Las claves van solo en `tecnico/.env`, que está ignorado por git. Hay una plantilla en `tecnico/.env.example`.
- Los webhooks de Meta se validan con `X-Hub-Signature-256`. Los endpoints internos piden `INTERNAL_API_TOKEN`.
- Solo se usa la **API oficial de Meta**. No se usan conectores no oficiales (WAHA, Baileys, whatsapp-web.js), porque arriesgan el bloqueo del número.
- Desde el 15 de enero de 2026, Meta no permite chatbots de IA de propósito general en WhatsApp. Este asistente solo habla del negocio: ventas, crédito, retomas y sedes, y lo que no sabe lo pasa a una persona.
