import React, { useState } from 'react'
import { ArrowLeft, ArrowRight, Cloud, Download, ExternalLink, Layers, RefreshCw } from 'lucide-react'
import { appTemplates } from './app-templates'
import { LoadingRows } from './dashboard-skeleton'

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
}

export const isPendingDeployment = (status) => statusLabels[status] === 'Provisioning' || status === 'stopping'

function DeploymentRow({ item, busy, onStop }) {
  const expectedPreview = `/api/deployments/${encodeURIComponent(item.id)}/preview`
  const running = item.status === 'running'
  const pending = isPendingDeployment(item.status)
  const stateClass = running ? 'good' : pending ? 'pending' : item.status === 'failed' ? 'failed' : ''
  const date = new Date(item.createdAt)

  return (
    <tr>
      <th scope="row">
        <div className="deployment-identity">
          <span className="deployment-record-icon">{item.image ? <Layers size={17} aria-hidden="true" /> : <Cloud size={17} aria-hidden="true" />}</span>
          <div className="deployment-info">
            <strong>{item.name}</strong>
            {item.image && item.image !== item.name && <small>{item.image}</small>}
            {item.error && <small className="danger">{item.error}</small>}
          </div>
        </div>
      </th>
      <td>{item.image ? (item.port ? `HTTP ${item.port}` : 'OCI image') : 'Managed app'}</td>
      <td><span className={`state ${stateClass}`}>{statusLabels[item.status] ?? item.status}</span></td>
      <td><time dateTime={item.createdAt}>{date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time></td>
      <td>{running && <div className="row-actions">
        {item.previewUrl === expectedPreview && <a className="button" href={item.previewUrl} target="_blank" rel="noopener noreferrer">Open preview <ExternalLink size={14} aria-hidden="true" /></a>}
        <button disabled={!!busy} onClick={() => onStop(item.id)}>{busy === 'stop:' + item.id ? 'Stopping…' : 'Stop'}</button>
      </div>}</td>
    </tr>
  )
}

function DeploymentTable({ deployments, loadError, pods, busy, onRefresh, onStop }) {
  const kind = pods ? 'Pods' : 'Apps'
  return <section className="panel deployment-records" aria-labelledby="deployment-list-title">
    <header className="deployment-list-header">
      <div>
        <h2 id="deployment-list-title">{pods ? 'Pod deployments' : 'Deployments'}</h2>
        {deployments && <p className="deployment-count">{deployments.length} {deployments.length === 1 ? 'deployment' : 'deployments'}</p>}
      </div>
      <button type="button" disabled={!!busy} onClick={onRefresh}>
        <RefreshCw size={16} aria-hidden="true" />{busy === 'refresh-deployments' ? 'Refreshing…' : 'Refresh'}
      </button>
    </header>
    {loadError && <p className="feedback error" role="alert">{loadError}</p>}
    {deployments?.length ? <div className="deployment-table-scroll" role="region" aria-label={kind + ' deployment table'} tabIndex={0}><table aria-label={kind}>
      <thead><tr><th scope="col">Name</th><th scope="col">{pods ? 'Port' : 'Type'}</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Actions</th></tr></thead>
      <tbody>{deployments.map((item) => <DeploymentRow key={item.id} item={item} busy={busy} onStop={onStop} />)}</tbody>
    </table></div> : deployments === null
      ? !loadError && <LoadingRows label="Loading deployments…" />
      : <div className="deployment-empty" role="status">
        <span className="deployment-record-icon" aria-hidden="true">
          {pods ? <Layers size={18} /> : <Cloud size={18} />}
        </span>
        <p>{pods ? 'No pods deployed yet.' : 'No apps deployed yet.'}</p>
      </div>}
  </section>
}

export function DeploymentWorkspace({ pods, headingRef, deployments, loadError, busy, feedback, hosting, onRefresh, onStop }) {
  const [view, setView] = useState('list')
  const [template, setTemplate] = useState(null)
  const filtered = deployments?.filter((item) => Boolean(item.image) === pods) ?? null
  const showConfig = view === 'configure' && Boolean(template)
  const showCatalog = view === 'catalog'
  const showList = !showConfig && !showCatalog
  const title = showConfig ? `Set up ${template.name}` : showCatalog ? 'App templates' : pods ? 'Pods' : 'Apps'
  const description = showConfig
    ? 'Review the Docker Compose template for your own host.'
    : showCatalog ? 'Review setup instructions and Compose files for your own Docker host.'
      : pods ? 'Review your OCI deployment history.' : 'Manage deployments, open private previews, and browse self-hosted templates.'
  const changeView = (next) => {
    setView(next)
    requestAnimationFrame(() => headingRef.current?.focus())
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
      {showList && <DeploymentTable deployments={filtered} loadError={loadError} pods={pods} busy={busy} onRefresh={onRefresh} onStop={onStop} />}
      {showCatalog && <div className="app-catalog">
        {appTemplates.map((item) => <section key={item.id} className="panel app-template" aria-labelledby={item.id + '-template'}>
          <div className="app-template-heading">
            <span className="app-template-logo app-template-initial" aria-hidden="true">{item.name[0]}</span>
            <span className="state">{item.mode}</span>
          </div>
          <h2 id={item.id + '-template'}>{item.name}</h2>
          <p>{item.description}</p>
          {item.compose ? <button type="button" className="primary" disabled={!!busy} onClick={() => {
            setTemplate(item)
            changeView('configure')
          }}>Review template <ArrowRight size={16} aria-hidden="true" /></button> :
            <a className="button" href={item.docs} target="_blank" rel="noopener noreferrer">Open setup guide <ExternalLink size={15} aria-hidden="true" /></a>}
        </section>)}
      </div>}
      {showConfig && <div className="deployment-config">
        <section className="panel app-configuration">
          <h2>App configuration</h2>
          <div className="app-template-selection">
            <span className="app-template-logo app-template-initial" aria-hidden="true">{template.name[0]}</span>
            <div><strong>{template.name}</strong><p>Docker Compose template</p></div>
          </div>
          <div className="app-template-setup">
            <p>Run the downloaded template on a machine with Docker Compose.</p>
            <code>{template.setup ?? `docker compose -f ${template.compose} up -d`}</code>
            <a href={template.docs} target="_blank" rel="noopener noreferrer">{template.name} setup guide <ExternalLink size={14} aria-hidden="true" /></a>
          </div>
        </section>
        <section className="panel deployment-summary">
          <h2>Deployment summary</h2>
          <dl>
            <div><dt>Template</dt><dd>{template.name}</dd></div>
            <div><dt>Access</dt><dd>{template.access ?? `http://localhost:${template.port}`}</dd></div>
            <div><dt>Storage</dt><dd>Persistent Docker storage</dd></div>
          </dl>
          <a className="button primary" href={import.meta.env.BASE_URL + 'app-templates/' + template.compose} download={template.compose}>
            <Download size={16} aria-hidden="true" />Download Compose
          </a>
        </section>
      </div>}
    </div>
  )
}
