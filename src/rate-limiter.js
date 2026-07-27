import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { SESSION_DIR } from './client.js';

const MAX_POR_MINUTO = 5;
const MAX_POR_DIA    = 100;
const DIA_MS         = 86_400_000;

const STATE_FILE = join(SESSION_DIR, 'rate-limit.json');

// Persistido em disco: o Claude Desktop reinicia servidores MCP com
// frequência, e um contador só em memória não protege nada se zera a cada
// restart. A janela de 1 minuto não precisa de persistência — é só um
// amortecedor de rajada; perder ela num restart é inofensivo.
function loadDiaState() {
  try {
    const raw = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    if (Date.now() - raw.inicioDia < DIA_MS) {
      return { totalDia: raw.totalDia, inicioDia: raw.inicioDia };
    }
  } catch { /* primeira vez ou arquivo ausente/corrompido — começa zerado */ }
  return { totalDia: 0, inicioDia: Date.now() };
}

function saveDiaState() {
  try {
    if (!existsSync(SESSION_DIR)) mkdirSync(SESSION_DIR, { recursive: true });
    writeFileSync(STATE_FILE, JSON.stringify({ totalDia, inicioDia }));
  } catch { /* ignora erro de I/O — limite em memória continua valendo nesta sessão */ }
}

let { totalDia, inicioDia } = loadDiaState();
const janelaMinuto = [];

export function checkRateLimit() {
  const agora = Date.now();

  if (agora - inicioDia >= DIA_MS) {
    totalDia  = 0;
    inicioDia = agora;
  }

  const corte = agora - 60_000;
  while (janelaMinuto.length && janelaMinuto[0] < corte) {
    janelaMinuto.shift();
  }

  if (janelaMinuto.length >= MAX_POR_MINUTO) {
    throw new Error(`Limite atingido: máximo ${MAX_POR_MINUTO} mensagens por minuto.`);
  }
  if (totalDia >= MAX_POR_DIA) {
    throw new Error(`Limite diário atingido: máximo ${MAX_POR_DIA} mensagens por dia.`);
  }

  janelaMinuto.push(agora);
  totalDia++;
  saveDiaState();
}
