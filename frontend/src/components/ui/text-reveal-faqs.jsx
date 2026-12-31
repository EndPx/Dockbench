import React from 'react'
import { ChevronDown } from 'lucide-react'
import './text-reveal-faqs.css'

const questions = [
  {
    question: 'How do I get a Stellar Testnet wallet?',
    answer: 'Sign in with Privy, then open Faucet in Dockbench. Activate your Stellar Testnet wallet, approve the trustline, and claim MOCKUSDC to fund a session.',
  },
  {
    question: 'Which container images can I deploy?',
    answer: 'Use a public Linux amd64 HTTP image from Docker Hub, GHCR, or Quay. Dockbench detects the port for supported images and gives you a private preview.',
  },
  {
    question: 'How much does Container Hosting cost?',
    answer: 'The Testnet pilot charges 1 MOCKUSDC per day, prorated by the running second after the preview is ready. Each run lasts up to 30 minutes.',
  },
  {
    question: 'Can I use AI Router from my own app?',
    answer: 'Yes. Use Chat in Dockbench or call the OpenAI-compatible API with a Dockbench API key and a linked Privy token. Usage shows input tokens, output tokens, and the charge.',
  },
  {
    question: 'What happens when I close a payment channel?',
    answer: 'Dockbench settles the charge for the running seconds or AI tokens used. The provider receives that charge, and the unused reserve returns to the wallet that funded the channel.',
  },
]

function AnswerReveal({ text }) {
  let letterIndex = 0

  return <p className="landing-faq-answer">
    <span className="landing-faq-sr">{text}</span>
    <span aria-hidden="true">
      {text.split(' ').map((word, wordIndex) => <React.Fragment key={wordIndex}>
        {wordIndex > 0 && ' '}
        <span className="landing-faq-word">
          {Array.from(word, (char, charIndex) => {
            const delay = Math.min(letterIndex++, 36) * 12
            return <span key={charIndex} className="landing-faq-letter" style={{ '--faq-letter-delay': delay + 'ms' }}>{char}</span>
          })}
        </span>
      </React.Fragment>)}
    </span>
  </p>
}

export default function TextRevealFAQs() {
  return <section className="landing-faq landing-reveal" id="landing-faq" aria-labelledby="landing-faq-title">
    <header>
      <h2 id="landing-faq-title">Frequently asked questions</h2>
      <p>Need help with your workspace? <a href="/dashboard/support">Open Dockbench Support</a>.</p>
    </header>
    <div className="landing-faq-list">
      {questions.map(({ question, answer }) => <details key={question} name="dockbench-faq">
        <summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary>
        <AnswerReveal text={answer} />
      </details>)}
    </div>
  </section>
}
