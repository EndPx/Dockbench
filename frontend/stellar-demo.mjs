import { canRecoverUnusedChannel } from './stellar-refund.mjs'
import { recipientForSession } from './stellar-payout.mjs'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile, writeFile, rename, open } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Address, Contract, Keypair, Networks, Operation, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from '@stellar/stellar-sdk'
import { fromBaseUnits } from '@stellar/mpp'
import { classicAsset, paymentAssets } from './stellar-assets.mjs'
import { stellar as payerMethod } from '@stellar/mpp/channel/client'
import { close, getChannelState, Mppx as Merchant, stellar as merchantMethod } from '@stellar/mpp/channel/server'
import { Challenge, Credential, Receipt } from 'mppx'
import { Mppx as Payer } from 'mppx/client'

// The loopback demo shares one funded channel and settles its latest voucher.
const network = 'stellar:testnet'
const rpcUrl = 'https://soroban-testnet.stellar.org'
const server = new rpc.Server(rpcUrl)
const directory = process.env.DOCKBENCH_STELLAR_WORKDIR
const token = process.env.DOCKBENCH_STELLAR_PRIVATE_KEY
assert(directory && token?.length >= 32, 'Configure a private work directory and bridge token')
const privatePath = join(directory, 'private-session.json')
const reportPath = join(directory, 'evidence.json')
const stagePath = join(directory, 'workspace-stage.json')
const storePath = join(directory, 'merchant-store.json')
const mode = process.argv[2]
const turn = process.env.DOCKBENCH_STELLAR_CHAT_TURN
const hosting = process.env.DOCKBENCH_STELLAR_HOSTING_METER === '1'
const profile = paymentAssets[process.env.DOCKBENCH_STELLAR_ASSET ?? 'USDC']
assert(profile, 'Unsupported payment asset')
const privyConfig = process.env.DOCKBENCH_STELLAR_PRIVY_PAYER_FILE
const multiOwner = process.env.DOCKBENCH_STELLAR_MULTI_OWNER_PILOT === '1'
assert(!(privyConfig || multiOwner) || profile.code === 'MOCKUSDC', 'Privy payer requires Dockbench Testnet MOCKUSDC')

const issuedAsset = classicAsset(profile)
const assetFields = { network, asset: profile.code, issuer: profile.issuer, sac: profile.sac, decimals: profile.decimals }
const networkState = await server.getNetwork()
assert.equal(networkState.passphrase, Networks.TESTNET)

async function load(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return fallback
  }
}

let fileWrites = Promise.resolve()
function persist(path, value) {
  const data = JSON.stringify(value, null, 2)
  const write = fileWrites.then(async () => {
    const temporary = `${path}.tmp`
    if (process.env.DOCKBENCH_STELLAR_OWNER_CONSENT !== '1') {
      await writeFile(temporary, data, { mode: 0o600 })
      await rename(temporary, path)
      return
    }
    const file = await open(temporary, 'w', 0o600)
    try {
      await file.writeFile(data)
      await file.sync()
    } finally {
      await file.close()
    }
    await rename(temporary, path)
    const parent = await open(dirname(path), 'r')
    try {
      await parent.sync()
    } finally {
      await parent.close()
    }
  })
  fileWrites = write.catch(() => {})
  return write
}

const existingSession = await load(privatePath, null)
const configuredBudget = process.env.DOCKBENCH_STELLAR_SESSION_BUDGET
const deposit = BigInt(existingSession?.deposit ?? configuredBudget ?? '10000000')
assert(deposit >= 59264n && deposit <= 10000000n)
if (configuredBudget) assert.equal(deposit, BigInt(configuredBudget), 'Saved channel budget mismatch')
// Paid-channel close only uses the persisted merchant and voucher. It must
// remain recoverable if the owner has since unlinked their Privy wallet.
const recoveringClose = multiOwner && mode === '--close' && existingSession?.channel && existingSession.total
const privyPayer = recoveringClose ? { publicKey: () => existingSession.payerAddress }
  : (privyConfig || multiOwner ? await (await import('./stellar-privy-payer.mjs')).loadPrivyPayer(privyConfig) : null)

