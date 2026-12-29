import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Contract, Networks, StrKey, TransactionBuilder, rpc, scValToNative } from '@stellar/stellar-sdk'
import { XLM_SAC_TESTNET } from '@stellar/mpp'
import { classicAsset, paymentAssets } from './stellar-assets.mjs'

const [evidencePath, journalPath] = process.argv.slice(2)
assert(evidencePath && journalPath, 'Usage: node stellar-verify.mjs <evidence.json> <dockbench-ledger.json>')
const [evidence, journal] = await Promise.all(
  [evidencePath, journalPath].map(async (path) => JSON.parse(await readFile(path, 'utf8'))),
)
for (const name of ['id', 'channel', 'model', 'usage', 'amount', 'receipt', 'closeHash']) {
  assert.deepEqual(evidence[name], journal[name], `Evidence disagrees with Dockbench journal: ${name}`)
}
assert.equal(evidence.network, 'stellar:testnet')
if (evidence.asset === 'XLM') {
  assert.equal(evidence.sac, XLM_SAC_TESTNET)
  assert(!evidence.issuer)
} else {
  const profile = paymentAssets[evidence.asset]
  assert(profile, 'Unknown payment asset')
  classicAsset(profile)
  for (const field of ['issuer', 'sac', 'decimals']) assert.equal(evidence[field], profile[field])
}
assert.equal(evidence.amount, journal.usage.prompt_tokens * 11 + journal.usage.completion_tokens * 37)

const server = new rpc.Server('https://soroban-testnet.stellar.org')
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET)
const [funding, close] = await Promise.all(
  [evidence.fundingHash, evidence.closeHash].map((hash) => server.getTransaction(hash)),
)
assert.equal(funding.status, 'SUCCESS')
assert.equal(close.status, 'SUCCESS')
assert.equal(close.ledger, evidence.settlementLedger)
assert(funding.ledger < close.ledger)

function events(transaction, contract, name) {
  return transaction.events.contractEventsXdr.flat().flatMap((event) => {
    if (!event.contractId() || StrKey.encodeContract(event.contractId()) !== contract) return []
    const body = event.body().v0()
    const [topic, ...fields] = body.topics().map(scValToNative)
    return topic === name ? [{ fields, value: scValToNative(body.data()) }] : []
  })
}

const [opening] = events(funding, evidence.channel, 'open')
assert(opening)
const { from, to, token, amount } = opening.value
assert.equal(token, evidence.sac)
assert.equal(amount, BigInt(evidence.deposit))
if (evidence.asset !== 'XLM') {
  const transaction = new TransactionBuilder(await server.getAccount(from), { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(token).call('decimals')).setTimeout(30).build()
  const simulated = await server.simulateTransaction(transaction)
  assert(rpc.Api.isSimulationSuccess(simulated))
  assert.equal(scValToNative(simulated.result.retval), evidence.decimals)
}
function transfers(transaction) {
  return events(transaction, token, 'transfer').map(({ fields, value }) => ({
    fields: fields.slice(0, 2), value,
  }))
}
assert.deepEqual(transfers(funding), [
  { fields: [from, evidence.channel], value: amount },
])
assert.equal(events(close, evidence.channel, 'close').length, 1)
const payout = BigInt(evidence.amount)
const refund = BigInt(evidence.refund)
assert.equal(payout + refund, amount)
assert.deepEqual(transfers(close), [
  { fields: [evidence.channel, to], value: payout },
  ...(refund > 0n ? [{ fields: [evidence.channel, from], value: refund }] : []),
])
const { reply, ...verified } = evidence
console.log(JSON.stringify(verified))
