/**
 * index.js — servidor MCP (entrada do Claude)
 *
 * O Claude chama este arquivo automaticamente via stdio.
 * Não execute diretamente — registre no .mcp.json e reinicie o Claude.
 *
 * Pré-requisito: sessão criada via `npm run pair`.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createClient, hasSession } from './src/client.js';
import { getTools, handleTool } from './src/tools.js';

const server = new Server(
  { name: 'whatsapp-mcp', version: '0.2.0' },
  { capabilities: { tools: {} } }
);

// Placeholder até o WhatsApp conectar de verdade — o handshake do MCP
// (initialize/list_tools) não pode esperar a rede/latência do Baileys.
let conn = { sock: null, store: null, isConnected: false, needsPairing: !hasSession() };

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: getTools()
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  return handleTool(
    request.params.name,
    request.params.arguments ?? {},
    conn
  );
});

// Conecta o transporte MCP ANTES de tocar o WhatsApp: o handshake responde
// na hora, sem depender da rede do Baileys (evita o timeout de initialize
// -32001 quando a conexão com o WhatsApp demora ou a internet está lenta).
const transport = new StdioServerTransport();
await server.connect(transport);

if (hasSession()) {
  createClient({
    onDisconnected: (code) => {
      process.stderr.write(`[whatsapp-mcp] conexão caiu (código ${code}), reconectando...\n`);
    },
    onLoggedOut: () => {
      conn.needsPairing = true;
    },
  })
    .then((c) => { conn = c; })
    .catch((err) => {
      process.stderr.write(`[whatsapp-mcp] falha ao iniciar conexão: ${err.message}\n`);
    });
} else {
  process.stderr.write('[whatsapp-mcp] Sessão não encontrada. Execute: npm run pair\n');
}
