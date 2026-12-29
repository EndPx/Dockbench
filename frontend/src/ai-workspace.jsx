import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, Code2, KeyRound, MessageSquare, PanelLeftClose, PanelLeftOpen, Plus, Search, Sparkles } from 'lucide-react'
import { api } from './api'
import { StellarChatMount, stellarChatModule } from './stellar-chat-mount'

const localTime = (value) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const dollars = (milli) => '$' + (milli / 1000).toFixed(3)
const credits = (subcredits) => (subcredits / 10000000).toFixed(7).replace(/\.?0+$/, '')
const modelName = (model) => ({ 'workers-granite': 'Granite', 'workers-mistral': 'Mistral' })[model.id] ?? model.id
const sources = { api: 'API', playground: 'Playground', legacy: 'Legacy chat' }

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

function KeyReveal({ secret, close }) {
  const dialog = useRef(null)
  useEffect(() => { dialog.current.showModal() }, [])
  return <dialog ref={dialog} aria-labelledby="key-created" onClose={close}>
    <h2 id="key-created">API key created</h2>
    <p>Copy this key now. It is shown only once.</p>
    <input aria-label="New API key" value={secret} readOnly spellCheck={false} autoComplete="off" />
    <div className="ai-actions"><Copy label="Copy key" value={secret} /><button type="button" onClick={close}>Done</button></div>
  </dialog>
}