if (configuredBudget) assert.equal(privyPayer?.publicKey(), process.env.DOCKBENCH_STELLAR_SESSION_PAYER, 'Reserved wallet has changed')
const recipient = await recipientForSession(existingSession, {
  ownerConsent: process.env.DOCKBENCH_STELLAR_OWNER_CONSENT === '1',
  address: process.env.DOCKBENCH_STELLAR_PAYOUT_ADDRESS,
  keyFile: process.env.DOCKBENCH_STELLAR_PAYOUT_KEY_FILE,
  custodied: multiOwner,
})
const session = existingSession ?? {
  sac: profile.sac,
  ...(multiOwner && configuredBudget ? { deposit: deposit.toString() } : {}),
  ...(privyPayer ? { payerAddress: privyPayer.publicKey(), commitment: Keypair.random().secret() }
    : { funder: Keypair.random().secret() }),
  ...(multiOwner ? { recipientAddress: recipient.publicKey() } : { recipient: recipient.secret() }),
  mppSecret: randomBytes(32).toString('hex'),
}
assert.equal(session.sac, profile.sac, 'Private directory belongs to another payment asset')
assert.equal(session.payerAddress, privyPayer?.publicKey(), 'Private directory belongs to another payer')
await persist(privatePath, session)
const funder = privyPayer ?? Keypair.fromSecret(session.funder)
const commitment = privyPayer ? Keypair.fromSecret(session.commitment) : funder
Object.assign(assetFields,{ payer: funder.publicKey(), recipient: recipient.publicKey(), ...(session.deposit ? { budgetBaseUnits: Number(deposit) } : {}) })

