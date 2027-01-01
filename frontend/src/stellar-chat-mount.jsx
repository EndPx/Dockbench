import React, { useEffect, useRef, useState } from 'react'
import './stellar-chat.css'
import { HostingSkeleton, LoadingRows } from './dashboard-skeleton'

export const stellarChatModule = import.meta.env.VITE_DOCKBENCH_STELLAR_CHAT_MODULE

export function StellarChatMount({ history = false, hosting = false }) {
  const container = useRef(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const node = container.current
    setLoading(true)
    setFailed(false)
    const guard = new AbortController()
    let dispose

    async function init() {
      if (hosting) {
        const gate = await fetch('/api/hosting/stellar/config', { credentials: 'same-origin', cache: 'no-store', signal: guard.signal })
        if (gate.status === 401 || gate.status === 403 || gate.status === 404) return
        if (!gate.ok) throw new Error('Container Hosting unavailable')
      }
      const module = await import(/* @vite-ignore */ stellarChatModule)
      const mount = hosting
        ? (history ? module.mountStellarHostingHistory : module.mountStellarHosting)
        : (history ? module.mountStellarHistory : module.mountStellarChat)
      if (!guard.signal.aborted) dispose = mount(node)
    }
    init().catch(() => {
      if (!guard.signal.aborted) setFailed(true)
    }).finally(() => {
      if (!guard.signal.aborted) setLoading(false)
    })
    return () => {
      guard.abort()
      if (dispose) queueMicrotask(dispose)
    }
  }, [history, hosting])

  if (hosting && !history) {
    return <div className="stellar-hosting-mount">
      {failed && <p role="alert">Container Hosting is temporarily unavailable.</p>}
      {loading && <HostingSkeleton />}
      <div ref={container} hidden={loading} />
    </div>
  }

  return <>
    {failed && <p role="alert">{hosting ? "Container Hosting is temporarily unavailable." : "Stellar Testnet is temporarily unavailable."}</p>}
    {loading && <LoadingRows label={history ? 'Loading settlements…' : 'Loading Chat…'} />}
    <div ref={container} className={hosting ? 'stellar-mount stellar-hosting-mount' : 'stellar-mount'} />
  </>
}
