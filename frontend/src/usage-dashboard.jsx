import React, { useEffect, useId, useState } from 'react'
import { Activity, ArrowRight, BarChart3, ChevronLeft, ChevronRight, Download, Droplet, Layers, Wallet } from 'lucide-react'
import { api } from './api'
import { downloadCSV } from './api-key-dialogs'
import { Copy } from './ai-workspace'
import { RowsPerPage, TableSearch } from './data-controls'
import { LoadingRows } from './dashboard-skeleton'

const number = value => Number(value ?? 0).toLocaleString()
const testnetAmount = value => (Number(value ?? 0) / 10_000_000).toFixed(7).replace(/\.?0+$/, '') || '0'
const formats = [['1', '24h'], ['7', '7 days'], ['30', '30 days'], ['custom', 'Custom']]
const today = () => new Date().toISOString().slice(0, 10)

function useUsage(query) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!query) return
    const controller = new AbortController()
    setData(null)
    setError('')
    api('/ai/usage?' + query, { signal: controller.signal }).then(setData).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [query])
  return { data, error }
}

function Period({ value, onChange, allowDay = true }) {
  return <div className="dbx-report-controls">
    <div className="dbx-segments" aria-label="Date range">
      {formats.filter(([id]) => allowDay || id !== '1').map(([id, label]) => <button type="button" key={id}
        aria-pressed={value.range === id} onClick={() => onChange({ ...value, range: id })}>{label}</button>)}
    </div>
    {value.range === 'custom' && <div className="dbx-report-dates" role="group" aria-label="Custom date range">
      <label>From<input type="date" value={value.from} max={value.to || today()} onChange={event => onChange({ ...value, from: event.target.value })} /></label><span aria-hidden="true">–</span>
      <label>To<input type="date" value={value.to} min={value.from} max={today()} onChange={event => onChange({ ...value, to: event.target.value })} /></label>
    </div>}
  </div>
}

function rangeQuery(view, value) {
  return value.range === 'custom'
    ? value.from && value.to && value.from <= value.to && (Date.parse(value.to) - Date.parse(value.from)) / 86_400_000 < 90
      ? new URLSearchParams({ view, from: value.from, to: value.to }).toString() : ''
    : new URLSearchParams({ view, days: value.range }).toString()
}