export function APIKeys({ models, busy, run, createOpen, onCreate, onCancel }) {
  const [keys, setKeys] = useState(null)
  const [error, setError] = useState('')
  const [secret, setSecret] = useState('')
  const [name, setName] = useState('')
  const [budget, setBudget] = useState('')
  const [allowedModels, setAllowedModels] = useState([])
  const [target, setTarget] = useState(null)
  const [formError, setFormError] = useState('')
  const createDialog = useRef(null)
  const enabled = models.length > 0
  useEffect(() => {
    if (createOpen) createDialog.current?.showModal()
  }, [createOpen])
  useEffect(() => {
    const controller = new AbortController()
    api('/ai/keys', { signal: controller.signal }).then(({ keys }) => {
      if (!controller.signal.aborted) setKeys(keys)
    }).catch((error) => {
      if (!controller.signal.aborted) setError(error.message)
    })
    return () => controller.abort()
  }, [])
  return <section className="ai-panel ai-keys-panel">
    <h2>API Keys</h2>
    {createOpen && <dialog ref={createDialog} className="ai-key-dialog" aria-labelledby="create-key-title" onCancel={(event) => {
      event.preventDefault()
      if (!busy) onCancel()
    }}>
    <h2 id="create-key-title">Create API key</h2>
    <form onSubmit={(event) => {
      event.preventDefault()
      run('create-key', async () => {
        setFormError('')
        const body = { name }
        if (allowedModels.length) body.allowedModels = allowedModels
        if (budget) {
          const [whole, fraction = ''] = budget.replace(',', '.').split('.')
          const amount = Number(whole + fraction.padEnd(7, '0'))
          if (!Number.isSafeInteger(amount) || amount <= 0) {
            setFormError('Enter a positive budget in sandbox credits within the supported range.')
            return
          }
          body.budgetSubcredits = amount
        }
        let result
        try {
          result = await api('/ai/keys', { method: 'POST', body })
        } catch (error) {
          setFormError(error.message)
          if (error.status === 401) throw error
          return
        }
        onCancel()
        setSecret(result.secret)
        setKeys((items) => [result.key, ...(items ?? [])])
        setName('')
        setBudget('')
        setAllowedModels([])
      })
    }}>
      <label>Key name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} placeholder="Example integration" /></label>
      <label>Budget in sandbox credits<input value={budget} onChange={(event) => setBudget(event.target.value)}
        inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,7})?" maxLength={17} placeholder="No key budget" /></label>
      {enabled && <fieldset className="ai-key-models">
        <legend>Allowed models</legend>
        {models.map((model) => <label key={model.id}>
          <input type="checkbox" checked={allowedModels.includes(model.id)} onChange={(event) => {
            const checked = event.target.checked
            setAllowedModels((current) => checked ? [...current, model.id] : current.filter((id) => id !== model.id))
          }} />
          {modelName(model)}
        </label>)}
        <small>Leave all unchecked to allow every model.</small>
      </fieldset>}
      {formError && <p className="feedback error" role="alert">{formError}</p>}
      <div className="ai-actions">
        <button type="button" disabled={!!busy} onClick={() => { setFormError(''); onCancel() }}>Cancel</button>
        <button className="primary" disabled={!!busy || !enabled || keys === null}>{busy === 'create-key' ? 'Creating…' : 'Create API key'}</button>
      </div>
    </form>
    </dialog>}
    {!enabled && <p role="status">Key creation is available when metered AI is enabled.</p>}
    {error && <p role="alert">{error}</p>}
    {!error && !keys && <p role="status">Loading keys…</p>}
    {keys?.length === 0 && <div className="ai-empty">
      <KeyRound size={28} aria-hidden="true" />
      <p>No API keys yet.</p>
      <button type="button" onClick={onCreate} disabled={!!busy || !enabled}><Plus size={16} aria-hidden="true" />Create API key</button>
    </div>}
    {!!keys?.length && <div className="ai-table"><table aria-label="Account API keys">
      <thead><tr><th>Name</th><th>Key</th><th>Budget</th><th>Models</th><th>Created</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>{keys.map((key) => <tr key={key.id}>
        <td>{key.name}</td><td><code>{key.masked}</code></td>
        <td>{key.budgetSubcredits == null ? 'No key budget' : `${credits(key.budgetSubcredits)} credits`}</td>
        <td>{key.allowedModels?.length ? key.allowedModels.map((id) => modelName({ id })).join(', ') : 'All models'}</td>
        <td>{localTime(key.createdAt)}</td>
        <td>{key.revokedAt ? 'Revoked' : 'Active'}</td>
        <td>{!key.revokedAt && <button type="button" aria-label={`Revoke ${key.name}`} disabled={!!busy} onClick={() => setTarget(key)}>Revoke</button>}</td>
      </tr>)}</tbody>
    </table></div>}
    {target && <div className="ai-confirm">
      <p>Revoke <strong>{target.name}</strong>? Requests using this key will lose access.</p>
      <div className="ai-actions">
        <button type="button" disabled={!!busy} onClick={() => setTarget(null)}>Cancel</button>
        <button type="button" disabled={!!busy} onClick={() => run('revoke-key', async () => {
          await api('/ai/keys/' + encodeURIComponent(target.id) + '/revoke', { method: 'POST' })
          setKeys((items) => items.map((key) => key.id === target.id ? { ...key, revokedAt: new Date().toISOString() } : key))
          setTarget(null)
        })}>Confirm revoke</button>
      </div>
    </div>}
    {secret && <KeyReveal secret={secret} close={() => setSecret('')} />}
  </section>
}

export function Usage({ models, onBalance }) {
  const [days, setDays] = useState('7')
  const [source, setSource] = useState('')
  const [model, setModel] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setResult(null)
    setError('')
    const query = new URLSearchParams({ days, source, model })
    api('/session', { signal: controller.signal }).then(({ user }) => {
      if (user && !controller.signal.aborted) onBalance(user)
    }).catch(() => {
      // The usage request reports session or service failures independently.
    })
    api('/ai/usage?' + query, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setResult(result)
    }).catch((error) => {
      if (!controller.signal.aborted) setError(error.message)
    })
    return () => controller.abort()
  }, [days, source, model, refresh, onBalance])
  return <section className="panel ai-panel">
    <div className="section-head"><h2>AI charges</h2><button onClick={() => setRefresh(refresh + 1)}>Refresh</button></div>
    <div className="ai-filters">
      <label>Time range<select value={days} onChange={(e) => setDays(e.target.value)}>
        <option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
      </select></label>
      <label>Source<select value={source} onChange={(e) => setSource(e.target.value)}>
        <option value="">All sources</option>{Object.entries(sources).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>Model<select value={model} onChange={(e) => setModel(e.target.value)}>
        <option value="">All models</option>{models.map((item) => <option key={item.id} value={item.model}>{modelName(item)}</option>)}
      </select></label>
    </div>
    {error && <p role="alert">{error}</p>}
    {!error && !result && <p role="status">Loading usage…</p>}
    {result?.items.length === 0 && <p className="empty">No charges match these filters.</p>}
    {!!result?.items.length && <div className="ai-table"><table aria-label="AI charges">
      <thead><tr><th>Time</th><th>Source</th><th>Model</th><th>Input tokens</th><th>Output tokens</th><th>Credits debited</th></tr></thead>
      <tbody>{result.items.map((item) => <tr key={item.id}>
        <td>{localTime(item.time)}</td><td>{sources[item.source]}</td><td>{models.find((model) => model.model === item.model)?.id ?? item.model ?? '—'}</td>
        <td>{item.inputTokens ?? '—'}</td><td>{item.outputTokens ?? '—'}</td><td>{credits(item.costSubcredits)}</td>
      </tr>)}</tbody>
    </table></div>}
    {result?.truncated && <small>Showing the latest 100 charges. Narrow the filters for earlier results.</small>}
  </section>
}

