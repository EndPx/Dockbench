import React, { useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, Cloud, Download, ExternalLink, Layers, RefreshCw } from 'lucide-react'
import { appTemplates } from './app-templates'
import { LoadingRows, Skeleton } from './dashboard-skeleton'
import { ManagedHermes, useManagedHermes } from './managed-hermes'

const templateAssets = import.meta.env.BASE_URL + 'app-templates/'
const hermesTemplate = appTemplates.find((template) => template.id === 'hermes')

const statusLabels = {
  pending: 'Provisioning',
  queued: 'Provisioning',
  starting: 'Provisioning',
  deploying: 'Provisioning',
  creating: 'Provisioning',
  building: 'Provisioning',
  provisioning: 'Provisioning',
  stopping: 'Stopping',
  running: 'Running',
  stopped: 'Stopped',
  failed: 'Failed',
  checking: 'Checking…',
  unavailable: 'Host unavailable',
}

export const isPendingDeployment = (status) => statusLabels[status] === 'Provisioning' || status === 'stopping'

function DeploymentRow({ item, busy, onStop, icon, actions }) {
  const expectedPreview = `/api/deployments/${encodeURIComponent(item.id)}/preview`
  const running = item.status === 'running'
  const pending = isPendingDeployment(item.status)
  const stateClass = running ? 'good' : pending ? 'pending' : item.status === 'failed' ? 'failed' : ''
  const date = item.createdAt ? new Date(item.createdAt) : null

  return (
    <tr>
      <th scope="row">
        <div className="deployment-identity">
          <span className="deployment-record-icon">{icon ?? (item.image ? <Layers size={17} aria-hidden="true" /> : <Cloud size={17} aria-hidden="true" />)}</span>
          <div className="deployment-info">
            <strong>{item.name}</strong>
            {item.image && item.image !== item.name && <small>{item.image}</small>}
            {item.error && <small className="danger">{item.error}</small>}
          </div>
        </div>
      </th>
      <td>{item.image ? (item.port ? `HTTP ${item.port}` : 'OCI image') : 'Managed app'}</td>
      <td><span className={`state ${stateClass}`}>{statusLabels[item.status] ?? item.status}</span></td>
      <td>{date ? <time dateTime={item.createdAt}>{date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time> : <span aria-label="Creation date unavailable">—</span>}</td>
      <td>{actions ?? (running && <div className="row-actions">
        {item.previewUrl === expectedPreview && <a className="button" href={item.previewUrl} target="_blank" rel="noopener noreferrer">Open preview <ExternalLink size={14} aria-hidden="true" /></a>}
        <button disabled={!!busy} onClick={() => onStop(item.id)}>{busy === 'stop:' + item.id ? 'Stopping…' : 'Stop'}</button>
      </div>)}</td>
    </tr>
  )
}

function DeploymentRowSkeleton() {
  return <tr className="deployment-row-skeleton" aria-hidden="true">
    <td><div className="deployment-identity"><Skeleton shape="deployment-icon" /><Skeleton shape="deployment-name" /></div></td>
    <td><Skeleton shape="deployment-type" /></td>
    <td><Skeleton shape="deployment-status" /></td>
    <td><Skeleton shape="deployment-date" /></td>
    <td><Skeleton shape="deployment-action" /></td>
  </tr>
}

function DeploymentTable({ deployments, loadError, pods, busy, onRefresh, onStop, hermesRow, hermesLoading }) {
  const kind = pods ? 'Pods' : 'Apps'
  const count = (deployments?.length ?? 0) + (hermesRow ? 1 : 0)
  const loading = hermesLoading || (deployments === null && !loadError)
  return <section className="panel deployment-records" aria-labelledby="deployment-list-title">
    <header className="deployment-list-header">
      <div>
        <h2 id="deployment-list-title">{pods ? 'Pod deployments' : 'Deployments'}</h2>
        {!pods && loading
          ? <div className="deployment-count"><Skeleton shape="deployment-count" /></div>
          : deployments && <p className="deployment-count">{count} {count === 1 ? 'deployment' : 'deployments'}</p>}
      </div>
      <button type="button" disabled={!!busy} onClick={onRefresh}>
        <RefreshCw size={16} aria-hidden="true" />{busy === 'refresh-deployments' ? 'Refreshing…' : 'Refresh'}
      </button>
    </header>
    {loadError && <p className="feedback error" role="alert">{loadError}</p>}
    {!pods && loading && <p className="workspace-loading-label" role="status">Loading deployments…</p>}
    {count > 0 || (!pods && loading) ? <div className="deployment-table-scroll" role="region" aria-label={kind + ' deployment table'} tabIndex={0}><table aria-label={kind} aria-busy={!pods && loading}>
      <thead><tr><th scope="col">Name</th><th scope="col">{pods ? 'Port' : 'Type'}</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Actions</th></tr></thead>
      <tbody>
        {hermesLoading || (!pods && loading && count === 0) ? <DeploymentRowSkeleton /> : hermesRow}
        {deployments?.map((item) => <DeploymentRow key={item.id} item={item} busy={busy} onStop={onStop} />)}
      </tbody>
    </table></div> : deployments !== null
      ? <div className="deployment-empty" role="status">
        <span className="deployment-record-icon" aria-hidden="true">
          {pods ? <Layers size={18} /> : <Cloud size={18} />}
        </span>
        <p>{pods ? 'No pods deployed yet.' : 'No apps deployed yet.'}</p>
      </div> : null}
    {pods && deployments === null && !loadError && <LoadingRows label="Loading deployments…" />}
  </section>
}

function TemplateLogo({ template, size = 44 }) {
  return <img className="app-template-logo" data-app-logo={template.logo} src={templateAssets + 'logos/' + template.logo}
    width={size} height={size} alt="" />
}

export function DeploymentWorkspace({ pods, headingRef, deployments, loadError, busy, feedback, hosting, onRefresh, onStop }) {
  const [view, setView] = useState('list')
  const [template, setTemplate] = useState(null)
  const hermes = useManagedHermes(!pods)
  const filtered = deployments?.filter((item) => Boolean(item.image) === pods && (pods || item.status !== 'failed')) ?? null
  const showConfig = view === 'configure' && Boolean(template)
  const showCatalog = view === 'catalog'
  const showList = view === 'list'
  const showHermes = view === 'hermes'
  const selfHostHermes = showConfig && template.id === hermesTemplate.id
  const title = showHermes ? hermesTemplate.name : showConfig ? `Self-host ${template.name}`
    : showCatalog ? 'App templates' : pods ? 'Pods' : 'Apps'
  const description = showHermes ? 'Manage your private Hermes deployment and its conversations.'
    : showConfig ? 'Run this Docker Compose template on your own host.'
    : showCatalog ? 'Review setup instructions and Compose files for your own Docker host.'
    : pods ? 'Review your OCI deployment history.' : 'Manage deployments, open private previews, and browse self-hosted templates.'
  const changeView = (next) => {
    setView(next)
    requestAnimationFrame(() => headingRef.current?.focus())
  }

  const hermesRow = !pods && hermes.status?.available && <DeploymentRow
    item={{ id: hermesTemplate.id, name: hermesTemplate.name, status: hermes.state }}
    icon={<TemplateLogo template={hermesTemplate} size={28} />}
    actions={<div className="row-actions">
      <button type="button" onClick={() => changeView('hermes')}>Open Hermes <ArrowRight size={15} aria-hidden="true" /></button>
    </div>} />

  function refreshDeployments() {
    onRefresh()
    if (!pods) hermes.update()
  }

  return (
    <div className="deployment-workspace">
      <header className="deployment-heading">
        <div className="deployment-heading-label">
          {!showList && <button type="button" aria-label={showConfig ? 'Back to app catalog' : 'Back to deployment list'} disabled={!!busy} onClick={() => changeView(showConfig ? 'catalog' : 'list')}>
            <ArrowLeft size={18} aria-hidden="true" />
          </button>}
          <div><h1 ref={headingRef} tabIndex={-1}>{title}</h1><p className="lede">{description}</p></div>
        </div>
        {showList && !pods && <div className="deployment-heading-actions">
          <button type="button" className="primary" disabled={!!busy} onClick={() => changeView('catalog')}>
            <Layers size={16} aria-hidden="true" />Browse templates
          </button>
        </div>}
      </header>
      {feedback}
      {showList && !pods && hosting}
      {showList && <DeploymentTable deployments={filtered} loadError={loadError} pods={pods} busy={busy}
        onRefresh={refreshDeployments} onStop={onStop} hermesRow={hermesRow} hermesLoading={!pods && hermes.loading} />}
      {showCatalog && <div className="app-catalog">
        {appTemplates.map((item) => <section key={item.id} className="panel app-template" aria-labelledby={item.id + '-template'}>
          <div className="app-template-heading">
            <TemplateLogo template={item} />
            <span className="state">{item.mode}</span>
          </div>
          <h2 id={item.id + '-template'}>{item.name}</h2>
          <p>{item.description}</p>
          <button type="button" className="primary" disabled={!!busy} onClick={() => {
            setTemplate(item)
            changeView('configure')
          }}>Review template <ArrowRight size={16} aria-hidden="true" /></button>
        </section>)}
      </div>}
      {showHermes && <ManagedHermes {...hermes} />}
      {selfHostHermes && <details className="panel hermes-self-host" open>
        <summary>
          <TemplateLogo template={template} />
          <span><strong>Self-host Hermes</strong><small>Docker Compose · Persistent storage</small></span>
          <ChevronDown className="hermes-self-host-chevron" size={18} aria-hidden="true" />
        </summary>
        <div className="hermes-self-host-body">
          <div className="app-template-setup">
            <p>Run these commands from the folder containing the Compose file.</p>
            <strong>Configure Hermes</strong>
            <code>{template.setup}</code>
            <strong>Start Hermes</strong>
            <code>{template.start}</code>
          </div>
          <div className="hermes-service-actions">
            <a className="button" href={templateAssets + template.compose} download={template.compose}>
              <Download size={16} aria-hidden="true" />Download Compose
            </a>
            <a href={template.docs} target="_blank" rel="noopener noreferrer">Hermes setup guide <ExternalLink size={14} aria-hidden="true" /></a>
          </div>
        </div>
      </details>}
      {showConfig && !selfHostHermes && <div className="deployment-config">
        <section className="panel app-configuration">
          <h2>App configuration</h2>
          <div className="app-template-selection">
            <TemplateLogo template={template} />
            <div><strong>{template.name}</strong><p>Docker Compose template</p></div>
          </div>
          <div className="app-template-setup">
            <p>Download the Compose file and run these commands from its folder in a terminal on your Docker host.</p>
            {template.setup && <>
              <strong>1. Configure Hermes</strong>
              <code>{template.setup}</code>
              <p>Choose your model provider in the setup wizard. Your configuration is saved in the Docker volume.</p>
              <strong>2. Start Hermes</strong>
            </>}
            <code>{template.start ?? `docker compose -f ${template.compose} up -d`}</code>
            <a href={template.docs} target="_blank" rel="noopener noreferrer">{template.name} setup guide <ExternalLink size={14} aria-hidden="true" /></a>
          </div>
        </section>
        <section className="panel deployment-summary">
          <h2>Self-host summary</h2>
          <dl>
            <div><dt>Template</dt><dd>{template.name}</dd></div>
            <div><dt>Access</dt><dd>{template.access ?? `http://localhost:${template.port}`}</dd></div>
            <div><dt>Storage</dt><dd>Persistent Docker storage</dd></div>
          </dl>
          <a className="button primary" href={templateAssets + template.compose} download={template.compose}>
            <Download size={16} aria-hidden="true" />Download Compose
          </a>
        </section>
      </div>}
    </div>
  )
}
