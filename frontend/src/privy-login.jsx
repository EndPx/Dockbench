import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PrivyProvider, useLoginWithEmail, usePrivy } from '@privy-io/react-auth'
import { api } from './api'

function EmailLogin() {
  const { ready, authenticated, getAccessToken } = usePrivy()
  const { sendCode, loginWithCode } = useLoginWithEmail()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [verified, setVerified] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const locking = useRef(false)
  const codeField = useRef(null)

  useEffect(() => {
    if (sent) codeField.current?.focus()
  }, [sent])

  async function exchange() {
    setStatus('Opening your Dockbench dashboard?')
    const token = await getAccessToken()
    if (!token) throw new Error('Your Privy session expired. Reload to sign in again.')
    const response = await fetch('/api/auth/privy/session', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token },
      credentials: 'same-origin', signal: AbortSignal.timeout(20000),
    })
    if (!response.ok) {
      const result = await response.json().catch(() => null)
      throw new Error(result?.error || 'Could not start your Dockbench session. Try again.')
    }
    const session = await api('/session', { signal: AbortSignal.timeout(12000) })
    if (!session?.user) throw new Error('Dockbench could not confirm your session. Retry to continue.')
    window.location.replace('/dashboard')
  }

  async function submit(event) {
    event.preventDefault()
    if (!ready || locking.current) return
    locking.current = true
    setError('')
    try {
      if (verified || authenticated) {
        await exchange()
        return
      }
      if (!sent) {
        setStatus('Sending a verification code?')
        await sendCode({ email: email.trim(), disableSignup: false })
        setSent(true)
        setStatus('')
        return
      }
      setStatus('Verifying your code?')
      await loginWithCode({ code: code.trim() })
      setVerified(true)
      await exchange()
    } catch (failure) {
      setError(failure.name === 'TimeoutError' ? 'The request timed out. Try again.' : failure.message || 'Sign-in could not be completed. Try again.')
      locking.current = false
      setStatus('')
    } finally {
      locking.current = false
    }
  }

  return <form onSubmit={submit} aria-busy={!!status}>
    {!(verified || authenticated) && <>
      {sent ? <label>Verification code
        <span className="submission-auth-input"><input ref={codeField} required inputMode="numeric" autoComplete="one-time-code"
          value={code} onChange={event => setCode(event.target.value)} disabled={!!status} /></span>
      </label> : <label>Email address
        <span className="submission-auth-input"><input required type="email" autoComplete="email" maxLength={254}
          placeholder="you@example.com" value={email} onChange={event => setEmail(event.target.value)} disabled={!!status} /></span>
      </label>}
      {sent && <p className="auth-code-note">Code sent to {email.trim()}.</p>}
    </>}
    <button className="primary" disabled={!ready || !!status}>
      {verified || authenticated ? (error ? 'Retry dashboard sign-in' : 'Continue with Privy') : sent ? 'Verify and sign in' : 'Continue with Privy'}
    </button>
    {sent && !(verified || authenticated) && <button type="button" className="submission-auth-back" disabled={!!status} onClick={() => {
      setSent(false)
      setCode('')
      setError('')
    }}>Use a different email or resend</button>}
    {(!ready || status) && <p role="status" className="auth-code-note">{status || 'Loading Privy?'}</p>}
    {error && <p role="alert" className="auth-login-error">{error}</p>}
  </form>
}

export function mountPrivyLogin(node) {
  const root = createRoot(node)
  root.render(<PrivyProvider appId="cmy6uwfqp00hp0il6z614hlcc" config={{ loginMethods: ['email'] }}><EmailLogin /></PrivyProvider>)
  return () => root.unmount()
}
