/**
 * index.js — servidor MCP (entrada do Claude)
 *
 * O Claude chama este arquivo automaticamente via stdio.
 * Não execute diretamente — registre no .mcp.json e reinicie o Claude.
 *
 * Pré-requisito: sessão criada via `npm run pair`.
 */

import { existsSync } from 'fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createClient, SESSION_DIR } from './src/client.js';
import { getTools, handleTool } from './src/tools.js';

// Garante que o usuário pareou antes de usar
if (!existsSync(SESSION_DIR)) {
  process.stderr.write(
    '[whatsapp-mcp] Sessão não encontrada.\n' +
    'Execute primeiro: npm run pair\n'
  );
  process.exit(1);
}

const server = new Server(
  { name: 'whatsapp-mcp', version: '0.1.0' },
  { capabilities: { tools: {} } }
);

const { sock, store } = await createClient();

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: getTools()
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  return handleTool(
    request.params.name,
    request.params.arguments ?? {},
    { sock, store }
  );
});

const transport = new StdioServerTransport();
await server.connect(transport);
