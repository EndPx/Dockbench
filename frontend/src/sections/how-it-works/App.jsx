import React from 'react'
import { ArrowRight, ReceiptText, Wallet } from 'lucide-react'
import { LandingMark } from '../../landing-marks'

const workflows = [
  {
    id: 'workflow-hosting',
    name: 'Container Hosting',
    brand: 'docker',
    steps: [
      ['Prepare channel', 'Enter a public image and approve the MOCKUSDC reserve for Hosting.'],
      ['Deploy image', 'Open the private preview. Billing starts when the HTTP service is ready and counts running seconds.'],
      ['Stop and settle', 'Stop the container and open its Stellar Testnet settlement receipt.'],
    ],
  },
  {
    id: 'workflow-ai',
    name: 'AI Router',
    brand: 'qwen',
    steps: [
      ['Prepare channel', 'Choose a model and approve the MOCKUSDC reserve for AI Router.'],
      ['Send a prompt', 'Use Chat or an OpenAI-compatible client. Dockbench meters input and output tokens.'],
      ['Close and settle', 'Close the AI channel and open its Stellar Testnet settlement receipt.'],
    ],
  },
]

export default function App({ theme }) {
  return <section id="how-it-works" className="workflow-section landing-reveal" aria-labelledby="workflow-title">
    <header className="workflow-intro">
      <p className="workflow-eyebrow">How it works</p>
      <h2 id="workflow-title">Open a channel. Run a workload. Settle usage.</h2>
      <p className="workflow-description">Container Hosting and AI Router each use a separate Stellar MPP Session channel.</p>
    </header>
    <div className="workflow-frame">
      <div className="workflow-note">
        <Wallet size={20} aria-hidden="true" />
        <p><strong>Set up your Testnet wallet.</strong> In Faucet, activate the wallet, approve the MOCKUSDC trustline, and claim test funds.</p>
      </div>
      {workflows.map(({ id, name, brand, steps }) => <section key={id} className="workflow-lane" aria-labelledby={id}>
        <h3 id={id}><LandingMark mark={brand} theme={theme} />{name}</h3>
        <ol className="workflow-steps" role="list">
          {steps.map(([title, detail], index) => <li key={title}>
            <h4>{title}</h4>
            <p>{detail}</p>
            {index < steps.length - 1 && <ArrowRight className="workflow-arrow" size={16} aria-hidden="true" />}
          </li>)}
        </ol>
      </section>)}
      <div className="workflow-note">
        <ReceiptText size={20} aria-hidden="true" />
        <p><strong>Verify the settlement.</strong> The provider receives the usage charge, and the unused reserve returns to your funding wallet.</p>
      </div>
    </div>
  </section>
}
