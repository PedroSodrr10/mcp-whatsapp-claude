import makeWASocket, {
  useMultiFileAuthState,
  makeInMemoryStore,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const SESSION_DIR = join(__dirname, '..', 'session');
const STORE_FILE  = join(SESSION_DIR, 'store.json');

const logger = pino({ level: 'silent' });

/**
 * Cria o cliente Baileys + store em memória.
 *
 * Callbacks opcionais:
 *   onQR(qrString)   — chamado quando o QR estiver pronto (pareamento)
 *   onConnected()    — chamado quando a sessão abre
 *   onLoggedOut()    — chamado quando o WhatsApp expulsa a sessão
 */
export async function createClient({ onQR, onConnected, onLoggedOut } = {}) {
  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const store = makeInMemoryStore({ logger });
  try { store.readFromFile(STORE_FILE); } catch { /* store vazio na primeira vez */ }

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    printQRInTerminal: false,
    browser: ['WhatsApp MCP', 'Chrome', '1.0'],
  });

  store.bind(sock.ev);
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr && onQR) onQR(qr);

    if (connection === 'open' && onConnected) onConnected();

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        process.stderr.write('WhatsApp: sessão expirada. Apague a pasta session/ e execute pair.js.\n');
        if (onLoggedOut) onLoggedOut();
        else process.exit(1);
      }
    }
  });

  // Persiste o store a cada 10 segundos
  setInterval(() => {
    try { store.writeToFile(STORE_FILE); } catch { /* ignora erros de I/O */ }
  }, 10_000);

  return { sock, store };
}