async function funded(key) {
  try {
    await server.getAccount(key.publicKey())
  } catch (error) {
    if (!String(error.message).includes('not found')) throw error
    const response = await fetch(`https://friendbot.stellar.org/?addr=${key.publicKey()}`, { signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`Testnet Friendbot HTTP ${response.status}`)
    await server.getAccount(key.publicKey())
  }
}

async function confirmed(hash) {
  for (let attempt = 0; attempt < 35; attempt++) {
    const result = await server.getTransaction(hash)
    if (result.status === 'SUCCESS') return result
    if (result.status === 'FAILED') throw new Error(`Testnet transaction failed: ${hash}`)
    await delay(2000)
  }
  throw new Error(`Testnet transaction not yet confirmed: ${hash}`)
}

async function transact(operation, name, signer = funder, soroban = true) {
  const envelope = name + 'Envelope'
  if (!session[name]) {
    const account = await server.getAccount(signer.publicKey())
    const transaction = new TransactionBuilder(account, { fee: '10000', networkPassphrase: Networks.TESTNET })
      .addOperation(operation).setTimeout(120).build()
    const prepared = soroban ? await server.prepareTransaction(transaction) : transaction
    if (signer === privyPayer) await privyPayer.signEnvelope(prepared, name)
    else prepared.sign(signer)
    session[name] = prepared.hash().toString('hex')
    session[envelope] = prepared.toXDR()
    await persist(privatePath, session)
  }
  const existing = await server.getTransaction(session[name])
  if (existing.status === 'NOT_FOUND' && session[envelope]) {
    const prepared = TransactionBuilder.fromXDR(session[envelope], Networks.TESTNET)
    assert.equal(prepared.hash().toString('hex'), session[name])
    const result = await server.sendTransaction(prepared)
    assert(['PENDING', 'DUPLICATE'].includes(result.status), `RPC rejected ${name}: ${result.status}`)
  }
  const result = existing.status === 'SUCCESS' ? existing : await confirmed(session[name])
  if (session[envelope]) {
    delete session[envelope]
    await persist(privatePath, session)
  }
  return result
}

async function tokenCall(method, ...values) {
  const transaction = new TransactionBuilder(await server.getAccount(funder.publicKey()), { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(profile.sac).call(method, ...values)).setTimeout(30).build()
  const simulated = await server.simulateTransaction(transaction)
  assert(rpc.Api.isSimulationSuccess(simulated), `SAC ${method} simulation failed`)
  return scValToNative(simulated.result.retval)
}

const ownerConsentQA = process.env.DOCKBENCH_STELLAR_OWNER_CONSENT_QA === '1' ||
  process.env.DOCKBENCH_STELLAR_OWNER_CONSENT === '1'
assert(!ownerConsentQA || (privyPayer && profile.code === 'MOCKUSDC'))
const faucetMode = mode === '--wallet' || mode === '--claim'
assert(!faucetMode || (privyPayer && profile.code === 'MOCKUSDC'), 'Faucet requires the pinned Testnet payer')

async function walletBalance() {
  const response = await fetch('https://horizon-testnet.stellar.org/accounts/' + funder.publicKey(), {
    redirect: 'error', signal: AbortSignal.timeout(8_000),
  })
  if (response.status === 404) return 0n
  assert(response.ok, 'Testnet Horizon balance could not be read')
  const account = await response.json()
  assert.equal(account.account_id, funder.publicKey())
  const balance = account.balances.find((value) => value.asset_code === profile.code &&
    value.asset_issuer === profile.issuer)?.balance ?? '0.0000000'
  assert(/^\d+\.\d{7}$/.test(balance), 'Invalid Testnet asset balance')
  return BigInt(balance.replace('.', ''))
}

async function reportWallet() {
  await persist(join(directory, 'faucet-status.json'), {
    network, asset: profile.code, address: funder.publicKey(), balance: String(await walletBalance()),
    claimHash: session.mockIssue, before: session.claimBefore, after: session.claimAfter,
    canClaim: !session.channel && !session.claimAfter && (!session.mockIssue || session.claimBefore !== undefined),
  })
  process.exit(0)
}

if (mode === '--wallet' || (mode === '--claim' && (session.channel || session.claimAfter))) await reportWallet()

if (!session.channel || mode === '--prepare') {
  assert(mode !== '--infer' && mode !== '--close', 'Open the funded channel first')
  const issuer = profile.code === 'MOCKUSDC' && !ownerConsentQA
    ? Keypair.fromSecret((await readFile(process.env.DOCKBENCH_STELLAR_MOCK_ISSUER_FILE, 'utf8')).trim())
    : null
  if (issuer) assert.equal(issuer.publicKey(), profile.issuer)
  if (multiOwner) {
    await Promise.all([server.getAccount(funder.publicKey()), server.getAccount(recipient.publicKey())])
    const recipientID = xdr.PublicKey.publicKeyTypeEd25519(recipient.rawPublicKey())
    const lineKey = xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId: recipientID, asset: issuedAsset.toTrustLineXDRObject() }))
    const { entries } = await server.getLedgerEntries(lineKey)
    const line = entries[0]?.val.trustLine()
    assert(line && (line.flags() & xdr.TrustLineFlags.authorizedFlag().value) &&
      BigInt(line.limit().toString()) - BigInt(line.balance().toString()) >= deposit,
      'Merchant Testnet payout trustline has insufficient capacity')

  } else {
    await Promise.all([funded(funder), funded(recipient), ...(issuer ? [funded(issuer)] : [])])
  }
  // The two classic trustlines are independent of SAC deployment.
  await Promise.all([
    ...(!ownerConsentQA ? [transact(Operation.changeTrust({ line: issuedAsset, limit: issuer ? '1.0000000' : '100.0000000' }), 'funderTrust', funder, false)] : []),
    ...(!multiOwner ? [transact(Operation.changeTrust({ line: issuedAsset, limit: '1.0000000' }), 'recipientTrust', recipient, false)] : []),
    ...(issuer ? [server.getLedgerEntries(new Contract(profile.sac).getFootprint())
      .then(async ({ entries }) => {
        if (entries.length) return
        await transact(Operation.createStellarAssetContract({ asset: issuedAsset }), 'sacDeployment', issuer)
      })] : []),
  ])
  if (issuer && mode !== '--prepare' && process.env.DOCKBENCH_STELLAR_PUBLIC_FAUCET !== '1') {
    if (mode === '--claim' && session.claimBefore === undefined && !session.mockIssue) {
      session.claimBefore = String(await walletBalance())
      assert.equal(session.claimBefore, '0', 'Faucet expects an empty QA MOCKUSDC trustline')
      await persist(privatePath, session)
    }
    await transact(Operation.payment({ destination: funder.publicKey(), asset: issuedAsset, amount: '1.0000000' }), 'mockIssue', issuer, false)
    if (mode === '--claim' && session.claimBefore !== undefined) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const balance = await walletBalance()
        if (balance === BigInt(session.claimBefore) + deposit) {
          session.claimAfter = String(balance)
          await persist(privatePath, session)
          break
        }
        await delay(1200)
      }
      assert(session.claimAfter !== undefined, 'Confirmed claim is awaiting balance reconciliation')
    }
  }
  if (mode === '--claim') await reportWallet()
  if (mode === '--prepare') {
    console.log('Trustlines ready; public payer address:', funder.publicKey())
    process.exit(0)
  }
  assert.equal(await tokenCall('decimals'), profile.decimals)
  if (!session.fundingHash) assert((await tokenCall('balance', new Address(funder.publicKey()).toScVal())) >= deposit, 'Reserved Testnet budget is no longer available')
  const wasm = await readFile(process.env.DOCKBENCH_CHANNEL_WASM)
  const uploaded = await transact(Operation.uploadContractWasm({ wasm }), 'uploadHash')
  if (multiOwner && !session.fundingHash) {
    assert((await tokenCall('balance', new Address(funder.publicKey()).toScVal())) >= deposit, 'Wallet balance fell below the reserved budget')
  }
  const deployed = await transact(Operation.createCustomContract({
    address: new Address(funder.publicKey()),
    wasmHash: scValToNative(uploaded.returnValue),
    constructorArgs: [
      new Address(profile.sac).toScVal(),
      new Address(funder.publicKey()).toScVal(),
      nativeToScVal(commitment.rawPublicKey(), { type: 'bytes' }),
      new Address(recipient.publicKey()).toScVal(),
      nativeToScVal(deposit, { type: 'i128' }),
      nativeToScVal(100, { type: 'u32' }),
    ],
  }), 'fundingHash')
  session.channel = scValToNative(deployed.returnValue).toString()
  await persist(privatePath, session)
  console.log('Funded channel', session.channel, session.fundingHash)
}

