# whatsapp-mcp

MCP local que conecta o WhatsApp ao Claude. Usa o protocolo oficial Multidevice do WhatsApp (o mesmo do WhatsApp Web) — sem modificar o app, com criptografia preservada.

## Pré-requisitos

- **Node.js 18+** instalado
- WhatsApp no celular (conta pessoal)

## Instalação

```bash
cd whatsapp-mcp
npm install
```

---

## 1. Parear o celular (primeira vez)

```bash
npm run pair
```

Uma página vai abrir em `http://localhost:3000` com o QR code.

No celular:
1. Abra o **WhatsApp**
2. Toque em **Dispositivos vinculados**
3. Toque em **Vincular dispositivo**
4. Escaneie o QR code

A página mostrará "Conectado!" quando o pareamento for concluído.  
A sessão é salva na pasta `session/` — não é necessário repetir este passo.

---

## 2. Registrar no Claude

Adicione ao `.mcp.json` do seu projeto ou configuração do Claude:

```json
{
  "mcpServers": {
    "whatsapp": {
      "type": "stdio",
      "command": "node",
      "args": ["C:/Users/SEU_USUARIO/Desktop/whatsapp-mcp/index.js"]
    }
  }
}
```

> Use o caminho absoluto desta pasta. No Windows, barras normais `/` funcionam.

Reinicie o Claude — as ferramentas do WhatsApp estarão disponíveis.

---

## Ferramentas disponíveis

| Ferramenta | O que faz |
|---|---|
| `list_chats` | Lista conversas recentes |
| `list_contacts` | Lista contatos da agenda |
| `get_messages` | Mensagens de um chat específico |
| `search_messages` | Busca por palavra-chave no histórico local |
| `send_message` | Envia mensagem 1:1 (com rate limiter) |
| `get_contact_info` | Nome e JID de um número |

---

## Limites de envio (anti-ban)

O MCP bloqueia automaticamente envios acima destes limites:

- Máximo **5 mensagens por minuto**
- Máximo **100 mensagens por dia**
- Apenas **1:1** — sem listas de transmissão, sem massa

---

## Mover para outro computador

1. Clone o repo (ou copie a pasta)
2. `npm install`
3. Copie a pasta `session/` para não repetir o QR — ou rode `npm run pair` de novo
4. Atualize o caminho no `.mcp.json`

---

## Solução de problemas

| Problema | Solução |
|---|---|
| QR não aparece | Verifique se a porta 3000 está livre |
| "Sessão não encontrada" | Execute `npm run pair` primeiro |
| Sessão expirada | Apague a pasta `session/` e repita o pareamento |
| Claude não encontra as ferramentas | Verifique o caminho absoluto no `.mcp.json` e reinicie |
