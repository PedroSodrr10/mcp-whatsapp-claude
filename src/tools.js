import { checkRateLimit } from './rate-limiter.js';

function extrairTexto(message) {
  if (!message) return '[sem texto]';
  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    '[mídia]'
  );
}

export function getTools() {
  return [
    {
      name: 'list_chats',
      description: 'Lista as conversas recentes do WhatsApp com ID, nome e data da última mensagem.',
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Máximo de conversas (padrão: 20)' }
        }
      }
    },
    {
      name: 'list_contacts',
      description: 'Lista os contatos salvos no WhatsApp.',
      inputSchema: { type: 'object', properties: {} }
    },
    {
      name: 'get_messages',
      description: 'Retorna mensagens de uma conversa. Use list_chats para obter o chat_id.',
      inputSchema: {
        type: 'object',
        required: ['chat_id'],
        properties: {
          chat_id: { type: 'string', description: 'ID do chat (ex: 5511999999999@s.whatsapp.net)' },
          limit:   { type: 'number', description: 'Número de mensagens (padrão: 50)' }
        }
      }
    },
    {
      name: 'search_messages',
      description: 'Busca mensagens por palavra-chave no histórico local (mensagens recebidas desde que o MCP está ativo).',
      inputSchema: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Texto a buscar (sem distinção de maiúsculas)' },
          limit: { type: 'number', description: 'Máximo de resultados (padrão: 20)' }
        }
      }
    },
    {
      name: 'send_message',
      description: 'Envia uma mensagem de texto 1:1. Respeita limite anti-ban: 5 msg/min e 100 msg/dia.',
      inputSchema: {
        type: 'object',
        required: ['chat_id', 'text'],
        properties: {
          chat_id: { type: 'string', description: 'JID do destinatário (ex: 5511999999999@s.whatsapp.net)' },
          text:    { type: 'string', description: 'Texto da mensagem' }
        }
      }
    },
    {
      name: 'get_contact_info',
      description: 'Retorna nome e JID de um contato, e se ele tem WhatsApp.',
      inputSchema: {
        type: 'object',
        required: ['phone'],
        properties: {
          phone: { type: 'string', description: 'Número com código do país, só dígitos (ex: 5511999999999)' }
        }
      }
    }
  ];
}

export async function handleTool(name, args = {}, conn) {
  if (conn.needsPairing) {
    return {
      content: [{ type: 'text', text: 'WhatsApp não pareado. Execute: npm run pair' }]
    };
  }
  if (!conn.isConnected || !conn.sock) {
    return {
      content: [{ type: 'text', text: 'WhatsApp ainda conectando, tente de novo em alguns segundos.' }]
    };
  }

  const { sock, store } = conn;

  try {
    switch (name) {

      case 'list_chats': {
        const limit = args.limit ?? 20;
        const chats = store.chats.all()
          .sort((a, b) => Number(b.conversationTimestamp ?? 0) - Number(a.conversationTimestamp ?? 0))
          .slice(0, limit)
          .map(c => ({
            id: c.id,
            nome: c.name || store.contacts[c.id]?.name || store.contacts[c.id]?.notify || c.id,
            ultimaMensagem: c.conversationTimestamp
              ? new Date(Number(c.conversationTimestamp) * 1000).toISOString()
              : null,
            naoLidas: c.unreadCount ?? 0
          }));
        return { content: [{ type: 'text', text: JSON.stringify(chats, null, 2) }] };
      }

      case 'list_contacts': {
        const contacts = Object.values(store.contacts)
          .filter(c => c.name || c.notify)
          .map(c => ({ id: c.id, nome: c.name || c.notify }));
        return { content: [{ type: 'text', text: JSON.stringify(contacts, null, 2) }] };
      }

      case 'get_messages': {
        const { chat_id, limit = 50 } = args;
        const msgs = (store.messages[chat_id]?.array ?? []).slice(-limit);
        const result = msgs.map(m => ({
          id: m.key.id,
          de: m.key.fromMe ? 'eu' : (m.pushName || m.key.participant || m.key.remoteJid),
          em: m.messageTimestamp
            ? new Date(Number(m.messageTimestamp) * 1000).toISOString()
            : null,
          texto: extrairTexto(m.message)
        }));
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'search_messages': {
        const { query, limit = 20 } = args;
        const q = query.toLowerCase();
        const results = [];

        for (const [jid, msgList] of Object.entries(store.messages)) {
          if (results.length >= limit) break;
          for (const m of (msgList?.array ?? [])) {
            const texto = extrairTexto(m.message);
            if (texto.toLowerCase().includes(q)) {
              results.push({
                chat: jid,
                de:   m.key.fromMe ? 'eu' : (m.pushName || m.key.participant || jid),
                em:   m.messageTimestamp
                        ? new Date(Number(m.messageTimestamp) * 1000).toISOString()
                        : null,
                texto
              });
              if (results.length >= limit) break;
            }
          }
        }

        return { content: [{ type: 'text', text: JSON.stringify(results, null, 2) }] };
      }

      case 'send_message': {
        const { chat_id, text } = args;
        checkRateLimit();
        await sock.sendMessage(chat_id, { text });
        return { content: [{ type: 'text', text: `Mensagem enviada para ${chat_id}.` }] };
      }

      case 'get_contact_info': {
        const { phone } = args;
        const digits = phone.replace(/\D/g, '');
        const jid    = digits + '@s.whatsapp.net';
        const [onWa] = await sock.onWhatsApp(digits);
        const contact = store.contacts[jid];
        return {
          content: [{
            type: 'text',
            text: JSON.stringify({
              jid,
              temWhatsApp: onWa?.exists ?? false,
              nome: contact?.name || contact?.notify || null
            }, null, 2)
          }]
        };
      }

      default:
        return {
          isError: true,
          content: [{ type: 'text', text: `Ferramenta desconhecida: ${name}` }]
        };
    }
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: `Erro: ${err.message}` }]
    };
  }
}
