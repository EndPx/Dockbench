import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, RefreshCw } from 'lucide-react'
import { useLoginWithEmail, usePrivy } from '@privy-io/react-auth'
import { useCreateWallet, useSignRawHash } from '@privy-io/react-auth/extended-chains'
import { LoadingRows } from './dashboard-skeleton'
import { activateTestnetWallet, approveTestnetTrustline } from './stellar-faucet-actions'
import { stellarAmount, stellarTxLink } from './stellar-payment-state'

export function StellarFaucet({ onBusyChange, onWalletChange }) {
  const { ready, authenticated, getAccessToken } = usePrivy()
  const { createWallet } = useCreateWallet()
  const { signRawHash } = useSignRawHash()
  const { sendCode, loginWithCode } = useLoginWithEmail()
  const [wallet, setWallet] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const requestInFlight = useRef(false)
  const token = useRef(getAccessToken)
  token.current = getAccessToken

  const readWallet = useCallback(async ({ claim = false, signal } = {}) => {
    const bearer = await token.current()
    if (!bearer) throw new Error('Your Privy session expired. Sign in again to use Faucet.')
    const timeout = AbortSignal.timeout(45000)
    const response = await fetch('/api/stellar-qa/faucet', {
      method: claim ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + bearer },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || !data) {
      const detail = typeof data?.error === 'string' ? data.error : data?.error?.message
      throw new Error(detail || 'Faucet could not check your wallet. Try again.')
    }
    if (!signal?.aborted) setWallet(data)
  }, [])

  useEffect(() => {
    if (!ready || !authenticated) return
    const controller = new AbortController()
    readWallet({ signal: controller.signal }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [ready, authenticated, readWallet])

  async function run(label, task, refreshCard = false) {
    if (requestInFlight.current) return
    requestInFlight.current = true
    onBusyChange(true)
    setBusy(label)
    setError('')
    try {
      await task()
    } catch (failure) {
      setError(failure.name === 'TimeoutError' ? 'The request timed out. Check wallet status before retrying.' : failure.message)
    } finally {
      if (refreshCard) onWalletChange()
      requestInFlight.current = false
      onBusyChange(false)
      setBusy('')
    }
  }

  const address = wallet?.address
  const receipt = stellarTxLink(wallet?.claimHash)
  let next
  if (wallet?.noWallet) next = {
    label: 'Create Stellar wallet',
    action: async () => { await createWallet({ chainType: 'stellar' }); await readWallet() },
  }
  else if (address && !wallet.readOnly && !wallet.pending && !receipt && wallet.status !== 'failed') {
    if (!wallet.activated) next = {
      label: 'Activate Testnet wallet',
      action: () => activateTestnetWallet(address, readWallet),
    }
    else if (!wallet.ready) next = {
      label: 'Approve MOCKUSDC trustline',
      action: () => approveTestnetTrustline(address, signRawHash, readWallet),
      detail: 'Approving the trustline uses up to 0.0001 test XLM.',
    }
    else if (wallet.canClaim) next = {
      label: 'Claim 1 MOCKUSDC',
      action: () => readWallet({ claim: true }),
    }
  }

  return <div className="dbx-dialog-body dbx-faucet-body">
    {!ready || (authenticated && !wallet && !error && !busy)
      ? <LoadingRows label={ready ? 'Checking Testnet wallet…' : 'Loading Privy…'} rows={2} />
      : null}
    {ready && !authenticated && <form className="dbx-faucet-form" onSubmit={event => {
      event.preventDefault()
      run(codeSent ? 'Signing in…' : 'Sending code…', async () => {
        if (codeSent) await loginWithCode({ code })
        else { await sendCode({ email: email.trim() }); setCodeSent(true) }
      })
    }}>
      <p>Connect Privy to manage your Stellar Testnet wallet.</p>
      <label>Email<input type="email" autoComplete="email" value={email} required disabled={!!busy || codeSent}
        onChange={event => setEmail(event.target.value)} /></label>
      {codeSent && <label>Verification code<input autoComplete="one-time-code" inputMode="numeric" value={code} required disabled={!!busy}
        onChange={event => setCode(event.target.value)} /></label>}
      <button className="primary" disabled={!!busy}>{codeSent ? 'Sign in' : 'Send sign-in code'}</button>
    </form>}
    {authenticated && address && <>
      <dl className="dbx-wallet-details dbx-faucet-wallet">
        <div><dt>Balance</dt><dd className="dbx-wallet-balance"><strong>{stellarAmount(wallet.balance)}</strong><span>MOCKUSDC</span></dd></div>
        <div><dt>Privy wallet address</dt><dd className="dbx-faucet-address">
          <code>{address}</code>
          <button type="button" aria-label="Copy Stellar wallet address" onClick={async () => {
            try { await navigator.clipboard.writeText(address); setCopyStatus('Address copied.') }
            catch { setCopyStatus('Copy the wallet address from the summary.') }
          }}><Copy size={16} aria-hidden="true" /></button>
        </dd></div>
      </dl>
      {copyStatus && <p className="dbx-faucet-note" role="status">{copyStatus}</p>}
      {wallet.readOnly && !receipt && <p className="dbx-faucet-note">A wallet you control is required to claim MOCKUSDC.</p>}
      {wallet.pending && <p role="status">Claim awaiting Testnet confirmation.</p>}
      {wallet.status === 'failed' && <p className="feedback error" role="alert">Testnet rejected the claim. Contact Dockbench support for reconciliation.</p>}
      {receipt && <div className="dbx-faucet-receipt">
        <p role="status">Claim confirmed on Stellar Testnet.</p>
        {wallet.before !== undefined && wallet.after !== undefined && <p className="dbx-faucet-note">
          {stellarAmount(wallet.before)} → {stellarAmount(wallet.after)} MOCKUSDC
        </p>}
        <a className="button" href={receipt} target="_blank" rel="noopener noreferrer">
          View funding transaction <ExternalLink size={15} aria-hidden="true" />
        </a>
      </div>}
    </>}
    {authenticated && wallet?.noWallet && <p>Create a wallet to fund Chat and Container Hosting on Stellar Testnet.</p>}
    {error && <p className="feedback error" role="alert">{error}</p>}
    {authenticated && (wallet || error) && <div className="dbx-faucet-actions">
      {next && <button type="button" className="primary" disabled={!!busy}
        onClick={() => run(next.label + '…', next.action, true)}>{next.label}</button>}
      <button type="button" disabled={!!busy} onClick={() => run('Checking wallet…', () => readWallet(), true)}>
        <RefreshCw size={15} aria-hidden="true" />Check wallet status
      </button>
    </div>}
    {authenticated && next?.detail && <p className="dbx-faucet-note">{next.detail}</p>}
    {busy && <p className="dbx-faucet-note" role="status">{busy}</p>}
  </div>
}
