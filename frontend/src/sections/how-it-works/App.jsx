import React, { useLayoutEffect, useRef, useState } from 'react'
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

function BranchLines({ layout }) {
  if (!layout) return null
  const { width, height, routes } = layout
  return <svg className="workflow-connectors" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
    {routes.map(({ id, path, joining }) => <g key={id}>
      <path d={path} data-route={id} vectorEffect="non-scaling-stroke" />
      <circle r="3.2" vectorEffect="non-scaling-stroke" className="workflow-packet"
        data-joining={joining} style={{ offsetPath: 'path("' + path + '")' }} />
    </g>)}
  </svg>
}

export default function App({ theme }) {
  const frame = useRef(null)
  const [layout, setLayout] = useState(null)

  useLayoutEffect(() => {
    const diagram = frame.current
    const hub = diagram.querySelector('.workflow-hub')
    const settlement = diagram.querySelector('.workflow-settlement')
    const cards = [...diagram.querySelectorAll('.workflow-branch')]

    function measureRoutes() {
      const origin = diagram.getBoundingClientRect()
      const width = diagram.clientWidth
      const height = diagram.clientHeight
      const local = node => {
        const box = node.getBoundingClientRect()
        const left = Math.round(box.left - origin.left - diagram.clientLeft)
        const top = Math.round(box.top - origin.top - diagram.clientTop)
        return {
          left,
          right: left + Math.round(box.width),
          top,
          bottom: top + Math.round(box.height),
          centerX: left + Math.round(box.width / 2),
          centerY: top + Math.round(box.height / 2),
        }
      }
      const start = local(hub)
      const finish = local(settlement)
      const routes = cards.flatMap((card, index) => {
        const branch = local(card)
        const side = index === 0 ? 'left' : 'right'
        const outward = side === 'left' ? -1 : 1
        const limit = x => Math.max(6, Math.min(width - 6, x))
        const outsideHub = limit(side === 'left'
          ? Math.min(start.left - 22, branch.centerX - 12)
          : Math.max(start.right + 22, branch.centerX + 12))
        const outsideFinish = limit(side === 'left'
          ? Math.min(finish.left - 24, branch.centerX - 8)
          : Math.max(finish.right + 24, branch.centerX + 8))
        const gapTop = Math.round((start.bottom + branch.top) / 2)
        const gapBottom = Math.round((branch.bottom + finish.top) / 2)
        const turnTop = Math.min(12, Math.abs(outsideHub - start[side]))
        const turnBottom = Math.min(12, Math.abs(outsideFinish - finish[side]))
        const upper = [
          `M${start[side]} ${start.centerY} H${outsideHub - outward * turnTop}`,
          `Q${outsideHub} ${start.centerY} ${outsideHub} ${start.centerY + turnTop}`,
          `V${start.bottom} C${outsideHub} ${gapTop} ${branch.centerX} ${gapTop} ${branch.centerX} ${branch.top}`,
        ].join(' ')
        const lower = [
          `M${branch.centerX} ${branch.bottom}`,
          `C${branch.centerX} ${gapBottom} ${outsideFinish} ${branch.bottom} ${outsideFinish} ${finish.top} V${finish.centerY - turnBottom}`,
          `Q${outsideFinish} ${finish.centerY} ${outsideFinish - outward * turnBottom} ${finish.centerY} H${finish[side]}`,
        ].join(' ')
        return [
          { id: `${side}-upper`, path: upper, joining: false },
          { id: `${side}-lower`, path: lower, joining: true },
        ]
      })
      setLayout({ width, height, routes })
    }

    measureRoutes()
    const observer = new ResizeObserver(measureRoutes)
    for (const node of [diagram, hub, settlement, ...cards]) observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return <section id="how-it-works" className="workflow-section landing-reveal" aria-labelledby="workflow-title">
    <header className="workflow-intro">
      <p className="workflow-eyebrow">How it works</p>
      <h2 id="workflow-title">Open a channel. Run a workload. Settle usage.</h2>
      <p className="workflow-description">Use Faucet to activate your Testnet wallet, approve the MOCKUSDC trustline, and claim test funds.</p>
    </header>
    <div className="workflow-frame" ref={frame}>
      <BranchLines layout={layout} />
      <div className="workflow-node workflow-hub">
        <h3><span className="mark" aria-hidden="true" />Dockbench</h3>
        <p>Separate Stellar MPP channels</p>
      </div>
      <div className="workflow-branches">
        {branches.map(({ id, name, brand, steps }) => <section key={id} className="workflow-node workflow-branch" aria-labelledby={id}>
          <h3 id={id}><LandingMark mark={brand} theme={theme} />{name}</h3>
          <ol role="list">
            {steps.map(step => <li key={step}>{step}</li>)}
          </ol>
        </section>)}
      </div>
      <div className="workflow-node workflow-settlement">
        <h3><ReceiptText size={18} aria-hidden="true" />MPP payment settlement</h3>
        <p>Close each channel separately. The Testnet receipt shows the provider payout and the wallet refund.</p>
      </div>
    </div>
  </section>
}
