import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import submission from './default-landing-assets'
import { Activity, ArrowRight, AtSign, BookOpen, Box, Building2, CircleCheck, CircleDollarSign, CircleHelp, Cloud, Database, ExternalLink, EyeOff, Facebook, Globe, HardDrive, Inbox, Instagram, KeyRound, Layers, LayoutGrid, Linkedin, LockKeyhole, Mail, Menu, MessageSquare, Monitor, Moon, Plus, Send, Server, Settings, ShieldCheck, Sparkles, Sun, UserRound, Users, Wallet, Webhook, X } from 'lucide-react'
import { api } from './api'
import { AIOverview, APIKeys, ModelCatalog, Playground, Usage } from './ai-workspace'
import { BillingWorkspace, TopupDialog } from './billing-workspace'
import { StellarHistory } from './stellar-history'
import { StellarChatMount, stellarChatModule } from './stellar-chat-mount'
import { SettingsWorkspace } from './account-workspace'
import { SupportWorkspace } from './support-workspace'
import { WorkspaceHeaderMenus } from './workspace-header'
import { DeploymentWorkspace, isPendingDeployment } from './deployment-workspace'
import { Turnstile } from './turnstile'
import './style.css'
import './dockbench-design.css'

const stellarFaucet = import.meta.env.VITE_DOCKBENCH_STELLAR_FAUCET === '1'
const hostingMPP = import.meta.env.VITE_DOCKBENCH_HOSTING_MPP === '1'
const workspaceNavigation = [
  { title: 'Workspace', pages: [
    ['Overview', LayoutGrid, 'Overview'],
    ['Apps', Cloud, 'Deployments'],
    ['OCI Pods', Box, 'Pods'],
  ] },
  { title: 'AI', pages: [
    ['Chat', MessageSquare, 'Playground'],
    ['AI Quick Start', Sparkles, 'Quick Start'],
    ['Models', Layers, 'Models'],
    ['API Keys', KeyRound, 'API Keys'],
    ['Usage', Activity, 'Usage'],
  ] },
  { title: 'Account', pages: [
    ['Billing', CircleDollarSign, 'Billing'],
    ['Settings', Settings, 'Settings'],
    ['Support', CircleHelp, 'Support'],
  ] },
]
const aiPages = [['Quick Start', BookOpen], ['Chat', MessageSquare, 'Playground'], ['Usage', Activity], ['Models', Layers], ['API Keys', KeyRound]]
const compactWorkspace = '(max-width: 800px)'
const subtitles = {
  Overview: 'Manage your deployments, AI requests, and credits from one workspace.',
  'API Keys': 'Manage the Dockbench keys used by your integrations.',
  Usage: 'Review AI requests and their credit debits.',
  Models: 'Browse the models and rates available through the AI API.',
  Playground: 'Test a conversation with your Dockbench account.',
  Settings: 'View your profile and manage workspace preferences.',
  Support: 'Find help for your Dockbench workspace.',
}
const time = (value) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const signed = (value) => value > 0 ? '+' + value : value
const creditUnit = (value) => Math.abs(Number(value)) === 1 ? 'credit' : 'credits'
const subcredits = 10000000n
const creditAmount = (amount) => {
  const absolute = amount < 0n ? -amount : amount
  const fraction = (absolute % subcredits).toString().padStart(7, '0').replace(/0+$/, '')
  return (amount < 0n ? '-' : '') + (absolute / subcredits).toString() + (fraction ? '.' + fraction : '')
}
const balanceAmount = (user) => BigInt(user.balance) * subcredits + BigInt(user.balanceSubcredits ?? 0)
const ledgerAmount = (entry) => entry.deltaSubcredits == null ? entry.delta : creditAmount(BigInt(entry.deltaSubcredits))
const rate = (milli) => '$' + (milli / 1000).toFixed(3)
const pricingText = (pricing) => rate(pricing.inputMilliUSDPerMillion) + ' input / ' + rate(pricing.outputMilliUSDPerMillion) + ' output per 1M tokens'
const unifiedPrivyLogin = Boolean(import.meta.env.VITE_DOCKBENCH_PRIVY_LOGIN_MODULE) && import.meta.env.MODE !== 'sumopod-review'
const accountEntry = unifiedPrivyLogin ? '/login' : '/register'
const authRoutes = unifiedPrivyLogin ? { '/login': 'login' } : { '/login': 'login', '/register': 'register' }
const dashboardPaths = new Map([
  ['Overview', '/dashboard'], ['Deployments', '/dashboard/apps'], ['Pods', '/dashboard/pods'],
  ['Playground', '/dashboard/chat'], ['Quick Start', '/dashboard/quick-start'], ['Models', '/dashboard/models'],
  ['API Keys', '/dashboard/api-keys'], ['Usage', '/dashboard/usage'], ['Billing', '/dashboard/billing'],
  ['Settings', '/dashboard/settings'], ['Support', '/dashboard/support'],
])
const dashboardPages = new Map([...dashboardPaths].map(([name, path]) => [path, name]))
const workspaceRoutes = new Set(['/login', '/register', '/dashboard'])
const themeKey = 'dockbench-theme'

if (window.location.pathname === '/' && workspaceRoutes.has('/' + window.location.hash.slice(1))) {
  window.history.replaceState(window.history.state, '', '/' + window.location.hash.slice(1) + window.location.search)
}

if (unifiedPrivyLogin && /^\/(?:register|signup)\/?$/.test(window.location.pathname)) {
  window.history.replaceState(window.history.state, '', '/login' + window.location.search)
}

function savedTheme() {
  try {
    const theme = window.localStorage.getItem(themeKey)
    return theme === 'dark' || theme === 'light' ? theme : 'system'
  } catch {
    return 'system'
  }
}

