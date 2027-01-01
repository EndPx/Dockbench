import React, { useEffect, useRef, useState } from 'react'
import { usePrivy } from '@privy-io/react-auth'
import { api } from './api'

const textLimit = 1024
const historyPath = '/apps/hermes/history'

export function HermesChat({ running, channelReady, sending, onSendingChange, payment }) {
  const { ready, authenticated, getAccessToken } = usePrivy()
  const [sessions, setSessions] = useState([])
  const [selected, setSelected] = useState(null)
  const [messages, setMessages] = useState([])
  const [before, setBefore] = useState(0)
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const outgoing = useRef(null)
  const pending = useRef(false)
  const bytes = new TextEncoder().encode(draft).length
  const canCompose = running && authenticated && channelReady

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)

    async function loadHistory() {
      const list = await api(historyPath, { method: 'POST', body: { id: '' }, signal: controller.signal })
      if (controller.signal.aborted) return
      setSessions(list.sessions)
      if (selected === null) {
        const first = list.sessions[0]?.id
        if (first) {
          setSelected(first)
          return
        }
      }
      const page = selected
        ? await api(historyPath, { method: 'POST', body: { id: selected }, signal: controller.signal })
        : { messages: [], before: 0 }
      if (controller.signal.aborted) return
      setMessages(page.messages)
      setBefore(page.before)
      setLoading(false)
    }
    loadHistory().catch(problem => {
      if (controller.signal.aborted) return
      setError(problem.message)
      setLoading(false)
    })
    return () => controller.abort()
  }, [selected, refresh])

  function select(id) {
    setError('')
    setDraft('')
    setMessages([])
    setBefore(0)
    outgoing.current = null
    setSelected(id)
    setRefresh(value => value + 1)
  }

  async function older() {
    if (pending.current || !selected || !before) return
    pending.current = true
    setLoading(true)
    setError('')
    try {
      const page = await api(historyPath, { method: 'POST', body: { id: selected, before } })
      setBefore(page.before)
      setMessages(current => [...page.messages, ...current])
    } catch (problem) {
      setError(problem.message)
    } finally {
      pending.current = false
      setLoading(false)
    }
  }

  async function send(event) {
    event.preventDefault()
    if (!canCompose || !draft.trim() || bytes > textLimit || pending.current) return
    const id = selected || ''
    const text = draft.trim()
    if (outgoing.current?.text !== text || outgoing.current?.id !== id) {
      outgoing.current = { id, text, requestId: crypto.randomUUID() }
    }
    pending.current = true
    setError('')
    onSendingChange(true)
    try {
      const privyAccessToken = await getAccessToken()
      if (!privyAccessToken) throw new Error('Link your Privy account before sending a message.')
      const result = await api('/apps/hermes/chat', {
        method: 'POST', body: { ...outgoing.current, privyAccessToken },
      })
      outgoing.current = null
      setSelected(result.id)
      setDraft('')
      setRefresh(value => value + 1)
    } catch (problem) {
      setError(problem.message)
      setRefresh(value => value + 1)
    } finally {
      pending.current = false
      onSendingChange(false)
    }
  }

  return <div className="hermes-chat">
    {payment}
    <section className="hermes-conversation" aria-label="Hermes conversation">
      <div className="hermes-chat-heading">
        <label htmlFor="hermes-conversation">Conversation</label>
        <button type="button" disabled={loading || sending} onClick={() => select('')}>New chat</button>
        <button type="button" disabled={loading || sending} onClick={() => { setError(''); setRefresh(value => value + 1) }}>Refresh</button>
      </div>
      <select id="hermes-conversation" value={selected || ''} disabled={loading || sending} onChange={event => select(event.target.value)}>
        <option value="">New conversation</option>
        {sessions.map(session => <option key={session.id} value={session.id}>{session.title}</option>)}
      </select>
      {before > 0 && <button type="button" disabled={loading || sending} onClick={older}>Load earlier messages</button>}
      {loading && <p role="status">Loading Hermes history…</p>}
      {!loading && messages.length === 0 && <p>No messages in this conversation yet.</p>}
      {messages.length > 0 && <ol className="hermes-transcript" aria-label="Hermes conversation history">
        {messages.map(message => <li key={message.id} className={message.role === 'user' ? 'hermes-message user' : 'hermes-message'}>
          <strong>{message.role === 'user' ? 'You' : 'Hermes'}</strong>
          <div>{message.content}</div>
        </li>)}
      </ol>}
      {!running && <p role="status">Deploy Hermes to send a message. Saved conversations are still available.</p>}
      {running && ready && authenticated && !channelReady && <p role="status">Open the AI payment channel above to send messages.</p>}
      <form className="hermes-composer" onSubmit={send}>
        <label htmlFor="hermes-message">Message Hermes</label>
        <textarea id="hermes-message" value={draft} onChange={event => setDraft(event.target.value)}
          disabled={!canCompose || sending} aria-describedby="hermes-chat-limit" rows={3} />
        <div className="hermes-chat-heading">
          <button type="submit" className="primary" disabled={!canCompose || loading || sending || !draft.trim() || bytes > textLimit}>
            {sending ? 'Waiting for Hermes…' : 'Send message'}
          </button>
          <span id="hermes-chat-limit">{bytes} / {textLimit} bytes</span>
        </div>
      </form>
      {error && <p role="alert" className="feedback error">{error}</p>}
    </section>
  </div>
}
