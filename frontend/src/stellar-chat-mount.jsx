import React, { useEffect, useRef, useState } from 'react'
import './stellar-chat.css'

export const stellarChatModule = import.meta.env.VITE_DOCKBENCH_STELLAR_CHAT_MODULE

export function StellarChatMount({ history = false, hosting = false }) {
  const container = useRef(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const node = container.current
    let open = true
    let dispose
    import(/* @vite-ignore */ stellarChatModule).then((module) => {
      const mount = hosting
        ? (history ? module.mountStellarHostingHistory : module.mountStellarHosting)
        : (history ? module.mountStellarHistory : module.mountStellarChat)
      if (open) dispose = mount(node)
    }).catch(() => {
      if (open) setFailed(true)
    })
    return () => {
      open = false
      if (dispose) queueMicrotask(dispose)
    }
  }, [history, hosting])

  return failed ? <p role="alert">Stellar Testnet is temporarily unavailable.</p> : <div ref={container} />
}