const readChannel = () => getChannelState({ channel: session.channel, network, rpcUrl })
const fundedState = await readChannel()
assert.equal(await tokenCall('decimals'), profile.decimals)
assert.equal(fundedState.token, profile.sac)
assert.equal(fundedState.from, funder.publicKey())
assert.equal(fundedState.to, recipient.publicKey())

// Serialize read-modify-write and persist the whole SDK store before acknowledging.
const records = await load(storePath, {})
let writes = Promise.resolve()
const store = {
  async get(key) {
    await writes
    return records[key] ?? null
  },
  update(key, change) {
    const write = writes.then(async () => {
      const next = change(records[key] ?? null)
      if (next.op !== 'noop') {
        const updated = { ...records }
        if (next.op === 'set') updated[key] = next.value
        else delete updated[key]
        await persist(storePath, updated)
        if (next.op === 'set') records[key] = next.value
        else delete records[key]
      }
      return next.result
    })
    writes = write.catch(() => {})
    return write
  },
  put(key, value) { return this.update(key, () => ({ op: 'set', value })) },
  delete(key) { return this.update(key, () => ({ op: 'delete' })) },
}

async function journal(action, fields) {
  const address = process.env.DOCKBENCH_STELLAR_JOURNAL_ADDR ?? '127.0.0.1:18182'
  const response = await fetch(`http://${address}/stellar-demo`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, channel: session.channel, ...fields }),
  })
  if (!response.ok) throw new Error(`Dockbench journal ${action}: HTTP ${response.status}`)
  return response.json()
}

