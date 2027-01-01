import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import submission from './default-landing-assets'
import { Activity, ArrowRight, BarChart3, BookOpen, Box, Building2, CircleCheck, CircleDollarSign, CircleHelp, Cloud, Database, ExternalLink, HardDrive, House, Inbox, KeyRound, Layers, LayoutGrid, LockKeyhole, Mail, MessageSquare, Monitor, Moon, Plus, Send, Settings, Sparkles, Sun, UserRound, Users, Wallet, Webhook } from 'lucide-react'
import { api } from './api'
import { ModelCatalog } from './ai-workspace'
import { AIQuickStart } from './ai-quick-start'
import { APIKeys } from './api-key-list'
import { StellarWalletCard, UsageDashboard, WorkspaceOverview } from './usage-dashboard'
import { StellarHistory } from './stellar-history'
import { StellarChatMount, stellarChatModule } from './stellar-chat-mount'
import { SettingsWorkspace } from './account-workspace'
import { SupportWorkspace } from './support-workspace'
import { WorkspaceHeaderMenus } from './workspace-header'
import { FaucetDialog } from './faucet-dialog'
import { DeploymentWorkspace, isPendingDeployment } from './deployment-workspace'
import { Turnstile } from './turnstile'
import { DashboardSkeleton, Skeleton } from './dashboard-skeleton'
import TextRevealFAQs from './components/ui/text-reveal-faqs'
import HowItWorksSection from './sections/how-it-works/main.jsx'
import { LandingMark } from './landing-marks'
import './style.css'
import './dockbench-design.css'
import './ai-dashboard.css'

