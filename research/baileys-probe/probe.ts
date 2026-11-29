/**
 * Prueba funcional independiente de Baileys 6.7.24 (FASE 1).
 *
 * Modos:
 *   --selftest                         Verifica exports/API sin abrir WebSocket ni usar cuenta.
 *   --qr                               Imprime el QR real y mantiene la sesión viva.
 *   --groups                           Obtiene los grupos reales tras conectar.
 *   --send-image <jid> <archivo> <caption>
 *   --status-image <archivo> <caption>
 *   --status-video <archivo> <caption>
 *   --status-jids <archivo>            Archivo con un JID por línea (audience de estados).
 *   --stay                             No finaliza tras ejecutar las acciones.
 *
 * Los credenciales se guardan en ./auth_info (useMultiFileAuthState).
 * Sólo se ejecutan acciones contra la cuenta del usuario tras autorización explícita.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { Boom } from '@hapi/boom'
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys'
import P from 'pino'

const log = P({ level: process.env.LOG_LEVEL ?? 'warn' })
const argv = process.argv.slice(2)
const args = (flag: string): string | undefined => {
  const i = argv.indexOf(flag)
  return i >= 0 ? argv[i + 1] : undefined
}
const has = (flag: string) => argv.includes(flag)

async function selfTest() {
  const pkg = JSON.parse(await fs.readFile('node_modules/@whiskeysockets/baileys/package.json', 'utf8'))
  const mod = await import('@whiskeysockets/baileys')
  const required = [
    'makeWASocket', 'useMultiFileAuthState',
    'makeCacheableSignalKeyStore', 'fetchLatestBaileysVersion',
    'DisconnectReason', 'Browsers',
  ]
  const missing = required.filter(k => !(k in mod))
  const check = {
    package: pkg.name,
    version: pkg.version,
    license: pkg.license,
    engines: pkg.engines,
    missingExports: missing,
    staticApiChecks: {
      socketFactoryIsFunction: typeof makeWASocket === 'function',
      disconnectReasonLoggedOut: DisconnectReason.loggedOut,
      browserFactoryIsFunction: typeof Browsers.ubuntu === 'function',
      groupFetchAllParticipatingInSource: /groupFetchAllParticipating/.test(
        await fs.readFile('node_modules/@whiskeysockets/baileys/lib/Socket/groups.js', 'utf8')
      ),
      statusJidListInSource: /statusJidList/.test(
        await fs.readFile('node_modules/@whiskeysockets/baileys/lib/Socket/messages-send.js', 'utf8')
      ),
    },
  }
  console.log(JSON.stringify(check, null, 2))
  if (missing.length) process.exitCode = 1
}

async function readJidFile(file?: string): Promise<string[]> {
  if (!file) return []
  const txt = await fs.readFile(file, 'utf8')
  return txt.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
}

async function main() {
  if (has('--selftest')) return selfTest()

  const authDir = args('--auth-dir') ?? path.join(process.cwd(), 'auth_info')
  const { state, saveCreds } = await useMultiFileAuthState(authDir)
  // v6.7.24 no exporta makeInMemoryStore: los contactos se recopilan de los eventos reales.
  const contacts = new Set<string>()
  const msgRetryCounterCache = new Map<string, number>() as any
  const { version } = await fetchLatestBaileysVersion()

  let sock: WASocket
  const start = async () => {
    sock = makeWASocket({
      version,
      logger: log.child({ mod: 'wa' }),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, log),
      },
      browser: Browsers.windows('WACC-Probe'),
      msgRetryCounterCache,
      syncFullHistory: true,
      markOnlineOnConnect: false,
      getMessage: async () => undefined,
    })
    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('contacts.upsert', items => {
      for (const c of items) if (c.id?.endsWith('@s.whatsapp.net')) contacts.add(c.id)
    })
    sock.ev.on('contacts.update', items => {
      for (const c of items) if (c.id?.endsWith('@s.whatsapp.net')) contacts.add(c.id)
    })
    sock.ev.on('messaging-history.set', ({ contacts: history }) => {
      for (const c of history ?? []) if (c.id?.endsWith('@s.whatsapp.net')) contacts.add(c.id)
    })

    sock.ev.on('connection.update', async update => {
      const { connection, lastDisconnect, qr } = update
      if (qr) {
        console.log('\n=== QR REAL (escanea con WhatsApp > Dispositivos vinculados) ===')
        console.log(qr)
        console.log('============================================================\n')
      }
      if (connection === 'close') {
        const reason = (lastDisconnect?.error as Boom)?.output?.statusCode
        if (reason !== DisconnectReason.loggedOut) {
          log.warn({ reason }, 'conexión cerrada, reconectando...')
          setTimeout(() => void start(), 3000)
        } else {
          log.error('sesión cerrada por loggedOut: se requiere nuevo QR')
        }
      }
      if (connection === 'open') {
        console.log(`CONECTADO: ${sock.user?.id ?? 'desconocido'}`)
        try {
          await runActions(sock)
          if (!has('--stay')) {
            sock.ws.close()
            process.exit(0)
          }
        } catch (err) {
          log.error({ err }, 'acción fallida')
          if (!has('--stay')) process.exit(1)
        }
      }
    })
  }

  async function contactJids(): Promise<string[]> {
    const manual = await readJidFile(args('--status-jids'))
    const all = new Set([...contacts, ...manual, sock.user?.id].filter(Boolean) as string[])
    return [...all]
  }

  async function runActions(s: WASocket) {
    if (has('--groups')) {
      const groups = await s.groupFetchAllParticipating()
      const list = Object.values(groups).map(g => ({ id: g.id, subject: g.subject, participants: g.participants?.length ?? 0 }))
      console.log('GRUPOS_REALES=' + JSON.stringify(list, null, 2))
    }

    const jid = args('--send-image')
    if (jid) {
      const file = argv[argv.indexOf('--send-image') + 2]
      const caption = argv[argv.indexOf('--send-image') + 3] ?? ''
      const bytes = await fs.readFile(file)
      const result = await s.sendMessage(jid, { image: bytes, caption }, { });
      console.log('IMAGEN_ENVIADA=' + JSON.stringify({ jid, id: result?.key?.id, file, caption }))
    }

    if (has('--status-image')) {
      const file = argv[argv.indexOf('--status-image') + 1]
      const caption = argv[argv.indexOf('--status-image') + 2] ?? ''
      const jids = await contactJids()
      if (!jids.length) throw new Error('statusJidList vacío: se necesitan contactos para publicar un estado')
      const bytes = await fs.readFile(file)
      const result = await s.sendMessage(
        'status@broadcast',
        { image: bytes, caption },
        { statusJidList: jids, broadcast: true }
      )
      console.log('ESTADO_IMAGEN=' + JSON.stringify({ id: result?.key?.id, file, caption, audience: jids.length }))
    }

    if (has('--status-video')) {
      const file = argv[argv.indexOf('--status-video') + 1]
      const caption = argv[argv.indexOf('--status-video') + 2] ?? ''
      const jids = await contactJids()
      if (!jids.length) throw new Error('statusJidList vacío: se necesitan contactos para publicar un estado')
      const bytes = await fs.readFile(file)
      const result = await s.sendMessage(
        'status@broadcast',
        { video: bytes, caption },
        { statusJidList: jids, broadcast: true }
      )
      console.log('ESTADO_VIDEO=' + JSON.stringify({ id: result?.key?.id, file, caption, audience: jids.length }))
    }
  }

  await start()
}

void main()
