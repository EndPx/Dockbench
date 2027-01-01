export const stellarNetwork = 'stellar:testnet'
export const stellarAsset = 'MOCKUSDC'
export const stellarPayment = 'stellar-testnet-mockusdc'
export const stellarAddress = (value) => /^G[A-Z2-7]{55}$/.test(value ?? '')
export const stellarHash = (value) => /^[0-9a-f]{64}$/.test(value ?? '')
const requestKey = /^[A-Za-z0-9_-]{16,64}$/

export function stellarAmount(value) {
  if (!/^\d+$/.test(String(value))) return '?'
  const units = BigInt(value)
  const fraction = (units % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '')
  return (units / 10_000_000n).toString() + (fraction ? '.' + fraction : '')
}

export function checkStellarConfig(config) {
  return config?.network === stellarNetwork && config.asset === stellarAsset &&
    stellarAddress(config.recipient) && Number.isSafeInteger(config.budgetBaseUnits) && config.budgetBaseUnits >= 0 &&
    Array.isArray(config.models) && config.models.length > 0 &&
    config.models.every((model) => typeof model.id === 'string' && model.id.length > 0 &&
      Number.isSafeInteger(model.inputBaseUnitsPerToken) && model.inputBaseUnitsPerToken > 0 &&
      Number.isSafeInteger(model.outputBaseUnitsPerToken) && model.outputBaseUnitsPerToken > 0)
}

export function readStellarQuote(quote) {
  if (!stellarAddress(quote?.payer)) return null
  const { payer, ...data } = quote
  const values = Object.fromEntries(['availableBaseUnits', 'budgetBaseUnits', 'minBudgetBaseUnits', 'maxBudgetBaseUnits']
    .map((name) => [name, /^\d+$/.test(String(data[name])) ? Number(data[name]) : NaN]))
  const { availableBaseUnits, budgetBaseUnits, minBudgetBaseUnits, maxBudgetBaseUnits } = values
  if (!Object.values(values).every(Number.isSafeInteger) || !minBudgetBaseUnits ||
      minBudgetBaseUnits > maxBudgetBaseUnits || maxBudgetBaseUnits > 10_000_000 ||
      budgetBaseUnits > availableBaseUnits || budgetBaseUnits > maxBudgetBaseUnits) return null
  return { ...values, payer }
}

export function sessionScope(session) {
  const id = session?.sessionId || session?.data?.channel
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : ''
}

export function savedPaymentRequest(scope) {
  if (!scope) return null
  const raw = sessionStorage.getItem('dockbench:mpp:request:' + scope)
  if (!raw) return null
  const request = JSON.parse(raw)
  return requestKey.test(request?.key ?? '') && stellarHash(request?.digest) ? request : null
}

export async function keepPaymentRequest(scope, payload, conversationId) {
  if (!scope) throw new Error('Check the current session before sending a paid message.')
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (byte) => byte.toString(16).padStart(2, '0')).join('')
  const previous = savedPaymentRequest(scope)
  if (previous && previous.digest !== digest) {
    throw new Error('Enter the original message and model to recover its pending payment.')
  }
  const request = previous || { digest, key: crypto.randomUUID() }
  if (conversationId && !request.conversationId) request.conversationId = conversationId
  sessionStorage.setItem('dockbench:mpp:request:' + scope, JSON.stringify(request))
  return request.key
}

export function clearPaymentRequest(scope) {
  if (scope) sessionStorage.removeItem('dockbench:mpp:request:' + scope)
}

export function openPaymentKey(wallet) {
  const name = 'dockbench:mpp:open:' + wallet
  const stored = sessionStorage.getItem(name)
  const key = requestKey.test(stored ?? '') ? stored : crypto.randomUUID()
  sessionStorage.setItem(name, key)
  return key
}

export function clearOpenPaymentKey(wallet) {
  if (wallet) sessionStorage.removeItem('dockbench:mpp:open:' + wallet)
}

export function stellarTxLink(hash) {
  return stellarHash(hash) ? 'https://stellar.expert/explorer/testnet/tx/' + hash : null
}
