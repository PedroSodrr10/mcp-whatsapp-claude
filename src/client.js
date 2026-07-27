import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { makeStore } from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const SESSION_DIR = join(__dirname, '..', 'session');
const CREDS_FILE = join(SESSION_DIR, 'creds.json');
const STORE_FILE = join(SESSION_DIR, 'store.json');

const logger = pino({ level: 'silent' });

const MAX_RECONNECT_DELAY_MS = 30_000;

/**
 * Existe sessão pareada? Checa o creds.json, não só a pasta — o
 * useMultiFileAuthState cria a pasta assim que o pareamento começa, mesmo
 * que ele nunca termine (QR não escaneado, etc.).
 */
export function hasSession() {
  return existsSync(CREDS_FILE);
}

/**
 * Cria e mantém a conexão com o WhatsApp. Retorna um objeto ESTÁVEL — o
 * campo `.sock` é substituído a cada reconexão, então quem consome deve
 * sempre ler `conn.sock`/`conn.isConnected` no momento do uso, nunca guardar
 * uma referência solta do socket.
 *
 * Reconecta automaticamente em qualquer fechamento que não seja logout real:
 * depois de escanear o QR, o WhatsApp SEMPRE derruba a conexão uma vez
 * (DisconnectReason.restartRequired) para forçar a reapresentação das
 * credenciais — não é erro, é o próprio protocolo (doc oficial do Baileys
 * recomenda reconectar imediatamente nesse caso). Sem isso, o pareamento
 * trava com o QR escaneado e qualquer queda de rede em produção mata o
 * servidor de vez. Nunca rejeita: falhas (inclusive na primeira tentativa)
 * agendam nova tentativa com backoff em vez de propagar erro pro chamador.
 *
 * Callbacks opcionais:
 *   onQR(qrString)        — QR pronto (pareamento)
 *   onConnected()          — sessão abriu (ou reabriu)
 *   onLoggedOut()          — WhatsApp expulsou a sessão (precisa parear de novo)
 *   onDisconnected(code)   — queda "normal", reconectando em seguida
 */
export async function createClient({ onQR, onConnected, onLoggedOut, onDisconnected } = {}) {
  const store = makeStore();
  try { store.readFromFile(STORE_FILE); } catch { /* store vazio na primeira vez */ }

  setInterval(() => {
    try { store.writeToFile(STORE_FILE); } catch { /* ignora erro de I/O */ }
  }, 10_000);

  const conn = { sock: null, store, isConnected: false, needsPairing: false };
  let reconnectAttempt = 0;

  function scheduleReconnect(immediate = false) {
    const delay = immediate ? 0 : Math.min(1000 * 2 ** reconnectAttempt, MAX_RECONNECT_DELAY_MS);
    reconnectAttempt++;
    setTimeout(() => {
      connect().catch((err) => {
        process.stderr.write(`[whatsapp-mcp] falha ao conectar: ${err.message}\n`);
        scheduleReconnect();
      });
    }, delay);
  }

  async function connect() {
    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger,
      printQRInTerminal: false,
      browser: ['WhatsApp MCP', 'Chrome', '1.0'],
      // Sem isso (padrão do Baileys é false), o servidor só enxerga mensagem
      // que chega com ele conectado — não puxa histórico recente ao parear.
      // Precisamos do histórico de verdade pra responder "resume minha
      // conversa de hoje com X" sob comando. Só tem efeito num pareamento
      // novo (vai no handshake de registro do dispositivo, não em reconexão
      // com sessão existente).
      syncFullHistory: true,
    });

    conn.sock = sock;
    store.bind(sock.ev);
    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
      if (qr && onQR) onQR(qr);

      if (connection === 'open') {
        conn.isConnected = true;
        reconnectAttempt = 0;
        if (onConnected) onConnected();
      }

      if (connection === 'close') {
        conn.isConnected = false;
        const code = lastDisconnect?.error?.output?.statusCode;

        if (code === DisconnectReason.loggedOut) {
          conn.needsPairing = true;
          process.stderr.write('WhatsApp: sessão expirada. Apague a pasta session/ e execute pair.js.\n');
          if (onLoggedOut) onLoggedOut();
          return;
        }

        if (onDisconnected) onDisconnected(code);
        scheduleReconnect(code === DisconnectReason.restartRequired);
      }
    });
  }

  await connect().catch((err) => {
    process.stderr.write(`[whatsapp-mcp] falha ao conectar: ${err.message}\n`);
    scheduleReconnect();
  });

  return conn;
}
