import React, { useId, useState } from 'react'
import { Box, MessageSquare, Pause, Play, ReceiptText, Workflow } from 'lucide-react'

const results = [
  { title: 'Private preview', detail: 'Container Hosting', icon: Box, delay: 1.25 },
  { title: 'Model response', detail: 'AI Router', icon: MessageSquare, delay: 1.45 },
  { title: 'Testnet receipt', detail: 'Payout and refund', icon: ReceiptText, delay: 1.65 },
]

const layouts = {
  wide: {
    viewBox: '0 0 860 300',
    input: [18, 117, 203, 66],
    hub: [310, 109, 222, 82],
    outputs: [[640, 15, 203, 66], [640, 117, 203, 66], [640, 219, 203, 66]],
    glow: [421, 150, 105],
    wires: [
      'M221 150 H310',
      'M532 150 C582 150 584 48 640 48',
      'M532 150 H640',
      'M532 150 C582 150 584 252 640 252',
    ],
  },
  compact: {
    viewBox: '0 0 322 444',
    input: [16, 12, 290, 62],
    hub: [16, 105, 290, 72],
    outputs: [[61, 218, 245, 58], [61, 293, 245, 58], [61, 368, 245, 58]],
    glow: [161, 141, 82],
    wires: [
      'M161 74 V105',
      'M161 177 V194 H35 V247 H61',
      'M161 177 V194 H35 V322 H61',
      'M161 177 V194 H35 V397 H61',
    ],
  },
}

function DiagramNode({ bounds, title, detail, icon: Icon, primary = false }) {
  const [x, y, width, height] = bounds
  const centerY = y + height / 2
  const textX = Icon ? x + 45 : x + width / 2

  return <g>
    <rect x={x} y={y} width={width} height={height} rx="10" className={primary ? 'flow-node flow-node-primary' : 'flow-node'} />
    {Icon && <Icon x={x + 15} y={centerY - 8.5} size={17} className="flow-node-icon" aria-hidden="true" />}
    <text x={textX} y={centerY - 9} dominantBaseline="middle" textAnchor={Icon ? undefined : 'middle'} className="flow-node-label">{title}</text>
    <text x={textX} y={centerY + 10} dominantBaseline="middle" textAnchor={Icon ? undefined : 'middle'} className="flow-node-detail">{detail}</text>
  </g>
}

function DeploymentDiagram({ variant }) {
  const gradient = useId()
  const { viewBox, input, hub, outputs, glow, wires } = layouts[variant]

  return <svg className={'flow-diagram flow-diagram-' + variant} viewBox={viewBox} role="img"
    aria-label="A public image or an AI prompt goes to Dockbench. Get a private HTTP preview or an AI response. Close the Stellar Testnet channel to see the payout and refund.">
    <defs>
      <radialGradient id={gradient}>
        <stop offset="0%" stopColor="var(--flow-accent)" stopOpacity=".35" />
        <stop offset="100%" stopColor="var(--flow-accent)" stopOpacity="0" />
      </radialGradient>
    </defs>
    <circle cx={glow[0]} cy={glow[1]} r={glow[2]} fill={'url(#' + gradient + ')'} className="flow-glow flow-motion" />
    {wires.map(d => <path key={d} d={d} className="flow-wire flow-motion" />)}
    <DiagramNode bounds={input} title="Image or prompt" detail="Apps · Chat · API" icon={Workflow} />
    <DiagramNode bounds={hub} title="Dockbench" detail="Stellar MPP Session" primary />
    {results.map(({ title, detail, icon }, index) => <DiagramNode key={title} bounds={outputs[index]} title={title} detail={detail} icon={icon} />)}
    {wires.map((d, index) => <circle key={d} r="3.5" className="flow-packet flow-motion"
      style={{ offsetPath: 'path("' + d + '")', animationDelay: (index ? results[index - 1].delay : 0) + 's' }} />)}
  </svg>
}

export default function App() {
  const [paused, setPaused] = useState(false)
  const MotionIcon = paused ? Play : Pause
  const motionLabel = paused ? 'Play diagram animation' : 'Pause diagram animation'

  return <section id="how-it-works" className="workflow-section" aria-labelledby="workflow-title" data-paused={paused}>
    <header className="workflow-intro">
      <p className="workflow-eyebrow">How it works</p>
      <h2 id="workflow-title">Open a channel. Run a workload. Settle usage.</h2>
      <p className="workflow-description">Deploy a public image or send an AI prompt. Dockbench tracks running seconds or model tokens on Stellar Testnet.</p>
    </header>
    <div className="workflow-frame">
      <button className="workflow-motion-control" type="button" aria-label={motionLabel} title={motionLabel}
        onClick={() => setPaused(current => !current)}><MotionIcon size={16} aria-hidden="true" /></button>
      <DeploymentDiagram variant="wide" />
      <DeploymentDiagram variant="compact" />
    </div>
  </section>
}
