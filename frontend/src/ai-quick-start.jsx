import React, { useState } from 'react'
import { ArrowRight, BookOpen, Code2, KeyRound, Layers, Wallet, Workflow } from 'lucide-react'
import { Copy, ModelMark, publicModelID } from './ai-workspace'

const prompt = 'Explain what a container is in one sentence.'

function CodeSample({ label, value }) {
  return <div className="dbx-code-sample">
    <div><span>{label}</span><Copy value={value} label={'Copy ' + label} /></div>
    <pre tabIndex={0}><code>{value}</code></pre>
  </div>
}

function GuideSection({ title, icon: Icon, hint, children }) {
  return <section className="dbx-guide-section">
    <h3><Icon size={17} aria-hidden="true" />{title}</h3>
    {hint && <p>{hint}</p>}
    {children}
  </section>
}

function exampleRequests(base, model) {
  const body = JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] })
  const endpoint = JSON.stringify(base + '/chat/completions')
  const request = [
    'curl --fail-with-body ' + endpoint + ' \\',
    '  -H "Authorization: Bearer $DOCKBENCH_API_KEY" \\',
    '  -H "Content-Type: application/json" \\',
    "  -d '" + body + "'",
  ]
  return [
    ['cURL', request.join('\n')],
    ['Python', [
      'import os',
      'from openai import OpenAI',
      '',
      'client = OpenAI(',
      '    base_url=' + JSON.stringify(base) + ',',
      '    api_key=os.environ["DOCKBENCH_API_KEY"],',
      ')',
      'result = client.chat.completions.create(',
      '    model=' + JSON.stringify(model) + ',',
      '    messages=[{"role": "user", "content": ' + JSON.stringify(prompt) + '}],',
      ')',
      'print(result.choices[0].message.content)',
    ].join('\n')],
    ['JavaScript', [
      '// Run on the server where your API key is stored.',
      'const response = await fetch(' + endpoint + ', {',
      '  method: "POST",',
      '  headers: {',
      '    Authorization: "Bearer " + process.env.DOCKBENCH_API_KEY,',
      '    "Content-Type": "application/json",',
      '  },',
      '  body: JSON.stringify(' + body + '),',
      '});',
      'if (!response.ok) throw new Error(await response.text());',
      'const result = await response.json();',
      'console.log(result.choices[0].message.content);',
    ].join('\n')],
    ['Node.js', [
      'import OpenAI from "openai";',
      '',
      'const client = new OpenAI({',
      '  baseURL: ' + JSON.stringify(base) + ',',
      '  apiKey: process.env.DOCKBENCH_API_KEY,',
      '});',
      'const result = await client.chat.completions.create(' + body + ');',
      'console.log(result.choices[0].message.content);',
    ].join('\n')],
  ]
}

function RequestExamples({ base, model }) {
  const examples = exampleRequests(base, model)
  const [language, setLanguage] = useState('cURL')
  const selected = examples.find(([name]) => name === language)
  return <>
    <div className="dbx-guide-languages" role="group" aria-label="Example language">
      {examples.map(([name]) => <button type="button" key={name} aria-pressed={language === name} onClick={() => setLanguage(name)}>{name}</button>)}
    </div>
    <CodeSample key={language} label={selected[0]} value={selected[1]} />
  </>
}

function WorkflowGuide({ base, model }) {
  const body = JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] }, null, 2)
  return <GuideSection title="n8n integration" icon={Workflow}
    hint="Call Dockbench from an HTTP Request node in your workflow.">
    <ol className="dbx-guide-steps">
      <li><strong>Set the request</strong><span>Use POST and this URL.</span><code>{base}/chat/completions</code></li>
      <li><strong>Set the credentials</strong><span>Choose Generic Credential Type and Bearer Auth. Enter your Dockbench API key in the credential.</span></li>
      <li><strong>Send JSON</strong><span>Enable Send Body, select JSON, and use this body.</span></li>
    </ol>
    <CodeSample label="n8n JSON body" value={body} />
  </GuideSection>
}

export function AIQuickStart({ models, balance, onKeys, onModels, onUsage, onBilling }) {
  const base = window.location.origin + '/v1'
  const model = publicModelID(models[0]?.id)
  return <section className="dbx-quick-start" aria-labelledby="quick-start-title">
    <header className="dbx-guide-header">
      <div><h2 id="quick-start-title">AI API Quick Start</h2>
        <p>Send your first text request using the Dockbench API.</p></div>
      <div className="dbx-guide-base"><BookOpen size={20} aria-hidden="true" /><div><span>Base URL</span><code>{base}</code></div>
        <Copy value={base} label="Copy base URL" /></div>
    </header>
    <GuideSection title="Authentication" icon={KeyRound}
      hint="Create an API key with an optional spending limit. Store it in DOCKBENCH_API_KEY on the server.">
      <CodeSample label="Authorization header" value="Authorization: Bearer <DOCKBENCH_API_KEY>" />
      <button type="button" className="dbx-guide-link" onClick={onKeys}>Manage API Keys <ArrowRight size={15} aria-hidden="true" /></button>
    </GuideSection>
    {model && <GuideSection title="Code examples" icon={Code2} hint="Each example calls Chat Completions and reads the complete text response.">
      <RequestExamples base={base} model={model} />
      <small>The Dockbench API key workflow returns a complete JSON response. The response text is at <code>choices[0].message.content</code>.</small>
    </GuideSection>}
    <GuideSection title="Check balance and usage" icon={Wallet}
      hint="API key requests draw from the workspace sandbox balance. Stellar Testnet activity appears in a separate receipt history.">
      <div className="dbx-guide-balance"><div><span>Sandbox balance</span><strong>{balance} credits</strong></div>
        <button type="button" onClick={onBilling}>Open Billing</button>
        <button type="button" onClick={onUsage}>View Usage</button></div>
    </GuideSection>
    <GuideSection title="Available models" icon={Layers} hint="Use the public Dockbench model ID in your request.">
      {models.length ? <ul className="dbx-guide-models">{models.map(item => <li key={item.id}>
        <ModelMark model={item} /><code>{publicModelID(item.id)}</code><Copy value={publicModelID(item.id)} label={'Copy model ID ' + publicModelID(item.id)} iconOnly iconFeedback />
      </li>)}</ul> : <p role="status">No metered models are available.</p>}
      <button type="button" className="dbx-guide-link" onClick={onModels}>Models and pricing <ArrowRight size={15} aria-hidden="true" /></button>
    </GuideSection>
    {model && <WorkflowGuide base={base} model={model} />}
  </section>
}
