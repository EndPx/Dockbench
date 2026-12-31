import React, { useEffect, useRef, useState } from 'react'
import { Activity, ArrowLeft, ArrowRight, BookOpen, CircleHelp, FileText, Plus, RefreshCw } from 'lucide-react'
import { api } from './api'
import { LoadingRows } from './dashboard-skeleton'

const categories = { technical: 'Technical issue', billing: 'Billing question', feature: 'Feature request', other: 'Other' }
const services = { account: 'Account', ai: 'Chat and AI', apps: 'Apps and Pods', billing: 'Billing', other: 'Other' }
const priorities = { low: 'Low', normal: 'Normal', urgent: 'Urgent' }
const statuses = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved' }

function Status({ status }) {
  const css = status === 'resolved' ? 'good' : status === 'in_progress' ? 'pending' : ''
  return <span className={`state ${css}`}>{statuses[status]}</span>
}

function Options({ items }) {
  return Object.entries(items).map(([value, label]) => <option key={value} value={value}>{label}</option>)
}

const formatTime = (value) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

export function SupportWorkspace({ health, busy, run, onQuickStart, onBilling }) {
  const [view, setView] = useState('list')
  const [selected, setSelected] = useState(null)
  const [ticket, setTicket] = useState(null)
  const [result, setResult] = useState(null)
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [refresh, setRefresh] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const heading = useRef(null)
  const submission = useRef(null)
  const listVisible = view === 'list'

  useEffect(() => {
    if (!listVisible) return
    const controller = new AbortController()
    setLoadError('')
    setResult(null)
    const params = new URLSearchParams({ status, q: query, page })
    api('/support/tickets?' + params, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult(data)
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(error.message)
    })
    return () => controller.abort()
  }, [listVisible, status, query, page, refresh])

  useEffect(() => {
    if (view !== 'ticket' || !selected) return
    const controller = new AbortController()
    setLoadError('')
    api('/support/tickets/' + encodeURIComponent(selected), { signal: controller.signal }).then(({ ticket }) => {
      if (!controller.signal.aborted) setTicket(ticket)
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(error.message)
    })
    return () => controller.abort()
  }, [view, selected, refresh])

  const changeView = (next) => {
    setView(next)
    setLoadError('')
    setNotice('')
    requestAnimationFrame(() => heading.current?.focus())
  }

  const openTicket = (record) => {
    setSelected(record.id)
    setTicket(record)
    changeView('ticket')
  }

  const submitTicket = (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const body = {
      subject: String(form.get('subject')).trim(),
      category: form.get('category'), service: form.get('service'), priority: form.get('priority'),
      description: String(form.get('description')).trim(),
    }
    if (!body.subject || !body.description) {
      setFormError('Enter a subject and a description.')
      return
    }
    run('support-ticket', async () => {
      setFormError('')
      const fingerprint = JSON.stringify(body)
      if (submission.current?.fingerprint !== fingerprint) submission.current = { fingerprint, key: crypto.randomUUID() }
      try {
        const { ticket: created } = await api('/support/tickets', {
          method: 'POST', body, idempotencyKey: submission.current.key,
        })
        submission.current = null
        setStatus('')
        setSearch('')
        setQuery('')
        setPage(1)
        openTicket(created)
        setNotice('Ticket submitted.')
      } catch (error) {
        if (error.status === 401) throw error
        setFormError(error.message)
      }
    })
  }

  return <div className="account-support">
    <section className="panel account-card support-main" aria-labelledby="support-ticket-heading">
      <div className="support-ticket-header">
        <div className="account-card-heading">
          <span className="ai-balance-icon"><CircleHelp size={21} aria-hidden="true" /></span>
          <div><h2 ref={heading} tabIndex={-1} id="support-ticket-heading">{view === 'new' ? 'Create ticket' : view === 'ticket' ? 'Ticket details' : 'My tickets'}</h2>
            <p>{view === 'new' ? 'Describe the issue and choose the related service.' : view === 'ticket' ? 'View the latest status and update.' : 'Submit a ticket and track its progress.'}</p></div>
        </div>
        {listVisible && <button className="primary" type="button" onClick={() => { setFormError(''); changeView('new') }}><Plus size={16} aria-hidden="true" />Create ticket</button>}
      </div>
      {loadError && <p className="feedback error" role="alert">{loadError}</p>}
      {notice && <p className="feedback" role="status">{notice}</p>}
      {listVisible && <>
        <div className="support-ticket-filters">
          <nav aria-label="Ticket statuses">
            {[['', 'All'], ...Object.entries(statuses)].map(([key, title]) => <button key={key} type="button" aria-current={key === status ? 'page' : undefined}
              onClick={() => { setPage(1); setStatus(key) }}>{title}</button>)}
          </nav>
          <button type="button" aria-label="Refresh tickets" title="Refresh tickets" onClick={() => setRefresh(refresh + 1)}><RefreshCw size={16} aria-hidden="true" /></button>
        </div>
        <form className="support-search" onSubmit={(event) => { event.preventDefault(); setPage(1); setQuery(search.trim()) }}>
          <input type="search" aria-label="Search tickets" placeholder="Search by subject or ticket ID" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} />
          <button type="submit">Search</button>
        </form>
        {!result && !loadError && <LoadingRows label="Loading support tickets…" />}
        {result?.tickets.length === 0 && <div className="support-empty" role="status">
          <FileText size={25} aria-hidden="true" /><p>{status || query ? 'No tickets match these filters.' : 'No tickets yet.'}</p>
        </div>}
        {result?.tickets.length > 0 && <ul className="support-ticket-list">{result.tickets.map((item) => <li key={item.id}>
          <button type="button" onClick={() => openTicket(item)}>
            <span><strong>{item.subject}</strong><small>{services[item.service]} · {formatTime(item.createdAt)}</small></span>
            <Status status={item.status} /><ArrowRight size={16} aria-hidden="true" />
          </button>
        </li>)}</ul>}
        {(page > 1 || result?.hasMore) && <div className="account-actions">
          <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <button type="button" disabled={!result?.hasMore} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </>}
      {view === 'new' && <form className="support-form" onSubmit={submitTicket}>
        <label>Subject<input name="subject" required maxLength={120} placeholder="Summarize the issue" /></label>
        <div className="support-form-row">
          <label>Category<select name="category"><Options items={categories} /></select></label>
          <label>Related service<select name="service"><Options items={services} /></select></label>
          <label>Priority<select name="priority" defaultValue="normal"><Options items={priorities} /></select></label>
        </div>
        <label>Description<textarea name="description" required rows={5} maxLength={3000} placeholder="What happened? How can we reproduce it?" /></label>
        {formError && <p className="feedback error" role="alert">{formError}</p>}
        <div className="account-actions">
          <button type="button" disabled={!!busy} onClick={() => changeView('list')}>Cancel</button>
          <button className="primary" disabled={!!busy}>{busy === 'support-ticket' ? 'Submitting…' : 'Submit ticket'} <ArrowRight size={16} aria-hidden="true" /></button>
        </div>
      </form>}
      {view === 'ticket' && ticket && <div className="support-ticket-detail">
        <div className="section-head"><h3>{ticket.subject}</h3><Status status={ticket.status} /></div>
        <dl className="support-ticket-meta">
          <div><dt>Ticket ID</dt><dd><code>{ticket.id}</code></dd></div>
          <div><dt>Related service</dt><dd>{services[ticket.service]}</dd></div>
          <div><dt>Category</dt><dd>{categories[ticket.category]}</dd></div>
          <div><dt>Priority</dt><dd>{priorities[ticket.priority]}</dd></div>
          <div><dt>Updated</dt><dd>{formatTime(ticket.updatedAt)}</dd></div>
        </dl>
        <h4>Description</h4><p className="support-ticket-text">{ticket.description}</p>
        {ticket.statusNote && <><h4>Support update</h4><p className="support-ticket-text">{ticket.statusNote}</p></>}
        <div className="account-actions">
          <button type="button" onClick={() => changeView('list')}><ArrowLeft size={16} aria-hidden="true" />Back to tickets</button>
          <button type="button" onClick={() => setRefresh(refresh + 1)}><RefreshCw size={16} aria-hidden="true" />Refresh status</button>
        </div>
      </div>}
    </section>
    <aside className="support-resources" aria-label="Support resources">
      <section className="panel account-card">
        <h2><Activity size={17} aria-hidden="true" /> Service status</h2>
        <div className="support-status"><span>Dockbench API</span><span className={`state${health === 'Online' ? ' good' : ''}`}>{health}</span></div>
      </section>
      <section className="panel account-card">
        <h2><BookOpen size={17} aria-hidden="true" /> Help resources</h2>
        <div className="support-links">
          <button type="button" onClick={onQuickStart}>Quick Start <ArrowRight size={15} aria-hidden="true" /></button>
          <button type="button" onClick={onBilling}>Billing history <ArrowRight size={15} aria-hidden="true" /></button>
        </div>
      </section>
    </aside>
  </div>
}
