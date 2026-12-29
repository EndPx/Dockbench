import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { Keypair, StrKey } from '@stellar/stellar-sdk'

export async function recipientForSession(saved, { ownerConsent, address, keyFile, custodied = false }) {
  // Once a funding attempt is journaled, use its original recipient even
  // after a configuration change. Reconciliation must preserve its envelope.
  if (!ownerConsent || ((saved?.fundingHash || saved?.channel) && !saved?.recipientAddress)) {
    return saved ? Keypair.fromSecret(saved.recipient) : Keypair.random()
  }
  assert(StrKey.isValidEd25519PublicKey(address) && keyFile && isAbsolute(keyFile), 'Pinned Testnet payout configuration required')
  const metadata = await stat(keyFile)
  assert(metadata.isFile() && (metadata.mode & 0o777) === 0o600, 'Testnet payout file must have mode 0600')
  const key = Keypair.fromSecret((await readFile(keyFile, 'utf8')).trim())
  assert.equal(key.publicKey(), address, 'Testnet payout key does not match pin')
  if (saved) {
    const original = saved.recipientAddress ?? Keypair.fromSecret(saved.recipient).publicKey()
    assert.equal(original, address, 'Saved payout requires its original credential')
  }
  if (custodied && saved?.recipientAddress) assert(!saved.recipient, 'Unexpected inline merchant key in custodied journal')
  return key
}