const stellarFaucet = import.meta.env.VITE_DOCKBENCH_STELLAR_FAUCET === '1'
const hostingMPP = import.meta.env.VITE_DOCKBENCH_HOSTING_MPP === '1'
const workspaceNavigation = [
  { title: 'Workspace', pages: [
    ['Overview', House, 'Overview'],
    ['Apps', Cloud, 'Deployments'],
    ['OCI Pods', Box, 'Pods'],
  ] },
  { title: 'AI', pages: [
    ['Chat', MessageSquare, 'Playground'],
    ['AI Quick Start', Sparkles, 'Quick Start'],
    ['Models', Layers, 'Models'],
    ['API Keys', KeyRound, 'API Keys'],
    ['Usage', BarChart3, 'Usage'],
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
  Overview: 'Manage your Stellar Testnet wallet, AI usage, and deployments.',
  'API Keys': 'Manage the Dockbench keys used by your integrations.',
  Usage: 'Review AI requests and their credit debits.',
  Models: 'Browse the models and rates available through the AI API.',
  Playground: 'Test a conversation with your Dockbench account.',
  Settings: 'View your profile and manage workspace preferences.',
  Support: 'Find help for your Dockbench workspace.',
}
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
  const [isCompactWorkspace, setIsCompactWorkspace] = useState(() => window.matchMedia(compactWorkspace).matches)
  const [sidebarOpen, setSidebarOpen] = useState(!isCompactWorkspace)
  const [deployments, setDeployments] = useState(null)
  const [deploymentError, setDeploymentError] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [creatingKey, setCreatingKey] = useState(false)
  const [faucetOpen, setFaucetOpen] = useState(false)
  const [walletRevision, setWalletRevision] = useState(0)
  const faucetTrigger = useRef(null)
  const actionLock = useRef(false)
  const heading = useRef(null)
  const menuToggle = useRef(null)
  const user = session?.user
  const loadingWorkspace = workspaceRoute && !user && (health === 'Checking' || Boolean(session))
  const authMode = workspaceRoute ? 'login' : authRoutes[route]
  const email = user?.email?.endsWith('@wallet.dockbench.invalid') ? 'Wallet account' : user?.email
  const models = session?.models ?? []
  const meteredModels = models.filter((item) => item.pricing)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { window.localStorage.setItem(themeKey, theme) } catch { /* The theme still applies to this page. */ }
  }, [theme])

  useEffect(() => {
    const viewport = window.matchMedia(compactWorkspace)
    const updateSidebar = ({ matches }) => {
      setIsCompactWorkspace(matches)
      setSidebarOpen(!matches)
    }
    viewport.addEventListener('change', updateSidebar)
    return () => viewport.removeEventListener('change', updateSidebar)
  }, [])

  useEffect(() => {
    if (session?.user && authRoutes[route]) window.location.replace('/dashboard')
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

  const refreshWallet = useCallback(() => setWalletRevision(value => value + 1), [])

  const clearWorkspace = useCallback(() => {
    setFaucetOpen(false)
    setDeployments(null)
    setDeploymentError('')
    setCreatingKey(false)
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

  const readDeployments = useCallback(async (signal) => {
    setDeploymentError('')
    try {
      const data = await api('/deployments', { signal })
      if (!signal?.aborted) setDeployments(data.deployments)
    } catch (problem) {
      if (!signal?.aborted) setDeploymentError(problem.message)
      throw problem
    }
  }, [])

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
    }
    if (deployments === null) readDeployments(controller.signal).catch(report)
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
  }, [email, busy, deployments === null, pollingInterval, readDeployments, clearWorkspace])

  const navigate = (name) => {
    const path = dashboardPaths.get(name)
    if (!path) return
    const routeChanged = path !== route
    const closingMobileSidebar = isCompactWorkspace && sidebarOpen
    if (routeChanged) window.history.pushState(null, '', path)
    setRoute(path)
    setCreatingKey(false)
    if (closingMobileSidebar) setSidebarOpen(false)
    setError('')
    setNotice('')
    requestAnimationFrame(() => {
      if (closingMobileSidebar && routeChanged) window.scrollTo(0, 0)
      const focusTarget = closingMobileSidebar && !routeChanged ? menuToggle.current : heading.current
      focusTarget?.focus({ preventScroll: closingMobileSidebar })
    })
  }
  const saveDeployment = (deployment) => setDeployments((items) => [
    deployment, ...(items ?? []).filter((item) => item.id !== deployment.id),
  ])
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

  if (user && authRoutes[route]) {
    return <main className="auth-redirect" role="status">Opening your dashboard?</main>
  }
  if (user ? !workspaceRoute : !authMode) {
    return <Landing health={health} publicImages={session?.imagePublic === true} signedIn={Boolean(user)} theme={theme} onThemeChange={setTheme} />
  }

  if (!user && !loadingWorkspace) return <AuthPage unavailableWorkspace={workspaceRoute} privyLogin={privyLogin} key={authMode} mode={authMode} session={session} health={health} busy={Boolean(busy)} error={error} theme={theme} onThemeChange={setTheme}
    onSubmit={submitAuth} onGoogle={submitGoogle} onSendEmailCode={sendEmailCode} onVerifyEmailCode={verifyEmailCode}
    onResetError={() => setError('')} onRetry={() => connect()} />

  const inAI = aiPages.some(([name, , target]) => !target && name === page)
  const inChat = page === 'Playground'
  const faucetEnabled = stellarFaucet && Boolean(stellarChatModule)
  const openFaucet = faucetEnabled ? event => {
    faucetTrigger.current = event.currentTarget
    setFaucetOpen(true)
  } : undefined
  const closeFaucet = () => {
    setFaucetOpen(false)
    requestAnimationFrame(() => faucetTrigger.current?.focus({ preventScroll: true }))
  }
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
      {user && faucetEnabled && faucetOpen && <FaucetDialog close={closeFaucet} onWalletChange={refreshWallet} />}
      <header className="topbar">
        <a className="brand-link topbar-brand" href="/" aria-label="Dockbench home"><Brand /></a>
        <div className="topbar-tools">
          <button type="button" className="icon-button menu-toggle" ref={menuToggle} disabled={loadingWorkspace} aria-controls="dashboard-sidebar" aria-expanded={sidebarOpen}
            aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'} title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'} onClick={() => setSidebarOpen(open => !open)}>
            <span className="dbx-menu-glyph" aria-hidden="true"><span /><span /><span /></span>
          </button>
          {loadingWorkspace ? <div className="workspace-header-menus" aria-hidden="true">
            <Skeleton shape="control" />
            <Skeleton shape="avatar" />
          </div> : <WorkspaceHeaderMenus onFaucet={openFaucet} theme={theme} onThemeChange={setTheme} email={email} busy={busy} onSettings={() => navigate('Settings')} onSignOut={signOut} />}
        </div>
      </header>
      <aside className="sidebar" id="dashboard-sidebar" inert={isCompactWorkspace && !sidebarOpen} onKeyDown={(event) => {
        if (event.key === 'Escape') { setSidebarOpen(false); menuToggle.current?.focus() }
      }}>
        <div className="sidebar-content">
          <div className="nav-groups">
            {workspaceNavigation.map(({ title, pages }) => loadingWorkspace ? (
              <div key={title} className="workspace-nav-skeleton" aria-hidden="true">
                <Skeleton shape="short" />
                {pages.map(([name]) => <Skeleton key={name} />)}
              </div>
            ) : (
              <nav key={title} aria-label={title}>
                <span className="nav-heading">{title}</span>
                {pages.map(([name, Icon, target]) => (
                  <button key={name} disabled={busy === 'create-key'} aria-label={name} title={sidebarOpen ? undefined : name}
                    aria-current={page === target ? 'page' : undefined} onClick={() => navigate(target)}>
                    <span className="dbx-nav-icon"><Icon size={17} strokeWidth={1.7} aria-hidden="true" /></span><span className="nav-label">{name}</span>
                  </button>
                ))}
              </nav>
            ))}
          </div>
          {!loadingWorkspace && <div className="sidebar-bottom"><Runtime health={health} /></div>}
        </div>
      </aside>
      <div className="workspace">
        {loadingWorkspace ? <main className="content" data-dashboard-loading>
          <DashboardSkeleton page={page} />
        </main> : <main className={`content${inChat ? ' chat-page' : ''}${inBilling ? ' dbx-billing' : ''}`}>
          {inAI || inChat ? <div className={inChat ? 'chat-page-header' : 'ai-page-header'}>
            <div>
              <h1 ref={heading} tabIndex={-1}>{inChat ? 'Chat' : page === 'Models' ? 'AI Models' : page}</h1>
              <p className="lede">{inChat ? 'Run conversations on Stellar Testnet.' : 'Browse models, manage API keys, and track your AI usage.'}</p>
            </div>
            <div className="ai-page-actions">
              {inChat ? <>
                <button type="button" onClick={() => navigate('Quick Start')}>API Quick Start</button>
              </> : <button type="button" disabled={!!busy || !meteredModels.length} onClick={startKey}><Plus size={16} aria-hidden="true" />API Key</button>}
            </div>
          </div> : !inDeployments && !inBilling && <>
            <h1 ref={heading} tabIndex={-1}>{page}</h1>
            <p className="lede">{subtitles[page]}</p>
          </>}
          {!inDeployments && !inBilling && <Feedback error={error} notice={notice} />}
          {page === 'Settings' && <SettingsWorkspace email={email} theme={theme} onThemeChange={setTheme}
            onKeys={() => navigate('API Keys')} onSignOut={signOut} busy={busy} />}
          {page === 'Support' && <SupportWorkspace health={health} busy={busy} run={run} onQuickStart={() => navigate('Quick Start')} onBilling={() => navigate('Billing')} />}
          {page === 'Quick Start' && <div className="dbx-guide-wallet"><StellarWalletCard onFaucet={openFaucet} walletRevision={walletRevision} /></div>}
          {inAI && <>
            <section className="panel ai-workspace">
              <nav className="workspace-tabs" aria-label="AI workspace">
                {aiPages.map(([name, Icon, target = name]) => <button key={name} disabled={busy === 'create-key'} aria-current={page === target ? 'page' : undefined} onClick={() => navigate(target)}>
                  <Icon size={16} aria-hidden="true" />{name}
                </button>)}
              </nav>
              {page === 'Quick Start' && <AIQuickStart models={meteredModels} onKeys={() => navigate('API Keys')}
                onModels={() => navigate('Models')} onUsage={() => navigate('Usage')} onBilling={() => navigate('Billing')} />}
              {page === 'API Keys' && <APIKeys key={email} models={meteredModels} createOpen={creatingKey} onCreate={startKey} onCancel={() => setCreatingKey(false)}
                onPlayground={() => navigate('Playground')} onGuides={() => navigate('Quick Start')} />}
              {page === 'Usage' && <UsageDashboard models={meteredModels} />}
              {page === 'Models' && <ModelCatalog models={meteredModels} />}
            </section>
          </>}
          {page === 'Overview' && <WorkspaceOverview onUsage={() => navigate('Usage')} onApps={() => navigate('Deployments')}
            onFaucet={openFaucet} walletRevision={walletRevision} />}
          {inDeployments && <DeploymentWorkspace key={page} pods={page === 'Pods'} headingRef={heading}
            deployments={deployments} loadError={deploymentError} busy={busy}
            feedback={<Feedback error={error === deploymentError ? '' : error} notice={notice} />}
            hosting={hostingMPP && stellarChatModule ? <StellarChatMount key={email + '-hosting'} hosting /> : null}
            onRefresh={() => run('refresh-deployments', () => readDeployments())}
            onStop={(id) => run('stop:' + id, async () => {
              const item = await api('/deployments/' + encodeURIComponent(id) + '/stop', { method: 'POST' })
              saveDeployment(item)
              setNotice('Deployment stopped.')
            })}
          />}
          {inChat && (stellarChatModule ? <StellarChatMount key={email} />
            : <p className="empty" role="status">Stellar Testnet Chat is unavailable.</p>)}
          {inBilling && <>
            <h1 ref={heading} tabIndex={-1}>Billing</h1>
            <p className="lede">View your wallet and AI or hosting settlements on Stellar Testnet.</p>
            <StellarWalletCard onFaucet={openFaucet} walletRevision={walletRevision} />
          </>}
          {stellarChatModule && (page === 'Usage' || inBilling) && <>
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
        </main>}
      </div>
    </div>
  )
}