async function payUsage(quote) {
  const amount = BigInt(quote.amount)
  if (hosting) {
    assert.equal(quote.model, "Container Hosting")
    assert(quote.hostingTariff === undefined || quote.hostingTariff === 'daily-v1', 'Unknown hosting tariff')
    const maxSeconds = quote.hostingTariff === 'daily-v1' ? 30 * 60 : 315
    assert(Number.isSafeInteger(quote.seconds) && quote.seconds >= 1 && quote.seconds <= maxSeconds)
    const seconds = BigInt(quote.seconds)
    const expected = quote.hostingTariff === 'daily-v1' ? seconds * 10_000_000n / 86_400n : seconds * 1000n
    assert.equal(amount, expected)
  } else {
    assert.equal(amount, BigInt(quote.usage.prompt_tokens * 11 + quote.usage.completion_tokens * 37))
  }
  assert(amount > 0n && amount <= deposit)
  const cumulativeAmount = (BigInt(session.total?.amount ?? 0) + amount).toString()
  assert(BigInt(cumulativeAmount) <= deposit, 'Session budget exhausted')
  const merchant = Merchant.create({
    secretKey: session.mppSecret,
    methods: [merchantMethod.channel({
      channel: session.channel,
      commitmentKey: commitment.publicKey(),
      currency: profile.sac,
      decimals: profile.decimals,
      recipient: recipient.publicKey(),
      network,
      rpcUrl,
      store,
    })],
  })
  const terms = { amount: fromBaseUnits(amount.toString(), profile.decimals), description: hosting ? 'Dockbench container running time' : 'Dockbench AI usage' }
  const pay = merchant.channel({ ...terms, externalId: profile.sac })
  const checkAsset = (challenge) => assert.equal(challenge.request.externalId, profile.sac, 'Unexpected challenge asset')
  const endpoint = hosting ? 'http://127.0.0.1:18183/hosting' : 'http://127.0.0.1:18183/inference'
  const paymentRequest = (authorization) => new Request(endpoint, {
    headers: authorization ? { Authorization: authorization } : {},
  })
  let credential = turn ? session.pendingTurn?.credential : session.credential
  if (!quote.receipt) {
    assert(mode !== '--close', 'A verified voucher is required before close')
    assert.equal(fundedState.balance, deposit)
    const challenge = await pay(paymentRequest())
    assert.equal(challenge.status, 402)
    checkAsset(Challenge.fromResponse(challenge.challenge))
    const wrong = await merchant.channel({ ...terms, externalId: paymentAssets[profile.code === 'USDC' ? 'MOCKUSDC' : 'USDC'].sac })(paymentRequest())
    assert.throws(() => checkAsset(Challenge.fromResponse(wrong.challenge)), /Unexpected challenge asset/)
    const client = (selectedNetwork) => Payer.create({
      polyfill: false,
      methods: [payerMethod.channel({ commitmentKey: commitment, allowedChannels: [session.channel], network: selectedNetwork })],
    })
    await assert.rejects(() => client('stellar:pubnet').createCredential(challenge.challenge.clone()), /network/i)
    if (!credential) {
      assert.equal(Challenge.fromResponse(challenge.challenge).request.methodDetails.cumulativeAmount,
        String(session.total?.amount ?? 0), 'Merchant and journal disagree on cumulative usage')
      credential = await client(network).createCredential(challenge.challenge, { cumulativeAmount })
    }
    const { payload } = Credential.deserialize(credential)
    assert.equal(payload.amount, cumulativeAmount)
    if (turn) session.pendingTurn = { key: turn, credential }
    else session.credential = credential
    await persist(privatePath, session)
    const { challenge: signedChallenge } = Credential.deserialize(credential)
    checkAsset(signedChallenge)
    let receiptReference
    const accepted = await store.get(`stellar:channel:challenge:${signedChallenge.id}`)
    const cumulative = await store.get(`stellar:channel:cumulative:${session.channel}`)
    if (accepted?.state === 'used' && cumulative?.amount === cumulativeAmount) {
      receiptReference = signedChallenge.request.methodDetails.reference
    } else {
      const verified = await pay(paymentRequest(credential))
      assert.equal(verified.status, 200)
      const receipt = Receipt.deserialize(verified.withReceipt(Response.json({})).headers.get('Payment-Receipt'))
      assert.equal(receipt.status, 'success')
      const replay = await pay(paymentRequest(credential))
      assert.equal(replay.status, 402)
      receiptReference = receipt.reference
    }
    assert(receiptReference)
    await journal('paid', { receipt: receiptReference })
    console.log('Metered voucher and asset, network and replay checks verified', quote.seconds ?? quote.usage, quote.amount)
  }
  const paid = await journal('read')
  assert(paid.receipt && credential)
  assert.equal(Credential.deserialize(credential).payload.amount, cumulativeAmount)
  return { paid, credential }
}

function stageResult(ledger) {
  return { ...ledger, ...assetFields, fundingHash: session.fundingHash }
}

