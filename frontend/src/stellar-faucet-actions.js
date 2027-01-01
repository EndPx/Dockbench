export async function activateTestnetWallet(address, refresh) {
  const response = await fetch('https://friendbot.stellar.org/?addr=' + encodeURIComponent(address), {
    signal: AbortSignal.timeout(25000), redirect: 'error',
  })
  await refresh()
  if (!response.ok) throw new Error('Check wallet status before retrying Testnet activation.')
}

export async function approveTestnetTrustline(address, signRawHash, refresh) {
  const { Asset, Keypair, Networks, Operation, TransactionBuilder, rpc } = await import('@stellar/stellar-sdk')
  const horizon = 'https://horizon-testnet.stellar.org'
  const server = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 8000 })
  if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error('Unexpected Stellar network.')
  const account = await server.getAccount(address)
  if (account.accountId() !== address) throw new Error('Unexpected Stellar wallet.')
  const asset = new Asset('MOCKUSDC', 'GBINE2JBCDCPE5HFS6FM2DULZMF5RV7J2ND63TG2S76DP7ZUF5DGECZI')
  const tx = new TransactionBuilder(account, { fee: '1000', networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ line: asset, limit: '100' })).setTimeout(120).build()
  const digest = tx.hash()
  const { signature } = await signRawHash({ address, chainType: 'stellar', hash: '0x' + digest.toString('hex') })
  if (!/^0x[a-f0-9]{128}$/i.test(signature)) throw new Error('Invalid Stellar wallet signature.')
  const bytes = Uint8Array.from(signature.slice(2).match(/../g), value => parseInt(value, 16))
  if (!Keypair.fromPublicKey(address).verify(digest, bytes)) throw new Error('Unexpected Stellar wallet signature.')
  tx.addSignature(address, btoa(String.fromCharCode(...bytes)))
  const submitted = await fetch(horizon + '/transactions', {
    method: 'POST', body: new URLSearchParams({ tx: tx.toXDR() }), signal: AbortSignal.timeout(20000), redirect: 'error',
  })
  await refresh()
  if (!submitted.ok) throw new Error('Check the trustline status before retrying.')
}