function Stats({ values }) {
  return <dl className="dbx-stats">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

function ReportState({ report, empty, message }) {
  if (report.error) return <p className="feedback error" role="alert">{report.error}</p>
  if (!report.data && !message) return <LoadingRows label="Loading usage…" />
  return <div className="dbx-report-empty" role="status">{report.data ? empty : message}</div>
}

const headings = ['Requests', 'Input tokens', 'Output tokens', 'MOCKUSDC used']
const rowValues = item => [number(item.requests), number(item.input), number(item.output), testnetAmount(item.costBaseUnits)]
const headingCells = headings.map(name => <th key={name} scope="col">{name}</th>)
const valueCells = item => rowValues(item).map((value, index) => <td key={headings[index]}>{value}</td>)
const initialPeriod = { range: '30', from: '', to: '' }

export function UsageDashboard({ models }) {
  const summary = useUsage('view=summary')
  const [modelPeriod, setModelPeriod] = useState(initialPeriod)
  const [keyPeriod, setKeyPeriod] = useState(initialPeriod)
  const [reportQuery, setReportQuery] = useState('')
  const [metric, setMetric] = useState('cost')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const modelQuery = rangeQuery('models', modelPeriod)
  const byModel = useUsage(modelQuery)
  const byKey = useUsage(reportQuery)
  const hourly = useUsage(new URLSearchParams({ view: 'hours', days: '30', page, limit: size, model: filter.trim() }).toString())
  const modelLabel = value => models.find(model => model.model === value)?.id ?? value
  const amount = item => metric === 'cost' ? item.costBaseUnits : item.input + item.output
  const peak = Math.max(1, ...(byModel.data?.items ?? []).map(amount))
  const hasModels = Boolean(modelQuery && byModel.data?.items.length)
  const keyQuery = rangeQuery('keys', keyPeriod)
  const reportReady = reportQuery === keyQuery && !!byKey.data
  return <div className="dbx-usage-stack">
    <section className="dbx-report-card dbx-summary-card">
      {summary.error && <p className="feedback error" role="alert">{summary.error}</p>}
      {!summary.data && !summary.error ? <LoadingRows label="Loading usage summary…" rows={2} /> : <>
      <div className="dbx-summary-row"><h2><Activity size={17} aria-hidden="true" />Last 24 hours</h2>
        <Stats values={summary.data ? [
          ['MOCKUSDC used', testnetAmount(summary.data.recent.costBaseUnits)], ['Input tokens', number(summary.data.recent.input)],
          ['Output tokens', number(summary.data.recent.output)],
        ] : [['MOCKUSDC used', '—'], ['Input tokens', '—'], ['Output tokens', '—']]} />
      </div>
      <div className="dbx-summary-row"><h2><Layers size={17} aria-hidden="true" />All time</h2>
        <Stats values={[
          ['MOCKUSDC used', summary.data ? testnetAmount(summary.data.all.costBaseUnits) : '—'],
          ['Requests', summary.data ? number(summary.data.all.requests) : '—'],
          ['Tokens', summary.data ? number(summary.data.all.input + summary.data.all.output) : '—'],
        ]} />
      </div>
      </>}
    </section>
    <section className="dbx-report-card">
      <div className="dbx-report-head"><h2>Usage by model</h2>
        <Period value={modelPeriod} onChange={setModelPeriod} />
        <div className="dbx-segments" aria-label="Usage measure">
          <button type="button" aria-pressed={metric === 'cost'} onClick={() => setMetric('cost')}>Cost</button>
          <button type="button" aria-pressed={metric === 'tokens'} onClick={() => setMetric('tokens')}>Tokens</button>
        </div>
      </div>
      {hasModels ? <ul className="dbx-model-bars">{byModel.data.items.map(item => <li key={item.label}>
        <strong>{modelLabel(item.label)}</strong><span>{metric === 'cost' ? testnetAmount(amount(item)) + ' MOCKUSDC' : number(amount(item)) + ' tokens'}</span>
        <div aria-hidden="true"><i style={{ width: Math.min(100, amount(item) / peak * 100) + '%' }} /></div>
      </li>)}</ul> : <ReportState report={modelQuery ? byModel : {}} empty="No usage in this period." message={modelQuery ? undefined : 'Choose a date range of up to 90 days.'} />}
    </section>
    <section className="dbx-report-card">
      <div className="dbx-report-head"><h2>Inference usage by API key</h2>
        <Period value={keyPeriod} allowDay={false} onChange={value => { setKeyPeriod(value); setReportQuery('') }} />
        <button className="primary" type="button" disabled={!keyQuery} onClick={() => setReportQuery(keyQuery)}>Generate report</button>
        <button type="button" disabled={!reportReady || !byKey.data?.items.length} onClick={() => downloadCSV('dockbench-key-usage.csv', [
          ['API key', 'Requests', 'Input tokens', 'Output tokens', 'MOCKUSDC used'],
          ...byKey.data.items.map(item => [item.label, item.requests, item.input, item.output, testnetAmount(item.costBaseUnits)]),
        ])}><Download size={15} aria-hidden="true" />Export CSV</button>
      </div>
      {reportReady && !!byKey.data.items.length ? <div className="ai-table"><table aria-label="Inference usage by API key">
        <thead><tr><th scope="col">API key</th>{headingCells}</tr></thead>
        <tbody>{byKey.data.items.map(item => <tr key={item.key}><th scope="row">{item.label}</th>{valueCells(item)}</tr>)}</tbody>
      </table></div> : <ReportState report={reportQuery ? byKey : {}} empty="No API key usage in this period." message={reportQuery ? undefined : 'Generate a report to compare usage across API keys.'} />}
    </section>
    <section className="dbx-report-card">
      <div className="dbx-report-head"><div><h2>Hourly usage</h2><small>Last 30 days</small></div>
        <TableSearch label="Filter models" value={filter} onChange={value => { setFilter(value); setPage(1) }} /></div>
      {hourly.data?.items.length ? <div className="ai-table"><table aria-label="Hourly AI usage">
        <thead><tr><th scope="col">Hour</th><th scope="col">Model</th><th scope="col">API key</th>{headingCells}</tr></thead>
        <tbody>{hourly.data.items.map(item => <tr key={JSON.stringify([item.hour, item.model, item.key])}>
          <td>{new Date(item.hour).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</td>
          <td>{modelLabel(item.model)}</td><td>{item.label}</td>{valueCells(item)}
        </tr>)}</tbody>
      </table></div> : <ReportState report={hourly} empty="No usage matches these filters." />}
      <nav className="dbx-data-pagination" aria-label="Hourly usage pages"><span>Page {page}</span>
        <RowsPerPage value={size} onChange={value => { setSize(value); setPage(1) }} />
        <button type="button" disabled={page === 1} aria-label="Previous page" onClick={() => setPage(page - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
        <button type="button" disabled={!hourly.data?.hasMore} aria-label="Next page" onClick={() => setPage(page + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
      </nav>
    </section>
  </div>
}

export function StellarWalletCard({ onFaucet, walletRevision }) {
  const title = useId()
  const [wallet, setWallet] = useState(null)
  const [walletError, setWalletError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setWalletError('')
    api('/auth/privy/config?wallet=1', { signal: controller.signal }).then(setWallet).catch(error => {
      if (!controller.signal.aborted) setWalletError(error.message)
    })
    return () => controller.abort()
  }, [refresh, walletRevision])
  const address = wallet?.address
  const loading = !wallet && !walletError
  const balance = wallet?.balance?.replace(/(\.\d{2,}?)0+$/, '$1')
  return <section className="dbx-report-card dbx-wallet-card" aria-labelledby={title} aria-busy={loading}>
    <header className="dbx-wallet-header">
      <div className="dbx-wallet-heading">
        <span className="dbx-wallet-icon"><Wallet size={20} aria-hidden="true" /></span>
        <div><h2 id={title}>Stellar wallet</h2><p>Stellar Testnet</p></div>
      </div>
      {onFaucet && <button className="dbx-wallet-faucet" type="button" aria-haspopup="dialog" onClick={onFaucet}>
        <Droplet size={16} aria-hidden="true" />Open Faucet
      </button>}
    </header>
    {walletError ? <div className="dbx-wallet-message">
        <p role="alert">{walletError}</p>
        <button type="button" onClick={() => setRefresh(value => value + 1)}>Retry balance</button>
      </div>
      : loading ? <LoadingRows label="Checking Privy wallet…" rows={2} />
        : address ? <>
          <dl className="dbx-wallet-details">
            <div>
              <dt>Available balance</dt>
              <dd className="dbx-wallet-balance">
                {balance ? <><strong>{balance}</strong><span>USDC</span></> : <span>Balance unavailable</span>}
              </dd>
            </div>
            <div>
              <dt>Wallet address</dt>
              <dd className="dbx-wallet-address">
                <code title={address}>{address.slice(0, 7)}…{address.slice(-5)}</code>
                <Copy value={address} label="Copy Stellar wallet address" iconOnly iconFeedback />
              </dd>
            </div>
          </dl>
          <div className="dbx-wallet-status">
            <span className="dbx-wallet-state" data-active={!!wallet.activated}>
              {wallet.activated ? 'Active' : 'Activation required'}
            </span>
            {!wallet.activated && <p>Activate this wallet in Faucet before using it on Stellar Testnet.</p>}
          </div>
        </> : <p className="dbx-wallet-message">Open Faucet to set up your Stellar wallet.</p>}
  </section>
}

export function WorkspaceOverview({ onUsage, onApps, onFaucet, walletRevision }) {
  return <div className="dbx-overview">
    <StellarWalletCard onFaucet={onFaucet} walletRevision={walletRevision} />
    <section className="dbx-report-card">
      <div className="dbx-report-head"><h2><BarChart3 size={19} aria-hidden="true" />AI usage</h2>
        <button type="button" onClick={onUsage}>View usage <ArrowRight size={16} aria-hidden="true" /></button>
      </div>
      <p>Review token usage and payment receipts from your Stellar Testnet channels.</p>
    </section>
    <section className="dbx-report-card dbx-overview-hosting"><div className="dbx-report-head">
      <div><h2>Container Hosting</h2><p>Launch the demo container and check its private preview.</p></div>
      <button className="primary" type="button" onClick={onApps}>Open Apps <ArrowRight size={16} aria-hidden="true" /></button>
    </div></section>
  </div>
}
