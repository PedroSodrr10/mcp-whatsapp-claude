import { readFileSync, writeFileSync } from 'fs';

// Substitui o `makeInMemoryStore` que o Baileys removeu do pacote (sumiu já
// na 6.7.x, não só na v7 — confirmado no próprio pacote instalado). A doc
// oficial recomenda escutar os eventos e guardar do seu jeito; aqui guardamos
// só o suficiente pras 6 ferramentas deste MCP (chats, contatos, mensagens
// recentes por conversa). Mantém a MESMA forma que o tools.js já espera:
// `chats.all()`, `contacts[jid]`, `messages[jid].array`.
const MAX_MENSAGENS_POR_CHAT = 200;

export function makeStore() {
  const chatsMap = new Map();
  const contacts = {};
  const messages = {};

  function upsertChat(chat) {
    if (!chat?.id) return;
    chatsMap.set(chat.id, { ...(chatsMap.get(chat.id) || {}), ...chat });
  }

  function upsertContact(contact) {
    if (!contact?.id) return;
    // WhatsApp manda o mesmo contato ora pelo LID (privacidade), ora pelo JID
    // de telefone — um único evento pode trazer os dois (`lid`/`jid`, campos
    // do tipo Contact desta versão do Baileys) referenciando o outro. Indexa
    // pelas chaves possíveis pra achar o nome do contato não importa qual
    // forma o chat esteja usando.
    const merged = { ...(contacts[contact.id] || {}), ...contact };
    contacts[contact.id] = merged;
    if (contact.lid && contact.lid !== contact.id) {
      contacts[contact.lid] = { ...(contacts[contact.lid] || {}), ...merged };
    }
    if (contact.jid && contact.jid !== contact.id) {
      contacts[contact.jid] = { ...(contacts[contact.jid] || {}), ...merged };
    }
  }

  // Quem mandou a mensagem (não quem recebeu): em grupo é o `participant`,
  // em 1:1 é o próprio `remoteJid`. Mensagens enviadas por mim não têm
  // pushName útil (é o meu nome, não o do contato).
  function remetente(msg) {
    if (msg?.key?.fromMe) return null;
    const remoteJid = msg?.key?.remoteJid;
    if (!remoteJid) return null;
    return remoteJid.endsWith('@g.us') ? (msg.key.participant || null) : remoteJid;
  }

  function appendMessage(msg) {
    const jid = msg?.key?.remoteJid;
    if (!jid) return;
    if (!messages[jid]) messages[jid] = { array: [] };
    const arr = messages[jid].array;

    // Sincronização/reconexão pode reentregar a mesma mensagem — substitui
    // em vez de duplicar.
    const idx = arr.findIndex((m) => m.key?.id === msg.key?.id);
    if (idx >= 0) arr[idx] = msg; else arr.push(msg);

    // O histórico do WhatsApp chega em lotes que NÃO garantem ordem
    // cronológica crescente (o sync manda do mais novo pro mais velho
    // dentro de cada lote). Sem reordenar, o corte abaixo (que assume
    // índice 0 = mais antiga) acaba descartando as mensagens mais RECENTES
    // em vez das mais antigas — foi o que aconteceu antes desta correção.
    arr.sort((a, b) => Number(a.messageTimestamp ?? 0) - Number(b.messageTimestamp ?? 0));

    const excesso = arr.length - MAX_MENSAGENS_POR_CHAT;
    if (excesso > 0) arr.splice(0, excesso);

    // Fonte de nome mais confiável pra chats @lid: o pushName vem em quase
    // toda mensagem, mesmo quando o contato nunca chega via contacts.upsert
    // (comum com a privacidade de LID). Só complementa `notify` — nunca
    // sobrescreve um `name` salvo de verdade (agenda do telefone).
    const de = remetente(msg);
    if (de && msg.pushName) upsertContact({ id: de, notify: msg.pushName });
  }

  const store = {
    chats: { all: () => Array.from(chatsMap.values()) },
    contacts,
    messages,

    bind(ev) {
      // Sincronização inicial do histórico (uma vez, ao conectar).
      ev.on('messaging-history.set', ({ chats: novosChats, contacts: novosContatos, messages: novasMensagens }) => {
        for (const c of novosChats ?? []) upsertChat(c);
        for (const c of novosContatos ?? []) upsertContact(c);
        for (const m of novasMensagens ?? []) appendMessage(m);
      });

      ev.on('chats.upsert', (novosChats) => { for (const c of novosChats) upsertChat(c); });
      ev.on('chats.update', (atualizacoes) => { for (const u of atualizacoes) upsertChat(u); });

      ev.on('contacts.upsert', (novosContatos) => { for (const c of novosContatos) upsertContact(c); });
      ev.on('contacts.update', (atualizacoes) => { for (const u of atualizacoes) upsertContact(u); });

      // Mensagens em tempo real (type "notify") e as trazidas por sincronização.
      ev.on('messages.upsert', ({ messages: novasMensagens }) => {
        for (const m of novasMensagens ?? []) appendMessage(m);
      });
    },

    writeToFile(path) {
      writeFileSync(path, JSON.stringify({
        chats: Array.from(chatsMap.values()),
        contacts,
        messages,
      }));
    },

    readFromFile(path) {
      // Lança se o arquivo não existe — igual à API antiga; quem chama já
      // envolve em try/catch (primeira execução não tem store salvo ainda).
      const dados = JSON.parse(readFileSync(path, 'utf8'));
      for (const c of dados.chats ?? []) chatsMap.set(c.id, c);
      Object.assign(contacts, dados.contacts ?? {});
      Object.assign(messages, dados.messages ?? {});
    },
  };

  return store;
}