async function inferTurn() {
  assert(!session.recoveryRequested, 'Owner refund recovery has started')
  assert(!session.closeAttempted && !session.closeHash, 'Channel settlement already started')
  if (session.turns?.includes(turn)) {
    return { prompt: stageResult(await journal('read')), total: stageResult(session.total) }
  }
  assert(!session.pendingTurn || session.pendingTurn.key === turn, 'Retry the pending prompt first')
  if (multiOwner && !session.pendingTurn) {
    const worstCase = BigInt(4096 * 11 + 384 * 37)
    assert(BigInt(session.total?.amount ?? 0) + worstCase <= deposit, 'Remaining Testnet balance cannot reserve another request')
  }
  if (!session.pendingTurn) {
    session.pendingTurn = { key: turn }
    await persist(privatePath, session)
  }
  const { paid, credential } = await payUsage(await journal('quote'))
  const previous = session.total
  session.total = {
    ...paid,
    amount: (previous?.amount ?? 0) + paid.amount,
    usage: {
      prompt_tokens: (previous?.usage.prompt_tokens ?? 0) + paid.usage.prompt_tokens,
      completion_tokens: (previous?.usage.completion_tokens ?? 0) + paid.usage.completion_tokens,
    },
  }
  session.turns ??= []
  session.turns.push(turn)
  session.credential = credential
  delete session.pendingTurn
  await persist(privatePath, session)
  return { prompt: stageResult(paid), total: stageResult(session.total) }
}

async function run() {
  if (turn) return inferTurn()
  assert(!session.pendingTurn, 'Retry the pending prompt before settlement')
  let paid = session.total
  if (!paid) {
    if (mode === '--close') {
      paid = await journal('read')
    } else {
      const result = await payUsage(await journal('quote'))
      paid = result.paid
      if (hosting) {
        session.total = paid
        session.credential = result.credential
        await persist(privatePath, session)
      }
    }
  }
  const amount = BigInt(paid.amount)
  const credential = session.credential
  assert(paid.receipt && credential)
  const { payload, challenge } = Credential.deserialize(credential)
  assert.equal(challenge.request.externalId, profile.sac, 'Unexpected challenge asset')
  assert.equal(payload.amount, amount.toString())
  if (mode === '--infer') return stageResult(paid)
  if (!session.closeHash) {
    if (session.closeAttempted) {
      assert(session.closeStartLedger, 'Previous close may have broadcast; inspect the recipient transactions')
      const result = await server.getEvents({
        startLedger: session.closeStartLedger,
        filters: [{ type: 'contract', contractIds: [session.channel], topics: [[nativeToScVal('close', { type: 'symbol' }).toXDR('base64')]] }],
      })
      assert.equal(result.events.length, 1, 'Previous close is not confirmed yet; no new transaction was sent')
      session.closeHash = result.events[0].txHash
    } else {
      const state = await readChannel()
      assert.equal(state.balance, deposit)
      session.closeStartLedger = state.currentLedger
      session.closeAttempted = true
      await persist(privatePath, session)
      session.closeHash = await close({
        channel: session.channel,
        amount,
        signature: Buffer.from(payload.signature, 'hex'),
        feePayer: { envelopeSigner: recipient },
        network,
        rpcUrl,
      })
    }
    await persist(privatePath, session)
  }
  const settlement = await confirmed(session.closeHash)
  const transfers = settlement.events.contractEventsXdr.flat().filter((event) => {
    if (!event.contractId() || StrKey.encodeContract(event.contractId()) !== profile.sac) return false
    const [name, from] = event.body().v0().topics().map(scValToNative)
    return name === 'transfer' && from === session.channel
  }).map((event) => ({
    to: scValToNative(event.body().v0().topics()[2]),
    amount: scValToNative(event.body().v0().data()).toString(),
  }))
  const refund = deposit - amount
  assert.deepEqual(transfers, [
    { to: recipient.publicKey(), amount: amount.toString() },
    ...(refund > 0n ? [{ to: funder.publicKey(), amount: refund.toString() }] : []),
  ])
  const finalState = await readChannel()
  assert.equal(finalState.balance, 0n)
  const withdrawn = await server.simulateTransaction(
    new TransactionBuilder(await server.getAccount(recipient.publicKey()), { fee: '100', networkPassphrase: Networks.TESTNET })
      .addOperation(new Contract(session.channel).call('withdrawn')).setTimeout(30).build(),
  )
  assert.equal(scValToNative(withdrawn.result.retval), amount)
  const ledger = session.total ? { ...paid, closeHash: session.closeHash } : await journal('settled', { closeHash: session.closeHash })
  if (session.total) await persist(join(directory, 'dockbench-ledger.json'), ledger)
  const report = {
    ...ledger, ...assetFields,
    deposit: deposit.toString(), refund: refund.toString(), payoutBaseUnits: amount.toString(), refundBaseUnits: refund.toString(), balance: finalState.balance.toString(), transfers,
    fundingHash: session.fundingHash, settlementStatus: settlement.status, settlementLedger: settlement.ledger,
    explorer: `https://stellar.expert/explorer/testnet/tx/${session.closeHash}`,
  }
  await persist(reportPath, report)
  return report
}