const dockbenchRepository = 'https://github.com/EndPx/Dockbench'
const dockbenchGuide = dockbenchRepository + '#try-the-live-demo'
const dockbenchDocs = dockbenchRepository + '/blob/main/docs/gitbook/SUMMARY.md'
const technologies = [
  ['OCI images', 'oci'], ['Docker Hub', 'docker'], ['GHCR', 'github'], ['Quay', 'quay'],
  ['OpenAI API format', 'openai'], ['Workers AI', 'workers-ai'], ['Stellar Testnet', 'stellar'], ['MPP', 'mpp'],
]
const landingBadges = [
  ['Stellar Testnet', 'stellar'], ['Container Hosting', 'docker'], ['AI Router', 'qwen'],
]
const hostingBenefits = [
  'Dockbench detects the HTTP port for supported images and opens a private preview.',
  'The meter starts when the preview is ready.',
  'The pilot charges 1 MOCKUSDC per day, prorated by the running second, for runs of up to 30 minutes.',
]
const aiPaymentSteps = [
  [Wallet, 'Fund an AI channel', 'Review the reserve and approve the channel with your Stellar Testnet wallet.'],
  [BarChart3, 'Track request usage', 'See the model, input tokens, output tokens, and charge in Usage.'],
  [CircleCheck, 'Close and settle', 'Verify the provider payout and the refund of the unused reserve in the Testnet receipt.'],
]
const mppPaymentSteps = [
  [Wallet, 'Fund a channel', 'Fund a separate channel for each service with Dockbench-issued MOCKUSDC on Stellar Testnet.'],
  [Activity, 'Meter usage', 'Hosting is measured by running seconds. AI Router is measured by input and output tokens.'],
  [CircleCheck, 'Close and settle', 'The provider receives the usage charge and the unused funds return to your wallet.'],
]
const themeOptions = [['system', 'Use system theme', Monitor], ['light', 'Use light theme', Sun], ['dark', 'Use dark theme', Moon]]