function App() {
  const [theme, setTheme] = useState(savedTheme)
  const [session, setSession] = useState(undefined)
  const [privyLogin, setPrivyLogin] = useState(false)
  const [health, setHealth] = useState('Checking')
  const [route, setRoute] = useState(() => window.location.pathname)
  const workspaceRoute = dashboardPages.has(route)
  const page = dashboardPages.get(route) ?? 'Overview'
  const [sidebarOpen, setSidebarOpen] = useState(() => !window.matchMedia(compactWorkspace).matches)
  const [deployments, setDeployments] = useState(null)
  const [transactions, setTransactions] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [topupOpen, setTopupOpen] = useState(false)
  const [creatingKey, setCreatingKey] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [answer, setAnswer] = useState(null)
  const [model, setModel] = useState('')
  const actionLock = useRef(false)
  const pendingChat = useRef(null)
  const heading = useRef(null)
  const menuToggle = useRef(null)
  const user = session?.user
  const authMode = workspaceRoute ? 'login' : authRoutes[route]
  const email = user?.email?.endsWith('@wallet.dockbench.invalid') ? 'Wallet account' : user?.email
  const models = session?.models ?? []
  const meteredModels = models.filter((item) => item.pricing)
  const selectedModel = models.find((item) => item.id === model) ?? models[0]
  const available = user ? balanceAmount(user) : 0n
  const displayBalance = creditAmount(available)
  const required = BigInt(selectedModel?.pricing?.reserveSubcredits ?? subcredits)
  const chatInput = { prompt: prompt.trim(), ...(selectedModel && { model: selectedModel.id }) }
  const chatFingerprint = JSON.stringify(chatInput)
  const canChat = available >= required || (selectedModel?.pricing && pendingChat.current?.fingerprint === chatFingerprint)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { window.localStorage.setItem(themeKey, theme) } catch { /* The theme still applies to this page. */ }
  }, [theme])

  useEffect(() => {
    const viewport = window.matchMedia(compactWorkspace)
    const updateSidebar = (event) => setSidebarOpen(!event.matches)
    viewport.addEventListener('change', updateSidebar)
    return () => viewport.removeEventListener('change', updateSidebar)
  }, [])

  useEffect(() => {
    if (session?.user && (route === '/' || authRoutes[route])) window.location.replace('/dashboard')
    if (session && !session.user && workspaceRoute) window.location.replace('/login')
  }, [route, session, workspaceRoute])

  useEffect(() => {
    const syncRoute = () => {
      setRoute(window.location.pathname)
      setCreatingKey(false)
      setError('')
      setNotice('')
    }
    window.addEventListener('popstate', syncRoute)
    return () => window.removeEventListener('popstate', syncRoute)
  }, [])

  const clearWorkspace = useCallback(() => {
    setDeployments(null)
    setTransactions(null)
    setTopupOpen(false)
    setCreatingKey(false)
    setPrompt('')
    setAnswer(null)
    pendingChat.current = null
  }, [])

  const run = async (label, task) => {
    if (actionLock.current) return
    actionLock.current = true
    setBusy(label)
    setError('')
    setNotice('')
    try {
      await task()
    } catch (problem) {
      if (problem.status === 401 && label !== 'auth') {
        setSession((current) => current && { ...current, user: null })
        clearWorkspace()
      }
      setError(problem.message)
    } finally {
      actionLock.current = false
      setBusy('')
    }
  }

  const connect = useCallback(async (signal) => {
    setError('')
    setHealth('Checking')
    const [check, identity] = await Promise.allSettled([api('/health', { signal }), api('/session', { signal })])
    if (signal?.aborted) return
    setHealth(check.status === 'fulfilled' ? 'Online' : 'Unavailable')
    if (identity.status === 'fulfilled') setSession(identity.value)
    else setError(identity.reason.message)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    connect(controller.signal)
    api('/auth/privy/config', { signal: controller.signal }).then(config => {
      if (!controller.signal.aborted) setPrivyLogin(config.enabled === true)
    }).catch(() => {})
    return () => controller.abort()
  }, [connect])

  const read = useCallback(async (path, key, setter, signal) => {
    const data = await api(path, { signal })
    if (!signal?.aborted) setter(data[key])
  }, [])
  const readDeployments = useCallback((signal) => read('/deployments', 'deployments', setDeployments, signal), [read])
  const readTransactions = useCallback((signal) => read('/transactions', 'transactions', setTransactions, signal), [read])

  const hasPending = deployments?.some((item) => isPendingDeployment(item.status))
  const hasRunningImage = deployments?.some((item) => item.image && item.status === 'running')
  const inDeployments = page === 'Deployments' || page === 'Pods'
  const inBilling = page === 'Billing'
  const pollingInterval = hasPending ? 2000 : inDeployments && hasRunningImage ? 5000 : 0
  useEffect(() => {
    if (!email || busy) return
    const controller = new AbortController()
    const report = (problem) => {
      if (controller.signal.aborted) return
      if (problem.status === 401) {
        setSession((current) => current && { ...current, user: null })
        clearWorkspace()
      }
      setError(problem.message)
    }
    if (deployments === null) readDeployments(controller.signal).catch(report)
    if (transactions === null) readTransactions(controller.signal).catch(report)
    let poll
    const schedule = () => {
      poll = window.setTimeout(async () => {
        try {
          await readDeployments(controller.signal)
        } catch (problem) {
          report(problem)
        }
        if (!controller.signal.aborted) schedule()
      }, pollingInterval)
    }
    if (pollingInterval) schedule()
    return () => {
      controller.abort()
      window.clearTimeout(poll)
    }
  }, [email, busy, deployments === null, transactions === null, pollingInterval, readDeployments, readTransactions, clearWorkspace])

  const navigate = (name) => {
    const path = dashboardPaths.get(name)
    if (!path) return
    if (path !== route) window.history.pushState(null, '', path)
    setRoute(path)
    setCreatingKey(false)
    if (window.matchMedia(compactWorkspace).matches) setSidebarOpen(false)
    setError('')
    setNotice('')
    requestAnimationFrame(() => heading.current?.focus())
  }
  const setBalance = useCallback(({ balance, balanceSubcredits }) => {
    setSession((current) => current?.user ? { ...current, user: { ...current.user, balance, balanceSubcredits } } : current)
  }, [])
  const openTopup = () => {
    setError('')
    setNotice('')
    setTopupOpen(true)
  }
  const saveDeployment = (deployment) => setDeployments((items) => [
    deployment, ...(items ?? []).filter((item) => item.id !== deployment.id),
  ])
  const refreshAfterCreditChange = async () => {
    try {
      await readTransactions()
    } catch (problem) {
      setError('Your balance was updated. Activity could not refresh. Use Refresh activity to retry.')
    }
  }

  const submitAuth = (event, registration) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const email = registration?.email ?? values.get('email')
    return run('auth', async () => {
      const data = await api('/' + authMode, {
        method: 'POST',
        body: { ...registration, email: email.trim(), password: values.get('password') },
      })
      clearWorkspace()
      setSession(data)
      if (typeof data.runtimeEnabled !== 'boolean') {
        try {
          setSession(await api('/session'))
        } catch {
          setSession({ ...data, runtimeEnabled: false })
        }
      }
      window.location.replace('/dashboard')
    })
  }

  const submitGoogle = () => window.location.assign('/api/auth/supabase/start')

  const sendEmailCode = (email, turnstileToken, onSent) => run('auth', async () => {
    await api('/auth/email/start', { method: 'POST', body: { email, ...(turnstileToken && { turnstileToken }) } })
    onSent()
  })

  const verifyEmailCode = (email, code) => run('auth', async () => {
    const data = await api('/auth/email/verify', { method: 'POST', body: { email, code } })
    clearWorkspace()
    setSession(data)
    window.location.replace('/dashboard')
  })

  if (user && (route === '/' || authRoutes[route])) {
    return <main className="auth-redirect" role="status">Opening your dashboard?</main>
  }
  if (user ? !workspaceRoute : !authMode) {
    if (!submission) return <DockbenchLanding signedIn={Boolean(user)} />
    return <Landing health={health} publicImages={session?.imagePublic === true} signedIn={Boolean(user)} theme={theme} onThemeChange={setTheme} />
  }

  if (!user) return <AuthPage privyLogin={privyLogin} key={authMode} mode={authMode} session={session} health={health} busy={Boolean(busy)} error={error} theme={theme}
    onSubmit={submitAuth} onGoogle={submitGoogle} onSendEmailCode={sendEmailCode} onVerifyEmailCode={verifyEmailCode}
    onResetError={() => setError('')} onRetry={() => connect()} />

  const active = deployments?.filter((item) => item.status === 'running').length
  const lastActivity = transactions?.reduce((latest, item) => !latest || new Date(item.createdAt) > new Date(latest.createdAt) ? item : latest, null)
  const inAI = aiPages.some(([name, , target]) => !target && name === page)
  const inChat = page === 'Playground'
  const startKey = () => {
    navigate('API Keys')
    setCreatingKey(true)
  }
  const signOut = () => run('logout', async () => {
    if (privyLogin) {
      window.location.assign('/pay-per-token/?view=logout')
      return
    }
    await api('/logout', { method: 'POST' })
    clearWorkspace()
    window.location.replace('/login')
    setSession({ ...session, user: null })
  })

  return (
    <div className={submission ? 'shell' : 'shell dockbench-workspace'} data-sidebar-open={sidebarOpen}>
      <header className="topbar">
        <a className="brand-link topbar-brand" href="/" aria-label="Dockbench home"><Brand /></a>
        <div className="topbar-tools">
          <button type="button" className="icon-button menu-toggle" ref={menuToggle} aria-controls="dashboard-sidebar" aria-expanded={sidebarOpen}
            aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'} title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'} onClick={() => setSidebarOpen(!sidebarOpen)}>
            <Menu size={19} aria-hidden="true" />
          </button>
          <WorkspaceHeaderMenus faucetEnabled={stellarFaucet} theme={theme} onThemeChange={setTheme} email={email} privyLink={privyLogin} busy={busy} onSettings={() => navigate('Settings')} onSignOut={signOut} />
        </div>
      </header>
      <aside className="sidebar" id="dashboard-sidebar" onKeyDown={(event) => {
        if (event.key === 'Escape') { setSidebarOpen(false); menuToggle.current?.focus() }
      }}>
        <div className="nav-groups">
          {workspaceNavigation.map(({ title, pages }) => (
            <nav key={title} aria-label={title}>
              <span className="nav-heading">{title}</span>
              {pages.map(([name, Icon, target]) => (
                <button key={name} disabled={busy === 'create-key'} aria-label={name} title={sidebarOpen ? undefined : name}
                  aria-current={page === target ? 'page' : undefined} onClick={() => navigate(target)}>
                  <Icon size={17} aria-hidden="true" /><span className="nav-label">{name}</span>
                </button>
              ))}
            </nav>
          ))}

        </div>
        <div className="sidebar-bottom"><Runtime health={health} /></div>
      </aside>
      <div className="workspace">
        <main className={`content${inChat ? ' chat-page' : ''}`}>
          {inAI || inChat ? <div className={inChat ? 'chat-page-header' : 'ai-page-header'}>
            <div>
              <h1 ref={heading} tabIndex={-1}>{inChat ? 'Chat' : 'AI Models'}</h1>
              <p className="lede">{inChat ? 'Try the available models with sandbox credits or Stellar Testnet.' : 'Browse models, manage API keys, and track your AI usage.'}</p>
            </div>
            <div className="ai-page-actions">
              {inChat ? <>
                <span className="chat-credit"><CircleDollarSign size={16} aria-hidden="true" />{displayBalance} sandbox credits</span>
                <button type="button" onClick={() => navigate('Quick Start')}>API Quick Start</button>
              </> : <button type="button" disabled={!!busy || !meteredModels.length} onClick={startKey}><Plus size={16} aria-hidden="true" />API Key</button>}
              <button type="button" className={inChat ? undefined : 'primary'} disabled={!!busy} onClick={openTopup}><Plus size={16} aria-hidden="true" />Top up</button>
            </div>
          </div> : !inDeployments && !inBilling && <>
            <h1 ref={heading} tabIndex={-1}>{page}</h1>
            <p className="lede">{subtitles[page]}</p>
          </>}
          {!inDeployments && !inBilling && <Feedback error={topupOpen ? '' : error} notice={notice} />}
          {page === 'Settings' && <SettingsWorkspace email={email} theme={theme} onThemeChange={setTheme}
            onKeys={() => navigate('API Keys')} onSignOut={signOut} busy={busy} />}
          {page === 'Support' && <SupportWorkspace health={health} busy={busy} run={run} onQuickStart={() => navigate('Quick Start')} onBilling={() => navigate('Billing')} />}
          {inAI && <>
            <section className="panel ai-balance" aria-label="AI balance">
              <span className="ai-balance-icon"><Wallet size={21} aria-hidden="true" /></span>
              <div><small>AI balance</small><strong>{displayBalance} <span>{creditUnit(displayBalance)}</span></strong><small>Shared sandbox balance from Billing</small></div>
            </section>
            <section className="panel ai-workspace">
              <nav className="workspace-tabs" aria-label="AI workspace">
                {aiPages.map(([name, Icon, target = name]) => <button key={name} disabled={busy === 'create-key'} aria-current={page === target ? 'page' : undefined} onClick={() => navigate(target)}>
                  <Icon size={16} aria-hidden="true" />{name}
                </button>)}
              </nav>
              {page === 'Quick Start' && <AIOverview enabled={meteredModels.length > 0} onKeys={() => navigate('API Keys')} />}
              {page === 'API Keys' && <APIKeys models={meteredModels} busy={busy} run={run} createOpen={creatingKey} onCreate={startKey} onCancel={() => setCreatingKey(false)} />}
              {page === 'Usage' && <Usage models={meteredModels} onBalance={setBalance} />}
              {page === 'Models' && <ModelCatalog models={meteredModels} />}
            </section>
          </>}
          {page === 'Overview' && <>
            <div className="cards">
              <Summary icon={CircleDollarSign} title="Credit balance" value={`${displayBalance} ${creditUnit(displayBalance)}`} action="Open billing" onClick={() => navigate('Billing')} />
              <Summary icon={Server} title="Service status" value={active === undefined ? 'Checking deployments' : `${active} running`} detail={<Runtime health={health} />} action="Manage deployments" onClick={() => navigate('Deployments')} />
              <Summary icon={Activity} title="Last transaction" value={lastActivity ? `${signed(ledgerAmount(lastActivity))} ${creditUnit(ledgerAmount(lastActivity))}` : transactions ? 'No activity yet' : 'Loading activity'} action="View activity" onClick={() => navigate('Billing')} detail={lastActivity && <><span className="transaction-kind">{lastActivity.kind.replace(/[_-]/g, ' ')}</span> · {time(lastActivity.createdAt)}</>} />
            </div>
            <AIOverview enabled={meteredModels.length > 0} />
            <section className="topology-panel">
              <div className="section-head"><h2>Workspace topology</h2></div>
              <Topology runtimeDisabled={session.runtimeEnabled === false} />
              <div className="topology-foot"><span>{session.runtimeEnabled === false ? 'Docker is unavailable in this local session.' : 'The deployment owner can open the Field Notes preview.'}</span><button onClick={() => navigate('Deployments')}>View deployments <ArrowRight size={16} /></button></div>
            </section>
          </>}
          {inDeployments && <DeploymentWorkspace key={page} pods={page === 'Pods'} headingRef={heading}
            deployments={deployments} busy={busy} feedback={<Feedback error={topupOpen ? '' : error} notice={notice} />}
            hosting={hostingMPP && stellarChatModule ? <StellarChatMount key={email + '-hosting'} hosting /> : null}
            onRefresh={() => run('refresh-deployments', () => readDeployments())}
            onStop={(id) => run('stop:' + id, async () => {
              const item = await api('/deployments/' + encodeURIComponent(id) + '/stop', { method: 'POST' })
              saveDeployment(item)
              setNotice('Deployment stopped.')
            })}
          />}
          {meteredModels.length > 0 && (
            <div hidden={!inChat}>
              <Playground key={email} models={meteredModels} busy={busy} run={run} hasCredits={available > 0n} onCompletion={async (result) => {
                setBalance(result)
                await refreshAfterCreditChange()
              }} />
            </div>
          )}
          {page === 'Playground' && !meteredModels.length && <section className="panel playground">
            <div className="section-head"><h2><Sparkles size={21} /> AI Playground</h2><span className="state good">{session.aiMode === 'live' ? 'Live' : 'Demo'}</span></div>
            <form onSubmit={(event) => {
              event.preventDefault()
              if (!prompt.trim() || !canChat) return
              run('chat', async () => {
                const input = { ...chatInput }
                if (selectedModel?.pricing) {
                  if (pendingChat.current?.fingerprint !== chatFingerprint) {
                    pendingChat.current = { fingerprint: chatFingerprint, key: crypto.randomUUID() }
                  }
                  input.requestKey = pendingChat.current.key
                }
                let result
                try {
                  result = await api('/ai/chat', { method: 'POST', body: input })
                } catch (error) {
                  if (([400, 401, 403, 409, 429].includes(error.status) && error.code !== 'AI_IN_PROGRESS') || error.code === 'PROVIDER_FAILED') {
                    pendingChat.current = null
                  }
                  throw error
                }
                pendingChat.current = null
                setAnswer(result)
                setSession((current) => ({ ...current, aiMode: result.mode, user: { ...current.user, balance: result.balance, balanceSubcredits: result.balanceSubcredits } }))
                await refreshAfterCreditChange()
              })
            }}>
              {selectedModel && <label>Model<select value={selectedModel.id} onChange={(event) => setModel(event.target.value)} disabled={!!busy}>
                {models.map((item) => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
              </select></label>}
              {selectedModel?.pricing && <p>{pricingText(selectedModel.pricing)} · 1 sandbox credit = $0.01 simulated</p>}
              <label>Prompt<textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={6} required placeholder="Write a prompt…" /></label>
              <div className="composer-foot"><span>{selectedModel?.pricing ? 'Billed per token' : '1 credit per request'} · {displayBalance} {creditUnit(displayBalance)} available</span><button className="primary" disabled={!!busy || !prompt.trim() || !canChat}>{busy === 'chat' ? 'Sending…' : 'Send prompt'}<ArrowRight size={17} /></button></div>
              {!canChat && <p className="empty">Add credits in Billing to send a prompt.</p>}
            </form>
            {answer && <div className="reply" aria-live="polite"><h3>{answer.model ? `${answer.model.provider} · ${answer.model.model}` : 'AI response'}</h3><p>{answer.reply}</p>{answer.usage && <small>{answer.usage.prompt_tokens} input tokens · {answer.usage.completion_tokens} output tokens · {creditAmount(BigInt(answer.costSubcredits))} sandbox credits charged</small>}</div>}
          </section>}
          {inBilling && <BillingWorkspace headingRef={heading} balance={`${displayBalance} ${creditUnit(displayBalance)}`}
            feedback={<Feedback error={topupOpen ? '' : error} notice={notice} />}
            transactions={transactions} busy={busy} onTopup={openTopup} onRefresh={() => run('activity', () => readTransactions())}
            formatAmount={(entry) => signed(ledgerAmount(entry))} formatTime={time} formatPricing={pricingText} />}
          {stellarChatModule && page === 'Usage' && <>
            <StellarChatMount key={email} history />
            {hostingMPP && <StellarChatMount key={email + '-hosting-history'} hosting history />}
            {session.stellarTestnet && <details className="stellar-chat-previous">
              <summary>Earlier Testnet settlements</summary>
              <StellarHistory key={email} />
            </details>}
          </>}
          {!stellarChatModule && session.stellarTestnet && (inChat || inBilling || page === 'Usage') &&
            <StellarHistory key={`${email}:${page}`} sessionEnabled={session.stellarSessionEnabled}
              onUsage={inChat ? () => navigate('Usage') : undefined} />}
        </main>
      </div>
      {topupOpen && <TopupDialog balance={`${displayBalance} ${creditUnit(displayBalance)}`} busy={busy} error={error} run={run} close={() => { setTopupOpen(false); setError('') }} onConfirmed={async (result) => {
        setBalance(result)
        setTopupOpen(false)
        setNotice(`${result.amount} sandbox credits added.`)
        await refreshAfterCreditChange()
      }} />}
    </div>
  )
}

