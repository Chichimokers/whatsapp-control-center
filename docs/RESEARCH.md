# Investigación técnica — Baileys (FASE 1)

Fecha: 2026-11-24. Investigación realizada contra el repositorio oficial, el registro npm y el código fuente instalado, no contra tutoriales antiguos.

## 1. Selección de biblioteca

| Opción | Resultado |
|---|---|
| **@whiskeysockets/baileys 6.7.24** | **Seleccionada.** Última versión estable; etiqueta npm `legacy`. MIT. Node >= 20. Sin Selenium/Chromium. |
| @whiskeysockets/baileys 7.0.0-rc14 | `latest` en npm pero **release candidate** con breaking changes (comunicado oficial "As of 7.0.0, multiple breaking changes"). Descartada para producción. |
| whatsapp-web.js | Alternativa gratuita, pero depende de Chromium/Puppeteer (~500 MB RAM) y añade un proceso de navegador. Descartada: Baileys cubre todos los métodos necesarios. |
| WPPConnect | Alternativa gratuita, también basada en navegador en varias de sus variantes. Descartada por la misma razón y por no aportar técnicas que Baileys no tenga. |
| WhatsApp Business Cloud API | Descartada: es de pago y depende de servidores externos. |

Licencia: **MIT** (`node_modules/@whiskeysockets/baileys/LICENSE`, "Copyright (c) 2026 Rajeh Taher/WhiskeySockets").

Instalación verificada: `npm install @whiskeysockets/baileys@6.7.24` en Node 24.14.1 / Windows. `engines: node >= 20.0.0`.

## 2. Métodos verificados en el código fuente de 6.7.24

| Necesidad | Método real | Evidencia |
|---|---|---|
| QR real | `useMultiFileAuthState(dir)` + evento `connection.update` → `qr` | `lib/Utils/use-multi-file-auth-state.js`, `lib/Socket/connection.js` |
| Persistir sesión | `creds.update` → `saveCreds()` | README oficial + example.ts |
| Reconectar | `connection === 'close'`, `DisconnectReason.loggedOut === 401` → no reconectar; Otherwise reconectar | `Example/example.ts` |
| Obtener grupos | `sock.groupFetchAllParticipating()` → `Record<jid, GroupMetadata>` | `lib/Socket/groups.js` |
| Enviar imagen + caption | `sock.sendMessage(jid, { image: Buffer, caption })` | `lib/Socket/messages-send.js`, `Types/Message.ts` (`AnyMediaMessageContent`) |
| Enviar vídeo + caption | `sock.sendMessage(jid, { video: Buffer, caption })` | ídem |
| Estado personal | `sock.sendMessage('status@broadcast', { image \| video \| text, caption }, { statusJidList, broadcast: true })` | `lib/Socket/messages-send.js` líneas ~254-350 (`isStatus`, `statusJidList`), README sección "Broadcast Lists & Stories" |
| Color/fuente de estado | `backgroundColor`, `font` en opciones | `Types/Message.ts` → `MiscMessageGenerationOptions` |
| Audiencia del estado | `statusJidList: string[]` | `relayMessage()` añade esos JIDs a la lista de participantes cifrados |
| Cerrar sesión | `sock.logout()` + borrar `auth_dir` | API del socket |

### Matiz crítico sobre los estados

`status@broadcast` **no es un grupo ni un mensaje normal**. En `relayMessage()` de v6.7.24:

```js
const isStatus = jid === 'status@broadcast'
if (isStatus && statusJidList) participantsList.push(...statusJidList)
```

Por tanto:

