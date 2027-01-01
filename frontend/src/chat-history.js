const prefix = 'dockbench:chat-history:v1:'
const conversationPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const text = (value) => typeof value === 'string'

export function chatHistoryKey(userId, apiBase) {
  return userId ? prefix + encodeURIComponent(userId) + ':' + encodeURIComponent(apiBase || '') + ':' : ''
}

function validTurn(turn) {
  return text(turn?.id) && turn.id.length > 0 && text(turn.prompt) &&
    text(turn.choices?.[0]?.message?.content) && /^\d+$/.test(String(turn.dockbench_payment?.amountBaseUnits))
}

function validEntry(entry) {
  return conversationPattern.test(entry?.conversationId) && Number.isFinite(entry.createdAt) && validTurn(entry.turn)
}

export function mergeChatEntry(entries, entry) {
  const index = entries.findIndex((saved) => saved.conversationId === entry.conversationId && saved.turn.id === entry.turn.id)
  if (index === -1) return [...entries, entry]
  return entries.map((saved, position) => position === index ? { ...entry, createdAt: saved.createdAt } : saved)
}

export function readChatHistory(storage, key) {
  const entries = []
  if (!key) return entries
  for (let i = 0; i < storage.length; i++) {
    const name = storage.key(i)
    if (!name?.startsWith(key)) continue
    try {
      const entry = JSON.parse(storage.getItem(name))
      if (validEntry(entry)) entries.push(entry)
    } catch {
      // Skip damaged entries so the rest of the history remains available.
    }
  }
  return entries
}

export function saveChatTurn(storage, key, conversationId, result, prompt, requestedModel) {
  const payment = result.dockbench_payment
  const { content } = result.choices[0].message
  const turn = {
    id: result.id, prompt, requestedModel, model: result.model,
    choices: [{ message: { content } }],
    usage: { prompt_tokens: result.usage?.prompt_tokens, completion_tokens: result.usage?.completion_tokens },
    dockbench_payment: { amountBaseUnits: payment.amountBaseUnits, channel: payment.channel, closeHash: payment.closeHash },
  }
  const entry = { conversationId, createdAt: Date.now(), turn }
  if (storage && key && validEntry(entry)) {
    const name = key + conversationId + ':' + encodeURIComponent(turn.id)
    try {
      const previous = JSON.parse(storage.getItem(name))
      if (validEntry(previous)) entry.createdAt = previous.createdAt
    } catch {
      // A confirmed reply replaces an unreadable copy of that same turn.
    }
    storage.setItem(name, JSON.stringify(entry))
  }
  return entry
}

export function chatConversations(entries) {
  const groups = new Map()
  for (const { conversationId, createdAt, turn } of [...entries].sort((a, b) => a.createdAt - b.createdAt)) {
    if (!groups.has(conversationId)) {
      const title = turn.prompt.trim().replace(/\s+/g, ' ')
      groups.set(conversationId, { id: conversationId, title: title.length > 64 ? title.slice(0, 63) + '…' : title, turns: [] })
    }
    const conversation = groups.get(conversationId)
    conversation.turns.push(turn)
    conversation.updatedAt = createdAt
  }
  return [...groups.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

export function searchChatConversations(conversations, query) {
  const term = query.trim().toLowerCase()
  return conversations.filter((conversation) => !term || conversation.turns.some((turn) =>
    [turn.prompt, turn.choices[0].message.content].some((value) => value.toLowerCase().includes(term))))
}