async function recoverUnusedChannel() {
  assert(canRecoverUnusedChannel(session), 'Channel may contain an accepted or pending voucher')
  if (!session.recoveryRequested) {
    session.recoveryRequested = true
    session.recoveryID = randomBytes(24).toString('hex')
    await persist(privatePath, session)
  }
  let state = await readChannel()
  const publicState = { ...assetFields, id: session.recoveryID, channel: session.channel,
    fundingHash: session.fundingHash, deposit: deposit.toString() }
  if (!session.refundHash) {
    assert.equal(state.balance, deposit, 'Uncertain balance; reconcile existing chain transactions')
  }
  const channel = new Contract(session.channel)
  if (session.closeStartHash || state.closeEffectiveAtLedger == null) {
    await transact(channel.call('close_start'), 'closeStartHash')
    state = await readChannel()
  }
  assert(Number.isSafeInteger(state.closeEffectiveAtLedger) && state.closeEffectiveAtLedger > 0)
  if (!session.refundHash && state.currentLedger < state.closeEffectiveAtLedger) {
    return { ...publicState, recovery: 'waiting-ledger', currentLedger: state.currentLedger,
      refundEligibleLedger: state.closeEffectiveAtLedger, nextOperation: 'refund' }
  }
  const refund = await transact(channel.call('refund'), 'refundHash')
  assert.equal((await readChannel()).balance, 0n)
  const transfers = refund.events.contractEventsXdr.flat().flatMap(event => {
    if (!event.contractId() || StrKey.encodeContract(event.contractId()) !== profile.sac) return []
    const [name, from, to] = event.body().v0().topics().map(scValToNative)
    if (name !== 'transfer' || from !== session.channel) return []
    return [{ to, amount: scValToNative(event.body().v0().data()).toString() }]
  })
  assert.deepEqual(transfers, [{ to: funder.publicKey(), amount: deposit.toString() }])
  session.closeHash = session.refundHash
  await persist(privatePath, session)
  return { ...publicState, recovery: 'refunded', closeHash: session.refundHash, amount: 0, payoutBaseUnits: '0',
    refund: deposit.toString(), refundBaseUnits: deposit.toString(), settlementStatus: refund.status, settlementLedger: refund.ledger }
}

if (mode === '--open') {
  assert.equal(fundedState.balance, deposit)
  await persist(stagePath, { ...assetFields, channel: session.channel, deposit: deposit.toString(), fundingHash: session.fundingHash })
} else if (mode === '--infer') {
  await persist(stagePath, await run())
} else if (mode === '--close') {
  await persist(stagePath, multiOwner && !session.total ? await recoverUnusedChannel() : await run())
} else if (mode === '--serve') {
  const url = 'http://127.0.0.1:18183'
  let pending
  createServer(async (request, response) => {
    if (request.headers.host !== '127.0.0.1:18183') {
      response.writeHead(403).end()
      return
    }
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await readFile(new URL('./stellar-demo.html', import.meta.url)))
      return
    }
    if (request.method !== 'POST' || request.url !== '/run' || request.headers.origin !== url) {
      response.writeHead(403).end()
      return
    }
    try {
      pending ??= run().finally(() => { pending = undefined })
      const report = await pending
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(report))
    } catch (error) {
      console.error(error.message)
      response.writeHead(500).end('Testnet run incomplete. Check the local runner.')
    }
  }).listen(18183, '127.0.0.1', () => console.log(url))
} else {
  console.log(await run())
}