const technologies = [['OCI images', Box], ['Docker Hub', Server], ['GHCR', KeyRound], ['Quay', Layers], ['Workers AI', Sparkles]]
const sumoResources = [
  ['Documentation', 'https://docs.sumopod.com/'],
  ['Status page', 'https://status.sumopod.com/'],
  ['Terms of Service', 'https://sumopod.com/terms'],
  ['Privacy Policy', 'https://sumopod.com/privacy-policy'],
  ['Refund Policy', 'https://sumopod.com/refund-policy'],
  ['Zero Data Retention', 'https://sumopod.com/zero-data-retention'],
]
const sumoCommunity = [
  ['Threads', 'https://www.threads.com/@sumopodcloud', AtSign],
  ['X', 'https://x.com/sumopodcloud', X],
  ['Facebook', 'https://web.facebook.com/sumopodofficial', Facebook],
  ['LinkedIn', 'https://www.linkedin.com/company/sumopodcloud/', Linkedin],
  ['Instagram', 'https://www.instagram.com/sumopodcloud/', Instagram],
  ['Telegram', 'https://t.me/sumopod/', Send],
]
const vpsBenefits = [
  'Scalable resources that adapt to your needs.',
  'Enhanced security protocols to protect your data.',
  '24/7 expert support to assist you anytime.',
]
const privacyBenefits = [
  [EyeOff, 'Nothing stored', 'Prompts and responses are processed in memory, then discarded.'],
  [LockKeyhole, 'Never used for training', 'Your data is not used to train models, by us or upstream providers.'],
  [ShieldCheck, 'Every model, by default', 'All AI models on SumoPod carry the ZDR badge. No extra setting needed.'],
]
const themeOptions = [['system', 'Use system theme', Monitor], ['light', 'Use light theme', Sun], ['dark', 'Use dark theme', Moon]]

