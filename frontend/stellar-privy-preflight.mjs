import assert from 'node:assert/strict'
import { Account, Asset, Keypair, Networks, Operation, StrKey, TransactionBuilder, hash, nativeToScVal, xdr } from '@stellar/stellar-sdk'
import { Credential } from 'mppx'

const issuer = 'GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI'
const channel = StrKey.encodeContract(Buffer.alloc(32, 1))
const amount = '1'

async function verifySigner(wallet, rawSign) {
  const account = Keypair.fromPublicKey(wallet)
  // An expired Testnet transaction exercises the envelope signature without a broadcastable transaction.
  const transaction = new TransactionBuilder(new Account(wallet, '0'), {
    fee: '100', networkPassphrase: Networks.TESTNET, timebounds: { minTime: 1, maxTime: 2 },
  }).addOperation(Operation.changeTrust({
    asset: new Asset('MOCKUSDC', issuer), limit: '1',
  })).build()
  const transactionSignature = await rawSign(transaction.hash())
  assert(account.verify(transaction.hash(), transactionSignature), 'Invalid Stellar transaction signature')
  transaction.addSignature(wallet, transactionSignature.toString('base64'))

  // Same ScVal fields and ordering as the one-way channel's prepare_commitment.
  const fields = [
    ['amount', nativeToScVal(BigInt(amount), { type: 'i128' })],
    ['channel', nativeToScVal(channel, { type: 'address' })],
    ['domain', nativeToScVal('chancmmt', { type: 'symbol' })],
    ['network', nativeToScVal(hash(Buffer.from(Networks.TESTNET)), { type: 'bytes' })],
  ]
  const commitment = xdr.ScVal.scvMap(fields.map(([key, val]) => new xdr.ScMapEntry({
    key: xdr.ScVal.scvSymbol(key), val,
  }))).toXDR()
  const signature = await rawSign(commitment)
  assert(account.verify(commitment, signature), 'Privy signature must verify over the exact voucher XDR')
  const voucher = { action: 'voucher', amount, signature: signature.toString('hex') }
  // Use the MPP credential codec with an inert fixture challenge.
  const encoded = Credential.serialize({ challenge: {
    id: 'fixture', realm: 'dockbench.invalid', method: 'stellar', intent: 'channel', request: {},
  }, payload: voucher })
  assert.deepEqual(Credential.deserialize(encoded).payload, voucher)
}

if (process.argv[2] === '--offline') {
  const fixture = Keypair.random()
  await verifySigner(fixture.publicKey(), async (bytes) => fixture.sign(bytes))
  await assert.rejects(verifySigner(fixture.publicKey(), async (bytes) =>
    fixture.sign(bytes.length === 32 ? bytes : hash(bytes))), /exact voucher XDR/)
  console.log('Offline fixture passed: valid raw signature accepted, pre-hashed voucher rejected.')
} else if (process.argv[2] === '--privy') {
  const { PRIVY_APP_ID: app, PRIVY_APP_SECRET: secret, PRIVY_QA_WALLET_ID: id,
    PRIVY_QA_WALLET_ADDRESS: address, PRIVY_QA_WALLET_OWNER_ID: owner,
    PRIVY_QA_TX_AUTHORIZATION: txAuthorization, PRIVY_QA_VOUCHER_AUTHORIZATION: voucherAuthorization } = process.env
  assert(app && secret && id && address && owner, 'An authorized Privy app and pinned QA wallet ID, owner ID and address are required')
  const url = new URL('/v1/wallets/' + encodeURIComponent(id), 'https://api.privy.io')
  const headers = { Authorization: 'Basic ' + Buffer.from(app + ':' + secret).toString('base64'), 'privy-app-id': app }
  async function request(target, options) {
    const response = await fetch(target, { ...options, redirect: 'error', signal: AbortSignal.timeout(15_000) })
    assert(response.ok, 'Privy request failed with HTTP ' + response.status)
    return response.json()
  }
  const wallet = await request(url, { headers })
  assert(wallet.id === id && wallet.chain_type === 'stellar' && wallet.address === address && wallet.owner_id === owner,
    'Privy wallet metadata does not match the pinned Stellar QA wallet')
  await verifySigner(address, async (bytes) => {
    const authorization = bytes.length === 32 ? txAuthorization : voucherAuthorization
    const result = await request(url.href + '/raw_sign', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json',
        ...(authorization && { 'privy-authorization-signature': authorization }) },
      body: JSON.stringify({ params: { hash: '0x' + bytes.toString('hex') } }),
    })
    assert(/^0x[\da-f]{128}$/i.test(result.data?.signature ?? ''), 'Privy did not return a 64-byte Ed25519 signature')
    return Buffer.from(result.data.signature.slice(2), 'hex')
  })
  console.log('Privy signatures verified for the Testnet envelope and exact voucher bytes. No transaction submitted.')
} else {
  throw new Error('Specify --offline for a local fixture or --privy for the authorized QA wallet')
}
