import makeWASocket, { Browsers, useMultiFileAuthState } from '@whiskeysockets/baileys'

async function main() {
  const { state, saveCreds } = await useMultiFileAuthState('./auth_quick')
  const sock = makeWASocket({
    auth: state,
    browser: Browsers.ubuntu('Chrome'),
    syncFullHistory: false,
  })
  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('connection.update', u => {
    if (u.qr) console.log('QR_RECIBIDO', u.qr)
    console.log('UPDATE', u.connection, (u.lastDisconnect?.error as any)?.output?.statusCode)
  })
  setTimeout(() => { sock.ws.close(); process.exit(0) }, 25000)
}
void main()