function PublicHeader({ signedIn, authMode }) {
  return <header className="landing-header">
    <a className="brand-link" href="/" aria-label="Dockbench home"><Brand /></a>
    <nav aria-label="Public navigation">
      {submission
        ? <a className="submission-docs" href="https://docs.sumopod.com/" target="_blank" rel="noopener noreferrer">Docs <span aria-hidden="true">↗</span></a>
        : <a href="/#capabilities">Capabilities</a>}
      {signedIn ? <a className="button primary" href="/dashboard">Dashboard</a> : <>
        <a className="button submission-login" href="/login" aria-current={authMode === 'login' ? 'page' : undefined}>Login</a>
        {!unifiedPrivyLogin && <a className="button primary" href="/register" aria-current={authMode === 'register' ? 'page' : undefined}>Sign up <span aria-hidden="true">↗</span></a>}
      </>}
    </nav>
  </header>
}

const googleRedirectMessages = new Map([
  ['rejected', 'Google sign-in could not be completed. Try again.'],
  ['email-in-use', 'An account already uses this email. Sign in with its original method.'],
])

function PrivyModalLogin() {
  const container = useRef(null)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    let dispose
    const modulePath = import.meta.env.VITE_DOCKBENCH_PRIVY_LOGIN_MODULE
    if (!modulePath) return
    import(/* @vite-ignore */ (attempt ? modulePath + "?retry=" + attempt : modulePath)).then(({ mountPrivyLogin }) => {
      if (!cancelled) dispose = mountPrivyLogin(container.current)
    }).catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; dispose?.() }
  }, [attempt])
  return <>
    <div ref={container} aria-label="Privy sign-in" />
    {failed && <><p role="alert">Could not load Privy sign-in.</p><button type="button" onClick={() => {
      setFailed(false)
      setAttempt(value => value + 1)
    }}>Retry loading Privy</button></>}
  </>
}

