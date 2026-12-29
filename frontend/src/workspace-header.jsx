import React, { useEffect, useRef, useState } from 'react'
import { Check, Droplet, LogOut, Monitor, Moon, Settings, Sun, UserRound } from 'lucide-react'

const themes = [
  ['system', 'System', Monitor],
  ['light', 'Light', Sun],
  ['dark', 'Dark', Moon],
]

export function WorkspaceHeaderMenus({ faucetEnabled, theme, onThemeChange, email, privyLink, busy, onSettings, onSignOut }) {
  const [open, setOpen] = useState(null)
  const faucet = useRef(null)
  const faucetTrigger = useRef(null)
  const [showFaucet, setShowFaucet] = useState(false)
  const controls = useRef(null)
  const themeTrigger = useRef(null)
  const accountTrigger = useRef(null)
  const ThemeIcon = themes.find(([value]) => value === theme)[2]

  useEffect(() => {
    if (!open) return
    const dismissOutside = (event) => {
      if (!controls.current?.contains(event.target)) setOpen(null)
    }
    const dismissWithEscape = (event) => {
      if (event.key !== 'Escape') return
      setOpen(null)
      const trigger = open === 'theme' ? themeTrigger : accountTrigger
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('focusin', dismissOutside)
    document.addEventListener('keydown', dismissWithEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('focusin', dismissOutside)
      document.removeEventListener('keydown', dismissWithEscape)
    }
  }, [open])

  return <div className="workspace-header-menus" ref={controls}>
    {faucetEnabled && <>
      <button ref={faucetTrigger} className="workspace-faucet-button" type="button" aria-haspopup="dialog" onClick={() => {
        setOpen(null)
        setShowFaucet(true)
        faucet.current.showModal()
      }}><Droplet size={16} aria-hidden="true" />Faucet</button>
      <dialog ref={faucet} className="workspace-faucet-dialog" aria-labelledby="workspace-faucet-title" onClose={() => {
        setShowFaucet(false)
        faucetTrigger.current?.focus()
      }}>
        <header><h2 id="workspace-faucet-title">Stellar Testnet Faucet</h2>
          <button type="button" onClick={() => faucet.current.close()}>Close</button>
        </header>
        {showFaucet && <iframe title="Dockbench Testnet wallet funding" src={`/pay-per-token/?view=faucet&theme=${theme}`} />}
      </dialog>
    </>}

    <div className="header-disclosure">
      <button ref={themeTrigger} type="button" className="icon-button" aria-label="Theme" title="Theme"
        aria-expanded={open === 'theme'} aria-controls="workspace-theme-options" onClick={() => setOpen(open === 'theme' ? null : 'theme')}>
        <ThemeIcon size={18} aria-hidden="true" />
      </button>
      <div id="workspace-theme-options" className="header-popover theme-options" hidden={open !== 'theme'}>
        {themes.map(([value, label, Icon]) => <button key={value} type="button" aria-pressed={theme === value} onClick={() => {
          onThemeChange(value)
          setOpen(null)
          themeTrigger.current?.focus()
        }}>
          <Icon size={16} aria-hidden="true" />{label}{theme === value && <Check className="theme-check" size={15} aria-hidden="true" />}
        </button>)}
      </div>
    </div>
    {email && <div className="header-disclosure">
      <button ref={accountTrigger} type="button" className="account-trigger" aria-label="User account" title="User account"
        aria-expanded={open === 'account'} aria-controls="workspace-account-options" onClick={() => setOpen(open === 'account' ? null : 'account')}>
        <span className="account-avatar"><UserRound size={17} aria-hidden="true" /></span><span>User</span>
      </button>
      <div id="workspace-account-options" className="header-popover account-options" hidden={open !== 'account'}>
        <div className="account-details"><strong>User</strong><small>{email}</small></div>
        <button type="button" onClick={() => { setOpen(null); onSettings() }}><Settings size={16} aria-hidden="true" />Settings</button>
        {privyLink && <a href={'/pay-per-token/?view=link&theme=' + theme}>Link Privy</a>}
        <button type="button" className="account-sign-out" disabled={!!busy} onClick={() => { setOpen(null); onSignOut() }}><LogOut size={16} aria-hidden="true" />Log out</button>
      </div>
    </div>}
  </div>
}
