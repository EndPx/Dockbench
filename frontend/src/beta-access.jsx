import React, { useEffect, useState } from 'react'
import { Check, ClipboardList } from 'lucide-react'
import { api } from './api'

export function BetaAccess({ title, icon: Icon, feature, headingRef, compact = false }) {
  const [joined, setJoined] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const path = `/beta-waitlist/${feature}`
  const Heading = compact ? 'h2' : 'h1'

  useEffect(() => {
    const controller = new AbortController()
    api(path, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setJoined(result.joined)
    }).catch((problem) => {
      if (!controller.signal.aborted) setError(problem.message)
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false)
    })
    return () => controller.abort()
  }, [path])

  const join = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await api(path, { method: 'POST' })
      setJoined(result.joined)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  const ButtonIcon = joined ? Check : ClipboardList
  return <section className="panel beta-access" aria-labelledby="beta-access-title">
    <span className="beta-access-icon"><Icon size={24} aria-hidden="true" /></span>
    <Heading id="beta-access-title" ref={compact ? undefined : headingRef} tabIndex={compact ? undefined : -1}>{title}</Heading>
    <p>Join the waitlist for early access when this feature launches.</p>
    <div className="beta-access-action" aria-live="polite">
      <button className="primary" type="button" disabled={busy || joined} onClick={join}>
        <ButtonIcon size={16} aria-hidden="true" />{joined ? 'Joined the Waitlist' : 'Join Waitlist for Beta Access'}
      </button>
    </div>
    {error && <p className="feedback error" role="alert">{error}</p>}
  </section>
}
