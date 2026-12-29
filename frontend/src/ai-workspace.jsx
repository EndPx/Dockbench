import React, { useState } from 'react'
import { Check, Copy as CopyIcon, MessageSquare } from 'lucide-react'
import graniteLogo from './model-logos/ibm-granite.webp'
import mistralLogo from './model-logos/mistral.webp'
import qwenLogo from './model-logos/qwen.webp'

const dollars = (milli) => '$' + (milli / 1000).toFixed(3)
const credits = (subcredits) => (subcredits / 10000000).toFixed(7).replace(/\.?0+$/, '')
const modelDetails = {
  '@cf/qwen/qwen2.5-coder-32b-instruct': { name: 'Qwen2.5 Coder 32B', logo: qwenLogo, context: 32768 },
  '@cf/ibm-granite/granite-4.0-h-micro': { name: 'IBM Granite 4.0 H Micro', logo: graniteLogo, context: 131000 },
  '@cf/mistralai/mistral-small-3.1-24b-instruct': { name: 'Mistral Small 3.1', logo: mistralLogo, context: 128000 },
}
export const publicModelID = id => id?.replace(/^workers-/, '')

const modelName = (model) => ({ 'workers-granite': 'Granite', 'workers-mistral': 'Mistral', 'workers-qwen-coder': 'Qwen Coder' })[model.id] ?? model.id

export function ModelMark({ model }) {
  const logo = modelDetails[model.model]?.logo
  return <span className="dbx-model-icon" aria-hidden="true">{logo
    ? <img src={logo} alt="" width="22" height="22" decoding="async" />
    : <MessageSquare size={16} />}</span>
}

export function Copy({ value, label, iconOnly = false, iconFeedback = false }) {
  const [status, setStatus] = useState('')
  return <span className={iconOnly ? "ai-copy dbx-inline-copy" : "ai-copy"}>
    <button type="button" aria-label={label} title={label} onClick={async () => {
      try {
        await navigator.clipboard.writeText(value)
        setStatus('Copied')
      } catch {
        setStatus('Select and copy the text.')
      }
    }}>{iconOnly ? (iconFeedback && status === 'Copied' ? <Check size={15} aria-hidden="true" /> : <CopyIcon size={15} aria-hidden="true" />) : label}</button>
    {(!iconFeedback || status !== 'Copied') && <small role="status">{status}</small>}
  </span>
}

function ModelPrice({ value }) {
  return Number.isFinite(value)
    ? <span className="dbx-model-price"><strong>{dollars(value)}</strong><small>per 1M tokens</small></span>
    : <span className="dbx-model-unavailable">—</span>
}

export function ModelCatalog({ models }) {
  if (!models.length) return <p className="empty">Metered models are unavailable in this workspace.</p>
  return <section className="ai-panel dbx-model-panel">
    <div className="section-head"><h2>Model catalog</h2><small>Stellar Testnet</small></div>
    <div className="ai-table dbx-model-catalog dbx-model-flat" tabIndex={0}><table aria-label="AI models and rates">
      <thead><tr><th scope="col">Model ID</th><th scope="col">Context length</th><th scope="col">Input price</th><th scope="col">Cache price</th><th scope="col">Output price</th></tr></thead>
      <tbody>{models.map(model => {
        const details = modelDetails[model.model]
        const id = publicModelID(model.id)
        const context = model.contextTokens ?? details?.context
        return <tr key={model.id}>
          <th scope="row"><span className="dbx-model-name">
            <ModelMark model={model} />
            <span className="dbx-model-identity"><span><code>{id}</code><Copy label={'Copy model ID ' + id} value={id} iconOnly iconFeedback /></span>
              <small>{details?.name ?? modelName(model)}</small></span>
          </span></th>
          <td>{Number.isSafeInteger(context) ? context.toLocaleString('en-US') : '—'}</td>
          <td><ModelPrice value={model.pricing.inputMilliUSDPerMillion} /></td>
          <td><ModelPrice value={model.pricing.cacheReadMilliUSDPerMillion} /></td>
          <td><ModelPrice value={model.pricing.outputMilliUSDPerMillion} /></td>
        </tr>
      })}</tbody>
    </table></div>
    <small className="dbx-catalog-note">Context length is the model’s capacity. Dockbench API requests accept up to 1,024 UTF-8 bytes of text.</small>
  </section>
}