function AuthPage({ mode, session, privyLogin, health, busy, error, theme, onSubmit, onGoogle, onSendEmailCode, onVerifyEmailCode, onResetError, onRetry }) {
  const [registration, setRegistration] = useState(null)
  const [settingPassword, setSettingPassword] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [loginVerificationAttempt, setLoginVerificationAttempt] = useState(0)
  const [usePassword, setUsePassword] = useState(false)
  const [codeSent, setCodeSent] = useState(false)
  const [emailDraft, setEmailDraft] = useState('')
  const redirectResult = new URLSearchParams(window.location.search).get('google')
  const redirectMessage = mode === 'login' ? googleRedirectMessages.get(redirectResult) : ''
  const googleAvailable = Boolean(session?.supabaseGoogle)
  const registering = mode === 'register'
  const canUseEmailCode = !registering && Boolean(session?.emailCodeAvailable)
  const emailCodeLogin = canUseEmailCode && !usePassword
  const title = codeSent ? 'Check your email' : settingPassword ? 'Set your password' : registering ? 'Create your account' : 'Welcome back'
  const intro = codeSent ? `If ${emailDraft} is registered, a code is on its way.` : settingPassword ? 'Choose a password to finish creating your Dockbench account.' : registering ? 'Start managing your containers today' : 'Sign in to your account to continue'
  const loginKey = emailCodeLogin ? (session?.emailCodeTurnstileSiteKey ?? session?.loginTurnstileSiteKey) : session?.loginTurnstileSiteKey
  const siteKey = registering ? session?.turnstileSiteKey : loginKey
  const inlinePrivy = privyLogin && Boolean(import.meta.env.VITE_DOCKBENCH_PRIVY_LOGIN_MODULE)
  const showProfile = registering && Boolean(submission || siteKey)
  const reviewEmailUnavailable = import.meta.env.MODE === 'sumopod-review' && registering && !siteKey

  const showPasswordStep = (event) => {
    event.preventDefault()
    if (reviewEmailUnavailable || (siteKey && !turnstileToken)) return
    const values = new FormData(event.currentTarget)
    setRegistration(Object.fromEntries(values))
    setSettingPassword(true)
  }

  const showDetails = () => {
    setTurnstileToken('')
    setSettingPassword(false)
  }

  const createAccount = async (event) => {
    await onSubmit(event, { ...registration, ...(siteKey && { turnstileToken }) })
    showDetails()
  }

  const resetLoginChallenge = () => {
    setTurnstileToken('')
    setLoginVerificationAttempt((attempt) => attempt + 1)
  }

  const submitCredentials = async (event) => {
    event.preventDefault()
    if (siteKey && !turnstileToken) return
    try {
      await onSubmit(event, siteKey ? { turnstileToken } : undefined)
    } finally {
      if (siteKey) resetLoginChallenge()
    }
  }

  const submitEmailCodeRequest = async (event) => {
    event.preventDefault()
    if (siteKey && !turnstileToken) return
    const address = new FormData(event.currentTarget).get('email').trim()
    setEmailDraft(address)
    try {
      await onSendEmailCode(address, turnstileToken, () => setCodeSent(true))
    } finally {
      if (siteKey) resetLoginChallenge()
    }
  }

  const chooseLogin = (password) => {
    setUsePassword(password)
    setCodeSent(false)
    onResetError()
    resetLoginChallenge()
  }

  return <div className={`landing ${submission ? 'landing-submission' : 'landing-public'} submission-auth-page${registering ? '' : ' auth-login'}${unifiedPrivyLogin ? ' dockbench-signin' : ''}`}>
    <a href="#submission-auth-content" className="landing-skip" onClick={(event) => {
      event.preventDefault()
      document.getElementById('submission-auth-content').focus()
    }}>Skip to content</a>
    <PublicHeader authMode={mode} />
    <main className="submission-auth-main" id="submission-auth-content" tabIndex={-1}>

      <section className="submission-auth-card" aria-labelledby="submission-auth-title">
        <h1 id="submission-auth-title">{inlinePrivy ? (registering ? "Create a Dockbench account" : "Sign in to Dockbench") : title}</h1>
        <p className="submission-auth-intro">{inlinePrivy ? "Continue with email, Google, or a wallet." : intro}</p>
        <Feedback error={error || redirectMessage} />
        {session ? <>
          {inlinePrivy && <PrivyModalLogin />}
          {(!inlinePrivy || redirectMessage || new URLSearchParams(window.location.search).get('legacy') === '1') && <details className="auth-legacy" open>
            <summary>{registering ? 'Other sign-up options' : 'Legacy sign-in'}</summary>
          {!settingPassword && !codeSent && <>
            <button type="button" className="submission-auth-google" disabled={busy || !googleAvailable} onClick={onGoogle} aria-describedby={!googleAvailable ? 'submission-google-status' : undefined}>
              {registering ? 'Sign up with Google' : 'Sign in with Google'}
            </button>
            {!googleAvailable && <p className="submission-auth-hint" id="submission-google-status">Google sign-in is unavailable on this instance.</p>}
          </>}
          {settingPassword ? <form onSubmit={createAccount}>
            <label>Password<span className="submission-auth-input"><LockKeyhole size={16} aria-hidden="true" /><input name="password" type="password" autoComplete="new-password" placeholder="At least 8 characters" minLength={8} required /></span></label>
            <button className="primary" disabled={busy}>{busy ? 'Please wait…' : 'Create Account'}</button>
            <button type="button" className="submission-auth-back" disabled={busy} onClick={showDetails}>Back to account details</button>
          </form> : showProfile ? <form onSubmit={showPasswordStep}>
            <div className="submission-auth-name-fields">
              <label>First Name<span className="submission-auth-input"><UserRound size={16} aria-hidden="true" /><input name="firstName" autoComplete="given-name" placeholder="John" defaultValue={registration?.firstName} maxLength={100} required /></span></label>
              <label>Last Name<span className="submission-auth-input"><UserRound size={16} aria-hidden="true" /><input name="lastName" autoComplete="family-name" placeholder="Doe" defaultValue={registration?.lastName} maxLength={100} required /></span></label>
            </div>
            <label>Company Name<span className="submission-auth-input"><Building2 size={16} aria-hidden="true" /><input name="companyName" autoComplete="organization" placeholder="Acme Inc" defaultValue={registration?.companyName} maxLength={200} /></span></label>
            <label>Email address<span className="submission-auth-input"><Mail size={16} aria-hidden="true" /><input name="email" type="email" autoComplete="email" placeholder="you@example.com" defaultValue={registration?.email} required /></span></label>
            {siteKey && <Turnstile siteKey={siteKey} theme={theme} onTokenChange={setTurnstileToken} />}
            <button className="primary" disabled={busy || reviewEmailUnavailable || Boolean(siteKey && !turnstileToken)}>Create Account</button>
            {reviewEmailUnavailable && <p className="submission-auth-hint">Use Google for this review. <a href="/__dockbench_review/exit#register">Continue with email on Dockbench</a></p>}
          </form> : codeSent ? <form onSubmit={(event) => {
            event.preventDefault()
            onVerifyEmailCode(emailDraft, new FormData(event.currentTarget).get('code'))
          }}>
            <label>Verification code<span className="submission-auth-input"><LockKeyhole size={16} aria-hidden="true" /><input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" maxLength={10} required /></span></label>
            <button className="primary" disabled={busy}>{busy ? 'Please wait…' : 'Verify and Sign in'}</button>
            <button type="button" className="submission-auth-back" disabled={busy} onClick={() => chooseLogin(false)}>Back to email address</button>
          </form> : <form key={emailCodeLogin ? 'email-code' : 'password'} onSubmit={emailCodeLogin ? submitEmailCodeRequest : submitCredentials}>
            <label>Email address<span className="submission-auth-input"><Mail size={16} aria-hidden="true" /><input name="email" type="email" autoComplete="email" placeholder="you@example.com" defaultValue={emailDraft} required /></span></label>
            {!emailCodeLogin && <label>Password<span className="submission-auth-input"><LockKeyhole size={16} aria-hidden="true" /><input name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} placeholder={registering ? 'At least 8 characters' : 'Enter your password'} minLength={registering ? 8 : undefined} required /></span></label>}
            {siteKey && <Turnstile key={loginVerificationAttempt} siteKey={siteKey} theme={theme} onTokenChange={setTurnstileToken} action={emailCodeLogin ? 'email_otp' : 'login'} />}
            <button className="primary" disabled={busy || Boolean(siteKey && !turnstileToken)}>{busy ? 'Please wait…' : emailCodeLogin ? 'Send Verification Code' : registering ? 'Create Account' : 'Sign in'}</button>
            {canUseEmailCode && <button type="button" className="submission-auth-back" disabled={busy} onClick={() => chooseLogin(emailCodeLogin)}>{emailCodeLogin ? 'Sign in with a password' : 'Sign in with an email code'}</button>}
          </form>}
          </details>}
        </> : <button type="button" className="submission-auth-retry" disabled={health === 'Checking'} onClick={onRetry}>{health === 'Checking' ? 'Connecting…' : 'Retry connection'}</button>}
        {!unifiedPrivyLogin && <p className="submission-auth-switch">
          {registering ? 'Already have an account? ' : "Don't have an account? "}
          <a href={registering ? '/login' : '/register'}>{registering ? 'Sign in' : 'Sign up'}</a>
        </p>}
      </section>
    </main>
    <PublicFooter />
  </div>
}

