import React, { useEffect, useState } from 'react'
import { Activity, ChevronLeft, ChevronRight, Ellipsis, KeyRound, Plus } from 'lucide-react'
import { api } from './api'
import { KeyCreated, KeyDialog, KeyForm } from './api-key-dialogs'
import { RowsPerPage } from './data-controls'

const time = value => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const credits = value => (Number(value ?? 0) / 10_000_000).toFixed(7).replace(/\.?0+$/, '')
const titleFor = key => key.revokedAt ? 'Revoked' : key.disabledAt ? 'Disabled' : 'Active'

function KeyUsage({ record, close }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  useEffect(() => {
    const controller = new AbortController()
    setData(null)
    setError('')
    const query = new URLSearchParams({ view: 'hours', days: '30', page, limit: '20', keyId: record.id })
    api('/ai/usage?' + query, { signal: controller.signal }).then(setData).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [record.id, page])
  return <KeyDialog title="Usage details" close={close} wide className="dbx-key-usage-dialog">
    <div className="dbx-dialog-body">
      <p><strong>{record.name}</strong> <code>{record.masked}</code> · Last 30 days</p>
      {error && <p role="alert">{error}</p>}
      {!error && !data && <p role="status">Loading usage…</p>}
      {data?.items.length === 0 && <div className="dbx-report-empty">
        <Activity size={23} aria-hidden="true" /><strong>No usage recorded</strong>
        <p>Completed requests billed to this key will appear here.</p>
      </div>}
      {!!data?.items.length && <div className="ai-table"><table aria-label="Hourly key usage">
        <thead><tr><th>Hour</th><th>Model</th><th>Requests</th><th>Input</th><th>Output</th><th>Credits used</th></tr></thead>
        <tbody>{data.items.map(item => <tr key={item.hour + item.model}><td>{time(item.hour)}</td><td>{item.model}</td><td>{item.requests}</td><td>{item.input}</td><td>{item.output}</td><td>{credits(item.costSubcredits)}</td></tr>)}</tbody>
      </table></div>}
      {(page > 1 || data?.hasMore) && <nav className="dbx-data-pagination" aria-label="Key usage pages">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page}</span><button type="button" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>Next</button>
      </nav>}
    </div>
  </KeyDialog>
}