export function ModelCatalog({ models }) {
  if (!models.length) return <p className="empty">Metered models are unavailable in this workspace.</p>
  return <section className="ai-panel">
    <div className="section-head"><h2>Model catalog</h2><small>1 sandbox credit = $0.01 simulated</small></div>
    <div className="ai-table ai-catalog"><table aria-label="AI models and rates">
      <thead><tr><th scope="col">Model</th><th scope="col">Provider</th><th scope="col">Input / 1M tokens</th><th scope="col">Output / 1M tokens</th><th scope="col">Max output</th></tr></thead>
      <tbody>{models.map((model) => <tr key={model.id}>
        <th scope="row"><strong>{modelName(model)}</strong><code>{model.id}</code></th><td>{model.provider}</td>
        <td>{dollars(model.pricing.inputMilliUSDPerMillion)}</td><td>{dollars(model.pricing.outputMilliUSDPerMillion)}</td><td>384 tokens</td>
      </tr>)}</tbody>
    </table></div>
  </section>
}

const chatStarters = [
  'What is the difference between a container and a virtual machine?',
  'Show me a small Python example that reads a JSON file.',
  'How can I troubleshoot a service that fails to start?',
  'Explain input and output tokens in simple terms.',
]

export function Playground({ models, busy, run, onCompletion, hasCredits, onTopup }) {
  const [selected, setSelected] = useState(models[0].id)
  const [payment, setPayment] = useState('credits')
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
    if (log.current) log.current.scrollTop = log.current.scrollHeight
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

  const paymentChoice = stellarChatModule && <label className="stellar-chat-mode">
      Payment
      <select value={payment} disabled={!!busy} onChange={(event) => setPayment(event.target.value)}>
        <option value="credits">Sandbox credits</option>
        <option value="stellar">Stellar Testnet</option>
      </select>
    </label>
  if (payment === 'stellar') return <>{paymentChoice}<StellarChatMount /></>

  return <>
    {paymentChoice}
    <section className="chat-workspace" data-history-open={historyOpen}>
    <aside id="chat-history" className="chat-history" aria-label="Chat history" hidden={!historyOpen}>
      <button type="button" className="primary" disabled={!!busy} onClick={() => openThread(null)}><Plus size={16} aria-hidden="true" />New chat</button>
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
      {!hasCredits && <div className="chat-no-credits" role="status"><span>Add sandbox credits to send a message.</span><button type="button" onClick={onTopup} disabled={!!busy}>Top up</button></div>}
      <div ref={log} className="chat-scroll">
        {turns.length === 0 && <div className="chat-empty">
          <span className="chat-empty-icon"><Sparkles size={23} aria-hidden="true" /></span>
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
            disabled={!!busy || !draft.trim() || overLimit || !hasCredits}><ArrowUp size={19} aria-hidden="true" /></button>
        </div>
        {busy === 'playground' && <span role="status">Waiting for {modelName(model)}.</span>}
      </form>
    </div>
    </section>
  </>
}