function PublicFooter({ signedIn, theme, onThemeChange }) {
  const themeControls = onThemeChange && (
      <div className="submission-theme-switch" role="group" aria-label="Theme">
        {themeOptions.map(([value, label, Icon]) => <button type="button" key={value} aria-label={label} aria-pressed={theme === value} title={label} onClick={() => onThemeChange(value)}><Icon size={15} aria-hidden="true" /></button>)}
      </div>
  )
  if (!submission) return <footer className="landing-footer public-site-footer">
    <div>
      <Brand />
      <p>Deploy apps, try AI models, and track sandbox credits in one workspace.</p>
    </div>
    <nav aria-label="Platform">
      <strong>Platform</strong>
      <a href="/#capabilities">Deployments</a>
      <a href="/#landing-ai-title">AI workspace</a>
    </nav>
    <nav aria-label="Account">
      <strong>Account</strong>
      {signedIn ? <a href="/dashboard">Dashboard</a> : <><a href="/login">Login</a>{!unifiedPrivyLogin && <a href="/register">Sign up</a>}</>}
    </nav>
    <div className="submission-footer-bottom">
      <small>© 2026 Dockbench</small>
      {themeControls}
    </div>
  </footer>

  return <footer className="landing-footer submission-footer">
    <div className="submission-footer-details">
      <div className="submission-footer-contact">
        <Brand />
        <p>SumoPod offers seamless container and application purchasing solutions for businesses of all sizes.</p>
        <a href="mailto:support@sumopod.com"><Mail size={16} aria-hidden="true" /> support@sumopod.com</a>
      </div>
      <nav aria-label="SumoPod Docs">
        <strong>Docs</strong>
        {sumoResources.slice(0, 2).map(([label, url]) => <a href={url} key={url}>{label}<ExternalLink size={14} aria-hidden="true" /></a>)}
      </nav>
      <nav aria-label="SumoPod Legal">
        <strong>Legal</strong>
        {sumoResources.slice(2).map(([label, url]) => <a href={url} key={url}>{label}</a>)}
      </nav>
    </div>
    <nav className="submission-socials" aria-label="SumoPod community">
      <span>Let’s connect</span>
      <div>{sumoCommunity.map(([label, url, Icon]) => <a href={url} key={url} aria-label={label} title={label}><Icon size={17} aria-hidden="true" /></a>)}</div>
    </nav>
    <div className="submission-footer-bottom">
      <small>© 2026 Sumopod - PT Koding Kreasi Indonesia. All rights reserved.</small>
      {themeControls}
    </div>
  </footer>
}