function PublicHeader({ signedIn, authMode, submissionLanding }) {
  const top = useRef(null)

  useEffect(() => {
    const marker = top.current
    const layout = marker?.parentElement
    if (!layout || !('IntersectionObserver' in window)) return

    const observer = new IntersectionObserver(([entry]) => {
      layout.dataset.scrolled = String(!entry.isIntersecting)
    })
    observer.observe(marker)
    return () => observer.disconnect()
  }, [])

  return <>
    <div className="landing-top" ref={top} aria-hidden="true" />
    <header className="landing-header">
      <a className="brand-link" href="/" aria-label="Dockbench home"><Brand /></a>
      <nav aria-label="Public navigation">
        {submissionLanding
          ? <a className="submission-docs" href={dockbenchDocs} target="_blank" rel="noopener noreferrer">Docs <span aria-hidden="true">↗</span></a>
          : <a href="/#capabilities">Capabilities</a>}
        {signedIn ? <a className="button primary" href="/dashboard">Dashboard</a> : <>
          <a className="button submission-login" href="/login" aria-current={authMode === 'login' ? 'page' : undefined}>Login</a>
          {(!unifiedPrivyLogin || submissionLanding) && <a className="button primary" href={accountEntry} aria-current={authMode === 'register' ? 'page' : undefined}>Sign up <span aria-hidden="true">↗</span></a>}
        </>}
      </nav>
    </header>
  </>
}

const googleRedirectMessages = new Map([
  ['rejected', 'Google sign-in could not be completed. Try again.'],
  ['email-in-use', 'An account already uses this email. Sign in with its original method.'],
])

function PrivyModalLogin({ autoOpen }) {
  const container = useRef(null)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    let dispose
    const modulePath = import.meta.env.VITE_DOCKBENCH_PRIVY_LOGIN_MODULE
    if (!modulePath) return
    import(/* @vite-ignore */ (attempt ? modulePath + "?retry=" + attempt : modulePath)).then(({ mountPrivyLogin }) => {
      if (!cancelled) dispose = mountPrivyLogin(container.current, { autoOpen })
    }).catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; dispose?.() }
  }, [attempt, autoOpen])
  return <>
    <div ref={container} aria-label="Privy sign-in" />
    {failed && <><p role="alert">Could not load Privy sign-in.</p><button type="button" onClick={() => {
      setFailed(false)
      setAttempt(value => value + 1)
    }}>Retry loading Privy</button></>}
  </>
}

