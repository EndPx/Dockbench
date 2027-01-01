import React, { useEffect, useRef, useState } from 'react'
import { Play, RefreshCw, Square } from 'lucide-react'
import { api } from './api'

export function ManagedHermes() {
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const [routerOpen, setRouterOpen] = useState(false)
  const [routerError, setRouterError] = useState(false)
  const routerMount = useRef(null)
  const routerModule = import.meta.env.VITE_DOCKBENCH_STELLAR_CHAT_MODULE

  useEffect(() => {
    if (!routerOpen || !routerModule) return
    let active = true
    let dispose
    import(/* @vite-ignore */ routerModule).then(({ mountHermesRouterConnection }) => {
      if (active && routerMount.current) dispose = mountHermesRouterConnection(routerMount.current)
    }).catch(() => { if (active) setRouterError(true) })
    return () => { active = false; dispose?.() }
  }, [routerOpen, routerModule])

  useEffect(() => {
    const controller = new AbortController()
    api('/apps/hermes', { signal: controller.signal }).then(setStatus).catch(() => {})
    return () => controller.abort()
  }, [])

  async function update(action) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      setStatus(await (action
        ? api('/apps/hermes/' + action, { method: 'POST' })
        : api('/apps/hermes')))
    } catch (problem) {
      setError(problem.message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  if (!status?.available) return null
  return <section className="panel app-configuration" aria-label="Managed Hermes pilot">
    <div className="app-template-heading">
      <h2>Hermes pilot</h2>
      <span className={status.running ? 'state good' : 'state'} role="status">
        {busy ? 'Checking…' : !status.reachable ? 'Host unavailable' : status.running ? 'Running' : 'Stopped'}
      </span>
    </div>
    <p>Start Hermes on the private host. Configuration and sessions remain in the same Docker volume when you stop or redeploy.</p>
    <div className="stellar-chat-actions">
      {status.reachable && (status.running
        ? <button type="button" disabled={busy} onClick={() => update('stop')}><Square size={15} aria-hidden="true" />Stop Hermes</button>
        : <button className="primary" type="button" disabled={busy} onClick={() => update('start')}><Play size={15} aria-hidden="true" />Deploy Hermes</button>)}
      <button type="button" disabled={busy} onClick={() => update()}><RefreshCw size={15} aria-hidden="true" />Check status</button>
    </div>
    {error && <p className="feedback error" role="alert">{error}</p>}
    <p>Use the private host terminal to chat with the agent.</p>
    {routerModule && <button type="button" aria-expanded={routerOpen} onClick={() => { setRouterError(false); setRouterOpen(value => !value) }}>AI Router connection</button>}
    {routerOpen && <div ref={routerMount} />}
    {routerError && <p role="alert" className="feedback error">The AI Router form could not load. Refresh Apps to retry.</p>}
  </section>
}
