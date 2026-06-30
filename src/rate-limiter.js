const MAX_POR_MINUTO = 5;
const MAX_POR_DIA   = 100;

const janelaMinuto = [];
let totalDia  = 0;
let inicioDia = Date.now();

export function checkRateLimit() {
  const agora = Date.now();

  // Reseta contador diário após 24h
  if (agora - inicioDia >= 86_400_000) {
    totalDia  = 0;
    inicioDia = agora;
  }

  // Remove timestamps fora da janela de 1 minuto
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
}
