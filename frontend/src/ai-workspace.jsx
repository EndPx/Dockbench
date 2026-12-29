import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, Code2, KeyRound, MessageSquare, PanelLeftClose, PanelLeftOpen, Plus, Search } from 'lucide-react'
import { api } from './api'
import { StellarChatMount, stellarChatModule } from './stellar-chat-mount'

const dollars = (milli) => '$' + (milli / 1000).toFixed(3)
const credits = (subcredits) => (subcredits / 10000000).toFixed(7).replace(/\.?0+$/, '')
const modelName = (model) => ({ 'workers-granite': 'Granite', 'workers-mistral': 'Mistral' })[model.id] ?? model.id

function Copy({ value, label }) {
  const [status, setStatus] = useState('')
  return <span className="ai-copy">
    <button type="button" onClick={async () => {
      try {
        await navigator.clipboard.writeText(value)
        setStatus('Copied')
      } catch {
        setStatus('Select and copy the text.')
      }
    }}>{label}</button>
    <small role="status">{status}</small>
  </span>
}

export function AIOverview({ enabled, onKeys }) {
  const base = window.location.origin + '/v1'
  const example = [
    'import os',
    'from openai import OpenAI',
    '',
    'client = OpenAI(',
    `    base_url="${base}",`,
    '    api_key=os.environ["DOCKBENCH_API_KEY"],',
    ')',
    'result = client.chat.completions.create(',
    '    model="workers-granite",',
    '    messages=[{"role": "user", "content": "Explain containers."}],',
    ')',
    'print(result.choices[0].message.content)',
  ].join('\n')
  if (onKeys) return <section className="ai-quick-start" aria-labelledby="ai-quick-start-heading">
    <div className="ai-quick-start-intro">
      <h2 id="ai-quick-start-heading">AI API Quick Start</h2>
      <p>Connect to Dockbench with the OpenAI SDK or an OpenAI-compatible client.</p>
    </div>
    <div className="ai-quick-start-inner">
      <div className="ai-endpoint ai-base-url"><div><small>Base URL</small><code>{base}</code></div><Copy value={base} label="Copy base URL" /></div>
      <h3><Code2 size={17} aria-hidden="true" /> Getting Started</h3>
      <div className="ai-instructions">
        <strong>Authentication</strong>
        <p>Create a Dockbench API key and pass it as a Bearer token with your requests.</p>
        <button type="button" onClick={onKeys}>Open API Keys</button>
      </div>
      <details className="ai-instructions" open>
        <summary>Python SDK example</summary>
        <pre>{example}</pre>
        <Copy value={example} label="Copy example" />
      </details>
    </div>
  </section>
  return <section className="panel ai-panel">
    <div className="section-head"><h2>AI API</h2><span className={'state ' + (enabled ? 'good' : '')}>{enabled ? 'Available' : 'Unavailable'}</span></div>
    <div className="ai-endpoint"><div><small>Base URL</small><code>{base}</code></div><Copy value={base} label="Copy base URL" /></div>
    <details>
      <summary>Python SDK example</summary>
      <pre>{example}</pre>
      <Copy value={example} label="Copy example" />
    </details>
  </section>
}

export function ModelCatalog({ models }) {
  if (!models.length) return <p className="empty">Metered models are unavailable in this workspace.</p>
  return <section className="ai-panel">
    <div className="section-head"><h2>Model catalog</h2><small>1 sandbox credit = $0.01 simulated</small></div>
    <div className="ai-table dbx-model-catalog" tabIndex={0}><table aria-label="AI models and rates">
      <thead><tr><th scope="col">Model name</th><th scope="col">Input / 1M tokens</th><th scope="col">Output / 1M tokens</th><th scope="col">Cache read / 1M tokens</th><th scope="col">Context</th></tr></thead>
      <tbody>{models.map(model => <tr key={model.id}>
        <th scope="row"><span className="dbx-model-name">
          <span className="dbx-model-icon"><MessageSquare size={16} aria-hidden="true" /></span>
          <span><strong>{modelName(model)}</strong><code>{model.id}</code></span>
          <Copy label="Copy model ID" value={model.id} />
        </span></th>
        <td>{dollars(model.pricing.inputMilliUSDPerMillion)}</td><td>{dollars(model.pricing.outputMilliUSDPerMillion)}</td>
        <td>{Number.isFinite(model.pricing.cacheReadMilliUSDPerMillion) ? dollars(model.pricing.cacheReadMilliUSDPerMillion) : '—'}</td>
        <td>{Number.isSafeInteger(model.contextTokens) ? model.contextTokens.toLocaleString() : '—'}</td>
      </tr>)}</tbody>
    </table></div>
    <small className="dbx-catalog-note">A dash means Dockbench has no published value.</small>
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
        <textarea ref={input} aria-label="Message" placeholder="Write a message…" value={draft} onChange={(event) => setDraft(event.target.value)} rows={2} aria-describedby="conversation-size" required disabled={!!busy} />
        <div className="composer-foot">
          <label>Model<select value={model.id} onChange={(event) => setSelected(event.target.value)} disabled={!!busy}>
            {models.map((item) => <option key={item.id} value={item.id}>{modelName(item)}</option>)}
          </select></label>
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