function AuthPage({ mode, session, unavailableWorkspace, privyLogin, health, busy, error, theme, onThemeChange, onSubmit, onGoogle, onSendEmailCode, onVerifyEmailCode, onResetError, onRetry }) {
  const [registration, setRegistration] = useState(null)
  const [settingPassword, setSettingPassword] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [loginVerificationAttempt, setLoginVerificationAttempt] = useState(0)
  const [usePassword, setUsePassword] = useState(false)
  const [codeSent, setCodeSent] = useState(false)
  const [emailDraft, setEmailDraft] = useState('')
  const search = new URLSearchParams(window.location.search)
  const redirectResult = search.get('google')
  const autoOpenPrivy = unifiedPrivyLogin && window.location.pathname === '/login' && search.get('legacy') !== '1'
  const redirectMessage = mode === 'login' ? googleRedirectMessages.get(redirectResult) : ''
  const googleAvailable = Boolean(session?.supabaseGoogle)
  const registering = mode === 'register'
  const canUseEmailCode = !registering && Boolean(session?.emailCodeAvailable)
  const emailCodeLogin = canUseEmailCode && !usePassword
  const title = codeSent ? 'Check your email' : settingPassword ? 'Set your password' : registering ? 'Create your account' : 'Welcome back'
  const intro = codeSent ? `If ${emailDraft} is registered, a code is on its way.` : settingPassword ? 'Choose a password to finish creating your Dockbench account.' : registering ? 'Start managing your containers today' : 'Sign in to your account to continue'
  const loginKey = emailCodeLogin ? (session?.emailCodeTurnstileSiteKey ?? session?.loginTurnstileSiteKey) : session?.loginTurnstileSiteKey
  const siteKey = registering ? session?.turnstileSiteKey : loginKey
  const inlinePrivy = unifiedPrivyLogin || (privyLogin && Boolean(import.meta.env.VITE_DOCKBENCH_PRIVY_LOGIN_MODULE))
  const showProfile = registering && Boolean(submission || siteKey)
  const reviewEmailUnavailable = import.meta.env.MODE === 'sumopod-review' && registering && !siteKey
  const heading = unavailableWorkspace ? 'Dashboard temporarily unavailable'
    : inlinePrivy ? (registering ? 'Create a Dockbench account' : 'Sign in to Dockbench') : title
  const description = unavailableWorkspace ? 'Try connecting again in a moment.'
    : inlinePrivy ? 'Continue with email, Google, or a wallet.' : intro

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

  return <div className={`landing ${submission ? 'landing-submission' : 'landing-public'} submission-auth-page${registering ? '' : ' auth-login'}${unifiedPrivyLogin && !submission ? ' dockbench-signin' : ''}`}>
    <a href="#submission-auth-content" className="landing-skip" onClick={(event) => {
      event.preventDefault()
      document.getElementById('submission-auth-content').focus()
    }}>Skip to content</a>
    <PublicHeader authMode={mode} submissionLanding={Boolean(submission)} />
    <main className="submission-auth-main" id="submission-auth-content" tabIndex={-1}>

      <section className="submission-auth-card" aria-labelledby="submission-auth-title">
        <h1 id="submission-auth-title">{heading}</h1>
        <p className="submission-auth-intro">{description}</p>
        <Feedback error={error || redirectMessage} />
        {session ? <>
          {inlinePrivy && <PrivyModalLogin autoOpen={autoOpenPrivy} />}
          {!unifiedPrivyLogin && (!inlinePrivy || redirectMessage || search.get('legacy') === '1') && <details className="auth-legacy" open>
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
    <PublicFooter theme={theme} onThemeChange={onThemeChange} submissionLanding={Boolean(submission)} authPage />
  </div>
}

function PublicFooter({ signedIn, theme, onThemeChange, submissionLanding, authPage }) {
  const sectionPrefix = authPage ? '/' : ''
  const themeControls = onThemeChange && (
      <div className="submission-theme-switch" role="group" aria-label="Theme">
        {themeOptions.map(([value, label, Icon]) => <button type="button" key={value} aria-label={label} aria-pressed={theme === value} title={label} onClick={() => onThemeChange(value)}><Icon size={15} aria-hidden="true" /></button>)}
      </div>
  )
  if (!submissionLanding) return <footer className="landing-footer public-site-footer">
    <div>
      <Brand />
      <p>Deploy apps, try AI models, and track Stellar Testnet usage in one workspace.</p>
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
        <p>Container Hosting and AI Router with usage-based payments on Stellar Testnet.</p>
        <a href={dockbenchRepository}>GitHub <ExternalLink size={15} aria-hidden="true" /></a>
      </div>
      <nav aria-label="Products">
        <strong>Products</strong>
        <a href={sectionPrefix + '#capabilities'}>Container Hosting</a>
        <a href={sectionPrefix + '#landing-ai-title'}>AI Router</a>
      </nav>
      <nav aria-label="Resources">
        <strong>Resources</strong>
        <a href={dockbenchGuide}>Demo guide <ExternalLink size={14} aria-hidden="true" /></a>
        <a href={sectionPrefix + '#how-it-works'}>How it works</a>
        <a href={sectionPrefix + '#mpp-payments'}>How MPP works</a>
        <a href={sectionPrefix + '#landing-faq'}>FAQ</a>
        <a href={sectionPrefix + '#testnet-proof'}>Testnet receipts</a>
      </nav>
    </div>
    <div className="submission-footer-bottom">
      <small>© 2026 Dockbench · Layout adapted from SumoPod</small>
      {themeControls}
    </div>
  </footer>
}

function TechnologyStrip({ publicImages, submission, theme }) {
  const items = submission || publicImages ? technologies : [['Field Notes', Box], ['Workers AI', 'workers-ai'], ['OpenAI-compatible API', 'openai']]
  const logos = items.map(([label, mark]) => <li key={label}><span><LandingMark mark={mark} theme={theme} /></span>{label}</li>)
  return <section className="landing-technology landing-reveal" aria-labelledby="technology-title">
    <h2 id="technology-title">{submission ? 'Registries, AI, and payments' : 'Tools in the workspace'}</h2>
    <div className="landing-workflow-lanes">
      <div className="landing-workflow-track">
        <ul className="landing-workflow-sequence">{logos}</ul>
        <ul className="landing-workflow-sequence workflow-repeat" aria-hidden="true">{logos}</ul>
        {submission && <ul className="landing-workflow-sequence workflow-repeat" aria-hidden="true">{logos}</ul>}
      </div>
    </div>
  </section>
}

function LandingWorkspacePreview({ health }) {
  return <div className="dbx-home-preview">
    <div className="dbx-home-preview-bar"><Brand /><Runtime health={health} /></div>
    <div className="dbx-home-preview-body">
      <div className="dbx-home-preview-nav">
        <span><House size={16} aria-hidden="true" /> Overview</span>
        <span><Box size={16} aria-hidden="true" /> Apps</span>
        <span><MessageSquare size={16} aria-hidden="true" /> Chat</span>
        <span><Activity size={16} aria-hidden="true" /> Usage</span>
      </div>
      <div className="dbx-home-preview-content">
        <h2>Workspace overview</h2>
        <div className="dbx-home-preview-cards">
          <article><Box size={19} aria-hidden="true" /><strong>Container Hosting</strong><span>Deploy and open a private preview.</span></article>
          <article><Sparkles size={19} aria-hidden="true" /><strong>AI Router</strong><span>Chat or connect through the API.</span></article>
        </div>
        <p className="dbx-home-preview-usage"><Activity size={17} aria-hidden="true" /> Review metered usage and Stellar Testnet receipts.</p>
      </div>
    </div>
  </div>
}

function LandingScreenshot({ image, theme, lazy = false }) {
  return <picture>
    {theme === 'system' && <source media="(prefers-color-scheme: dark)" srcSet={image.dark} />}
    <img src={theme === 'dark' ? image.dark : image.light} width={1200} height={750} loading={lazy ? 'lazy' : undefined} decoding="async" alt={image.alt} />
  </picture>
}

function LandingSteps({ steps }) {
  return <ol className="landing-steps" role="list">
    {steps.map(([Icon, title, description]) => <li key={title}>
      <span className="landing-step-icon" aria-hidden="true"><Icon size={17} /></span>
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </li>)}
  </ol>
}

function LandingResourceLink({ href, icon: Icon, children }) {
  return <a className="button landing-resource-link" href={href}>
    <span className="landing-resource-icon" aria-hidden="true"><Icon size={15} /></span>
    <span className="landing-resource-label">{children}</span>
    <ExternalLink className="landing-resource-external" size={14} aria-hidden="true" />
  </a>
}

function LandingPayments() {
  return <section className="landing-mpp landing-reveal" id="mpp-payments" aria-labelledby="landing-mpp-title">
    <header className="landing-mpp-heading">
      <div>
        <h2 id="landing-mpp-title">How MPP payments work</h2>
        <p>Tempo and Stripe co-authored the Machine Payments Protocol (MPP). Dockbench uses Stellar MPP Session for Container Hosting and AI Router.</p>
      </div>
      <nav className="landing-mpp-links" aria-label="MPP resources">
        <LandingResourceLink href="https://stripe.com/blog/machine-payments-protocol" icon={Activity}>MPP announcement</LandingResourceLink>
        <LandingResourceLink href="https://developers.stellar.org/docs/build/agentic-payments/mpp/channel-guide" icon={BookOpen}>Stellar MPP Session guide</LandingResourceLink>
      </nav>
    </header>
    <LandingSteps steps={mppPaymentSteps} />
  </section>
}

const recordedSettlements = [
  {
    title: 'Container Hosting',
    usage: '71 seconds',
    detail: 'Billable runtime',
    payout: '0.0008217',
    refund: '0.0291783',
    hash: '5358963590ac16193123fe69165f8502586bca7d10b71d1163372b7d0538f13f',
  },
  {
    title: 'AI Router · Chat',
    usage: '45 input · 3 output',
    detail: 'Qwen Coder tokens',
    payout: '0.0000606',
    refund: '0.9991059',
    hash: '96505f5b7640ed203d405842fac641110adf3a6edbff945e91200e2ae5549fb5',
  },
  {
    title: 'AI Router · API',
    usage: '45 input · 3 output',
    detail: 'Qwen Coder tokens',
    payout: '0.0000606',
    refund: '0.9991665',
    hash: '6c8a9c06f1388727fd7f6965e388d4f1669ffc9f0bf2a936796ced58ed06b12e',
  },
]

function LandingProof() {
  return <section className="landing-mpp landing-proof" id="testnet-proof" aria-labelledby="landing-proof-title" tabIndex={-1}>
    <header className="landing-mpp-heading">
      <div>
        <h2 id="landing-proof-title">Stellar Testnet evidence</h2>
        <p>Explore the recorded AI replay and check the payout and refund for Hosting, Chat and API on the Testnet ledger. No account needed.</p>
      </div>
      <LandingResourceLink href="/assets/dockbench/evidence/replay.html" icon={BookOpen}>Open recorded AI replay</LandingResourceLink>
    </header>
    {recordedSettlements.map(({ title, usage, detail, payout, refund, hash }) => (
      <article className="landing-mpp-receipt" key={hash}>
        <header>
          <h3>{title}</h3>
          <a className="button" href={'https://stellar.expert/explorer/testnet/tx/' + hash} aria-label={title + ' Testnet receipt'}>
            View Testnet receipt <ExternalLink size={14} aria-hidden="true" />
          </a>
        </header>
        <dl>
          <div><dt>{detail}</dt><dd className="landing-proof-usage">{usage}</dd></div>
          <div><dt>Provider payout</dt><dd>{payout} <small>MOCKUSDC</small></dd></div>
          <div><dt>Wallet refund</dt><dd>{refund} <small>MOCKUSDC</small></dd></div>
        </dl>
      </article>
    ))}
    <p className="landing-proof-note">The AI replay covers separate recorded runs. The cards above show the Hosting, Chat and API settlements from the submission evidence.</p>
  </section>
}

function Landing({ health, publicImages, signedIn, theme, onThemeChange }) {
  const landingRef = useRef(null)
  const headline = submission ? 'Pay per token for AI and per second for containers.' : 'Run containers and AI in one workspace.'

  useEffect(() => {
    const landing = landingRef.current
    if (!landing) return

    const anchor = document.getElementById(window.location.hash.slice(1))
    if (anchor && landing.contains(anchor)) anchor.scrollIntoView({ block: 'start' })
    if (!('IntersectionObserver' in window)) return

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
    landing.querySelectorAll('.landing-product, .landing-technology, .how-it-works-root').forEach((section) => motionObserver.observe(section))

    return () => {
      revealObserver.disconnect()
      motionObserver.disconnect()
    }
  }, [])

  return <div className={submission ? 'landing landing-submission' : 'landing landing-public dockbench-home'} ref={landingRef}>
    <a href="#landing-content" className="landing-skip">Skip to content</a>
    <PublicHeader signedIn={signedIn} submissionLanding={Boolean(submission)} />
    <main id="landing-content" tabIndex={-1}>
      <section className="landing-hero" aria-labelledby="landing-title">
        <div>
          {submission && <a className="submission-partner" href={dockbenchRepository + '#verified-production-receipts'}>
            <picture className="submission-partner-logo">
              {theme === 'system' && <source media="(prefers-color-scheme: dark)" srcSet="/assets/dockbench/stellar-white.png" />}
              <img src={theme === 'dark' ? '/assets/dockbench/stellar-white.png' : '/assets/dockbench/stellar-black.png'}
                width={72} height={18} alt="Stellar" />
            </picture>
            <span>Testnet</span>
            <ExternalLink size={14} aria-hidden="true" />
          </a>}
          <h1 id="landing-title" key={headline} aria-label={headline}>{headline.split(' ').map((word, index) => (
            <React.Fragment key={index}>
              {submission && index === 5 && <br className="submission-line-break" />}
              <span className="landing-word" aria-hidden="true"><span style={{ '--word-index': index }}>{word}</span></span>{' '}
            </React.Fragment>
          ))}</h1>
          {submission && <p>Container Hosting and AI Router</p>}
          <p className="lede">{submission ? 'Run a temporary HTTP service for a smoke test, then ask an AI model to help interpret the response. Dockbench gives you a place to do both and a separate usage receipt for each job.' : publicImages ? 'Start a container from a public registry, open a private preview, and try AI models in the same workspace.' : 'Run the Dockbench demo container, open a private preview, and try AI models on Stellar Testnet.'}</p>
          <div className="landing-hero-actions">
            <a className="button primary" href={signedIn ? '/dashboard' : accountEntry}>{submission ? (signedIn ? 'Open dashboard' : 'Try Dockbench') : signedIn ? 'Open dashboard' : unifiedPrivyLogin ? 'Get started' : 'Create an account'} {submission ? <ExternalLink size={14} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}</a>
            <a className="button landing-proof-cta" href="#testnet-proof" lang="id">Lihat bukti tanpa akun <ArrowRight size={16} aria-hidden="true" /></a>
          </div>
        </div>
      </section>
      <figure className="landing-product">
        <div className="landing-product-window">
          {submission ? <LandingScreenshot image={submission.screenshots.hero} theme={theme} /> : <LandingWorkspacePreview health={health} />}
        </div>
        {submission && landingBadges.map(([label, mark], index) => (
          <div key={label} className={`landing-float landing-float-provider provider-${index}`} aria-hidden="true">
            <LandingMark mark={mark} theme={theme} />{index > 0 && label}
          </div>
        ))}
      </figure>
      <section className="landing-feature landing-reveal" id="capabilities" aria-labelledby="capabilities-title">
        {submission ? <div className="submission-feature-copy">
          <span className="submission-kicker"><LandingMark mark="docker" theme={theme} /> Container Hosting</span>
          <h2 id="capabilities-title">Deploy from a public container image</h2>
          <p>In Container Hosting, paste a public Linux amd64 image from Docker Hub, GHCR, or Quay.</p>
          <ul>{hostingBenefits.map((benefit) => <li key={benefit}><CircleCheck size={17} aria-hidden="true" />{benefit}</li>)}</ul>
        </div> : <div>
          <h2 id="capabilities-title">See what your deployment is doing</h2>
          <p>{publicImages ? 'Choose an image and HTTP port, then follow it from provisioning to Running.' : 'Start the demo container and follow it from provisioning to Running.'}</p>
          <ul><li>Open the running app in a private preview.</li><li>Stop the container and close its preview from Deployments.</li></ul>
        </div>}
        <div className="landing-feature-frame">
          {submission
            ? <LandingScreenshot image={submission.screenshots.features} theme={theme} lazy />
            : <div className="landing-preview-summary"><strong>Container deployments</strong><span>Choose an image, inspect its status, and open its preview from Dockbench.</span></div>}
        </div>
      </section>
      {submission ? <section className="landing-ai-section landing-reveal" aria-labelledby="landing-ai-title">
        <div>
          <span className="submission-kicker"><LandingMark mark="qwen" theme={theme} /> AI Router</span>
          <h2 id="landing-ai-title">Run models from chat or your API client</h2>
          <p>Use AI Router to call AI models from Chat or an OpenAI-compatible client. Usage shows the model, input tokens, output tokens, and charge.</p>
          <a href={dockbenchRepository + '#run-a-metered-ai-request'}>Read the AI walkthrough <ArrowRight size={16} aria-hidden="true" /></a>
        </div>
        <LandingSteps steps={aiPaymentSteps} />
      </section> : <section className="capabilities landing-reveal" aria-labelledby="landing-ai-title">
        <h2 id="landing-ai-title">AI usage you can check</h2>
        <div className="capability-grid">
          <article><Sparkles size={22} aria-hidden="true" /><h3>Compare models</h3><p>Try the available models in Playground.</p></article>
          <article><KeyRound size={22} aria-hidden="true" /><h3>Connect via API</h3><p>Create a Dockbench API key to call the AI endpoint.</p></article>
          <article><CircleDollarSign size={22} aria-hidden="true" /><h3>Review payments</h3><p>Check token usage and Stellar Testnet receipts in Usage.</p></article>
        </div>
      </section>}
      {submission && <><HowItWorksSection theme={theme} /><LandingPayments /></>}
      <LandingProof />
      <TechnologyStrip publicImages={publicImages} submission={submission} theme={theme} />
      {submission && <TextRevealFAQs />}
      <section className="landing-end landing-reveal">
        {submission ? <div className="submission-cta-copy">
          <Brand />
          <h2>Try Dockbench on Stellar Testnet</h2>
          <p>To try a run, sign in with Privy, activate your Testnet wallet in Faucet, and claim MOCKUSDC. Open a channel to deploy an image in Apps or send a prompt in Chat. Close it to see the payout and refund.</p>
          <div className="submission-cta-links">
            {signedIn ? <a href="/dashboard">Dashboard <span aria-hidden="true">↗</span></a> : <>
              <a href={accountEntry}>Get started <span aria-hidden="true">↗</span></a>
              <a href={dockbenchGuide}>Read the demo guide <span aria-hidden="true">↗</span></a>
            </>}
          </div>
        </div> : <div><h2>Ready to run your first app?</h2><a className="button" href={signedIn ? '/dashboard' : accountEntry}>{signedIn ? 'Open dashboard' : unifiedPrivyLogin ? 'Get started' : 'Create an account'} <ArrowRight size={17} aria-hidden="true" /></a></div>}
        <div className="landing-end-preview">
          {submission
            ? <LandingScreenshot image={submission.screenshots.callToAction} theme={theme} lazy />
            : <div className="landing-preview-summary"><strong>Deploy, chat, and track usage</strong></div>}
        </div>
      </section>
    </main>
    <PublicFooter signedIn={signedIn} theme={theme} onThemeChange={onThemeChange} submissionLanding={Boolean(submission)} />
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

createRoot(document.getElementById('root')).render(<App />)
