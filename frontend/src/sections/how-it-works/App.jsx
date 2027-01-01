import React from 'react'
import { ReceiptText } from 'lucide-react'
import { LandingMark } from '../../landing-marks'

const branches = [
  {
    id: 'workflow-ai',
    name: 'AI Agent',
    brand: 'qwen',
    steps: [
      'Fund the AI Router channel',
      'Send a prompt via Chat or API',
      'Meter input and output tokens',
    ],
  },
  {
    id: 'workflow-hosting',
    name: 'Container',
    brand: 'docker',
    steps: [
      'Fund the Hosting channel',
      'Deploy an image and open its preview',
      'Meter seconds from HTTP readiness',
    ],
  },
]

function BranchLines({ joining = false }) {
  const paths = joining
    ? ['M100 0 C100 34 200 17 200 52', 'M300 0 C300 34 200 17 200 52']
    : ['M200 0 C200 34 100 17 100 52', 'M200 0 C200 34 300 17 300 52']
  return <svg className="workflow-connectors" viewBox="0 0 400 52" preserveAspectRatio="none" aria-hidden="true">
    {paths.map(path => <g key={path}>
      <path d={path} vectorEffect="non-scaling-stroke" />
      <circle r="3.2" vectorEffect="non-scaling-stroke" className="workflow-packet"
        data-joining={joining} style={{ offsetPath: 'path("' + path + '")' }} />
    </g>)}
  </svg>
}

export default function App({ theme }) {
  return <section id="how-it-works" className="workflow-section landing-reveal" aria-labelledby="workflow-title">
    <header className="workflow-intro">
      <p className="workflow-eyebrow">How it works</p>
      <h2 id="workflow-title">Open a channel. Run a workload. Settle usage.</h2>
      <p className="workflow-description">Use Faucet to activate your Testnet wallet, approve the MOCKUSDC trustline, and claim test funds.</p>
    </header>
    <div className="workflow-frame">
      <div className="workflow-node workflow-hub">
        <h3>Dockbench</h3>
        <p>Separate Stellar MPP channels</p>
      </div>
      <BranchLines />
      <div className="workflow-branches">
        {branches.map(({ id, name, brand, steps }) => <section key={id} className="workflow-node workflow-branch" aria-labelledby={id}>
          <h3 id={id}><LandingMark mark={brand} theme={theme} />{name}</h3>
          <ol role="list">
            {steps.map(step => <li key={step}>{step}</li>)}
          </ol>
        </section>)}
      </div>
      <BranchLines joining />
      <div className="workflow-node workflow-settlement">
        <h3><ReceiptText size={18} aria-hidden="true" />MPP payment settlement</h3>
        <p>Close each channel separately. The Testnet receipt shows the provider payout and the wallet refund.</p>
      </div>
    </div>
  </section>
}
