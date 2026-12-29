import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, Check, Copy as CopyIcon, KeyRound, MessageSquare, PanelLeftClose, PanelLeftOpen, Plus, Search } from 'lucide-react'
import { api } from './api'
import graniteLogo from './model-logos/ibm-granite.webp'
import mistralLogo from './model-logos/mistral.webp'
import qwenLogo from './model-logos/qwen.webp'
import { StellarChatMount, stellarChatModule } from './stellar-chat-mount'

const dollars = (milli) => '$' + (milli / 1000).toFixed(3)
const credits = (subcredits) => (subcredits / 10000000).toFixed(7).replace(/\.?0+$/, '')
const modelDetails = {
  '@cf/qwen/qwen2.5-coder-32b-instruct': { name: 'Qwen2.5 Coder 32B', logo: qwenLogo, context: 32768 },
  '@cf/ibm-granite/granite-4.0-h-micro': { name: 'IBM Granite 4.0 H Micro', logo: graniteLogo, context: 131000 },
  '@cf/mistralai/mistral-small-3.1-24b-instruct': { name: 'Mistral Small 3.1', logo: mistralLogo, context: 128000 },
}
export const publicModelID = id => id?.replace(/^workers-/, '')

const modelName = (model) => ({ 'workers-granite': 'Granite', 'workers-mistral': 'Mistral', 'workers-qwen-coder': 'Qwen Coder' })[model.id] ?? model.id

export function ModelMark({ model }) {
  const logo = modelDetails[model.model]?.logo
  return <span className="dbx-model-icon" aria-hidden="true">{logo
    ? <img src={logo} alt="" width="22" height="22" decoding="async" />
    : <MessageSquare size={16} />}</span>
}

export function Copy({ value, label, iconOnly = false, iconFeedback = false }) {
  const [status, setStatus] = useState('')
  return <span className={iconOnly ? "ai-copy dbx-inline-copy" : "ai-copy"}>
    <button type="button" aria-label={label} title={label} onClick={async () => {
      try {
        await navigator.clipboard.writeText(value)
        setStatus('Copied')
      } catch {
        setStatus('Select and copy the text.')
      }
    }}>{iconOnly ? (iconFeedback && status === 'Copied' ? <Check size={15} aria-hidden="true" /> : <CopyIcon size={15} aria-hidden="true" />) : label}</button>
    {(!iconFeedback || status !== 'Copied') && <small role="status">{status}</small>}
  </span>
}

function ModelPrice({ value }) {
  return Number.isFinite(value)
    ? <span className="dbx-model-price"><strong>{dollars(value)}</strong><small>per 1M tokens</small></span>
    : <span className="dbx-model-unavailable">—</span>
}

export function ModelCatalog({ models }) {
  if (!models.length) return <p className="empty">Metered models are unavailable in this workspace.</p>
  return <section className="ai-panel dbx-model-panel">
    <div className="section-head"><h2>Model catalog</h2><small>Sandbox rates</small></div>
    <div className="ai-table dbx-model-catalog dbx-model-flat" tabIndex={0}><table aria-label="AI models and rates">
      <thead><tr><th scope="col">Model ID</th><th scope="col">Context length</th><th scope="col">Input price</th><th scope="col">Cache price</th><th scope="col">Output price</th></tr></thead>
      <tbody>{models.map(model => {
        const details = modelDetails[model.model]
        const id = publicModelID(model.id)
        const context = model.contextTokens ?? details?.context
        return <tr key={model.id}>
          <th scope="row"><span className="dbx-model-name">
            <ModelMark model={model} />
            <span className="dbx-model-identity"><span><code>{id}</code><Copy label={'Copy model ID ' + id} value={id} iconOnly iconFeedback /></span>
              <small>{details?.name ?? modelName(model)}</small></span>
          </span></th>
          <td>{Number.isSafeInteger(context) ? context.toLocaleString('en-US') : '—'}</td>
          <td><ModelPrice value={model.pricing.inputMilliUSDPerMillion} /></td>
          <td><ModelPrice value={model.pricing.cacheReadMilliUSDPerMillion} /></td>
          <td><ModelPrice value={model.pricing.outputMilliUSDPerMillion} /></td>
        </tr>
      })}</tbody>
    </table></div>
    <small className="dbx-catalog-note">Context length is the model’s capacity. Dockbench API requests accept up to 3,000 UTF-8 bytes of text.</small>
  </section>
}

