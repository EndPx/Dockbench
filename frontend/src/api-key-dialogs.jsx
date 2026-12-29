import React, { useEffect, useRef, useState } from 'react'
import { Check, CircleCheck, Copy, Download, FlaskConical, Grid2X2, X } from 'lucide-react'
import { api } from './api'

export function downloadCSV(filename, rows) {
  const cell = (value) => {
    const text = String(value ?? '')
    const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const url = URL.createObjectURL(new Blob([rows.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function KeyDialog({ title, children, close, canClose = true, wide = false, className = '', headerMark }) {
  const node = useRef(null)
  useEffect(() => { node.current.showModal() }, [])
  return <dialog ref={node} className={`dbx-key-dialog ${wide ? 'dbx-key-dialog-wide' : ''} ${className}`}
    aria-label={title} onCancel={event => { event.preventDefault(); if (canClose) close() }}>
    <header className="dbx-dialog-head">{headerMark}<h2>{title}</h2>
      <button type="button" aria-label="Close dialog" className="dbx-dialog-close" onClick={close} disabled={!canClose}><X size={18} aria-hidden="true" /></button>
    </header>
    {children}
  </dialog>
}

const showCredits = amount => (Number(amount ?? 0) / 10_000_000).toFixed(7).replace(/\.?0+$/, '')

export function KeyForm({ keyRecord, balance, close, saved }) {
  const [name, setName] = useState(keyRecord?.name ?? '')
  const [limit, setLimit] = useState(keyRecord?.budgetSubcredits == null ? '' : showCredits(keyRecord.budgetSubcredits))
  const [enabled, setEnabled] = useState(!keyRecord?.disabledAt)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const submit = async event => {
    event.preventDefault()
    if (lock.current) return
    setError('')
    const [whole, fraction = ''] = limit.trim().replace(',', '.').split('.')
    const amount = limit.trim() ? Number(whole + fraction.padEnd(7, '0')) : null
    if (amount != null && (!Number.isSafeInteger(amount) || amount <= 0)) {
      setError('Enter a positive limit in sandbox credits or leave it blank.')
      return
    }
    lock.current = true
    setBusy(true)
    try {
      const body = { name: name.trim(), budgetSubcredits: amount }
      if (keyRecord) body.enabled = enabled
      const path = keyRecord ? '/ai/keys/' + encodeURIComponent(keyRecord.id) + '/edit' : '/ai/keys'
      const result = await api(path, { method: 'POST', body })
      await saved(result, keyRecord ? { ...keyRecord, name: body.name, budgetSubcredits: amount, disabledAt: enabled ? null : new Date().toISOString() } : null)
    } catch (failure) {
      setError(failure.message)
    } finally { lock.current = false; setBusy(false) }
  }
  return <KeyDialog title={keyRecord ? 'Edit API key' : 'Create new API key'} close={close} canClose={!busy}>
    <form onSubmit={submit}>
      <div className="dbx-dialog-body">
        <label>Key name<input value={name} onChange={event => setName(event.target.value)} required maxLength={80} placeholder="Production API key" autoFocus /></label>
        <label>Limit (optional)<input value={limit} onChange={event => setLimit(event.target.value)}
          inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,7})?" maxLength={17} placeholder="No key limit" /><small>In sandbox credits</small></label>
        {keyRecord && <label className="dbx-key-switch">Enabled <input type="checkbox" role="switch" checked={enabled} onChange={event => setEnabled(event.target.checked)} /></label>}
        <div className="dbx-credit-box"><span>Current sandbox balance</span><strong>{balance} credits</strong></div>
        {error && <p className="feedback error" role="alert">{error}</p>}
      </div>
      <footer className="dbx-dialog-actions">
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className="primary" disabled={busy || !name.trim()}>{busy ? 'Saving…' : keyRecord ? 'Update key' : 'Create key'}</button>
      </footer>
    </form>
  </KeyDialog>
}

export function KeyCreated({ secret, name, close, onPlayground, onGuides }) {
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const input = useRef(null)
  const finish = action => { close(); action?.() }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      setCopyFailed(false)
    } catch {
      input.current.focus()
      input.current.select()
      setCopyFailed(true)
    }
  }
  return <KeyDialog title="API key created" className="dbx-key-created" close={close} canClose={copied}
    headerMark={<div className="dbx-key-success"><CircleCheck aria-hidden="true" size={26} /></div>}>
    <div className="dbx-dialog-body">
      <p>Copy your API key before continuing. You can only see it once.</p>
      <label>Your API key
        <span className="dbx-key-secret">
          <input ref={input} aria-label="New API key" value={secret} spellCheck={false} readOnly autoComplete="off"
            onCopy={event => { if (event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === secret.length) {
              setCopied(true)
              setCopyFailed(false)
            } }} />
          <button type="button" aria-label={copied ? 'Copy key again' : 'Copy key'} onClick={copy} title="Copy API key">
            {copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
          </button>
        </span>
      </label>
      <div className="dbx-key-next">
        <button className="primary" type="button" disabled={!copied} onClick={() => finish(onPlayground)}><FlaskConical size={16} aria-hidden="true" />Go to Playground</button>
        <button type="button" disabled={!copied} onClick={() => finish(onGuides)}><Grid2X2 size={16} aria-hidden="true" />View integration guides</button>
        <div className="dbx-dialog-actions">
          <button type="button" onClick={() => downloadCSV('dockbench-api-key.csv', [['Name', 'API key'], [name, secret]])}><Download size={16} aria-hidden="true" />Download CSV</button>
          <button type="button" disabled={!copied} onClick={close}><X size={16} aria-hidden="true" />Close</button>
        </div>
      </div>
      <small role="status">{copied ? 'Key copied. You can continue.' : copyFailed ? 'Copy the selected key using your keyboard.' : 'Copy the key to continue.'}</small>
    </div>
  </KeyDialog>
}
