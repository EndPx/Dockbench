import './privy-browser-runtime'
import { HermesChat } from './hermes-chat'
import { chatConversations, chatHistoryKey, mergeChatEntry, readChatHistory, saveChatTurn, searchChatConversations } from './chat-history'
import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, ArrowUp, Box, Check, ChevronDown, CircleCheck, Clock3, Copy, ExternalLink, MessageSquare, Plus, Search, Wallet } from 'lucide-react'
import { PrivyProvider, usePrivy } from '@privy-io/react-auth'
import { useSignRawHash } from '@privy-io/react-auth/extended-chains'
import { reviewEnvelope } from './stellar-consent-envelope'
import {
  checkStellarConfig, clearOpenPaymentKey, clearPaymentRequest, keepPaymentRequest, openPaymentKey,
  readStellarQuote, savedPaymentRequest, sessionScope, stellarAddress, stellarAmount, stellarAsset, stellarNetwork,
  stellarPayment, stellarTxLink,
} from './stellar-payment-state'
import './stellar-chat.css'
import { StellarFaucet } from './stellar-faucet-panel'
import { HostingSkeleton } from './dashboard-skeleton'

const initialPrompts = [
  'Explain what an API gateway does in three sentences.',
  'Show a compact Python example that reads JSON.',
  'Translate to Indonesian: Good morning, how are you?',
]

