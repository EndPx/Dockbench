import assert from 'node:assert/strict'
import { readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Networks } from '@stellar/stellar-sdk'
import { PrivyClient } from '@privy-io/node'
import { Keypair } from '@stellar/stellar-sdk'

export async function loadPrivyPayer(path) {
  const multi = process.env.DOCKBENCH_STELLAR_MULTI_OWNER_PILOT === '1'
  const config = multi ? await ownerWalletConfig() : JSON.parse(await readFile(path, 'utf8'))
  const { appId, appSecret, walletId, walletOwnerId, address, authorizationKey } = config
  const { DOCKBENCH_STELLAR_PRIVY_APP_ID: expectedApp, DOCKBENCH_STELLAR_PRIVY_QA_DID: did } = process.env
  const ownerConsent = process.env.DOCKBENCH_STELLAR_OWNER_CONSENT === '1'
  const interactive = ownerConsent || process.env.DOCKBENCH_STELLAR_OWNER_CONSENT_QA === '1'
  assert(!ownerConsent || !authorizationKey, 'Delegated signing is unavailable in owner consent mode')
  assert([appId, appSecret, walletId, walletOwnerId, address, ...(interactive ? [] : [authorizationKey])].every(
    (value) => typeof value === 'string' && value.length > 0), 'Incomplete Privy payer configuration')
  const payer = Keypair.fromPublicKey(address)
  assert(expectedApp === appId && did?.startsWith('did:privy:'), 'Privy payer requires the pinned app and QA DID')
  const privy = new PrivyClient({ appId, appSecret, defaultHeaders: { 'User-Agent': 'Dockbench/1.0' }, timeout: 10_000, maxRetries: 0 })
  const [wallet, user] = await Promise.all([privy.wallets().get(walletId), privy.users()._get(did)]).catch(() => {
    throw new Error('Privy payer or QA account lookup failed')
  })
  assert(wallet.id === walletId && wallet.chain_type === 'stellar' && wallet.address === address &&
    wallet.owner_id === walletOwnerId, 'Privy wallet does not match the pinned QA payer')
  assert(user.id === did && user.linked_accounts.some((account) => account.type === 'wallet' &&
    account.chain_type === 'stellar' && account.address === address && account.id === walletId && (!ownerConsent || account.user_can_sign === true)),
  'Privy wallet is not linked to the pinned QA account')
  return {
    publicKey: () => address,
    async signEnvelope(transaction, operation) {
      if (interactive) return ownerSignEnvelope(payer, transaction, operation)
      const digest = transaction.hash()
      const { signature } = await privy.wallets().rawSign(walletId, {
        params: { hash: '0x' + digest.toString('hex') },
        authorization_context: { authorization_private_keys: [authorizationKey] },
        idempotency_key: digest.toString('hex'),
      }).catch(() => {
        throw new Error('Privy rejected the Stellar QA envelope')
      })
      assert(/^0x[\da-f]{128}$/i.test(signature), 'Unexpected Privy Stellar signature format')
      const verified = Buffer.from(signature.slice(2), 'hex')
      assert(payer.verify(digest, verified), 'Privy signature does not match the pinned payer')
      transaction.addSignature(address, verified.toString('base64'))
    },
  }
}


async function ownerSignEnvelope(payer, transaction, operation) {
  assert.equal(transaction.networkPassphrase, Networks.TESTNET)
  assert.equal(transaction.source, payer.publicKey())
  assert.equal(transaction.operations.length, 1)
  const allowed = ['uploadHash', 'fundingHash']
  if (process.env.DOCKBENCH_STELLAR_MULTI_OWNER_PILOT === '1') allowed.push('closeStartHash','refundHash')
  assert(allowed.includes(operation), 'Unsupported owner approval')
  assert(Number(transaction.fee) > 0 && Number(transaction.fee) <= 1000000, 'Owner transaction fee cap exceeded')
  const dir = process.env.DOCKBENCH_STELLAR_WORKDIR
  const request = join(dir, 'owner-consent.json')
  const reply = join(dir, 'owner-consent-signature')
  const digest = transaction.hash().toString('hex')
  const expires = Math.min(Number(transaction.timeBounds.maxTime), Math.floor(Date.now()/1000)+45)
  const data = { address:payer.publicKey(), operation, digest, expires, feeStroops:transaction.fee }
  if (process.env.DOCKBENCH_STELLAR_OWNER_CONSENT === '1') {
    await unlink(reply).catch(error => { if (error.code !== 'ENOENT') throw error })
    const saved = JSON.parse(await readFile(join(dir,'private-session.json'),'utf8'))
    const recipient = saved.recipientAddress ?? Keypair.fromSecret(saved.recipient).publicKey()
    Object.assign(data, { unsignedEnvelope:transaction.toXDR(), network:'stellar:testnet', asset:'MOCKUSDC',
      budgetBaseUnits:Number(saved.deposit ?? '10000000'), recipient })
  }
  await writeFile(request+'.tmp', JSON.stringify(data), { mode:0o600 })
  await rename(request+'.tmp', request)
  try {
    while (Date.now()/1000 < expires) {
      let input
      try {
        input = await readFile(reply, 'utf8')
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      if (input) {
        await unlink(reply)
        const approval = JSON.parse(input)
        assert(approval.digest === digest && /^0x[a-f0-9]{128}$/i.test(approval.signature))
        const signature = Buffer.from(approval.signature.slice(2), 'hex')
        assert(payer.verify(transaction.hash(), signature), 'Signature does not match the owner and pending transaction')
        transaction.addSignature(payer.publicKey(),signature.toString('base64'))
        return
      }
      await delay(350)
    }
    throw new Error('Owner signature timeout')
  } finally {
    await unlink(request).catch(()=>{})
    await unlink(reply).catch(()=>{})
  }
}


async function ownerWalletConfig() {
  const appId = process.env.DOCKBENCH_STELLAR_PRIVY_APP_ID
  const did = process.env.DOCKBENCH_STELLAR_PRIVY_QA_DID
  const appSecret = (await readFile(process.env.DOCKBENCH_STELLAR_OWNER_APP_SECRET_FILE, 'utf8')).trim()
  assert(appId && did && appSecret)
  const privy = new PrivyClient({ appId, appSecret, timeout: 8000, maxRetries: 0 })
  try {
    const user = await privy.users()._get(did)
    assert.equal(user.id, did)
    const wallets = user.linked_accounts.filter(x => x.type === 'wallet' && x.chain_type === 'stellar' &&
      x.connector_type === 'embedded' && x.wallet_client_type === 'privy' && x.user_can_sign && x.id)
    assert.equal(wallets.length, 1)
    const wallet = await privy.wallets().get(wallets[0].id)
    assert(wallet.owner_id && wallet.address === wallets[0].address && wallet.chain_type === 'stellar')
    return { appId, appSecret, walletId: wallet.id, walletOwnerId: wallet.owner_id, address: wallet.address }
  } catch {
    throw new Error('Verified user-owned Stellar wallet unavailable')
  }
}