function TechnologyStrip({ publicImages, submission }) {
  const items = publicImages ? technologies : [['Field Notes', Box], ['Workers AI', Sparkles], ['OpenAI-compatible API', KeyRound]]
  const logos = submission
    ? submission.providers.map(([label, src]) => <li key={label}><span><img src={src} alt="" /></span>{label}</li>)
    : items.map(([label, Icon]) => <li key={label}><span><Icon size={22} aria-hidden="true" /></span>{label}</li>)
  return <section className="landing-technology landing-reveal" aria-labelledby="technology-title">
    <h2 id="technology-title">{submission ? 'Your Trusted Partner for the Best Cloud Solutions' : 'Tools in the workspace'}</h2>
    <div className="landing-workflow-lanes">
      <div className="landing-workflow-track">
        <ul className="landing-workflow-sequence">{logos}</ul>
        <ul className="landing-workflow-sequence workflow-repeat" aria-hidden="true">{logos}</ul>
        {submission && <ul className="landing-workflow-sequence workflow-repeat" aria-hidden="true">{logos}</ul>}
      </div>
    </div>
  </section>
}

function DockbenchLanding({ signedIn }) {
  const entry = signedIn ? '/dashboard' : '/login'
  return <div className="dockbench-site">
    <a href="#landing-content" className="landing-skip">Skip to content</a>
    <header className="dockbench-site-header">
      <div className="dockbench-site-inner dockbench-site-nav">
        <a className="brand-link" href="/" aria-label="Dockbench home"><Brand /></a>
        <nav aria-label="Public navigation">
          <a className="dockbench-service-nav" href="#capabilities">Services</a>
          <a href={entry}>{signedIn ? 'Dashboard' : 'Sign in'}</a>
        </nav>
      </div>
    </header>
    <main className="dockbench-site-inner" id="landing-content" tabIndex={-1}>
      <section className="dockbench-hero" aria-labelledby="landing-title">
        <div className="dockbench-hero-copy">
          <h1 id="landing-title">Run AI.<br />Deploy containers.</h1>
          <p>Access AI models and run containers in one workspace. Check your usage and Stellar Testnet receipts as you go.</p>
          <a className="button primary" href={entry}>{signedIn ? 'Open dashboard' : 'Open Dockbench'}</a>
        </div>
        <section className="dockbench-service-index" id="capabilities" aria-label="Services">
          <article>
            <h2>AI Router</h2>
            <p>Chat and call available models from your app.</p>
            <p className="dockbench-meter-unit">Metered by tokens</p>
          </article>
          <article>
            <h2>Container Hosting</h2>
            <p>Launch a container and open its private preview.</p>
            <p className="dockbench-meter-unit">Pilot access. Metered by running seconds.</p>
          </article>
        </section>
      </section>
      <section className="dockbench-meter-section" aria-labelledby="meter-title">
        <h2 id="meter-title">From request to receipt</h2>
        <p>Review the rate before you start. Find metered usage and any Stellar Testnet payout or refund in Usage.</p>
      </section>
    </main>
    <footer className="dockbench-site-footer">
      <div className="dockbench-site-inner">Dockbench</div>
    </footer>
  </div>
}

