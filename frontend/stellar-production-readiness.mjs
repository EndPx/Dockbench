import assert from 'node:assert/strict'
import { Account, Asset, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import { loadPrivyPayer } from './stellar-privy-payer.mjs'
const payer = await loadPrivyPayer(process.env.DOCKBENCH_STELLAR_PRIVY_PAYER_FILE)
const tx = new TransactionBuilder(new Account(payer.publicKey(), '0'), {
  networkPassphrase: Networks.TESTNET, fee: '100', timebounds: { minTime: 1, maxTime: 2 },
}).addOperation(Operation.changeTrust({
  asset: new Asset('MOCKUSDC', 'GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI'),
  limit: '1',
})).build()
await payer.signEnvelope(tx)
assert.equal(tx.signatures.length, 1)
console.log('Privy linked QA wallet signed an expired Testnet envelope; broadcast was not attempted.')
const gateway = new URL(process.env.DOCKBENCH_STELLAR_AI_BASE_URL.replace(/\/$/, '') + '/chat/completions')
assert.equal(gateway.origin, 'https://dockbench.endpx.workers.dev')
const response = await fetch(gateway, {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(35_000),
  headers: { Authorization: 'Bearer ' + process.env.DOCKBENCH_STELLAR_AI_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ model: process.env.DOCKBENCH_STELLAR_AI_MODEL, messages: [{ role: 'user', content: 'Reply with the single word ready.' }] }),
})
assert(response.ok, 'Production inference gateway HTTP ' + response.status)
const body = await response.json()
assert(body.choices?.[0]?.message?.content?.trim())
for (const field of ['prompt_tokens', 'completion_tokens']) assert(Number.isSafeInteger(body.usage?.[field]) && body.usage[field] > 0)
console.log('Production Workers AI reported input/output tokens:', body.usage.prompt_tokens, body.usage.completion_tokens)