const chatStarters = [
  'What is the difference between a container and a virtual machine?',
  'Show me a small Python example that reads a JSON file.',
  'How can I troubleshoot a service that fails to start?',
  'Explain input and output tokens in simple terms.',
]

export function Playground({ models, busy, run, onCompletion, hasCredits }) {
  const [selected, setSelected] = useState(models[0].id)
  const [payment, setPayment] = useState(stellarChatModule ? 'stellar' : 'credits')
  const [threads, setThreads] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [historyOpen, setHistoryOpen] = useState(() => !window.matchMedia('(max-width: 760px)').matches)
  const pending = useRef(null)
  const input = useRef(null)
  const log = useRef(null)
  const active = threads.find((thread) => thread.id === activeId)
  const turns = active?.turns ?? []
  const model = models.find((item) => item.id === selected) ?? models[0]
  const messages = [...turns.map(({ role, content }) => ({ role, content })), { role: 'user', content: draft.trim() }]
  const payload = { model: model.id, messages }
  const bytes = messages.reduce((total, { content }) => total + new TextEncoder().encode(content).length, 0)
  const overLimit = bytes > 3000 || messages.length > 32
  const visibleThreads = threads.filter((thread) => thread.title.toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => {
    if (log.current) log.current.scrollTop = turns.length ? log.current.scrollHeight : 0
  }, [turns.length, activeId])

  const openThread = (thread) => {
    if (thread?.id === activeId) return
    setActiveId(thread?.id ?? null)
    if (thread) setSelected(thread.modelId)
    setDraft('')
    pending.current = null
    if (window.matchMedia('(max-width: 760px)').matches) setHistoryOpen(false)
    input.current?.focus()
  }

  const modelControl = <label className="dbx-chat-model"><span>Model <small>{models.length} available</small></span>
    <select aria-label="Model" value={model.id} onChange={event => setSelected(event.target.value)} disabled={!!busy}>
      {models.map(item => <option key={item.id} value={item.id}>{modelName(item)}</option>)}
    </select>
  </label>
  const paymentChoice = stellarChatModule && <div className="chat-payment-bar">
    <label>
      Payment method
      <select aria-describedby="chat-payment-help" value={payment} disabled={!!busy} onChange={(event) => setPayment(event.target.value)}>
        <option value="credits">Sandbox credits</option>
        <option value="stellar">Stellar Testnet</option>
      </select>
    </label>
    <p id="chat-payment-help">{payment === 'stellar'
      ? 'Prepare a MOCKUSDC channel and review the reserve before signing.'
      : 'The selected model uses your sandbox credit balance.'}</p>
  </div>
  if (payment === 'stellar') return <div className="chat-surface chat-surface-stellar">{paymentChoice}<StellarChatMount /></div>

  return <div className="chat-surface">
    {paymentChoice}
    <section className="chat-workspace" data-history-open={historyOpen}>
    <aside id="chat-history" className="chat-history" aria-label="Chat history" hidden={!historyOpen}>
      {modelControl}
      <button type="button" className="chat-new-thread" disabled={!!busy} onClick={() => openThread(null)}><Plus size={16} aria-hidden="true" />New chat</button>
      <div className="chat-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search chats" placeholder="Search chats" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      {visibleThreads.length ? <ul>{visibleThreads.map((thread) => <li key={thread.id}><button type="button"
        disabled={!!busy} aria-current={thread.id === activeId ? 'true' : undefined} title={thread.title}
        onClick={() => openThread(thread)}><MessageSquare size={15} aria-hidden="true" /><span>{thread.title}</span></button></li>)}</ul>
        : <p>{threads.length ? 'No matching chats' : 'No chats in this session'}</p>}
    </aside>
    <div className="chat-thread">
      <header className="chat-thread-header">
        <button type="button" aria-label={historyOpen ? 'Hide chat history' : 'Show chat history'} aria-controls="chat-history"
          aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}>
          {historyOpen ? <PanelLeftClose size={17} aria-hidden="true" /> : <PanelLeftOpen size={17} aria-hidden="true" />}
        </button>
        <h2 title={active?.title}>{active?.title ?? 'New chat'}</h2>
        {!historyOpen && <button type="button" className="chat-compact-new" disabled={!!busy} onClick={() => openThread(null)}><Plus size={16} aria-hidden="true" />New chat</button>}
      </header>
      {!hasCredits && <p className="chat-no-credits" role="status">Use Top up to add sandbox credits before sending a message.</p>}
      <div ref={log} className="chat-scroll">
        {turns.length === 0 && <div className="chat-empty">
          <h3>Start a conversation</h3>
          <p>Choose a model and write a message, or try a prompt below.</p>
          <div className="chat-starters">{chatStarters.map((prompt) => <button key={prompt} type="button" disabled={!!busy}
            onClick={() => { setDraft(prompt); input.current?.focus() }}>{prompt}</button>)}</div>
        </div>}
        <div className="chat-messages" role="log" aria-label="Conversation" aria-busy={busy === 'playground'}>
          {turns.map((turn, index) => <article key={index} className={`ai-turn ${turn.role}`}>
            <strong>{turn.role === 'user' ? 'You' : turn.model}</strong><p>{turn.content}</p>
            {turn.role === 'assistant' && <Copy label="Copy response" value={turn.content} iconOnly />}
            {turn.usage && <small>{turn.usage.prompt_tokens} input tokens · {turn.usage.completion_tokens} output tokens · {credits(turn.costSubcredits)} sandbox credits debited</small>}
          </article>)}
        </div>
      </div>
      <form className="chat-composer" onSubmit={(event) => {
      event.preventDefault()
      if (busy || overLimit || !draft.trim()) return
      run('playground', async () => {
        const fingerprint = JSON.stringify(payload)
        if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() }
        let result
        try {
          result = await api('/ai/playground', { method: 'POST', body: payload, idempotencyKey: pending.current.key })
        } catch (error) {
          if (error.code === 'PROVIDER_FAILED' || (error.status < 500 && error.code !== 'AI_IN_PROGRESS')) pending.current = null
          throw error
        }
        const id = activeId ?? crypto.randomUUID()
        const thread = {
          id, title: active?.title ?? draft.trim().replace(/\s+/g, ' ').slice(0, 70), modelId: model.id,
          turns: [...turns, messages.at(-1), { role: 'assistant', content: result.reply, model: modelName(result.model), usage: result.usage, costSubcredits: result.costSubcredits }],
        }
        setThreads((previous) => [thread, ...previous.filter((item) => item.id !== id)])
        setActiveId(id)
        setDraft('')
        pending.current = null
        await onCompletion(result)
      })
    }}>
        <textarea ref={input} aria-label="Message" placeholder="Write a message…" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form.requestSubmit()
          }
        }} rows={2} aria-describedby="conversation-size" required disabled={!!busy} />
        <div className="composer-foot">
          {!historyOpen && modelControl}
          <small id="conversation-size">{overLimit ? 'Conversation limit reached. Shorten the message or start a new chat.' : `${bytes} / 3,000 bytes`}</small>
          <button className="primary chat-send" aria-label={busy === 'playground' ? 'Sending message' : 'Send message'} title="Send message"
            disabled={!!busy || !draft.trim() || overLimit || !hasCredits}><span>Send</span><ArrowUp size={16} aria-hidden="true" /></button>
        </div>
        {busy === 'playground' && <span role="status">Waiting for {modelName(model)}.</span>}
      </form>
    </div>
    </section>
  </div>
}