function useStellarApi(apiBase) {
  const { ready, authenticated, getAccessToken, user } = usePrivy()
  const call = useCallback(async (path, { body, key, payment = false, optional = false, timeout = 20_000 } = {}) => {
    const token = await getAccessToken()
    if (!token) throw new Error('Sign in with Privy to use Stellar Testnet.')
    const endpoint = path === '/completion'
      ? apiBase ? apiBase + '/v1/chat/completions' : '/api/ai/playground'
      : (apiBase || '/api/ai/stellar') + path
    const response = await fetch(endpoint, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(timeout),
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(key && { 'Idempotency-Key': key }),
        ...(payment && { 'Dockbench-Payment': stellarPayment }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (optional && [404, 410].includes(response.status)) return null
    if (!response.ok) {
      const messages = {
        401: 'Sign in with Privy to use Stellar Testnet.',
        403: 'Link your Privy account to this Dockbench account to continue.',
        409: 'This payment session changed. Check the session before retrying.',
        429: 'Too many requests. Wait a moment before checking your session.',
      }
      const failure = new Error(messages[response.status] || 'Dockbench could not complete this action. Check the session before retrying.')
      if (path === '/session/open' && response.status === 409) {
        const data = await response.json().catch(() => null)
        failure.quote = readStellarQuote(data?.quote)
      }
      if (path === '/session/start') {
        const data = await response.json().catch(() => null)
        if (typeof data?.error === 'string') failure.message = data.error
        failure.code = data?.code
      }
      throw failure
    }
    return response.status === 204 || response.status === 202 ? null : response.json()
  }, [apiBase, getAccessToken])
  return { ready, authenticated, user, call }
}

function CopyReply({ text }) {
  const [status, setStatus] = useState('')
  return <span className="stellar-playground-copy">
    <button type="button" onClick={async () => {
      try {
        await navigator.clipboard.writeText(text)
        setStatus('Copied')
      } catch {
        setStatus('Select the response text to copy it.')
      }
    }}><Copy size={14} aria-hidden="true" />Copy response</button>
    <small role="status">{status}</small>
  </span>
}

function ChatModelPicker({ models, selected, onSelect, disabled }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef(null)
  const trigger = useRef(null)
  const search = useRef(null)
  const popupId = useId()
  const term = query.trim().toLowerCase()
  const options = models.filter((model) => [model.label, model.id].some((value) => typeof value === 'string' && value.toLowerCase().includes(term)))

  useEffect(() => {
    if (!open) return
    search.current?.focus({ preventScroll: true })
    const dismiss = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  function closePicker() {
    setOpen(false)
    trigger.current?.focus()
  }

  function handlePopupKeys(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      closePicker()
      return
    }
    const choices = [...root.current.querySelectorAll('[data-model-option]')]
    if (event.key === 'Enter' && event.target === search.current) {
      event.preventDefault()
      choices[0]?.focus()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const index = choices.indexOf(event.target)
    if (event.key === 'ArrowUp' && index <= 0) search.current?.focus()
    else choices[Math.min(choices.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))]?.focus()
  }

  const shown = open && !disabled
  return <div className="stellar-model-picker" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <button className="stellar-model-trigger" type="button" ref={trigger} disabled={disabled}
      aria-label={'Select model: ' + (selected?.label || selected?.id || 'None selected')}
      aria-expanded={shown} aria-haspopup="dialog" aria-controls={popupId} onClick={() => {
        setQuery('')
        setOpen(value => !value)
      }}>
      <span>{selected?.label || selected?.id || 'Select a model'}</span>
      <ChevronDown size={15} aria-hidden="true" />
    </button>
    {shown && <div className="stellar-model-popover" id={popupId} role="dialog" aria-label="Select a model" onKeyDown={handlePopupKeys}>
      <label className="stellar-model-search">
        <Search size={15} aria-hidden="true" />
        <input ref={search} type="search" placeholder="Search models…" aria-label="Search models"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="stellar-model-options">
        {options.map(model => <button key={model.id} type="button" data-model-option
          aria-pressed={model.id === selected?.id} onClick={() => {
            onSelect(model.id)
            closePicker()
          }}>
          <span>{model.label || model.id}{model.label && model.label !== model.id && <small>{model.id}</small>}</span>
          {model.id === selected?.id && <Check size={15} aria-hidden="true" />}
        </button>)}
        {!options.length && <p role="status">No matching models.</p>}
      </div>
    </div>}
  </div>
}

function StellarChat({ apiBase, hosting = false, paymentOnly = false, onChannelReady, inferencePending = false }) {
  const { ready, authenticated, user, call } = useStellarApi(apiBase)
  const { signRawHash } = useSignRawHash()
  const [config, setConfig] = useState(null)
  const [session, setSession] = useState(null)
  const [quote, setQuote] = useState(null)
  const [review, setReview] = useState(null)
  const [opening, setOpening] = useState(false)
  const [closing, setClosing] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [modelId, setModelId] = useState('')
  const [prompt, setPrompt] = useState('')
  const [runtimeRecord, setRuntime] = useState(null)
  const [hostingImage, setHostingImage] = useState('')
  const [history, setHistory] = useState({ key: '', entries: [], stored: true })
  const [selected, setSelected] = useState(null)
  const [searchChat, setSearchChat] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const historyPanel = useId()
  const conversationHeading = useRef(null)
  const currentHistoryKey = useRef('')
  const historyKey = chatHistoryKey(!hosting && !paymentOnly && ready && authenticated ? user?.id : '', apiBase)
  const conversations = chatConversations(history.key === historyKey ? history.entries : [])
  const matchingChats = searchChatConversations(conversations, searchChat)
  const activeChat = conversations.find((conversation) => conversation.id === selected)
  const replies = activeChat?.turns ?? []
  const [needsReplay, setNeedsReplay] = useState(false)
  const [controlsOpen, setControlsOpen] = useState(false)
  const paymentPanel = useId()
  const lastRequest = useRef(null)
  const starting = useRef(null)
  const closeRequest = useRef(null)
  const lock = useRef(false)
  const quoteRevision = useRef(0)
  const ownedWallets = (user?.linkedAccounts || [])
    .filter((account) => account.type === 'wallet' && account.chainType === 'stellar' && stellarAddress(account.address))
    .map((account) => account.address)
  const stage = session?.stage
  const scope = sessionScope(session)
  const runtime = runtimeRecord?.scope === scope ? runtimeRecord.data : null
  const quoteScope = stage === 'ready' || stage === 'close' ? stage + ':' + scope : ''
  const currentQuote = quote?.scope === quoteScope ? quote.data : null
  const payer = session?.data?.payer || currentQuote?.payer
  const wallet = ownedWallets.includes(payer) ? payer : !payer && ownedWallets.length === 1 ? ownedWallets[0] : ''
  const model = config?.models.find((item) => item.id === modelId) ?? config?.models[0]
  const bytes = new TextEncoder().encode(prompt.trim()).length
  const waitingRefund = stage === 'open' && session?.data?.recovery === 'waiting-ledger'
  const currentLedger = Number(session?.data?.currentLedger)
  const refundLedger = Number(session?.data?.refundEligibleLedger)
  const refundReady = waitingRefund && Number.isSafeInteger(currentLedger) && Number.isSafeInteger(refundLedger) && currentLedger >= refundLedger
  const processing = opening || Boolean(closing)
  const reserveAmount = hosting && config?.hosting && currentQuote
    ? Math.min(currentQuote.budgetBaseUnits, config.hosting.reserveLimitBaseUnits)
    : currentQuote?.budgetBaseUnits
  const hasBudget = reserveAmount >= currentQuote?.minBudgetBaseUnits

  useEffect(() => {
    currentHistoryKey.current = historyKey
    setSelected(null)
    setPrompt('')
    setSearchChat('')
    if (!historyKey) return
    const hydrate = (initial = false) => {
      try {
        const entries = readChatHistory(window.localStorage, historyKey)
        setHistory({ key: historyKey, entries, stored: true })
        if (initial) setSelected(chatConversations(entries)[0]?.id ?? null)
      } catch {
        setHistory({ key: historyKey, entries: [], stored: false })
      }
    }
    hydrate(true)
    const syncHistory = (event) => {
      if (event.key === null || event.key.startsWith(historyKey)) hydrate()
    }
    window.addEventListener('storage', syncHistory)
    return () => window.removeEventListener('storage', syncHistory)
  }, [historyKey])

  useEffect(() => {
    if (review && !hosting) setControlsOpen(true)
  }, [review, hosting])

  function selectChat(id) {
    setSelected(id)
    setPrompt('')
    setError('')
    setHistoryOpen(false)
    setControlsOpen(false)
    conversationHeading.current?.focus()
  }

  const status = useCallback(async () => {
    const current = await call('/session')
    if (current?.ownerConsent !== true) throw new Error('Stellar Testnet payments are temporarily unavailable.')
    setSession(current)
    return current
  }, [call])

  useEffect(() => {
    if (!ready || !authenticated) return
    let current = true
    Promise.all([call('/config', { optional: hosting }), call('/session')]).then(([settings, existing]) => {
      if (!current) return
      if (hosting && !settings) throw new Error('Container Hosting is available to the approved Testnet account.')
      if (!checkStellarConfig(settings) || existing?.ownerConsent !== true || (hosting && !settings.hosting)) throw new Error('Stellar Testnet payments are temporarily unavailable.')
      setConfig(settings)
      setSession(existing)
      if (existing.opening || ['preparing', 'funding'].includes(existing.stage)) setOpening(true)
      if (['open', 'infer'].includes(existing.stage)) {
        return call('/session/consent', { optional: true }).then((pending) => {
          if (!current || !pending) return
          if (['closeStartHash', 'refundHash'].includes(pending.operation)) {
            setClosing(pending.operation === 'refundHash' ? 'refund' : 'close')
          }
        })
      }
    }).catch((failure) => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [ready, authenticated, call, hosting])

  useEffect(() => {
    if (!hosting || !config?.hosting || !['open', 'infer'].includes(stage)) return
    let current = true
    const update = () => call('/session/runtime').then((result) => { if (current) setRuntime({ scope, data: result }) }).catch(() => {})
    update()
    const timer = window.setInterval(update, 2500)
    return () => { current = false; window.clearInterval(timer) }
  }, [hosting, config, stage, scope, call])

  useEffect(() => {
    if (!scope) { setNeedsReplay(false); return }
    try { setNeedsReplay(Boolean(savedPaymentRequest(scope))) }
    catch { setError('Allow this tab to keep payment recovery information before sending a message.') }
  }, [scope])

  useEffect(() => {
    if (!processing || !wallet || !config) return
    let current = true
    let timer
    async function inspect() {
      try {
        const [state, pending] = await Promise.all([status(), call('/session/consent', { optional: true, timeout: 8_000 })])
        if (!current) return
        const prior = starting.current
        if (closing && (state.stage === 'close' || (!pending && closing === 'close' && state.data?.recovery === 'waiting-ledger'))) {
          closeRequest.current = null
          setClosing('')
          setReview(null)
          setReviewError('')
          return
        }
        if (opening && (['open', 'infer'].includes(state.stage) || (state.stage === 'close' && sessionScope(state) !== prior?.previous))) {
          if (prior?.keyScope) clearOpenPaymentKey(prior.keyScope)
          starting.current = null
          setOpening(false)
          setReview(null)
          return
        }
        if (state.openFailed && !pending) {
          starting.current = null
          setOpening(false)
          setReview(null)
          setError('Channel preparation ended. Check this session before trying again.')
          return
        }
        if (!pending) { setReview(null); setReviewError(''); return }
        const pinned = prior || {
          recipient: state.data?.recipient || config.recipient,
          budgetBaseUnits: Number(state.data?.deposit || state.data?.budgetBaseUnits || config.budgetBaseUnits),
          channel: state.data?.channel,
        }
        if (!pending.sessionId || pending.sessionId !== state.sessionId || pending.recipient !== pinned.recipient) {
          throw new Error('This approval does not match the current session or payout wallet. Check the session.')
        }
        const verified = await reviewEnvelope(pending, wallet, pinned)
        if (current) { setReview({ ...verified, pending, pinned }); setReviewError('') }
      } catch (failure) {
        if (current) { setReview(null); setReviewError(failure.message) }
      } finally {
        if (current) timer = window.setTimeout(inspect, 2000)
      }
    }
    inspect()
    return () => { current = false; window.clearTimeout(timer) }
  }, [processing, opening, closing, wallet, config, status, call])

  useEffect(() => {
    if (!waitingRefund || refundReady || processing) return
    const timer = window.setInterval(() => { status().catch(() => {}) }, 5000)
    return () => window.clearInterval(timer)
  }, [waitingRefund, refundReady, processing, status])

  const refreshQuote = useCallback(async (target) => {
    if (!target) return
    const revision = ++quoteRevision.current
    const payload = await call('/session/quote', { optional: true })
    const data = readStellarQuote(payload)
    if (revision === quoteRevision.current) setQuote({ scope: target, data })
  }, [call])

  useEffect(() => {
    if (!quoteScope || !ownedWallets.length || config?.acceptNew !== true) return
    let current = true
    refreshQuote(quoteScope).catch((failure) => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [quoteScope, ownedWallets.length, config?.acceptNew, refreshQuote])

  async function action(label, fn) {
    if (lock.current) return
    lock.current = true
    setBusy(label)
    setError('')
    try { await fn() }
    catch (failure) {
      setError(failure.name === 'TimeoutError'
        ? 'The response timed out. Check the session or replay the same request before sending another.'
        : failure.message)
    } finally {
      lock.current = false
      setBusy('')
    }
  }

  async function checkSession() {
    const current = await status()
    const pending = current.stage !== 'close' ? await call('/session/consent', { optional: true }) : null
    if (pending) {
      if (['closeStartHash', 'refundHash'].includes(pending.operation)) setClosing(pending.operation === 'refundHash' ? 'refund' : 'close')
      else setOpening(true)
      return
    }
    const prior = starting.current
    if (current.opening || ['preparing', 'funding'].includes(current.stage)) { setOpening(true); return }
    if (['open', 'infer'].includes(current.stage) || current.openFailed || (prior?.finished && ['ready', 'close'].includes(current.stage))) {
      if (prior?.keyScope && ['open', 'infer'].includes(current.stage)) clearOpenPaymentKey(prior.keyScope)
      starting.current = null
      setOpening(false)
      setReview(null)
    }
    if (current.stage === 'close' || closeRequest.current?.finished) {
      closeRequest.current = null
      setClosing('')
      setReview(null)
    }
    if (['ready', 'close'].includes(current.stage) && config?.acceptNew) {
      await refreshQuote(current.stage + ':' + sessionScope(current))
    }
  }

  async function closeChannel() {
    if (!canMessage || closeRequest.current || processing || busy || needsReplay || inferencePending) return
    const request = { finished: false }
    closeRequest.current = request
    setError('')
    setClosing(waitingRefund ? 'refund' : 'close')
    try {
      await call('/session/close', { body: {}, timeout: 160_000 })
      request.finished = true
      await checkSession()
    } catch {
      request.finished = true
      setError('Check the session to recover the outcome before retrying the close or refund.')
    }
  }

  async function openChannel() {
    if (!wallet || !config?.acceptNew || !hasBudget || starting.current || closing || busy) return
    setError('')
    const prior = { previous: scope, recipient: config.recipient, budgetBaseUnits: reserveAmount }
    starting.current = prior
    setOpening(true)
    try {
      const readySession = stage === 'close'
        ? await call('/session/next', { body: { sessionId: session.sessionId } })
        : session
      if (readySession?.stage !== 'ready') throw new Error('Check the session before starting another channel.')
      setSession(readySession)
      const readyScope = sessionScope(readySession)
      prior.quoteScope = 'ready:' + readyScope
      prior.keyScope = (hosting ? 'hosting:' : '') + wallet + ':' + (readyScope || 'first')
      const key = openPaymentKey(prior.keyScope)
      await call('/session/open', {
        body: { network: stellarNetwork, asset: stellarAsset, budgetBaseUnits: prior.budgetBaseUnits },
        key,
        timeout: 170_000,
      })
      prior.finished = true
      await checkSession()
    } catch (failure) {
      prior.finished = true
      if (failure.quote?.payer === wallet) {
        clearOpenPaymentKey(prior.keyScope)
        starting.current = null
        setOpening(false)
        setReview(null)
        ++quoteRevision.current
        setQuote({ scope: prior.quoteScope, data: failure.quote })
        setError('Your available balance changed. Review the updated amount before preparing the channel again.')
      } else {
        setError('Check the session before retrying. Dockbench may still be opening the channel.')
      }
    }
  }

  async function sign() {
    const candidate = review
    if (!candidate || !(Date.now() / 1000 < candidate.expires)) throw new Error('This approval expired. Wait for the next transaction.')
    const verified = await reviewEnvelope(candidate.pending, wallet, candidate.pinned)
    const { signature } = await signRawHash({ address: wallet, chainType: 'stellar', hash: verified.hash })
    if (!/^0x[0-9a-f]{128}$/i.test(signature)) throw new Error('Privy did not return a valid Stellar signature.')
    await call('/session/consent', {
      body: { sessionId: candidate.pending.sessionId, digest: candidate.pending.digest, signature },
    })
    setReview(null)
  }

  async function completion(request) {
    const result = await call('/completion', { body: request.payload, key: request.key, payment: true, timeout: 65_000 })
    if (result?.dockbench_payment?.method !== stellarPayment || result.dockbench_payment.network !== stellarNetwork ||
        result.dockbench_payment.asset !== stellarAsset || typeof result.id !== 'string' ||
        typeof result.choices?.[0]?.message?.content !== 'string') {
      throw new Error('Dockbench did not return a Stellar payment receipt. Replay this request to recover its outcome.')
    }
    const prompt = request.payload.messages[0].content
    const modelId = request.payload.model
    let entry
    let stored = true
    try {
      entry = saveChatTurn(window.localStorage, request.historyKey, request.conversationId, result, prompt, modelId)
    } catch {
      stored = false
      entry = saveChatTurn(null, '', request.conversationId, result, prompt, modelId)
    }
    if (request.historyKey === currentHistoryKey.current) {
      setHistory((current) => {
        const entries = current.key === request.historyKey ? current.entries : []
        return { key: request.historyKey, entries: mergeChatEntry(entries, entry), stored }
      })
      setSelected(request.conversationId)
    }
    clearPaymentRequest(request.scope)
    setNeedsReplay(false)
    await status()
  }

  async function send() {
    if (!model || !scope || !bytes || bytes > 1024) return
    const payload = { model: model.id, messages: [{ role: 'user', content: prompt.trim() }] }
    const conversationId = savedPaymentRequest(scope)?.conversationId || selected || crypto.randomUUID()
    const key = await keepPaymentRequest(scope, payload, conversationId)
    const request = { payload, key, scope, historyKey, conversationId }
    lastRequest.current = request
    setNeedsReplay(true)
    await completion(request)
    setPrompt('')
  }

  const closeLink = stellarTxLink(session?.data?.closeHash)
  const canMessage = ['open', 'infer'].includes(stage) && !!scope
  const canPrepare = !processing && wallet === currentQuote?.payer && hasBudget && config?.acceptNew === true
  const retry = lastRequest.current?.scope === scope && lastRequest.current?.historyKey === historyKey &&
    (needsReplay || lastRequest.current?.conversationId === selected) ? lastRequest.current : null
  const registryHosting = hosting && config?.hosting?.registry === true
  const autoPortAvailable = config?.hosting?.autoPort === true
  const startContainer = (body = {}) => action('start', async () => {
    try {
      setRuntime({ scope, data: await call('/session/start', { body, timeout: 115_000 }) })
    } catch (failure) {
      if (failure.code === 'HOSTING_HTTP_PORT_REQUIRED') {
        throw new Error('Automatic port detection needs an image with one exposed TCP port or an HTTP_PORT value that matches an exposed TCP port. Try a compatible image.')
      }
      throw failure
    }
  })
  const canStartContainer = hosting && stage === 'open' && !processing && !waitingRefund && config?.acceptNew && runtime?.state === 'idle'
  const titleId = hosting ? 'container-hosting-title' : paymentOnly ? paymentPanel : 'stellar-chat-title'
  const hermesChannelReady = ready && authenticated && canMessage && !processing && !waitingRefund && !needsReplay && config?.acceptNew === true
  useEffect(() => {
    onChannelReady?.(hermesChannelReady)
  }, [hermesChannelReady, onChannelReady])
  const hostingDeposit = Number(session?.data?.deposit || session?.data?.budgetBaseUnits || reserveAmount)
  const settleLabel = waitingRefund
    ? (refundReady ? 'Claim refund' : 'Check refund availability')
    : !hosting ? 'Close and settle'
      : runtime?.state === 'running' ? 'Stop and settle'
        : runtime?.state === 'idle' || runtime?.state === 'failed' ? 'Recover unused deposit' : 'Settle container usage'
  const controls = <>
    {hosting ? <HostingSummary titleId={titleId} terms={config?.hosting} deposit={hostingDeposit} />
      : <header className="stellar-chat-header">
        {paymentOnly ? <h3 id={titleId}>AI payment channel</h3> : <h2 id={titleId}>Stellar Testnet</h2>}
        <span className="stellar-chat-network">MOCKUSDC</span>
      </header>}
    {!hosting && hasBudget && <p>Reserve {stellarAmount(reserveAmount)} MOCKUSDC. Closing pays for the tokens used and returns the rest.</p>}
    {wallet && currentQuote && config?.acceptNew && !hasBudget &&
      <p>At least {stellarAmount(currentQuote.minBudgetBaseUnits)} MOCKUSDC is needed to open a channel. {hosting ? 'Fund your wallet from the Testnet Faucet, then check the session.' : 'Fund your wallet from Faucet and check this session.'}</p>}
    {!ready && <p role="status">Connecting to Privy?</p>}
    {ready && !authenticated && <p><a className="stellar-inline-link" href="/pay-per-token/?view=link">Link your Privy account</a> to use Stellar Testnet.</p>}
    {config?.acceptNew === false && <p role="status">New Stellar channels are paused. You can review existing payments.</p>}
    {authenticated && config && !wallet && <p>Create your Stellar wallet in the Testnet Faucet, then check this session.</p>}
    {stage && !(stage === 'close' && closeLink && !processing) && <p role="status"
      className={hosting ? 'stellar-chat-status hosting-channel-status' : 'stellar-chat-status'}
      data-active={hosting && !processing && !waitingRefund && (stage === 'open' || stage === 'infer') ? 'true' : undefined}>{opening
      ? 'Preparing the channel. Review each transaction when it appears.'
      : closing ? 'Preparing the settlement. Review any transaction shown below.'
      : waitingRefund ? (refundReady ? 'Your refund is ready to claim.' : 'Waiting for the refund ledger.')
      : { ready: 'Ready to open a channel', open: 'Channel open', infer: 'Channel open', close: 'Settlement confirmed' }[stage] || 'Check the current payment session'}</p>}
    {waitingRefund && Number.isSafeInteger(refundLedger) && <small>Refund available at ledger {refundLedger}{Number.isSafeInteger(currentLedger) ? ' ? current ledger ' + currentLedger : ''}.</small>}
    {registryHosting && (!runtime || runtime.state === 'idle' || stage === 'close') && <form onSubmit={event => {
      event.preventDefault()
      if (canStartContainer && autoPortAvailable && hostingImage.trim()) {
        startContainer({ image: hostingImage.trim() })
      }
    }}>
      <label>Public registry image<input value={hostingImage} onChange={event => setHostingImage(event.target.value)}
        placeholder="docker.io/traefik/whoami:v1.11.0" maxLength={255} disabled={!!busy || processing} required /></label>
      <small>Use a public Linux amd64 image from Docker Hub, GHCR, or Quay. Dockbench detects the HTTP port automatically. Open a Stellar Testnet channel before deploying.</small>
      {!autoPortAvailable && <small role="status">Automatic port detection is temporarily unavailable.</small>}
      {canStartContainer && <button className="primary" type="submit" disabled={!!busy || !hostingImage.trim() || !autoPortAvailable}>Deploy image</button>}
    </form>}
    <div className="stellar-chat-actions">
      {ready && authenticated && <button type="button" disabled={!!busy} onClick={() => action('status', checkSession)}>Check session</button>}
      {canPrepare && <button type="button" className="primary" disabled={!!busy} onClick={openChannel}>
        {stage === 'close' ? 'Open another channel' : 'Prepare channel'}
      </button>}
      {canStartContainer && <button type="button" className={registryHosting ? undefined : 'primary'} disabled={!!busy} onClick={() => startContainer()}>Start QA container</button>}
      {canMessage && !processing && (!hosting || runtime || waitingRefund) && <button type="button" disabled={!!busy || needsReplay || inferencePending} onClick={closeChannel}>{settleLabel}</button>}
    </div>
    {hosting && canMessage && !waitingRefund && <HostingRuntimeDetails
      runtime={runtime} busy={busy} terms={config?.hosting} deposit={hostingDeposit} />}
    {review && <div className="stellar-chat-review">
      <h3>{review.title}</h3>
      <dl>
        <div><dt>Funding wallet</dt><dd>{wallet}</dd></div>
        {review.operation === 'fundingHash' && <div><dt>Payout wallet</dt><dd>{review.recipient}</dd></div>}
        <div><dt>Maximum network fee</dt><dd>{stellarAmount(review.fee)} Testnet XLM</dd></div>
        <div><dt>Review before</dt><dd>{new Date(review.expires * 1000).toLocaleTimeString()}</dd></div>
      </dl>
      <button type="button" className="primary" disabled={!!busy || Date.now() / 1000 >= review.expires}
        onClick={() => action('sign', sign)}>Approve and sign Testnet transaction</button>
    </div>}
    {retry && !processing && (canMessage || stage === 'close') && <div className="stellar-chat-actions">
      <button type="button" disabled={!!busy} onClick={() => action('replay', () => completion(retry))}>Replay last response</button>
    </div>}
    {closeLink && <StellarSettlementReceipt
      title="Settlement confirmed" href={closeLink}
      seconds={hosting ? session.data.seconds : undefined}
      paid={session.data.payoutBaseUnits} refunded={session.data.refundBaseUnits} />}
    {!!busy && <p role="status">{hosting && busy === 'start' ? 'Starting the container…' : 'Working on your payment session…'}</p>}
    {paymentOnly && needsReplay && !retry && <p role="status">Recover the pending response in AI Chat before starting another request.</p>}
    {(hosting || paymentOnly) && (error || reviewError) && <p role="alert" className="stellar-chat-error">{error || reviewError}</p>}
  </>
  if (hosting) {
    const waitingForQuote = quoteScope && config?.acceptNew && ownedWallets.length > 0 && quote?.scope !== quoteScope
    if (!error && (!ready || (authenticated && (!config || !session || waitingForQuote)))) return <HostingSkeleton />
    return <section className="stellar-chat panel stellar-hosting-panel" aria-labelledby={titleId}>{controls}</section>
  }
  if (paymentOnly) return <section className="hermes-payment" aria-labelledby={titleId}>{controls}</section>

  const canSend = canMessage && !processing && !waitingRefund && model && (config?.acceptNew || needsReplay)
  return <section className="stellar-chat stellar-playground" aria-label="Stellar Testnet Chat">
    <aside className="stellar-playground-controls" aria-label="Chat sidebar">
      <div className="stellar-playground-side-actions">
        <button className="stellar-new-chat" type="button" disabled={!!busy || needsReplay} onClick={() => selectChat(null)}>
          <Plus size={16} aria-hidden="true" />New chat
        </button>
        <button className="stellar-history-toggle" type="button" aria-controls={historyPanel} aria-expanded={historyOpen}
          onClick={() => { setHistoryOpen(value => !value); setControlsOpen(false) }}>History <ChevronDown size={15} aria-hidden="true" /></button>
      </div>
      <div id={historyPanel} className="stellar-conversation-history" data-open={historyOpen}>
        <label className="stellar-history-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" aria-label="Search chats" placeholder="Search chats…" value={searchChat}
            onChange={event => setSearchChat(event.target.value)} />
        </label>
        {historyKey && history.key === historyKey && !history.stored && <p role="status">Chat history could not be saved in this browser.</p>}
        <div className="stellar-history-list" aria-label="Saved chats">
          {matchingChats.map((conversation) => <button key={conversation.id} type="button"
            aria-current={conversation.id === selected ? 'true' : undefined} disabled={!!busy}
            onClick={() => selectChat(conversation.id)}>
            <MessageSquare size={15} aria-hidden="true" /><span>{conversation.title}</span>
          </button>)}
          {!matchingChats.length && <p role="status">{searchChat.trim() ? 'No matching chats.' : 'No saved chats yet.'}</p>}
        </div>
      </div>
      <div className="stellar-playground-payment">
        <button className="stellar-session-toggle" type="button" aria-controls={paymentPanel} aria-expanded={controlsOpen}
          onClick={() => { setControlsOpen(value => !value); setHistoryOpen(false) }}>Payment session <ChevronDown size={15} aria-hidden="true" /></button>
        <div id={paymentPanel} className="stellar-payment-controls" hidden={!controlsOpen}>{controls}</div>
      </div>
    </aside>
    <section className="stellar-playground-chat" aria-label="Conversation">
      <header className="stellar-playground-header">
        <div className="stellar-playground-title"><MessageSquare size={17} aria-hidden="true" /><h2 ref={conversationHeading} tabIndex={-1}>{activeChat?.title || 'New chat'}</h2></div>
        {(error || reviewError) && <p role="alert" className="stellar-chat-error stellar-playground-alert">{error || reviewError}</p>}
      </header>
      <div className="stellar-playground-scroll">
        {replies.length ? <div className="stellar-chat-messages" role="log" aria-label="Responses and payments">
          {replies.map(result => {
            const payment = result.dockbench_payment
            const settlement = stellarTxLink(payment.closeHash) || (payment.channel === session?.data?.channel && closeLink)
            const funding = payment.channel === session?.data?.channel && stellarTxLink(session?.data?.fundingHash)
            const transaction = settlement || funding
            const responseModel = config?.models.find(item => item.id === result.model) ?? config?.models.find(item => item.id === result.requestedModel)
            return <article className="stellar-playground-turn" key={result.id}>
              <div className="stellar-playground-user"><small>You</small><p>{result.prompt}</p></div>
              <div className="stellar-playground-assistant">
                <div className="stellar-playground-meta"><strong>{responseModel?.label || result.model || result.requestedModel || 'AI response'}</strong>
                  <small>{result.usage?.prompt_tokens} input · {result.usage?.completion_tokens} output tokens</small>
                  {transaction && <a href={transaction} target="_blank" rel="noopener noreferrer">
                    {settlement ? 'Settlement' : 'Channel funding'} <ExternalLink size={13} aria-hidden="true" />
                  </a>}
                </div>
                <p>{result.choices?.[0]?.message?.content}</p>
                <div className="stellar-playground-meta">
                  <small>{stellarAmount(payment.amountBaseUnits)} MOCKUSDC</small>
                  {result.choices?.[0]?.message?.content && <CopyReply text={result.choices[0].message.content} />}
                </div>
              </div>
            </article>
          })}
        </div> : <div className="stellar-playground-empty"><MessageSquare size={26} aria-hidden="true" /><h3>Start a conversation</h3>
          <p>{canMessage ? 'Write a message or start with a prompt.' : 'Prepare a payment channel to send your first message.'}</p>
          <div>{initialPrompts.map(text => <button type="button" key={text} onClick={() => setPrompt(text)} disabled={!!busy}>{text}</button>)}</div>
        </div>}
      </div>
      <form className="stellar-playground-composer" onSubmit={event => {
        event.preventDefault()
        if (canSend) action('inference', send)
      }}>
        <label className="stellar-composer-field">
          <span className="stellar-chat-sr">Message</span>
          <textarea value={prompt} rows={2} placeholder="Write a message…" disabled={!!busy || processing}
            onChange={event => setPrompt(event.target.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                event.currentTarget.form.requestSubmit()
              }
            }} />
        </label>
        <div className="stellar-composer-tools">
          <ChatModelPicker models={config?.models ?? []} selected={model} onSelect={setModelId} disabled={!model || !!busy || processing} />
          <button type="submit" className="primary stellar-composer-send" aria-label={needsReplay ? 'Recover response' : 'Send message'}
            disabled={!!busy || !canSend || !bytes || bytes > 1024}><ArrowUp size={17} aria-hidden="true" /></button>
        </div>
        <small role="status">{needsReplay ? 'Enter the original message and model to recover its payment.' : bytes > 1024 ? 'Shorten the message to 1,024 bytes.' : 'Enter to send · Shift+Enter for a new line'}</small>
      </form>
    </section>
  </section>
}

function StellarExternalLink({ href, children }) {
  return <a className="button stellar-external-link" href={href} target="_blank" rel="noopener noreferrer">
    {children}
    <ExternalLink size={15} aria-hidden="true" />
  </a>
}

function StellarSettlementReceipt({ title, href, seconds, paid, refunded, usage, ledger }) {
  const hasSeconds = Number.isSafeInteger(seconds)
  const hasAmounts = paid != null || refunded != null
  return <article className="stellar-settlement-card">
    <header className="stellar-settlement-heading">
      <h3><CircleCheck size={17} aria-hidden="true" />{title}</h3>
      {Number.isSafeInteger(ledger) && <small>Ledger {ledger}</small>}
    </header>
    {(hasSeconds || hasAmounts || usage) && <dl className="stellar-settlement-values">
      {hasSeconds && <div><dt>Billable time</dt><dd>{seconds} {seconds === 1 ? 'second' : 'seconds'}</dd></div>}
      {usage && <div><dt>Model usage</dt><dd>{usage.prompt_tokens} input / {usage.completion_tokens} output tokens</dd></div>}
      {paid != null && <div><dt>Paid</dt><dd>{stellarAmount(paid)} MOCKUSDC</dd></div>}
      {refunded != null && <div><dt>Refunded</dt><dd>{stellarAmount(refunded)} MOCKUSDC</dd></div>}
    </dl>}
    {href && <StellarExternalLink href={href}>View Testnet settlement</StellarExternalLink>}
  </article>
}

function HostingSummary({ titleId, terms, deposit }) {
  const maxSeconds = terms?.maxSeconds
  const wholeMinutes = maxSeconds >= 60 && maxSeconds % 60 === 0
  return <div className="hosting-summary">
    <header className="stellar-chat-header hosting-summary-header">
      <h2 id={titleId}><span className="hosting-summary-icon"><Box size={18} aria-hidden="true" /></span>Container Hosting</h2>
      <span className="stellar-chat-network">Stellar Testnet</span>
    </header>
    {terms && <dl className="hosting-summary-terms">
      <div>
        <dt><Activity size={15} aria-hidden="true" /> Running rate</dt>
        <dd>{stellarAmount(terms.dailyRateBaseUnits ?? terms.rateBaseUnits)} <span>MOCKUSDC / {terms.dailyRateBaseUnits ? 'day' : 'second'}</span></dd>
      </div>
      <div>
        <dt><Clock3 size={15} aria-hidden="true" /> Time limit</dt>
        <dd>{wholeMinutes ? maxSeconds / 60 : maxSeconds} <span>{wholeMinutes ? (maxSeconds === 60 ? 'minute' : 'minutes') : 'seconds'}</span></dd>
      </div>
      {Number.isSafeInteger(deposit) && deposit > 0 && <div>
        <dt><Wallet size={15} aria-hidden="true" /> Channel reserve</dt>
        <dd>{stellarAmount(deposit)} <span>MOCKUSDC</span></dd>
      </div>}
    </dl>}
  </div>
}

function HostingRuntimeDetails({ runtime, busy, terms, deposit }) {
  const phase = runtime?.state
  const descriptions = {
    idle: 'Channel funded. Start the QA container when you are ready.',
    provisioning: 'Waiting for the container to serve HTTP.',
    running: 'Container running. Metering began when its HTTP preview became ready.',
    stopped: 'Container stopped. Settle to pay for the recorded runtime and release the refund.',
    failed: 'The container did not start. The full reserve is available for refund.',
  }
  const seconds = runtime?.seconds
  const charge = runtime?.chargeBaseUnits ?? seconds * terms?.rateBaseUnits
  const showTotals = phase === 'stopped' && Number.isSafeInteger(seconds) && seconds >= 0 &&
    Number.isSafeInteger(charge) && Number.isSafeInteger(deposit) && deposit >= charge

  return <section className="hosting-runtime" aria-label="Container runtime">
    <p role="status">{busy === 'start' ? 'Waiting for the container to serve HTTP.' : descriptions[phase] || 'Checking container state…'}</p>
    {runtime?.image?.includes('@sha256:') && <p><code>{runtime.image}</code> · HTTP {runtime.port}</p>}
    {phase === 'running' && runtime.preview && <StellarExternalLink href={runtime.preview}>Open container preview</StellarExternalLink>}
    {showTotals && <dl className="hosting-terms">
      <div><dt>Billable seconds</dt><dd>{seconds}</dd></div>
      <div><dt>Usage charge</dt><dd>{stellarAmount(charge)} MOCKUSDC</dd></div>
      <div><dt>Refund at settlement</dt><dd>{stellarAmount(deposit - charge)} MOCKUSDC</dd></div>
    </dl>}
  </section>
}

function StellarPaymentHistory({ apiBase, hosting = false }) {
  const { ready, authenticated, call } = useStellarApi(apiBase)
  const [items, setItems] = useState(null)
  const [cursor, setCursor] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!ready || !authenticated) return
    let current = true
    call('/settlements', { optional: hosting }).then((data) => {
      const { items: rows, nextCursor } = data ?? {}
      if (current) {
        setItems(Array.isArray(rows) ? rows : [])
        setCursor(typeof nextCursor === 'string' ? nextCursor : '')
      }
    }).catch((failure) => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [ready, authenticated, call, hosting])

  async function more() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    setError('')
    try {
      const { items: rows, nextCursor } = await call('/settlements?before=' + encodeURIComponent(cursor))
      if (!Array.isArray(rows)) throw new Error('Dockbench could not load the next page of settlements.')
      setItems((previous) => [...previous, ...rows.filter((row) => !previous.some((item) => item.closeHash === row.closeHash))])
      setCursor(typeof nextCursor === 'string' && nextCursor !== cursor ? nextCursor : '')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setLoadingMore(false)
    }
  }
  const title = hosting ? "hosting-usage-title" : "stellar-usage-title"
  return <section className="stellar-chat panel" aria-labelledby={title}>
    <h2 id={title}>{hosting ? "Container Hosting usage" : "Stellar Testnet usage"}</h2>
    {!ready && <p role="status">Connecting to Privy?</p>}
    {ready && !authenticated && <p><a className="stellar-inline-link" href="/pay-per-token/?view=link">Link your Privy account</a> to view Stellar payments.</p>}
    {error && <p role="alert" className="stellar-chat-error">{error}</p>}
    {authenticated && !error && items === null && <p role="status">Loading settlements?</p>}
    {items?.length === 0 && <p>No settled payments yet.</p>}
    {items?.map((row) => <StellarSettlementReceipt key={row.id || row.closeHash}
      title={hosting ? 'Container settlement' : row.model || 'Stellar payment'}
      href={stellarTxLink(row.closeHash)}
      seconds={hosting ? row.seconds : undefined} usage={hosting ? undefined : row.usage}
      paid={row.payoutBaseUnits ?? row.amount} refunded={row.refundBaseUnits ?? row.refund}
      ledger={row.settlementLedger} />)}
    {cursor && <div className="stellar-chat-actions">
      <button type="button" disabled={loadingMore} onClick={more}>{loadingMore ? 'Loading?' : 'Load older settlements'}</button>
    </div>}
  </section>
}

function HermesRouterConnection() {
  const { authenticated, ready, getAccessToken } = usePrivy()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [connected, setConnected] = useState(false)

  async function connect(event) {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true)
    setError('')
    setConnected(false)
    try {
      const accessToken = await getAccessToken()
      if (!accessToken) throw new Error('Sign in with your linked Privy account first.')
      const result = await fetch('/api/apps/hermes/router', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: form.elements.apiKey.value.trim(),
          privy_access_token: accessToken,
          model: form.elements.model.value,
        }),
      })
      if (!result.ok) throw new Error((await result.json()).error || 'Could not connect the AI Router.')
      form.reset()
      setConnected(true)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  if (!ready) return <p role="status">Checking Privy session…</p>
  if (!authenticated) return <p><a className="stellar-inline-link" href="/pay-per-token/?view=link">Link your Privy account</a> to continue.</p>
  return <form className="stellar-chat-actions" onSubmit={connect} autoComplete="off">
    <label>Dockbench API key <input name="apiKey" type="password" required autoComplete="off" /></label>
    <label>Testnet model <select name="model"><option value="granite">Granite</option><option value="qwen-coder">Qwen Coder</option></select></label>
    <button disabled={busy}>{busy ? 'Connecting…' : 'Connect AI Router'}</button>
    {error && <p role="alert" className="feedback error">{error}</p>}
    {connected && <p role="status">Router credentials saved. Deploy Hermes to start the Router connection.</p>}
  </form>
}

function mount(node, Component, props) {
  const root = createRoot(node)
  root.render(<PrivyProvider appId="cmy6uwfqp00hp0il6z614hlcc" config={{ loginMethods: ['email'] }}>
    <Component {...props} />
  </PrivyProvider>)
  return () => root.unmount()
}

export const mountStellarChat = (node, { apiBase = '' } = {}) => mount(node, StellarChat, { apiBase })
export const mountStellarHistory = (node, { apiBase = '' } = {}) => mount(node, StellarPaymentHistory, { apiBase })


export const mountStellarHosting = (node) => mount(node, StellarChat, { apiBase: '/api/hosting/stellar', hosting: true })
export const mountStellarHostingHistory = (node) => mount(node, StellarPaymentHistory, { apiBase: '/api/hosting/stellar', hosting: true })
export const mountStellarFaucet = (node, props) => mount(node, StellarFaucet, props)

export const mountHermesRouterConnection = (node) => mount(node, HermesRouterConnection, {})

function HermesChatWorkspace({ running }) {
  const [channelReady, setChannelReady] = useState(false)
  const [sending, setSending] = useState(false)

  return <HermesChat running={running} channelReady={channelReady} sending={sending} onSendingChange={setSending}
    payment={<StellarChat paymentOnly onChannelReady={setChannelReady} inferencePending={sending} />} />
}

export function mountHermesChat(node) {
  const root = createRoot(node)
  return {
    render: (props) => root.render(<PrivyProvider appId="cmy6uwfqp00hp0il6z614hlcc" config={{ loginMethods: ['email'] }}>
      <HermesChatWorkspace {...props} />
    </PrivyProvider>),
    unmount: () => root.unmount(),
  }
}
