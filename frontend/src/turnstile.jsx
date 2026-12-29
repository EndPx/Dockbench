import React, { useEffect, useRef, useState } from 'react'

let scriptLoad

function loadTurnstile() {
  if (!scriptLoad) {
    scriptLoad = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile is unavailable'))
      script.onerror = () => {
        script.remove()
        reject(new Error('Turnstile is unavailable'))
      }
      document.head.append(script)
    }).catch((error) => {
      scriptLoad = undefined
      throw error
    })
  }
  return scriptLoad
}

export function Turnstile({ siteKey, theme, onTokenChange, action = 'register' }) {
  const target = useRef(null)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    let turnstile
    let widget
    onTokenChange('')
    setFailed(false)
    const showFailure = () => {
      if (!active) return
      onTokenChange('')
      setFailed(true)
    }
    loadTurnstile().then((api) => {
      if (!active) return
      turnstile = api
      widget = turnstile.render(target.current, {
        sitekey: siteKey,
        action,
        theme: theme === 'system' ? 'auto' : theme,
        size: window.matchMedia('(max-width: 380px)').matches ? 'compact' : 'flexible',
        'response-field': false,
        callback: (token) => {
          if (!active) return
          onTokenChange(token)
          setFailed(false)
        },
        'expired-callback': () => { if (active) onTokenChange('') },
        'error-callback': showFailure,
      })
    }).catch(showFailure)
    return () => {
      active = false
      if (widget) turnstile.remove(widget)
    }
  }, [siteKey, theme, onTokenChange, attempt, action])

  return <div className="submission-turnstile" role="group" aria-labelledby="submission-verification-label">
    <span id="submission-verification-label">Security verification</span>
    <div ref={target} className="submission-turnstile-widget" />
    {failed && <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry security verification</button>}
  </div>
}
