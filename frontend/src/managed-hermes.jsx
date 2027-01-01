import React, { useEffect, useRef, useState } from 'react'
import { Play, RefreshCw, Square } from 'lucide-react'
import { api } from './api'
import { LoadingRows } from './dashboard-skeleton'
import './hermes-chat.css'

export function useManagedHermes(enabled) {
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(enabled)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setLoading(true)
    api('/apps/hermes', { signal: controller.signal }).then(status => {
      if (!controller.signal.aborted) setStatus(status)
    }).catch(() => {}).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [enabled])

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
      setLoading(false)
    }
  }

  const state = busy ? 'checking' : !status?.reachable ? 'unavailable' : status.running ? 'running' : 'stopped'
  return { status, state, busy, error, loading, update }
}

export function ManagedHermes({ status, busy, error, update }) {
  const [routerOpen, setRouterOpen] = useState(false)
  const [routerError, setRouterError] = useState(false)
  const [routerLoading, setRouterLoading] = useState(false)
  const routerMount = useRef(null)
  const routerModule = import.meta.env.VITE_DOCKBENCH_STELLAR_CHAT_MODULE
  const [chatOpen, setChatOpen] = useState(false)
  const [chatMounted, setChatMounted] = useState(false)
  const [chatError, setChatError] = useState(false)
  const [chatModule, setChatModule] = useState(null)
  const chatNode = useRef(null)
  const chatRoot = useRef(null)
  const running = Boolean(status?.running)

  useEffect(() => {
    if (!chatOpen || !routerModule || chatModule) return
    let active = true
    import(/* @vite-ignore */ routerModule).then(module => {
      if (active) {
        setChatModule(module)
        setChatMounted(true)
      }
    }).catch(() => { if (active) setChatError(true) })
    return () => { active = false }
  }, [chatOpen, routerModule, chatModule])

  useEffect(() => {
    if (!chatMounted || !chatNode.current || !chatModule) return
    const instance = chatModule.mountHermesChat(chatNode.current)
    chatRoot.current = instance
    return () => {
      chatRoot.current = null
      instance.unmount()
    }
  }, [chatMounted, chatModule])

  useEffect(() => {
    chatRoot.current?.render({ running })
  }, [chatMounted, chatModule, running])

  useEffect(() => {
    if (!routerOpen || !routerModule) return
    let active = true
    let dispose
    import(/* @vite-ignore */ routerModule).then(({ mountHermesRouterConnection }) => {
      if (active && routerMount.current) dispose = mountHermesRouterConnection(routerMount.current)
    }).catch(() => { if (active) setRouterError(true) }).finally(() => {
      if (active) setRouterLoading(false)
    })
    return () => { active = false; dispose?.() }
  }, [routerOpen, routerModule])

  if (!status?.available) return null
  return <section className="panel app-configuration hermes-service" aria-label="Managed Hermes pilot">
    <header className="hermes-service-header">
      <div>
        <h2>Hermes pilot</h2>
        <p>Chat on your private Hermes deployment. Conversations are saved when you stop it.</p>
      </div>
      <span className={status.running ? 'state good' : 'state'} role="status">
        {busy ? 'Checking…' : !status.reachable ? 'Host unavailable' : status.running ? 'Running' : 'Stopped'}
      </span>
    </header>
    <div className="hermes-service-actions">
      {status.reachable && (status.running
        ? <button type="button" disabled={busy} onClick={() => update('stop')}><Square size={15} aria-hidden="true" />Stop Hermes</button>
        : <button className="primary" type="button" disabled={busy} onClick={() => update('start')}><Play size={15} aria-hidden="true" />Deploy Hermes</button>)}
      {routerModule && <button className={running ? 'primary' : undefined} type="button" aria-expanded={chatOpen}
        aria-controls="hermes-chat-panel" onClick={() => { setChatError(false); setChatOpen(value => !value) }}>Hermes chat</button>}
      <button type="button" disabled={busy} onClick={() => update()}><RefreshCw size={15} aria-hidden="true" />Check status</button>
      {routerModule && <button className="hermes-settings-toggle" type="button" aria-expanded={routerOpen}
        aria-controls="hermes-router-panel" onClick={() => {
          setRouterError(false)
          setRouterLoading(!routerOpen)
          setRouterOpen(!routerOpen)
        }}>AI Router settings</button>}
    </div>
    {error && <p className="feedback error" role="alert">{error}</p>}
    <div id="hermes-chat-panel" hidden={!chatOpen}>
      {chatMounted && <div ref={chatNode} />}
      {chatOpen && !chatMounted && !chatError && <LoadingRows label="Opening Hermes chat…" rows={3} />}
      {chatError && <p role="alert" className="feedback error">Could not open Hermes chat. Close it and try again.</p>}
    </div>
    <div id="hermes-router-panel" hidden={!routerOpen}>
      {routerOpen && <div ref={routerMount} />}
      {routerOpen && routerLoading && <LoadingRows label="Opening AI Router settings…" rows={2} />}
      {routerError && <p role="alert" className="feedback error">Could not open AI Router settings. Close it and try again.</p>}
    </div>
  </section>
}