export function APIKeys({ models, balance, createOpen, onCreate, onCancel, onPlayground, onGuides }) {
  const [keys, setKeys] = useState(null)
  const [error, setError] = useState('')
  const [revealed, setRevealed] = useState(null)
  const [edit, setEdit] = useState(null)
  const [usage, setUsage] = useState(null)
  const [revoke, setRevoke] = useState(null)
  const [selected, setSelected] = useState([])
  const [revokeBusy, setRevokeBusy] = useState(false)
  const [sort, setSort] = useState('created')
  const [size, setSize] = useState(10)
  const [page, setPage] = useState(1)
  const enabled = models.length > 0
  useEffect(() => {
    const controller = new AbortController()
    api('/ai/keys', { signal: controller.signal }).then(({ keys }) => setKeys(keys)).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [])
  const sorted = [...(keys ?? [])].sort((a, b) => sort === 'spend'
    ? (b.spentSubcredits ?? 0) - (a.spentSubcredits ?? 0)
    : Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const pages = Math.max(1, Math.ceil(sorted.length / size))
  const visible = sorted.slice((page - 1) * size, page * size)
  const visibleIds = visible.filter(key => !key.revokedAt).map(key => key.id)
  const allSelected = visibleIds.length > 0 && visibleIds.every(id => selected.includes(id))
  const selectedKeys = sorted.filter(key => selected.includes(key.id) && !key.revokedAt)
  const togglePage = () => setSelected(ids => allSelected
    ? ids.filter(id => !visibleIds.includes(id)) : [...new Set([...ids, ...visibleIds])])
  const toggleKey = id => setSelected(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id])
  const changeSort = value => { setSort(value); setPage(1) }
  const replaceKey = next => setKeys(items => items.map(item => item.id === next.id ? next : item))
  async function revokeKey() {
    if (revokeBusy) return
    setRevokeBusy(true)
    setError('')
    try {
      const results = await Promise.allSettled(revoke.map(key => api('/ai/keys/' + encodeURIComponent(key.id) + '/revoke', { method: 'POST' })))
      const done = new Set(revoke.filter((_, index) => results[index].status === 'fulfilled').map(key => key.id))
      const revokedAt = new Date().toISOString()
      setKeys(items => items.map(key => done.has(key.id) ? { ...key, revokedAt } : key))
      setSelected(ids => ids.filter(id => !done.has(id)))
      const remaining = revoke.filter(key => !done.has(key.id))
      setRevoke(remaining.length ? remaining : null)
      if (remaining.length) setError('Some keys could not be revoked. Retry the remaining keys.')
    } catch (failure) { setError(failure.message) }
    finally { setRevokeBusy(false) }
  }
  return <section className="ai-panel dbx-key-panel" aria-labelledby="api-keys-list">
    <div className="section-head"><h2 id="api-keys-list">API keys</h2>
      <button className="primary" type="button" onClick={onCreate} disabled={!enabled || !keys}><Plus size={16} aria-hidden="true" />Create key</button></div>
    {error && !revoke && <p role="alert">{error}</p>}
    {!keys && !error && <p role="status">Loading keys…</p>}
    {keys?.length === 0 && <div className="dbx-report-empty"><KeyRound size={22} aria-hidden="true" /><strong>No API keys yet</strong></div>}
    {!!visible.length && <>
      {selectedKeys.length > 0 && <div className="dbx-key-selection"><span>{selectedKeys.length} selected</span>
        <button type="button" onClick={() => { setError(''); setRevoke(selectedKeys) }}>Revoke selected</button>
        <button type="button" onClick={() => setSelected([])}>Clear selection</button></div>}
      <div className="ai-table dbx-key-table" tabIndex={0}><table aria-label="Account API keys">
        <thead><tr><th scope="col" className="dbx-key-checkbox"><input type="checkbox" aria-label="Select keys on this page" checked={allSelected} disabled={!visibleIds.length} onChange={togglePage} /></th><th scope="col">API key</th><th scope="col">Status</th>
          <th scope="col" aria-sort={sort === 'spend' ? 'descending' : undefined}><button type="button" onClick={() => changeSort('spend')}>Spend / limit</button></th>
          <th scope="col" aria-sort={sort === 'created' ? 'descending' : undefined}><button type="button" onClick={() => changeSort('created')}>Created</button></th>
          <th scope="col">Last used</th><th scope="col">Actions</th></tr></thead>
        <tbody>{visible.map(key => <tr key={key.id} data-selected={selected.includes(key.id)}>
          <td className="dbx-key-checkbox"><input type="checkbox" aria-label={'Select ' + key.name} checked={selected.includes(key.id)}
            disabled={!!key.revokedAt} onChange={() => toggleKey(key.id)} /></td>
          <th scope="row"><strong>{key.name}</strong><code>{key.masked}</code></th>
          <td><span className={'dbx-key-status ' + (titleFor(key) === 'Active' ? 'active' : '')}>{titleFor(key)}</span></td>
          <td><strong>{credits(key.spentSubcredits)}</strong> / {key.budgetSubcredits == null ? 'No limit' : credits(key.budgetSubcredits)} credits</td>
          <td>{time(key.createdAt)}</td><td>{key.lastUsedAt ? time(key.lastUsedAt) : 'Never'}</td>
          <td><div className="dbx-key-row-actions">
            <button type="button" onClick={() => setUsage(key)}>Usage</button>
            {!key.revokedAt && <><button type="button" onClick={() => setEdit(key)}>Edit</button>
              <details className="dbx-key-menu"><summary aria-label={'More actions for ' + key.name}><Ellipsis size={18} aria-hidden="true" /></summary>
                <button type="button" onClick={event => { event.currentTarget.closest('details').open = false; setRevoke([key]); setError('') }}>Revoke key</button></details></>}
          </div></td>
        </tr>)}</tbody>
      </table></div>
      <nav className="dbx-data-pagination" aria-label="API key pages">
        <span>{(page - 1) * size + 1}–{Math.min(page * size, sorted.length)} of {sorted.length}</span>
        <RowsPerPage value={size} onChange={value => { setSize(value); setPage(1) }} />
        <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
        <span>{page} / {pages}</span><button type="button" aria-label="Next page" disabled={page === pages} onClick={() => setPage(page + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
      </nav>
    </>}
    {createOpen && enabled && <KeyForm balance={balance} close={onCancel} saved={result => {
      setKeys(items => [result.key, ...(items ?? [])])
      setRevealed({ secret: result.secret, name: result.key.name })
      setSort('created')
      setPage(1)
      onCancel()
    }} />}
    {edit && <KeyForm key={edit.id} keyRecord={edit} balance={balance} close={() => setEdit(null)} saved={(_, key) => { replaceKey(key); setEdit(null) }} />}
    {usage && <KeyUsage record={usage} close={() => setUsage(null)} />}
    {revoke && <KeyDialog title="Revoke API key" close={() => setRevoke(null)} canClose={!revokeBusy}>
      <div className="dbx-dialog-body"><p><strong>{revoke.length === 1 ? revoke[0].name : revoke.length + ' API keys'}</strong> will lose access. Usage history stays available.</p>
        {error && <p role="alert">{error}</p>}</div>
      <div className="dbx-dialog-actions"><button type="button" disabled={revokeBusy} onClick={() => setRevoke(null)}>Cancel</button>
        <button type="button" disabled={revokeBusy} onClick={revokeKey}>Revoke key</button></div>
    </KeyDialog>}
    {revealed && <KeyCreated {...revealed} close={() => setRevealed(null)} onPlayground={onPlayground} onGuides={onGuides} />}
  </section>
}
