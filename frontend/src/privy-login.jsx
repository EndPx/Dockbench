import './privy-browser-runtime'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PrivyProvider, useLogin, usePrivy } from '@privy-io/react-auth'
import { api } from './api'

const loginConfig = {
  loginMethods: ['email', 'google', 'wallet'],
  appearance: {
    theme: 'dark',
    accentColor: '#a6b8ff',
    walletChainType: 'ethereum-only',
    walletList: ['metamask', 'coinbase_wallet', 'rainbow', 'detected_ethereum_wallets', 'wallet_connect_qr'],
  },
}

function PrivyLogin({ autoOpen }) {
  const { ready, authenticated, getAccessToken, logout } = usePrivy()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const openedOnLoad = useRef(false)
  const automaticAttempt = useRef(false)
  const pending = useRef(false)

  const exchange = useCallback(async () => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setConflict(false)
    setError('')
    try {
      const token = await getAccessToken()
      if (!token) throw new Error('Your Privy session expired. Sign in and try again.')
      const response = await fetch('/api/auth/privy/session', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        credentials: 'same-origin',
        signal: AbortSignal.timeout(20000),
      })
      if (!response.ok) {
        setConflict(response.status === 409)
        const result = await response.json().catch(() => null)
        throw new Error(result?.error || 'Could not start your Dockbench session. Try again.')
      }
      const session = await api('/session', { signal: AbortSignal.timeout(12000) })
      if (!session?.user) throw new Error('Dockbench could not confirm your session. Try again.')
      window.location.replace('/dashboard')
    } catch (failure) {
      setError(failure.name === 'TimeoutError' ? 'The request timed out. Try again.' : failure.message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }, [getAccessToken])

  const { login } = useLogin({
    onError: (failure) => {
      if (failure !== 'exited_auth_flow') setError('Privy sign-in could not be completed. Try again.')
    },
  })

  useEffect(() => {
    if (!authenticated) {
      automaticAttempt.current = false
      return
    }
    if (ready && !automaticAttempt.current) {
      automaticAttempt.current = true
      void exchange()
    }
  }, [ready, authenticated, exchange])

  useEffect(() => {
    if (!autoOpen || !ready || authenticated || openedOnLoad.current) return
    openedOnLoad.current = true
    login()
  }, [autoOpen, ready, authenticated, login])

  function signIn(event) {
    event.preventDefault()
    if (!ready || pending.current) return
    setError('')
    if (authenticated) void exchange()
    else login()
  }

  async function switchAccount() {
    setError('')
    try {
      await logout()
    } catch {
      setError('Could not reset the Privy session. Try again.')
    }
  }

  return <form onSubmit={signIn} aria-busy={busy || !ready}>
    <button className="primary" disabled={!ready || busy}>
      {busy ? 'Opening dashboard…' : authenticated && error ? 'Retry dashboard sign-in' : 'Continue with Privy'}
    </button>
    {!ready && <p role="status" className="auth-code-note">Loading Privy…</p>}
    {error && <p role="alert" className="auth-login-error">{error}</p>}
    {conflict && <a href="/login?legacy=1">Sign in to your existing account</a>}
    {authenticated && error && <button type="button" className="submission-auth-back" disabled={busy} onClick={switchAccount}>
      Choose another sign-in method
    </button>}
  </form>
}

export function mountPrivyLogin(node, { autoOpen = false } = {}) {
  const root = createRoot(node)
  root.render(<PrivyProvider appId="cmy6uwfqp00hp0il6z614hlcc" config={loginConfig}><PrivyLogin autoOpen={autoOpen} /></PrivyProvider>)
  return () => root.unmount()
}
