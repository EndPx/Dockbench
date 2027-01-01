import React, { useEffect, useRef, useState } from 'react'
import { Droplet } from 'lucide-react'
import { KeyDialog } from './api-key-dialogs'
import { LoadingRows } from './dashboard-skeleton'
import { stellarChatModule } from './stellar-chat-mount'

export function FaucetDialog({ close, onWalletChange }) {
  const container = useRef(null)
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState('loading')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const node = container.current
    let disposed = false
    let unmount
    import(/* @vite-ignore */ stellarChatModule).then(module => {
      if (disposed) return
      unmount = module.mountStellarFaucet(node, { onBusyChange: setBusy, onWalletChange })
      setPhase('ready')
    }).catch(() => {
      if (!disposed) setPhase('error')
    })
    return () => {
      disposed = true
      if (unmount) queueMicrotask(unmount)
    }
  }, [attempt, onWalletChange])

  return <KeyDialog title="Stellar Testnet Faucet" className="dbx-faucet-dialog" close={close} canClose={!busy}
    headerMark={<span className="dbx-wallet-icon"><Droplet size={20} aria-hidden="true" /></span>}>
    {phase === 'loading' && <div className="dbx-dialog-body"><LoadingRows label="Loading Faucet…" rows={2} /></div>}
    {phase === 'error' && <div className="dbx-dialog-body">
      <p className="feedback error" role="alert">Faucet could not load.</p>
      <button type="button" onClick={() => { setPhase('loading'); setAttempt(value => value + 1) }}>Try again</button>
    </div>}
    <div ref={container} />
  </KeyDialog>
}
