/**
 * pair.js — pareamento via QR code na web
 *
 * Execute: npm run pair
 * Uma página vai abrir em http://localhost:3000 com o QR code.
 * Escaneie com o WhatsApp do celular. Sessão salva automaticamente.
 */

import { createServer } from 'http';
import { exec } from 'child_process';
import QRCode from 'qrcode';
import { createClient } from './src/client.js';

const PORT = 3000;

// Estado compartilhado entre o HTTP server e o cliente WhatsApp
let qrDataURL  = null;
const sseClients = new Set();

// ─── Página HTML ──────────────────────────────────────────────────────────────

const PAGE_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Conectar WhatsApp ao Claude</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #f0f2f5;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .card {
      background: #fff;
      border-radius: 20px;
      padding: 40px 36px;
      max-width: 420px;
      width: 90%;
      box-shadow: 0 4px 24px rgba(0,0,0,0.08);
      text-align: center;
    }

    .logo {
      width: 48px;
      height: 48px;
      background: #25D366;
      border-radius: 50%;
      margin: 0 auto 20px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 24px;
    }

    h1 { font-size: 1.35rem; color: #111; margin-bottom: 6px; }
    .subtitle { font-size: 0.88rem; color: #777; margin-bottom: 24px; line-height: 1.5; }

    .steps {
      background: #f8f9fa;
      border-radius: 12px;
      padding: 16px 20px;
      text-align: left;
      margin-bottom: 24px;
    }
    .steps ol { padding-left: 18px; }
    .steps li {
      font-size: 0.85rem;
      color: #444;
      margin-bottom: 7px;
      line-height: 1.45;
    }
    .steps li:last-child { margin-bottom: 0; }
    .steps strong { color: #111; }

    #qr-box {
      min-height: 256px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
    }

    #qr-img {
      width: 240px;
      height: 240px;
      border-radius: 12px;
      border: 1px solid #eee;
    }

    .spinner {
      width: 44px;
      height: 44px;
      border: 3px solid #eee;
      border-top-color: #25D366;
      border-radius: 50%;
      animation: spin 0.75s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    #status {
      font-size: 0.83rem;
      color: #999;
      margin-top: 16px;
    }

    .success-icon {
      font-size: 3.5rem;
      line-height: 1;
    }
    .success-text {
      font-size: 1rem;
      font-weight: 600;
      color: #25D366;
      margin-top: 8px;
    }
    .success-sub {
      font-size: 0.82rem;
      color: #888;
      margin-top: 4px;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">📱</div>
    <h1>Conectar WhatsApp ao Claude</h1>
    <p class="subtitle">Escaneie o QR code para vincular o seu WhatsApp. Feito uma única vez por computador.</p>

    <div class="steps">
      <ol>
        <li>Abra o <strong>WhatsApp</strong> no celular</li>
        <li>Toque em <strong>Dispositivos vinculados</strong></li>
        <li>Toque em <strong>Vincular dispositivo</strong></li>
        <li>Aponte a câmera para o QR code abaixo</li>
      </ol>
    </div>

    <div id="qr-box">
      <div class="spinner"></div>
    </div>

    <div id="status">Aguardando QR code...</div>
  </div>

  <script>
    const sse = new EventSource('/events');
    const box    = document.getElementById('qr-box');
    const status = document.getElementById('status');

    sse.addEventListener('qr', e => {
      box.innerHTML = '<img id="qr-img" src="' + e.data + '" alt="QR Code WhatsApp">';
      status.textContent = 'Aponte a câmera do celular para o QR code';
    });

    sse.addEventListener('connected', () => {
      box.innerHTML = '<div class="success-icon">✓</div><div class="success-text">Conectado com sucesso!</div><div class="success-sub">Pode fechar esta janela.</div>';
      status.textContent = '';
      sse.close();
    });

    sse.onerror = () => {
      status.textContent = 'Conexão perdida. Recarregue a página.';
    };
  </script>
</body>
</html>`;

// ─── Helpers SSE ─────────────────────────────────────────────────────────────

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${data}\n\n`;
  for (const res of sseClients) res.write(payload);
}

// ─── HTTP server ──────────────────────────────────────────────────────────────

const server = createServer(async (req, res) => {

  if (req.url === '/events') {
    res.writeHead(200, {
      'Content-Type':  'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection':    'keep-alive',
    });
    sseClients.add(res);

    // Envia o QR imediatamente se já estiver disponível
    if (qrDataURL) res.write(`event: qr\ndata: ${qrDataURL}\n\n`);

    req.on('close', () => sseClients.delete(res));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(PAGE_HTML);
});

server.listen(PORT, async () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\nPágina de pareamento: ${url}`);
  console.log('Abrindo no navegador...\n');

  // Abre o browser no SO em uso. Falha aqui nunca é fatal: a página continua
  // acessível na URL impressa acima, basta o usuário abrir na mão.
  const abridor = process.platform === 'darwin' ? 'open'
    : process.platform === 'win32' ? 'start ""'
    : 'xdg-open';
  exec(`${abridor} ${url}`, (err) => {
    if (err) console.log(`Não consegui abrir o navegador sozinho — acesse ${url} manualmente.`);
  });

  // Inicia o cliente WhatsApp
  await createClient({
    onQR: async (qr) => {
      qrDataURL = await QRCode.toDataURL(qr, { margin: 1, width: 480 });
      broadcast('qr', qrDataURL);
      console.log('QR code enviado para a página.');
    },
    onConnected: () => {
      console.log('\n✓ WhatsApp pareado com sucesso!');
      console.log('  Sessão salva em ./session/');
      console.log('  Agora registre o MCP no .mcp.json do Claude.\n');
      broadcast('connected', 'ok');
      setTimeout(() => { server.close(); process.exit(0); }, 2500);
    },
    onLoggedOut: () => {
      console.error('Sessão expirada. Apague a pasta session/ e tente novamente.');
      server.close();
      process.exit(1);
    }
  });
});
