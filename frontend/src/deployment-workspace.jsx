import React, { useState } from 'react'
import { ArrowLeft, ArrowRight, Cloud, Download, ExternalLink, Layers, Plus, RefreshCw } from 'lucide-react'
import { appTemplates } from './app-templates'
import { BetaAccess } from './beta-access'

const exampleImage = 'docker.io/traefik/whoami:v1.11.0'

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

function formatRunLimit(seconds) {
  if (!(seconds > 0)) return ''
  if (seconds % 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
  const minutes = seconds / 60
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

function ImageLaunch({ session, busy, onDeploy }) {
  const pilot = !session.imagePublic
  const [image, setImage] = useState('')
  const [port, setPort] = useState('8080')
  const duration = formatRunLimit(session.imageTtlSeconds)
  const maxMiB = Number(session.imageMaxBytes) / 1048576

  return (
    <section className="panel image-deploy" aria-labelledby="image-deploy-title">
      <div className="section-head">
        <h2 id="image-deploy-title">{pilot ? 'Deploy pilot image' : 'Deploy a public image'}</h2>
        {!pilot && <button type="button" className="text-action" disabled={!!busy} onClick={() => {
          setImage(exampleImage)
          setPort('80')
        }}>Use example</button>}
      </div>
      <form id="pod-config" onSubmit={(event) => {
        event.preventDefault()
        onDeploy(pilot ? session.imagePinned : image.trim(), Number(port))
      }}>
        <label>{pilot ? 'Approved image ID' : 'Public OCI image'}
          <input name="image" aria-describedby="image-deploy-help" placeholder={pilot ? undefined : exampleImage} value={pilot ? session.imagePinned : image} onChange={(event) => setImage(event.target.value)} maxLength={255} required readOnly={pilot} spellCheck={false} autoComplete="off" />
        </label>
        <label>HTTP port
          <input name="port" type="number" min="1" max="65535" step="1" value={port} onChange={(event) => setPort(event.target.value)} required />
        </label>
      </form>
      <p id="image-deploy-help">{pilot ? 'The isolated runtime uses the approved, preloaded image.' : 'Use a tag or digest from Docker Hub, GHCR, or Quay. The app must serve HTTP on the selected port.'}</p>
      {(!pilot || duration) && <dl className="deploy-limits">
        {!pilot && <div><dt>Platform</dt><dd>Linux / amd64</dd></div>}
        {!pilot && maxMiB > 0 && <div><dt>Image limit</dt><dd>{new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(maxMiB)} MiB</dd></div>}
        {duration && <div><dt>Run limit</dt><dd>{duration}</dd></div>}
      </dl>}
    </section>
  )
}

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

function DeploymentTable({ deployments, pods, busy, onStop }) {
  const kind = pods ? 'Pods' : 'Apps'
  return <section className="panel deployment-records" aria-label={kind + ' list'}>
    {deployments?.length ? <div className="deployment-table-scroll"><table aria-label={kind}>
      <thead><tr><th scope="col">Name</th><th scope="col">{pods ? 'Port' : 'Type'}</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Actions</th></tr></thead>
      <tbody>{deployments.map((item) => <DeploymentRow key={item.id} item={item} busy={busy} onStop={onStop} />)}</tbody>
    </table></div> : <div className="deployment-empty" role="status">
      {pods ? <Layers size={24} aria-hidden="true" /> : <Cloud size={24} aria-hidden="true" />}
      <p>{deployments === null ? 'Loading deployments…' : pods ? 'No pods deployed yet.' : 'No apps deployed yet.'}</p>
    </div>}
  </section>
}

export function DeploymentWorkspace({ pods, headingRef, session, deployments, busy, feedback, onDeployImage, onRefresh, onStop }) {
  const [view, setView] = useState('list')
  const [template, setTemplate] = useState(null)
  const canCreatePod = Boolean(session.imageRuntimeEnabled && (session.imagePublic || session.imagePinned))
  const filtered = deployments?.filter((item) => Boolean(item.image) === pods) ?? null
  const showConfig = view === 'configure' && (pods ? canCreatePod : Boolean(template))
  const showCatalog = !pods && view === 'catalog'
  const showList = !showConfig && !showCatalog
  const restricted = pods && !canCreatePod
  const podBeta = restricted && !session.imagePublic && !session.imagePinned
  const showHeading = !podBeta || filtered?.length > 0
  const title = showConfig ? (pods ? 'Create pod' : `Set up ${template.name}`) : showCatalog ? 'Add App' : pods ? 'Pods' : 'Apps'
  const description = showConfig
    ? (pods ? 'Choose the image and port for this workload.' : 'Review the Docker Compose template for your own host.')
    : showCatalog ? 'Choose an app template for your workspace.' : pods ? 'Deploy and manage container workloads.' : 'Manage apps deployed from Dockbench templates.'
  const changeView = (next) => {
    setView(next)
    requestAnimationFrame(() => headingRef.current?.focus())
  }
  const returnToList = () => changeView('list')
  return (
    <div className="deployment-workspace">
      {showHeading && <header className="deployment-heading">
        <div className="deployment-heading-label">
          {!showList && <button type="button" aria-label={showConfig && !pods ? 'Back to app catalog' : 'Back to deployment list'} disabled={!!busy} onClick={() => changeView(showConfig && !pods ? 'catalog' : 'list')}>
            <ArrowLeft size={18} aria-hidden="true" />
          </button>}
          <div><h1 ref={headingRef} tabIndex={-1}>{title}</h1><p className="lede">{description}</p></div>
        </div>
        {showList && (!restricted || filtered?.length > 0) && <div className="deployment-heading-actions">
          <button type="button" disabled={!!busy} onClick={onRefresh}><RefreshCw size={16} aria-hidden="true" />Refresh</button>
          {!restricted && <button type="button" className="primary" disabled={!!busy} onClick={() => changeView(pods ? 'configure' : 'catalog')}>
            <Plus size={16} aria-hidden="true" />{pods ? 'Create pod' : 'Add App'}
          </button>}
        </div>}
      </header>}
      {feedback}
      {showList && restricted && (podBeta ?
        <BetaAccess title="Pods" icon={Layers} feature="pods" compact={showHeading} headingRef={headingRef} /> :
        <section className="panel pod-access" aria-labelledby="pod-access-heading">
        <span className="deployment-record-icon"><Layers size={25} aria-hidden="true" /></span>
        <h2 id="pod-access-heading">Pod runtime unavailable</h2>
        <p>The container runtime cannot accept new workloads right now.</p>
      </section>)}
      {showList && (!restricted || filtered?.length > 0) && <DeploymentTable deployments={filtered} pods={pods} busy={busy} onStop={onStop} />}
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
          }}>Configure self-host <ArrowRight size={16} aria-hidden="true" /></button> :
            <a className="button" href={item.docs} target="_blank" rel="noopener noreferrer">Open setup guide <ExternalLink size={15} aria-hidden="true" /></a>}
        </section>)}
      </div>}
      {showConfig && <div className="deployment-config">
        {pods ? <ImageLaunch key={session.imagePublic ? 'public' : session.imagePinned} session={session} busy={busy} onDeploy={(image, port) => onDeployImage(image, port, returnToList)} />
          : <section className="panel app-configuration">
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
          </section>}
        <section className="panel deployment-summary">
          <h2>Deployment summary</h2>
          <dl>
            <div><dt>{pods ? 'Workload' : 'Template'}</dt><dd>{pods ? 'OCI image' : template.name}</dd></div>
            <div><dt>Access</dt><dd>{pods ? 'Private preview' : (template.access ?? `http://localhost:${template.port}`)}</dd></div>
            {!pods && <div><dt>Storage</dt><dd>Persistent Docker storage</dd></div>}
          </dl>
          {pods ? <button className="primary" type="submit" form="pod-config" disabled={!!busy}>
            <Plus size={16} aria-hidden="true" />{busy === 'deploy-image' ? 'Deploying…' : 'Deploy image'}
          </button> : <a className="button primary" href={import.meta.env.BASE_URL + 'app-templates/' + template.compose} download={template.compose}>
            <Download size={16} aria-hidden="true" />Download Compose
          </a>}
        </section>
      </div>}
    </div>
  )
}