- `statusJidList: []` **no publica nada visible** (issue #2118, #2217). Hay que pasar una lista no vacía.
- La lista debe incluir el propio JID (`sock.user.id`) y los contactos destino.
- Los contactos no son expuestos por un método público en 6.7.24 (no hay `makeInMemoryStore` ni `fetchContacts` en esta versión). Se recopilan de los eventos reales `contacts.upsert`, `contacts.update` y `messaging-history.set`, con `syncFullHistory: true`, y se permiten sobrescribir manualmente.
- Con más de ~1000 contactos se ha reportado `SessionError: No sessions`; por eso se limita la audiencia a 1000 JIDs y se documenta el riesgo.
- En cuentas migradas a LID se ha reportado `ack error='479'` (issue #2794) incluso con respuesta local correcta. v7 RC incluye una corrección parcial (PR #2841) que **no está en 6.7.24**. La aplicación no puede afirmar éxito sin `messageId`, pero tampoco puede verificar el ack del servidor; se documenta como limitación.
- La audiencia efectiva está gobernada por la privacidad de estados configurada en el móvil (`updateStatusPrivacy` existe en la API, pero esta aplicación no la modifica para no cambiar la configuración del usuario).

### Estado con vídeo

El tipo `videoMessage` está soportado por `AnyRegularMessageContent`. La documentación oficial de v7 RC (PR #2634, verificada por pruebas reales de la comunidad con `v7.0.0-rc.9`) muestra explícitamente:

```ts
await sock.sendMessage('status@broadcast',
  { video: { url }, caption: 'Watch this!' },
  { statusJidList: [...], broadcast: true })
```

En 6.7.24 el mismo código path (`isStatus` + `statusJidList`) acepta vídeo. Implementado y pendiente de prueba real con la cuenta del usuario.

## 3. Cambios recientes del protocolo

- 6.7.19+: soporte de identidades LID y `addressing_mode` en grupos; correcciones de decodificación por PN/LID (6.7.23).
- 7.0.0 RC: breaking changes (nueva configuración de socket, bridge Rust `whatsapp-rust-bridge`, migración LID más agresiva). Por eso se fija 6.7.24.
- Los estados siguen enviándose al JID especial `status@broadcast`; no hay un método `sendStatus()` dedicado en 6.7.24. Cualquier tutorial que use `sendStatus` o similar es incorrecto para esta versión.

## 4. Prueba funcional independiente

Ubicación: `research/baileys-probe/probe.ts`.

Verificación ejecutada **sin usar ninguna cuenta**:

```
$ npx tsc --noEmit        # sin errores
$ npx tsx probe.ts --selftest
{
  "package": "@whiskeysockets/baileys",
  "version": "6.7.24",
  "license": "MIT",
  "engines": { "node": ">=20.0.0" },
  "missingExports": [],
  "staticApiChecks": {
    "socketFactoryIsFunction": true,
    "disconnectReasonLoggedOut": 401,
    "browserFactoryIsFunction": true,
    "groupFetchAllParticipatingInSource": true,
    "statusJidListInSource": true
  }
}
```

### Validación real ejecutada (2026-11-24, con autorización del usuario)

Tras escanear el QR se restauró la sesión (`5358126024:28@s.whatsapp.net`) y se sincronizaron **290 grupos reales**. Resultados con confirmación técnica (`messageId` devuelto por WhatsApp):

| Prueba | Resultado | messageId |
|---|---|---|
| Vinculación QR y persistencia de sesión | ✅ | — |
| Sincronización de grupos reales | ✅ (290) | — |
| Imagen + caption a grupo real `120363315135953326@g.us` (ALe) | ✅ sent | `3EB0BF7C668CCE37D3C9FD` |
| Estado personal con fotografía (`status@broadcast`) | ✅ sent | `3EB09D368F5D69E46FFD1F` |
| Estado personal con vídeo (`status@broadcast`) | ✅ sent | `3EB005492669CE3491AB28` |

Nota: el perfil de navegador `Browsers.windows(...)` provoca que WhatsApp Web cierre la conexión con código `428` antes de entregar el QR en algunos entornos; se usa `Browsers.ubuntu('Chrome')` y funciona correctamente.

Comandos empleados / disponibles para repetir la validación:

```bash
cd research/baileys-probe
npx tsx probe.ts --qr --stay          # 1. QR real
npx tsx probe.ts --groups             # 2. grupos reales
npx tsx probe.ts --send-image "jid@g.us" ./foto.png "caption de prueba"   # 3. imagen real
npx tsx probe.ts --status-image ./foto.png "Estado de prueba"             # 4. estado con foto
npx tsx probe.ts --status-video ./video.mp4 "Estado en vídeo"             # 5. estado con vídeo
```

`--status-jids archivo.txt` permite fijar manualmente la audiencia si la sincronización de contactos es incompleta.

Desde la aplicación (con la sesión ya vinculada):

```bat
node scripts\real-test.mjs
```

Permite elegir el grupo de prueba con `TEST_GROUP_JID` (por defecto `120363315135953326@g.us`).

## 5. Arquitectura propuesta (implementada)

- `WhatsAppProvider` (interfaz) + `BaileysProvider` (único archivo que importa Baileys).
- Servicios: sesión, grupos, mensajes, estados, multimedia, campañas, planificador, cola e historial.
- Todo el estado persistente en SQLite/Prisma: grupos, listas, selección, multimedia, publicaciones, destinatarios, campañas, trabajos, historial, ajustes, huecos ya procesados (idempotencia).
- Cola de trabajos con `dedupeKey` única, reintentos, backoff, recuperación de trabajos huérfanos tras reinicio y pausa automática por errores.
- Frontend React + Vite + Tailwind; el navegador nunca importa Baileys, solo llama a `/api` y escucha `/ws`.
