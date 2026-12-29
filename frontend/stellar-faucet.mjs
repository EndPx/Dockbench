import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PrivyClient } from '@privy-io/node'
import { Account, Keypair, Networks, Operation, StrKey, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk'
import { classicAsset, paymentAssets } from './stellar-assets.mjs'

const profile = paymentAssets.MOCKUSDC
const horizon = 'https://horizon-testnet.stellar.org'
const asset = classicAsset(profile)
const [step, address, hash] = process.argv.slice(2)

async function request(path, options) {
  const response = await fetch(horizon + path, {
    ...options, signal: AbortSignal.timeout(8_000), redirect: 'error',
  })
  if (response.status === 404) return null
  assert(response.ok, 'Testnet Horizon request failed')
  return response.json()
}

const ledger = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 8000 })

async function accountInfo(wallet) {
  assert(StrKey.isValidEd25519PublicKey(wallet))
  assert.equal((await ledger.getNetwork()).passphrase, Networks.TESTNET)
  const accountId = xdr.PublicKey.publicKeyTypeEd25519(StrKey.decodeEd25519PublicKey(wallet))
  const trustAsset = asset.toTrustLineXDRObject()
  const { entries } = await ledger.getLedgerEntries(
    xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId })),
    xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId, asset: trustAsset })),
  )
  const account = entries.find(entry => entry.val.switch() === xdr.LedgerEntryType.account())?.val.account()
  const line = entries.find(entry => entry.val.switch() === xdr.LedgerEntryType.trustline())?.val.trustLine()
  if (account) assert.equal(account.accountId().toXDR('base64'), accountId.toXDR('base64'))
  if (line) {
    assert(account)
    assert.equal(line.accountId().toXDR('base64'), accountId.toXDR('base64'))
    assert.equal(line.asset().toXDR('base64'), trustAsset.toXDR('base64'))
  }
  const balance = BigInt(line?.balance().toString() ?? '0')
  const ready = Boolean(line && (line.flags() & xdr.TrustLineFlags.authorizedFlag().value) &&
    BigInt(line.limit().toString()) - balance >= 10000000n)
  return { account, balance: balance.toString(), ready }
}

async function main() {
  if (step === 'wallet') {
    const appId = process.env.DOCKBENCH_STELLAR_PRIVY_APP_ID
    const appSecret = (await readFile(process.env.DOCKBENCH_STELLAR_FAUCET_APP_SECRET_FILE, 'utf8')).trim()
    assert(appId && appSecret)
    const privy = new PrivyClient({ appId, appSecret, timeout: 8000, maxRetries: 0 })
    const user = await privy.users()._get(address)
    assert.equal(user.id, address)
    const linked = user.linked_accounts.filter(entry => entry.type === 'wallet' && entry.chain_type === 'stellar' && entry.id)
    if (!linked.length) return { noWallet: true }
    assert.equal(linked.length, 1, 'Exactly one Stellar wallet is supported')
    const wallet = await privy.wallets().get(linked[0].id)
    assert(wallet.id === linked[0].id && wallet.chain_type === 'stellar' && wallet.address === linked[0].address)
    assert(linked[0].wallet_client_type === 'privy' && linked[0].connector_type === 'embedded')
    const controlled = linked[0].user_can_sign === true
    const state = await accountInfo(wallet.address)
    return { network: 'stellar:testnet', asset: profile.code, address: wallet.address, balance: state.balance, activated: Boolean(state.account), ready: controlled && state.ready, readOnly: !controlled }
  }
  if (step === 'prepare') {
    const state = await accountInfo(address)
    assert(state.ready)
    const signer = Keypair.fromSecret((await readFile(process.env.DOCKBENCH_STELLAR_MOCK_ISSUER_FILE, 'utf8')).trim())
    assert.equal(signer.publicKey(), profile.issuer)
    const { account: source } = await accountInfo(profile.issuer)
    assert(source)
    const root = await request('/')
    assert.equal(root.network_passphrase, Networks.TESTNET)
    const tx = new TransactionBuilder(new Account(profile.issuer, source.seqNum().toString()), { fee: '1000', networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: address, asset, amount: '1.0000000' }))
      .setTimeout(120).build()
    tx.sign(signer)
    return { hash: tx.hash().toString('hex'), envelope: tx.toXDR(), balance: state.balance }
  }
  assert.equal(step, 'reconcile')
  assert(/^[a-f0-9]{64}$/.test(hash))
  let envelope = ''
  for await (const chunk of process.stdin) envelope += chunk
  envelope = envelope.trim()
  const tx = TransactionBuilder.fromXDR(envelope, Networks.TESTNET)
  assert.equal(tx.hash().toString('hex'), hash)
  assert.equal(tx.source, profile.issuer)
  assert.equal(tx.operations.length, 1)
  const [payment] = tx.operations
  assert(payment.type === 'payment' && payment.destination === address && !payment.source &&
    payment.asset.equals(asset) && payment.amount === '1.0000000')
  const ledger = await request('/ledgers?order=desc&limit=1')
  const closedAt = Date.parse(ledger?._embedded?.records?.[0]?.closed_at)
  let result = await request('/transactions/' + hash)
  if (!result && Number.isFinite(closedAt) && closedAt / 1000 > Number(tx.timeBounds.maxTime) + 30) {
    return { status: 'failed' }
  }
  if (!result) {
    assert.equal((await request('/')).network_passphrase, Networks.TESTNET)
    // Pending envelopes are immutable. A Horizon timeout can only cause a
    // repeat submission of this exact transaction.
    try {
      result = await request('/transactions', { method: 'POST', body: new URLSearchParams({ tx: envelope }) })
    } catch {
      result = await request('/transactions/' + hash)
    }
  }
  if (!result) return { status: 'pending' }
  assert.equal(result.hash, hash)
  assert.equal(typeof result.successful, 'boolean')
  return { status: result.successful ? 'confirmed' : 'failed' }
}

try {
  console.log(JSON.stringify(await main()))
} catch {
  // Provider failures can contain credentials or transaction data.
  process.exitCode = 1
}
