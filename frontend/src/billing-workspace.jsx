import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CircleDollarSign, FlaskConical, List, Plus, Receipt, RefreshCw, Wallet, X } from 'lucide-react'
import { api } from './api'

const topupAmounts = [10, 25, 50]
const sandboxNotice = 'Sandbox credits are for testing. No money is charged.'
const transactionNames = { topup: 'Sandbox top-up', ai_charge: 'AI usage', ai_refund: 'AI refund' }

export function BillingWorkspace({ headingRef, balance, transactions, busy, feedback, onTopup, onRefresh, formatAmount, formatTime, formatPricing }) {
  const [tab, setTab] = useState('Transactions')
  const topups = tab === 'Top-ups'
  const entries = topups ? transactions?.filter((entry) => entry.kind === 'topup') : transactions
  return <div className="billing-workspace">
    <header className="billing-heading">
      <div><h1 ref={headingRef} tabIndex={-1}>Billing</h1><p className="lede">Manage your credits and view transaction history.</p></div>
      <button type="button" className="primary" onClick={onTopup} disabled={!!busy}><Plus size={16} aria-hidden="true" />Top up</button>
    </header>
    {feedback}
    <section className="panel billing-balance" aria-labelledby="current-credits">
      <div className="billing-balance-value">
        <span className="ai-balance-icon"><Wallet size={21} aria-hidden="true" /></span>
        <div><small id="current-credits">Current credits</small><strong aria-live="polite">{balance}</strong></div>
      </div>
      <div className="billing-sandbox-note"><FlaskConical size={16} aria-hidden="true" />{sandboxNotice}</div>
    </section>
    <section className="panel billing-history" aria-label="Billing history">
      <div className="billing-history-bar">
        <nav className="workspace-tabs" aria-label="Billing views">
          <button type="button" aria-current={!topups ? 'page' : undefined} onClick={() => setTab('Transactions')}><List size={16} aria-hidden="true" />Transactions</button>
          <button type="button" aria-current={topups ? 'page' : undefined} onClick={() => setTab('Top-ups')}><Receipt size={16} aria-hidden="true" />Top-ups</button>
        </nav>
        <button type="button" disabled={!!busy} onClick={onRefresh}><RefreshCw size={15} aria-hidden="true" />Refresh</button>
      </div>
      {entries?.length ? <div className="billing-table"><table aria-label={tab}>
        <thead><tr><th scope="col">Description</th><th scope="col">Date</th>{topups && <th scope="col">Status</th>}<th scope="col">Credits</th></tr></thead>
        <tbody>{entries.map((entry) => <tr key={entry.id}>
          <th scope="row">
            {transactionNames[entry.kind] ?? entry.kind.replace(/[_-]/g, ' ')}
            {entry.model && <small>{entry.model} · {entry.inputTokens} input / {entry.outputTokens} output · {formatPricing(entry)}</small>}
          </th>
          <td><time dateTime={entry.createdAt}>{formatTime(entry.createdAt)}</time></td>
          {topups && <td><span className="state good">Confirmed</span></td>}
          <td className="billing-amount">{formatAmount(entry)}</td>
        </tr>)}</tbody>
      </table></div> : <div className="billing-empty" role="status">
        <Receipt size={24} aria-hidden="true" />
        <p>{transactions == null ? 'Waiting for billing history…' : topups ? 'No confirmed top-ups yet.' : 'No transactions yet.'}</p>
      </div>}
    </section>
  </div>
}

export function TopupDialog({ balance, busy, error, run, close, onConfirmed }) {
  const dialog = useRef(null)
  const confirm = useRef(null)
  const [amount, setAmount] = useState(10)
  const [reviewing, setReviewing] = useState(false)
  const [checkout, setCheckout] = useState(null)

  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  useEffect(() => {
    if (reviewing && !busy) confirm.current?.focus()
  }, [reviewing, busy])

  return <dialog className="topup-dialog" ref={dialog} aria-labelledby="topup-title" onCancel={(event) => {
    event.preventDefault()
    if (!busy) close()
  }}>
    <header className="section-head">
      <h2 id="topup-title">{reviewing ? 'Confirm top-up' : 'Top up balance'}</h2>
      <button type="button" aria-label="Close dialog" disabled={!!busy} onClick={close}><X size={18} aria-hidden="true" /></button>
    </header>
    <form onSubmit={(event) => {
      event.preventDefault()
      if (!reviewing) {
        setReviewing(true)
        return
      }
      run('confirm', async () => {
        const activeCheckout = checkout ?? await api('/topups', { method: 'POST', body: { amount } })
        if (!checkout) setCheckout(activeCheckout)
        const result = await api('/topups/' + encodeURIComponent(activeCheckout.id) + '/confirm', { method: 'POST' })
        await onConfirmed(result)
      })
    }}>
      <div className="topup-body">
        {error && <p className="feedback error" role="alert">{error}</p>}
        <dl className="topup-totals"><div><dt>Current credits</dt><dd>{balance}</dd></div>{reviewing && <div><dt>Credits to add</dt><dd>+{amount}</dd></div>}</dl>
        {!reviewing && <fieldset disabled={!!busy}>
          <legend>Amount in sandbox credits</legend>
          <div className="topup-amounts">{topupAmounts.map((value) => (
            <label key={value}><input name="amount" type="radio" value={value} checked={amount === value} onChange={() => setAmount(value)} /><span>{value} credits</span></label>
          ))}</div>
        </fieldset>}
        <div className="topup-method">
          <CircleDollarSign size={18} aria-hidden="true" /><div><small>Payment method</small><strong>Sandbox confirmation</strong></div>
        </div>
        <div className="billing-sandbox-note"><FlaskConical size={16} aria-hidden="true" />{sandboxNotice}</div>
      </div>
      <footer className="topup-actions">
        {reviewing && <button type="button" disabled={!!busy || !!checkout} onClick={() => setReviewing(false)}><ArrowLeft size={16} aria-hidden="true" />Back</button>}
        <button ref={confirm} type="submit" className="primary" disabled={!!busy}>
          {reviewing ? (busy === 'confirm' ? 'Confirming…' : 'Confirm top-up') : 'Review top-up'}
          {!reviewing && <ArrowRight size={16} aria-hidden="true" />}
        </button>
      </footer>
    </form>
  </dialog>
}
