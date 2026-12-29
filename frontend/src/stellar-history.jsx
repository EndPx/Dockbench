import React, { useEffect, useState } from 'react'
import { api } from './api'

const actions = {
  ready: ['open', 'Open and fund Testnet session'],
  open: ['infer', 'Run metered inference'],
  infer: ['close', 'Close and settle session'],
}

function assetLabel(asset) {
  if (asset === 'XLM') return 'XLM Testnet'
  if (asset === 'USDC') return 'MockUSDC (USDC Testnet)'
  if (asset === 'MOCKUSDC') return 'MOCKUSDC (Dockbench Testnet)'
  return 'MockUSDC'
}

function StellarSession({ onSettled }) {
  const [session, setSession] = useState(null)
  const [busy, setBusy] = useState('')
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    const request = new AbortController()
    api('/stellar/session', { signal: request.signal })
      .then(setSession)
      .catch((error) => {
        if (error.name !== 'AbortError') setError(error.message)
      })
    return () => request.abort()
  }, [])

  useEffect(() => {
    if (busy !== 'infer') return
    const request = new AbortController()
    let timer
    async function poll() {
      try {
        const state = await api('/stellar/session', { signal: request.signal })
        setPreview(state.preview || '')
      } catch {
        // A transient preview failure does not affect settlement.
      }
      if (!request.signal.aborted) timer = setTimeout(poll, 200)
    }
    poll()
    return () => {
      request.abort()
      clearTimeout(timer)
    }
  }, [busy])

  async function advance(step) {
    setError('')
    setPreview('')
    setBusy(step)
    try {
      const state = await api(`/stellar/session/${step}`, { method: 'POST' })
      setSession(state)
      if (state.stage === 'close') onSettled()
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy('')
    }
  }

  const stage = session?.stage
  const action = actions[stage]
  const data = session?.data
  return <div className="reply">
    <h3>One inference on Stellar Testnet</h3>
    <p>Qwen 2.5 0.5B Instruct · 11 base units/input token · 37 base units/output token</p>
    <p>Session limit: 1 {assetLabel(data?.asset)}. {session?.chatOnly
      ? 'Send one prompt from the scoped ZCode profile, then reload this page to close.'
      : 'Prompt: “Give one short tip for keeping API costs predictable.”'}</p>
    {busy === 'infer' && <p role="status">Streaming response · final cost pending</p>}
    {busy === 'infer' && preview && <p aria-label="Streaming model response">{preview}</p>}
    {stage === 'open' && <p role="status">Session funded · 10,000,000 base units available</p>}
    {(stage === 'infer' || stage === 'close') && <>
      <p>{data.reply}</p>
      <p>{data.usage.prompt_tokens} input tokens · {data.usage.completion_tokens} output tokens</p>
      <p>{data.amount.toLocaleString('en-US')} base units {stage === 'infer' ? 'committed' : 'settled'}</p>
      <p role="status">{stage === 'infer'
        ? `${(10_000_000 - data.amount).toLocaleString('en-US')} base units uncommitted`
        : `Settlement confirmed · ${BigInt(data.refund).toLocaleString('en-US')} base units refunded · channel balance 0`}</p>
    </>}
    {error && <p role="alert">{error}</p>}
    {action && !(session?.chatOnly && stage === 'open') && <button className="primary" type="button" disabled={Boolean(busy)} onClick={() => advance(action[0])}>
      {busy ? 'Waiting for Testnet…' : action[1]}
    </button>}
  </div>
}

export function StellarHistory({ onUsage, sessionEnabled }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    api('/stellar/settlements', { signal: request.signal })
      .then(({ items }) => setItems(items))
      .catch((error) => {
        if (error.name !== 'AbortError') setError(error.message)
      })
    return () => request.abort()
  }, [revision])

  return <section className="panel playground" aria-label="Stellar Testnet payment history">
    <div className="section-head">
      <h2>Stellar MPP Session</h2><span className="state good">Testnet</span>
    </div>
    {onUsage && <button type="button" onClick={onUsage}>Open usage history</button>}
    {onUsage && sessionEnabled && <StellarSession onSettled={() => setRevision((current) => current + 1)} />}
    <p>Settled payments appear here with their AI usage and on-chain receipts.</p>
    {error && <p role="alert">{error}</p>}
    {!error && items === null && <p role="status">Loading settlements…</p>}
    {items?.length === 0 && <p>No settled MPP sessions for this account.</p>}
    {items?.map((row) => <article className="reply" key={row.closeHash}>
      <h3>{row.model}</h3>
      <p>{row.usage.prompt_tokens} input tokens · {row.usage.completion_tokens} output tokens</p>
      <p>{assetLabel(row.asset)}</p>
      <p>{row.amount.toLocaleString('en-US')} {row.asset === 'XLM' ? 'stroops' : 'base units'} paid · {BigInt(row.refund).toLocaleString('en-US')} {row.asset === 'XLM' ? 'stroops' : 'base units'} refunded</p>
      <p>Confirmed on Stellar Testnet · ledger {row.settlementLedger}</p>
      <p style={{ overflowWrap: 'anywhere' }}>Usage ID <code>{row.id}</code></p>
      <a href={`https://stellar.expert/explorer/testnet/tx/${row.closeHash}`} target="_blank" rel="noreferrer">View settlement receipt</a>
    </article>)}
  </section>
}