function Landing({ health, publicImages, signedIn, theme, onThemeChange }) {
  const landingRef = useRef(null)
  const headline = submission ? 'Unlock the power of the cloud with our affordable solutions.' : 'A private workspace for apps and AI.'

  useEffect(() => {
    const landing = landingRef.current
    if (!landing || !('IntersectionObserver' in window)) return

    const navObserver = new IntersectionObserver(([entry]) => {
      landing.dataset.scrolled = String(!entry.isIntersecting)
    })
    navObserver.observe(landing.querySelector('.landing-top'))

    const revealObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.dataset.entered = 'true'
          revealObserver.unobserve(entry.target)
        }
      }
    }, { threshold: 0.12 })
    landing.querySelectorAll('.landing-reveal').forEach((section) => revealObserver.observe(section))

    const motionObserver = new IntersectionObserver((entries) => entries.forEach((entry) => {
      entry.target.dataset.inView = String(entry.isIntersecting)
    }), { threshold: 0.05 })
    landing.querySelectorAll('.landing-product, .landing-technology').forEach((section) => motionObserver.observe(section))

    return () => {
      navObserver.disconnect()
      revealObserver.disconnect()
      motionObserver.disconnect()
    }
  }, [])

  return <div className={submission ? 'landing landing-submission' : 'landing landing-public'} ref={landingRef}>
    <a href="#landing-content" className="landing-skip">Skip to content</a>
    <div className="landing-top" aria-hidden="true" />
    <PublicHeader signedIn={signedIn} />
    <main id="landing-content" tabIndex={-1}>
      <section className="landing-hero" aria-labelledby="landing-title">
        <div>
          {submission && <a className="submission-partner" href="https://www.tencentcloud.com/partners/details/3619" target="_blank" rel="noopener noreferrer" aria-label="Official Partner of Tencent Cloud — SumoPod partner profile" title="SumoPod partner profile on Tencent Cloud">
            <span className="submission-partner-icon"><img src={submission.tencent} alt="" /></span>
            <span>Official Partner of Tencent Cloud</span>
            <ExternalLink size={14} aria-hidden="true" />
          </a>}
          <h1 id="landing-title" key={headline} aria-label={headline}>{headline.split(' ').map((word, index) => (
            <React.Fragment key={index}>
              {submission && index === 6 && <br className="submission-line-break" />}
              <span className="landing-word" aria-hidden="true"><span style={{ '--word-index': index }}>{word}</span></span>{' '}
            </React.Fragment>
          ))}</h1>
          <p className="lede">{submission ? 'Elevate your bussiness with our cloud solutions. Experience our seamless interface to managed your services.' : publicImages ? 'Start a container from a public registry, open a private preview, and try AI models in the same workspace.' : 'Launch the Field Notes sample app, open a private preview, and try AI models in the same workspace.'}</p>
          <div className="landing-hero-actions">
            <a className="button primary" href={signedIn ? '/dashboard' : accountEntry}>{submission ? 'Get started now' : signedIn ? 'Open dashboard' : unifiedPrivyLogin ? 'Get started' : 'Create an account'} {submission ? <ExternalLink size={14} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}</a>
            {!submission && <a href="#capabilities">Explore the workspace</a>}
          </div>
        </div>
      </section>
      <figure className="landing-product">
        <div className="landing-product-window">
          {!submission && <figcaption><Box size={15} aria-hidden="true" /> A preview of the Dockbench workspace</figcaption>}
          <div className="landing-preview-summary"><strong>One workspace for your services</strong><span>Deploy a container, try an AI model, or review usage from your dashboard.</span></div>
        </div>
        {submission ? submission.badges.map(([label, src], index) => (
          <div key={label} className={`landing-float landing-float-provider provider-${index}`} aria-label={label}><img src={src} alt="" />{index === 1 ? 'Alibaba Cloud' : index === 2 ? 'Cloudeka by Lintasarta' : null}</div>
        )) : <>
          <div className="landing-float landing-float-runtime"><Runtime health={health} /></div>
          <div className="landing-float landing-float-preview"><ExternalLink size={16} aria-hidden="true" /> Private preview</div>
        </>}
      </figure>
      <section className="landing-feature landing-reveal" id="capabilities" aria-labelledby="capabilities-title">
        {submission ? <div className="submission-feature-copy">
          <span className="submission-kicker">Features</span>
          <h2 id="capabilities-title">Unleash the Power of VPS!</h2>
          <p>Experience lightning-fast performance with our VPS features, designed to elevate your online presence.</p>
          <ul>{vpsBenefits.map((benefit) => <li key={benefit}><CircleCheck size={17} aria-hidden="true" />{benefit}</li>)}</ul>
        </div> : <div>
          <h2 id="capabilities-title">See what your deployment is doing</h2>
          <p>{publicImages ? 'Choose an image and HTTP port, then follow it from provisioning to Running.' : 'Start the Field Notes sample and follow it from provisioning to Running.'}</p>
          <ul><li>Open the running app in a private preview.</li><li>Stop the container and close its preview from Deployments.</li></ul>
        </div>}
        <div className="landing-feature-frame">
          <div className="landing-preview-summary"><strong>Container deployments</strong><span>Choose an image, inspect its status, and open its preview from Dockbench.</span></div>
        </div>
      </section>
      {submission ? <section className="submission-privacy landing-reveal" aria-labelledby="landing-ai-title">
        <div>
          <span className="submission-kicker"><ShieldCheck size={14} aria-hidden="true" /> Zero Data Retention</span>
          <h2 id="landing-ai-title">Your AI prompts stay yours</h2>
          <p>SumoPod AI runs with Zero Data Retention on every model. We only keep the metadata needed for billing, never the content of your requests.</p>
          <a href="https://sumopod.com/zero-data-retention">Learn about Zero Data Retention <ArrowRight size={16} aria-hidden="true" /></a>
        </div>
        <div className="submission-privacy-list">
          {privacyBenefits.map(([Icon, title, description]) => <article key={title}>
            <span><Icon size={17} aria-hidden="true" /></span>
            <div><h3>{title}</h3><p>{description}</p></div>
          </article>)}
        </div>
      </section> : <section className="capabilities landing-reveal" aria-labelledby="landing-ai-title">
        <h2 id="landing-ai-title">AI usage you can check</h2>
        <div className="capability-grid">
          <article><Sparkles size={22} aria-hidden="true" /><h3>Compare models</h3><p>Try the available models in Playground.</p></article>
          <article><KeyRound size={22} aria-hidden="true" /><h3>Connect via API</h3><p>Create a Dockbench API key to call the AI endpoint.</p></article>
          <article><CircleDollarSign size={22} aria-hidden="true" /><h3>Track credits</h3><p>See token usage and credit changes in your account.</p></article>
        </div>
      </section>}
      <TechnologyStrip publicImages={publicImages} submission={submission} />
      <section className="landing-end landing-reveal">
        {submission ? <div className="submission-cta-copy">
          <Brand />
          <h2>Unlock Your Online Potential</h2>
          <p>Experience lightning-fast VPS hosting. Boost your website's performance today!</p>
          <div className="submission-cta-links">
            {signedIn ? <a href="/dashboard">Dashboard <span aria-hidden="true">↗</span></a> : <>
              <a href={accountEntry}>Get started now! <span aria-hidden="true">↗</span></a>
              <a href="/login">Log in <span aria-hidden="true">↗</span></a>
            </>}
          </div>
        </div> : <div><h2>Ready to run your first app?</h2><a className="button" href={signedIn ? '/dashboard' : accountEntry}>{signedIn ? 'Open dashboard' : unifiedPrivyLogin ? 'Get started' : 'Create an account'} <ArrowRight size={17} aria-hidden="true" /></a></div>}
        <div className="landing-end-preview"><div className="landing-preview-summary"><strong>Deploy, chat, and track usage</strong></div></div>
      </section>
    </main>
    <PublicFooter signedIn={signedIn} theme={theme} onThemeChange={onThemeChange} />
  </div>
}

function Brand() {
  return <div className="brand"><span className="mark" aria-hidden="true" /><span className="brand-name">Dockbench</span></div>
}

function Runtime({ health }) {
  return <span className="runtime"><i className={health === 'Online' ? 'up' : ''} />API {health.toLowerCase()}</span>
}

function Feedback({ error, notice }) {
  return <>{error && <p className="feedback error" role="alert">{error}</p>}{notice && <p className="feedback" role="status">{notice}</p>}</>
}

function Topology({ runtimeDisabled }) {
  return <ol className="topology" aria-label="Deployment flow">
    {[[UserRound, 'Workspace', 'Signed-in session'], [Server, 'Local runtime', runtimeDisabled ? 'Docker disabled' : 'Field Notes container'], [ExternalLink, 'Private preview', 'Owner access']].map(([Icon, title, caption]) => (
      <li key={title}><span className="node-icon"><Icon size={24} /></span><strong>{title}</strong><small>{caption}</small></li>
    ))}
  </ol>
}

function Summary({ icon: Icon, title, value, detail, action, onClick }) {
  return <section className="panel summary"><h2><Icon size={17} />{title}</h2><strong>{value}</strong>{detail && <small>{detail}</small>}<button className="text-action" onClick={onClick}>{action}<ArrowRight size={15} /></button></section>
}

createRoot(document.getElementById('root')).render(<App />)
