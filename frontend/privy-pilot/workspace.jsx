import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PrivyProvider, useLoginWithEmail, usePrivy } from '@privy-io/react-auth'
import { useCreateWallet, useSignRawHash } from '@privy-io/react-auth/extended-chains'
import './workspace.css'

const params = new URLSearchParams(window.location.search)
const faucetView = params.get('view') === 'faucet'
const view = params.get('view')
const internal = ['faucet', 'dashboard', 'link', 'logout', 'mpp'].includes(view)
const dashboardView = ['dashboard', 'link', 'logout'].includes(view)
const theme = params.get('theme')
if ((faucetView || dashboardView) && ['light', 'dark', 'system'].includes(theme)) document.documentElement.dataset.theme = theme
const apiPath = faucetView ? '/api/stellar-qa/faucet' : '/api/stellar-qa/session'
const appId = 'cmy6uwfqp00hp0il6z614hlcc'
const isHash = value => /^[a-f0-9]{64}$/.test(value ?? '')
const amount = value => {
  if (!/^\d+$/.test(String(value ?? ''))) return '—'
  const n = BigInt(value)
  return [n / 10000000n, String(n % 10000000n).padStart(7, '0')].join('.')
}

function Workspace() {
  const { ready, authenticated, getAccessToken, logout } = usePrivy()
  const { sendCode, loginWithCode } = useLoginWithEmail()
  const { createWallet } = useCreateWallet()
  const { signRawHash } = useSignRawHash()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [session, setSession] = useState(null)
  const [message, setMessage] = useState('')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const requestInFlight = useRef(false)
  const lastPrompt = useRef(null)
  const token = useRef(getAccessToken)
  token.current = getAccessToken

  async function protectedRequest(step, payload) {
    const bearer = await token.current()
    if (!bearer) throw new Error('Sign in to continue.')
    const headers = { Authorization: 'Bearer ' + bearer }
    if (payload) {
      headers['Content-Type'] = 'application/json'
      if (step === 'infer') {
        if (lastPrompt.current?.prompt !== payload.prompt) {
          lastPrompt.current = { prompt: payload.prompt, key: crypto.randomUUID() }
        }
        headers['Idempotency-Key'] = lastPrompt.current.key
      }
    }
    const response = await fetch(step && !faucetView ? apiPath + '/' + step : apiPath, {
      method: step ? 'POST' : 'GET',
      headers,
      ...(payload && { body: JSON.stringify(payload) }),
      cache: 'no-store',
    })
    const data = await response.json()
    if (response.status === 403) throw new Error('This account has no Testnet pilot access.')
    if (!response.ok) throw new Error(data.error || 'Request failed (' + response.status + ').')
    setSession(data)
    if (step === 'infer') {
      setPrompt('')
      lastPrompt.current = null
    }
  }

  useEffect(() => {
    if (!dashboardView && ready && authenticated) protectedRequest().catch(error => setMessage(error.message))
    else setSession(null)
  }, [ready, authenticated])

  async function action(run) {
    if (requestInFlight.current) return
    requestInFlight.current = true
    setBusy(true)
    setMessage('')
    try { await run() } catch (error) { setMessage(error.message || 'Could not finish the action.') }
    finally { requestInFlight.current = false; setBusy(false) }
  }

  useEffect(() => {
    if (view !== 'logout' || !ready) return
    action(async () => {
      await fetch('/api/logout', { method: 'POST' }).then(response => {
        if (!response.ok) throw new Error('Could not sign out of Dockbench.')
      })
      if (authenticated) await logout()
      location.replace('/login')
    })
  }, [ready, authenticated])

  async function dashboardSession() {
    const bearer = await token.current()
    if (!bearer) throw new Error('Sign in to continue.')
    const response = await fetch(view === 'link' ? '/api/auth/privy/link' : '/api/auth/privy/session', {
      method: 'POST', headers: { Authorization: 'Bearer ' + bearer },
    })
    if (!response.ok) {
      const result = await response.json()
      throw new Error(result.error || 'Dockbench could not sign you in.')
    }
    location.replace('/dashboard')
  }

  async function activate() {
    const response = await fetch('https://friendbot.stellar.org/?addr=' + encodeURIComponent(session.address), {
      signal: AbortSignal.timeout(25000), redirect: 'error',
    })
    await protectedRequest()
    if (!response.ok) throw new Error('Check wallet status before retrying Testnet activation.')
  }

  async function trustline() {
    const { Asset, Keypair, Networks, Operation, TransactionBuilder, rpc } = await import('@stellar/stellar-sdk')
    const horizon = 'https://horizon-testnet.stellar.org'
    const server = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 8000 })
    if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error('Unexpected Stellar network.')
    const account = await server.getAccount(session.address)
    if (account.accountId() !== session.address) throw new Error('Unexpected Stellar wallet.')
    const asset = new Asset('MOCKUSDC', 'GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI')
    const tx = new TransactionBuilder(account, { fee: '1000', networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.changeTrust({ line: asset, limit: '100' })).setTimeout(120).build()
    const digest = tx.hash()
    const { signature } = await signRawHash({ address: session.address, chainType: 'stellar', hash: '0x' + digest.toString('hex') })
    if (!/^0x[a-f0-9]{128}$/i.test(signature)) throw new Error('Invalid Stellar wallet signature.')
    const bytes = Uint8Array.from(signature.slice(2).match(/../g), value => parseInt(value, 16))
    if (!Keypair.fromPublicKey(session.address).verify(digest, bytes)) throw new Error('Unexpected Stellar wallet signature.')
    tx.addSignature(session.address, btoa(String.fromCharCode(...bytes)))
    const submitted = await fetch(horizon + '/transactions', {
      method: 'POST', body: new URLSearchParams({ tx: tx.toXDR() }), signal: AbortSignal.timeout(20000), redirect: 'error',
    })
    await protectedRequest()
    if (!submitted.ok) throw new Error('Check the trustline status before retrying.')
  }

  const data = session?.data ?? {}
  const stage = session?.stage
  const channelOpen = stage === 'open' || stage === 'infer'
  return <main className={faucetView ? 'faucet-frame' : undefined}>
    {!faucetView && <header><a href="/">Dockbench</a><span>Stellar Testnet</span></header>}
    <section>
      {!faucetView && !dashboardView && <><h1>Pay per Token</h1>
      <p>Open a payment channel, send a prompt, and settle metered AI usage in MOCKUSDC.</p></>}
      {faucetView && <p>Stellar Testnet · Dockbench MOCKUSDC</p>}
      {dashboardView && <h1>{view === 'link' ? 'Link Privy to Dockbench' : view === 'logout' ? 'Signing out' : 'Continue with Privy'}</h1>}
      {view === 'link' && <p>Link the selected Privy identity to your currently signed-in Dockbench account.</p>}
      {dashboardView && view !== 'logout' && authenticated &&
        <button type="button" disabled={busy} onClick={() => action(dashboardSession)}>{view === 'link' ? 'Confirm account link' : 'Continue to dashboard'}</button>}
      {faucetView && session?.noWallet && <button type="button" disabled={busy} onClick={() => action(async () => {
        await createWallet({ chainType: 'stellar' })
        await protectedRequest()
      })}>Create my Stellar wallet</button>}
      {faucetView && session?.address && <>
        <dl>
          <div><dt>Privy wallet</dt><dd className="identifier">{session.address}</dd></div>
          <div><dt>Balance</dt><dd>{amount(session.balance)} MOCKUSDC</dd></div>
          {session.before !== undefined && <div><dt>Before claim</dt><dd>{amount(session.before)} MOCKUSDC</dd></div>}
          {session.after !== undefined && <div><dt>After claim</dt><dd>{amount(session.after)} MOCKUSDC</dd></div>}
        </dl>
        {!session.readOnly && !session.activated && !session.claimHash && <button type="button" disabled={busy} onClick={() => action(activate)}>Activate wallet on Stellar Testnet</button>}
        {!session.readOnly && session.activated && !session.ready && !session.claimHash && <button type="button" disabled={busy} onClick={() => action(trustline)}>Approve MOCKUSDC trustline (up to 0.0001 test XLM fee)</button>}
        {session.readOnly && !session.claimHash && <p>This wallet is read-only. A wallet you control is required to claim.</p>}
        {session.pending && <p role="status">Claim awaiting Testnet confirmation.</p>}
        {session.status === 'failed' && <p role="alert">Testnet rejected the claim. Contact Dockbench support for reconciliation.</p>}
        {(session.pending || !session.canClaim) && !session.claimHash && <button type="button" className="secondary" disabled={busy} onClick={() => action(() => protectedRequest())}>Check wallet status</button>}
        {session.canClaim && <button type="button" disabled={busy} onClick={() => action(() => protectedRequest('claim'))}>Claim 1 MOCKUSDC</button>}
        {isHash(session.claimHash) && <p><a target="_blank" rel="noreferrer" href={'https://stellar.expert/explorer/testnet/tx/' + session.claimHash}>View Testnet funding transaction</a></p>}
        {session.after !== undefined && <p role="status">Claim confirmed on Stellar Testnet.</p>}
      </>}
      {!ready && <p role="status">Loading sign-in…</p>}
      {ready && !authenticated && view !== 'logout' && <form onSubmit={event => {
        event.preventDefault()
        action(async () => {
          if (codeSent) await loginWithCode({ code })
          else { await sendCode({ email, disableSignup: !faucetView && !dashboardView }); setCodeSent(true) }
        })
      }}>
        <label>Email<input required type="email" autoComplete="email" value={email} disabled={codeSent || busy} onChange={e => setEmail(e.target.value)} /></label>
        {codeSent && <label>Verification code<input required autoComplete="one-time-code" inputMode="numeric" value={code} onChange={e => setCode(e.target.value)} /></label>}
        <button disabled={busy}>{codeSent ? 'Sign in' : 'Send sign-in code'}</button>
      </form>}
      {authenticated && view !== 'logout' && (!faucetView || window.parent === window) && <button className="secondary" disabled={busy} onClick={() => action(logout)}>Sign out</button>}
      {stage === 'ready' && <p><button disabled={busy} onClick={() => action(() => protectedRequest('open', {}))}>Open channel with 1 MOCKUSDC</button></p>}
      {channelOpen && <form onSubmit={event => {
        event.preventDefault()
        action(() => protectedRequest('infer', { prompt: prompt.trim() }))
      }}>
        <label>Prompt<textarea required maxLength={1024} rows={3} value={prompt} onChange={e => setPrompt(e.target.value)} /></label>
        <button disabled={busy || !prompt.trim()}>Send prompt</button>
        <button type="button" className="secondary" disabled={busy || stage !== 'infer'} onClick={() => action(() => protectedRequest('close', {}))}>Close channel</button>
      </form>}
      {channelOpen && <dl>
        <div><dt>Channel</dt><dd className="identifier">{data.channel}</dd></div>
        <div><dt>Total usage</dt><dd>{data.usage?.prompt_tokens ?? 0} input / {data.usage?.completion_tokens ?? 0} output</dd></div>
        <div><dt>Cost to date</dt><dd>{amount(data.amount ?? 0)} MOCKUSDC</dd></div>
      </dl>}
      {data.reply && <p className="reply">{data.reply}</p>}
      {stage === 'close' && <dl>
        <div><dt>Payout</dt><dd>{amount(data.amount)} MOCKUSDC</dd></div>
        <div><dt>Refund</dt><dd>{amount(data.refund)} MOCKUSDC</dd></div>
        <div><dt>Receipt</dt><dd>{isHash(data.closeHash) && <a href={'https://stellar.expert/explorer/testnet/tx/' + data.closeHash}>View on Stellar Expert</a>}</dd></div>
      </dl>}
      {busy && <p role="status">Waiting for confirmation…</p>}
      {message && <p role="alert">{message}</p>}
    </section>
  </main>
}

if (!internal) window.location.replace('/dashboard/chat')
else createRoot(document.getElementById('root')).render(
  <PrivyProvider appId={appId} config={{ loginMethods: ['email'] }}><Workspace /></PrivyProvider>,
)
