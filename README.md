# Copiloto Comercial · La Digital

[![Pruebas](https://github.com/TEstebanGQ/copiloto-la-digital/actions/workflows/pruebas.yml/badge.svg)](https://github.com/TEstebanGQ/copiloto-la-digital/actions/workflows/pruebas.yml)
[![Demo](https://img.shields.io/badge/demo-en_vivo-111110)](https://testebangq.github.io/copiloto-la-digital/demo/)

Un asistente de ventas para el WhatsApp de **La Digital**, tienda Apple y de celulares en Bucaramanga con sedes en **Cuarta Etapa** y **Cabecera**.

El asistente atiende al cliente **pregunta a pregunta**, con tono cálido y colombiano. En la **Etapa de Compra** le pasa el chat a la asesora de la sede con una **ficha** lista. La meta es subir la conversión de WhatsApp del **7 % al 12 %**.

**[▶ Abrir la demo](https://testebangq.github.io/copiloto-la-digital/demo/)**: corre completa en el navegador, sin instalar nada.

![Demo: el WhatsApp del cliente, la bandeja de la asesora con la ficha y el panel del Copiloto](docs/demo.png)

> Prototipo para el reto de selección técnica de Campuslands. Autor: Tomas Esteban González Quintero ([@TEstebanGQ](https://github.com/TEstebanGQ)).
> Todos los clientes, precios y cifras son **ficticios**. No hay claves ni tokens en el código.

---

## Contenido

- [La demo en 3 minutos](#la-demo-en-3-minutos)
- [Cómo funciona](#cómo-funciona)
- [Decisiones de diseño](#decisiones-de-diseño)
- [Los 7 pilares](#los-7-pilares)
- [Las 9 preguntas del reto](#las-9-preguntas-del-reto)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Correrlo](#correrlo)
- [Qué está probado y qué falta](#qué-está-probado-y-qué-falta)
- [Seguridad y propiedad](#seguridad-y-propiedad)

---

## La demo en 3 minutos

La pantalla muestra a la vez cuatro cosas:

- **el celular del cliente** (izquierda);
- **la bandeja de las asesoras**, estilo Chatwoot (centro);
- **el panel del Copiloto** (derecha);
- **un registro técnico** (abajo), con lo que pasa por detrás en cada paso: webhooks, IA, Chatwoot, Meta.

Este es un orden sugerido para mostrarla:

| # | Botón | Qué mirar |
|---|---|---|
| 1 | **Camila · contado** | Una sola pregunta por mensaje: equipo → nuevo o exhibición → capacidad → precio y forma de pago → retoma → sede. Al final pasa a Sofía con la **ficha** como nota privada, y **el bot deja de escribir**. |
| 2 | **Andrés · retoma** | Manda dos mensajes seguidos y recibe **una sola respuesta**. Se le piden el modelo y la batería, se le da el rango de retoma y pasa a Ana para el avalúo. |
| 3 | **Laura · crédito aprobado** | Llega desde un **anuncio** y se guarda el clic (`ctwa_clid`). Le aprobaron con Addi, así que pasa directo a la asesora. Toca **"Simular 2 h sin respuesta de la asesora"** (alerta interna) y **"Simular 24 h sin cerrar el crédito"** (recordatorio al cliente). Luego **"Registrar venta en caja"**: en el registro aparece el evento **Purchase** que se envía a Meta. |
| 4 | **Julián · "lo pienso"** | Queda **Tibio**. Toca **"Simular 24 h sin respuesta"** y luego **"Simular 3 días sin respuesta"**: llegan dos plantillas aprobadas; la segunda ataca la objeción que quedó abierta. |
| 5 | **Pide hablar con gerencia** | Abre la pestaña **Gerencia**: llega la escalación con dos botones, "La atiendo yo" y "Derivar a la asesora". |
| 6 | Panel → **Pedir descuento** | Gerencia lo aprueba con una **nota de voz** ("Dale los cien mil, pero que se lleve el forro") y la decisión vuelve a la asesora como nota privada, **con la condición**. Si hay varias solicitudes abiertas, cada una lleva número y gerencia responde "sí #2". |

En la bandeja también está el botón **"Ana responde desde su celular"**. Muestra la coexistencia: si la asesora contesta desde la app, el bot se pausa en ese chat.

**Cliente nuevo** te deja escribir como cliente, libre.

---

## Cómo funciona

```mermaid
flowchart LR
  C[Cliente en WhatsApp] -->|mensaje| M[WhatsApp Cloud API<br/>coexistencia · mismo número]
  M -->|webhook firmado| K[copiloto-core]
  K -->|reenvía| W[Chatwoot<br/>bandeja de asesoras]
  W -->|Agent Bot| K
  K -->|responde o traspasa<br/>con ficha| W
  N[n8n · modo cola] -->|seguimientos · informe · catálogo| K
  CT[Contoda] -->|caché| N
  K -->|Purchase + ctwa_clid| CAPI[Meta Conversions API]
  K <-->|informe · escalaciones · descuentos| G[WhatsApp de gerencia]
```

### Del primer mensaje a la venta

```mermaid
sequenceDiagram
  participant Cl as Cliente
  participant Co as copiloto-core
  participant Cw as Chatwoot
  participant As as Asesora
  participant Me as Meta
  Cl->>Co: "Hola, vi el anuncio del iPhone 17 Pro Max"
  Co->>Co: guarda ctwa_clid · agrupa mensajes (3 s)
  Co->>Cw: respuesta del bot (una pregunta)
  Cl->>Co: "Ya me aprobaron con Addi"
  Co->>Cw: ficha (nota privada) + equipo de la sede + estado "abierta"
  Note over Co: desde aquí el bot no vuelve a escribir
  As->>Cl: atiende y cierra en la tienda
  As->>Co: venta registrada en caja
  Co->>Me: Purchase con ctwa_clid → costo real por venta del anuncio
```

**Cuándo pasa el chat a una persona:**

- en la **Etapa de Compra** (quiere apartar, pregunta cómo pagar o cuándo pasar);
- cuando tiene un **crédito aprobado** o necesita **estudio de crédito**;
- cuando ofrece una **retoma** y ya se tienen el modelo y la batería;
- cuando **pide una asesora** o algo que el bot no sabe responder;
- cuando **pide gerencia** (en ese caso también se avisa al dueño).

**Temperatura del prospecto:**

| Temperatura | Cuándo | Seguimiento |
|---|---|---|
| 🔴 Caliente | Etapa de Compra o crédito aprobado | La asesora lo atiende ya. Si no responde en 2 h, alerta interna. Si es crédito y pasan 24 h sin cerrar, recordatorio al cliente |
| 🟠 Tibio | Etapa de Decisión (ya vio precio) | Plantilla a las 24 h y otra a los 3 días con la objeción abierta |
| 🔵 Frío | Etapa de Cotización (ya preguntó por un equipo) | Plantilla a los 7 días |

Los tiempos cuentan desde el último mensaje del cliente o de la asesora. Si el cliente vuelve a escribir, la secuencia arranca de nuevo. Las reglas están en `proximoSeguimiento()` del motor, así que la demo y el servicio hacen lo mismo.

---

## Decisiones de diseño

| Decisión | Por qué |
|---|---|
| **La IA entiende, las reglas deciden** | El modelo solo extrae lo que dijo el cliente (equipo, pago, retoma…) en un JSON. Qué preguntar, los precios y los traspasos salen de reglas y de la caché de Contoda, así el bot **no inventa precios**. Si la IA falla o tarda más de 6 s, sigue con las reglas. |
| **Solo la API oficial de Meta** | Los conectores no oficiales (WAHA, Baileys, whatsapp-web.js) arriesgan el bloqueo del número. |
| **Coexistencia** | El mismo número sigue funcionando en la app del celular. Se sincronizan 6 meses de chats y no hay que cambiar de número. |
| **Chatwoot y no un CRM propio** | Es open source y va en su servidor, sin costo por asesora. Ya trae asignación, historial, notas privadas, equipos y bots. Lo que se programa es solo lo específico de La Digital. |
| **Un motor compartido** | `shared/motor.js` lo usan la demo y el servicio, así que lo que se ve en la demo es lo que corre en producción. |
| **Contoda siempre por caché** | Si Contoda se cae, el bot sigue respondiendo con los últimos precios y stock. |
| **Guardia de traspaso** | Hay una regla en código: fuera de la fase `BOT`, el bot no envía nada. Y si la asesora escribe desde el celular, el bot se pausa en ese chat. |

---

## Los 7 pilares

| Pilar | Cómo se resuelve | En el código |
|---|---|---|
| 1. Auditoría de chats | Se exportan los chats reales y se sacan objeciones, palabras de los clientes y respuestas que venden. Eso alimenta las reglas y el prompt. | `shared/motor.js` · `src/llm.js` |
| 2. CRM + API oficial | Chatwoot con WhatsApp Cloud API en coexistencia, con un equipo por sede. | `tecnico/docker-compose.yml` · `src/chatwoot.js` |
| 3. Contoda | API → catálogo web → exportación, siempre hacia una caché que n8n refresca cada 30 min. | `src/contoda.js` · `n8n/catalogo-contoda.json` |
| 4. Pregunta a pregunta | Una pregunta por mensaje y etapas Cotización → Decisión → Compra, con traspaso y ficha. | `turno()` · `ficha()` |
| 5. Seguimiento | Caliente, Tibio y Frío, más créditos sin cerrar, con secuencias en n8n y plantillas aprobadas. | `proximoSeguimiento()` · `pendientesSeguimiento()` · `n8n/seguimiento.json` |
| 6. Atribución | `ctwa_clid` del anuncio → venta en caja → Purchase por la Conversions API. | `src/meta-capi.js` |
| 7. Asistente gerencial | WhatsApp privado del dueño: informe diario, escalaciones y descuentos por texto o voz. | `mensajeGerencia()` · `n8n/informe-diario.json` |

---

## Las 9 preguntas del reto

<details>
<summary><b>1. Herramientas</b></summary>

- **Chatwoot** (open source, autoalojado, sin costo por asesora).
- **WhatsApp Cloud API** oficial.
- **n8n** en modo cola con Redis, para escalar de 65 a 200 chats al día agregando workers.
- **PostgreSQL**.
- Un LLM vía **OpenRouter**: se cambia de modelo sin reescribir código.

Plan B si no quieren mantener servidor: Chatwoot Cloud.
</details>

<details>
<summary><b>2. Integración con Contoda</b></summary>

No encontramos API pública documentada. Se intenta en este orden:

1. la API, si La Digital la tiene habilitada;
2. su catálogo web;
3. una exportación programada.

Todo termina en una **caché** que el bot lee siempre.
</details>

<details>
<summary><b>3. Atención humanizada</b></summary>

Una sola pregunta por mensaje, con saludo por nombre y tono colombiano. Los mensajes seguidos se agrupan para no responder tres veces. En la Etapa de Compra el chat pasa a la asesora de la sede con la ficha completa.
</details>

<details>
<summary><b>4. Créditos y retomas</b></summary>

**Crédito:** se pregunta si ya está aprobado (Addi, Su+ Pay, Banco de Bogotá, Sistecrédito).
- Si está aprobado, pasa directo a la asesora.
- Si no, pasa a la asesora para el estudio de crédito.

**Retoma:** se piden el modelo y el % de batería y se da un rango de referencia. El valor final lo da la asesora con el avalúo. El panel tiene una calculadora de retoma.
</details>

<details>
<summary><b>5. Seguimiento inteligente</b></summary>

La temperatura sale de la etapa (ver la tabla de arriba). n8n revisa cada hora y copiloto-core decide qué toca:
- **Tibios:** plantilla a las 24 h y otra a los 3 días que resuelve la objeción abierta (crédito, retoma o precio).
- **Fríos** que ya preguntaron por un equipo: plantilla a los 7 días.
- **Calientes:** si la asesora no responde en 2 h, alerta interna en la bandeja.
- **Créditos** aprobados o en estudio: recordatorio al cliente tras 24 h sin cerrar. Es el caso del crédito aprobado que no vuelve por el equipo.
</details>

<details>
<summary><b>6. Atribución en Meta Ads</b></summary>

El primer mensaje que llega desde un anuncio trae el `ctwa_clid`, que se guarda en el contacto. Cuando la venta se registra en caja, se envía un **Purchase** por la Conversions API (`action_source: business_messaging`). Así Meta mide el **costo real por venta** de cada anuncio y aprende a mostrarlo a quien compra.
</details>

<details>
<summary><b>7. Asistente gerencial</b></summary>

Es un WhatsApp privado del dueño con tres funciones:
- informe diario a las 7:00 p. m.;
- escalaciones ("yo" / "asesora");
- aprobación de descuentos por texto o nota de voz, que llega como nota privada a la asesora en el chat del cliente, con la condición que ponga gerencia ("pero que se lleve el forro");
- cada solicitud lleva un número: si hay varias abiertas, gerencia responde "sí #2" y, si no dice cuál, se le pregunta en vez de adivinar.
</details>

<details>
<summary><b>8. Pauta</b></summary>

Mi recomendación es **no optimizarla todavía**. Primero hay que llegar al 12 % y tener la atribución hasta la caja; después se decide con ventas reales, no con chats.
</details>

<details>
<summary><b>9. Cronograma, costos y propiedad</b></summary>

| Semanas | Entrega |
|---|---|
| 1–2 | Auditoría de chats, base de conocimiento y links con origen de anuncio |
| 3–5 | API en coexistencia, Chatwoot por sede y conexión con Contoda |
| 6–8 | Asistente pregunta a pregunta con traspaso y ficha; **piloto con una asesora** |
| 9–10 | Temperatura, seguimientos y asistente gerencial |
| 11–12 | Atribución hasta la caja y despliegue en las dos sedes |

**Costos de operación:** el servidor, el uso de la IA y los mensajes de WhatsApp según la tarifa vigente de Meta. No hay licencias por asesora.

**Propiedad:** el 100 % de la IP es de La Digital. El repositorio, el servidor, las cuentas de Meta y los datos quedan a su nombre.
</details>

---

## Estructura del repositorio

```
copiloto-la-digital/
├── demo/                    Demo navegable (HTML + JS, sin compilar)
├── shared/
│   ├── motor.js             Motor de la conversación: lo usan la demo y el servicio
│   └── escenarios.js        Clientes ficticios de la demo
├── tecnico/
│   ├── docker-compose.yml   Chatwoot, n8n (cola + worker), PostgreSQL, Redis, copiloto-core
│   ├── .env.example         Variables de entorno (sin valores reales)
│   ├── copiloto-core/       Servicio Node 20+, sin dependencias externas
│   │   ├── src/             webhooks, Agent Bot, panel, IA, Contoda, Meta
│   │   └── test/            16 pruebas en modo de prueba (DRY_RUN)
│   ├── n8n/                 Flujos: seguimiento, informe diario, catálogo Contoda
│   └── README.md            Guía de instalación paso a paso
└── tests/                   11 pruebas del motor
```

---

## Correrlo

**La demo en local.** Los módulos de JavaScript no abren con doble clic, hay que servirlos:

```bash
python -m http.server 8000      # o: npx serve .
# abrir http://localhost:8000/demo/
```

**Las pruebas.** Requieren Node 20 o superior y no hay que instalar nada:

```bash
npm test        # 27 pruebas: 11 del motor + 16 del servicio
```

**El servicio en modo de prueba.** Arranca sin credenciales y no envía nada a Meta ni a Chatwoot:

```bash
cd tecnico/copiloto-core
npm start                        # http://localhost:8080/health
```

**El stack completo en un servidor:** ver [`tecnico/README.md`](tecnico/README.md). Ahí están Meta, Chatwoot, n8n y la configuración de los webhooks.

---

## Qué está probado y qué falta

| ✅ Probado | ⏳ Falta validar con las cuentas reales de La Digital |
|---|---|
| Motor: una pregunta por mensaje, etapas, temperatura, traspasos, retoma, crédito, reglas de seguimiento y respuestas de gerencia (11 pruebas). | Que el número sea **elegible para coexistencia**: Meta lo revisa al registrarlo. Plan B: un número nuevo solo para el bot. |
| Servicio: firma y verificación del webhook de Meta, `ctwa_clid` → Purchase, traspaso con ficha, equipo y estado, bot callado tras el traspaso, agrupación de mensajes, pausa por coexistencia, gerencia con varias solicitudes, seguimientos Tibio, Frío, Caliente y de crédito, informe del día y firma sin secreto (16 pruebas). | El reenvío del webhook de Meta al inbox de Chatwoot, y cómo muestra Chatwoot los ecos de coexistencia en la versión instalada. |
| Demo en Chrome, en escritorio y en celular. | El formato de plantillas de Chatwoot y la aprobación en Meta de las plantillas (`seguimiento_disponible`, `seguimiento_objecion`, `credito_aprobado_recordatorio`, `credito_estudio_recordatorio`, `aviso_gerencia`). |
| Sintaxis de `docker compose` validada. | El acceso real a Contoda y el proveedor de voz a texto para las notas de voz. |
| | Levantar el stack completo en un servidor con HTTPS. |

---

## Seguridad y propiedad

- **Claves:** van solo en `tecnico/.env`, que está ignorado por git. Hay una plantilla en `.env.example`.
- **Webhooks:**
  - los de Meta se validan con `X-Hub-Signature-256`;
  - los endpoints internos (n8n, panel, Agent Bot) piden `INTERNAL_API_TOKEN`;
  - si falta `META_APP_SECRET` o `INTERNAL_API_TOKEN` fuera del modo de prueba, el servicio rechaza las llamadas en vez de quedar abierto;
  - en el registro técnico los tokens se ocultan.
- **Política de Meta:** desde el 15 de enero de 2026 no se permiten chatbots de IA de propósito general en WhatsApp. Este asistente solo habla del negocio (equipos, precios, crédito, retomas, sedes), y lo que no sabe lo pasa a una persona.
- **Propiedad:** el código, los flujos y los datos quedan a nombre de La Digital, en su GitHub, su servidor y sus cuentas de Meta.
