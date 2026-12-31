export async function api(path, { method = 'GET', body, signal, idempotencyKey } = {}) {
  let response
  try {
    response = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error('Could not reach Dockbench. Check your connection and retry.')
  }

  if (response.status === 204) return
  const data = await response.json().catch(() => null)
  if (response.ok && data !== null) return data

  const messages = {
    INSUFFICIENT_CREDITS: 'You need more credits. Add sandbox credits in Billing.',
    PROVIDER_FAILED: 'The AI provider could not answer. Try again.',
  }
  const statusMessages = {
    401: 'Your session has expired. Sign in and try again.',
    403: 'You do not have access to this resource.',
    404: 'This resource could not be found.',
    429: 'Too many requests. Wait a moment and retry.',
    503: 'This service is unavailable. Try again once it is running.',
  }
  const detail = data?.error
  const message = typeof detail === 'string' ? detail : detail?.message
  throw Object.assign(
    new Error(messages[data?.code ?? detail?.code] || message || statusMessages[response.status] || 'Dockbench could not complete the request. Try again.'),
    { status: response.status, code: data?.code },
  )
}
