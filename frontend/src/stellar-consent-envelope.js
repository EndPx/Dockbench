import { Address, Networks, scValToNative, TransactionBuilder, xdr } from '@stellar/stellar-sdk'

import { stellarAddress, stellarAmount, stellarAsset, stellarNetwork } from './stellar-payment-state.js'

const mockUsdc = 'CB5OL4YWJDM2PC5WXYZQBAINF2NQTICAO3D4AW4PHY5A5HV6HX5CVNUQ'
const channelWasm = '4fbc88cfe9c5d8cddcaddbb8984ac94d6d9a100fca47e85ef2f022b8064bcce5'
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

export async function reviewEnvelope(approval, linkedWallet, { recipient, budgetBaseUnits, channel }) {
  const now = Math.floor(Date.now() / 1000)
  if (!approval || approval.network !== stellarNetwork || approval.asset !== stellarAsset ||
      !stellarAddress(recipient) || !stellarAddress(linkedWallet) ||
      !Number.isSafeInteger(budgetBaseUnits) || budgetBaseUnits <= 0 ||
      approval.budgetBaseUnits !== budgetBaseUnits || approval.address !== linkedWallet ||
      !Number.isSafeInteger(approval.expires) || !(approval.expires > now && approval.expires <= now + 45)) {
    throw new Error('The approval expired or does not match this Testnet wallet. Check the session again.')
  }
  const transaction = TransactionBuilder.fromXDR(approval.unsignedEnvelope, Networks.TESTNET)
  const operation = transaction.operations?.[0]
  const fee = Number(transaction.fee)
  const hash = hex(transaction.hash())
  if (transaction.source !== linkedWallet || transaction.operations?.length !== 1 || transaction.signatures.length ||
      operation.type !== 'invokeHostFunction' || (operation.source && operation.source !== linkedWallet) ||
      !Number.isSafeInteger(fee) || fee < 0 || fee > 1_000_000 || fee !== Number(approval.feeStroops) ||
      !transaction.timeBounds || Number(transaction.timeBounds.maxTime) < approval.expires || Number(transaction.timeBounds.maxTime) > now + 125 || hash !== approval.digest) {
    throw new Error('The transaction details do not match the approval. No signature was requested.')
  }
  const host = operation.func
  const kind = host.switch().name
  let title
  if (approval.operation === 'uploadHash' && kind === 'hostFunctionTypeUploadContractWasm') {
    if (hex(new Uint8Array(await crypto.subtle.digest('SHA-256', host.wasm()))) !== channelWasm) {
      throw new Error('This transaction would upload an unexpected channel contract.')
    }
    title = 'Upload the channel contract'
  } else if (approval.operation === 'fundingHash' && kind === 'hostFunctionTypeCreateContractV2') {
    const contract = host.createContractV2()
    const args = contract.constructorArgs()
    const executable = contract.executable()
    if (args.length !== 6 || Address.fromScVal(args[0]).toString() !== mockUsdc ||
        Address.fromScVal(args[1]).toString() !== linkedWallet ||
        Address.fromScVal(args[3]).toString() !== recipient ||
        BigInt(scValToNative(args[4])) !== BigInt(budgetBaseUnits) ||
        hex(executable.wasmHash()) !== channelWasm) {
      throw new Error('The channel asset, recipient or deposit does not match this approval.')
    }
    title = 'Reserve ' + stellarAmount(budgetBaseUnits) + ' MOCKUSDC in the channel'
  } else if (['closeStartHash', 'refundHash'].includes(approval.operation) && kind === 'hostFunctionTypeInvokeContract') {
    const invoke = host.invokeContract()
    const method = approval.operation === 'closeStartHash' ? 'close_start' : 'refund'
    const target = Address.fromScVal(xdr.ScVal.scvAddress(invoke.contractAddress())).toString()
    if (!/^C[A-Z2-7]{55}$/.test(channel ?? '') || target !== channel ||
        invoke.functionName().toString() !== method || invoke.args().length) {
      throw new Error('The refund transaction does not match this channel.')
    }
    title = method === 'close_start' ? 'Start closing the unused channel' : 'Return the unused MOCKUSDC'
  } else {
    throw new Error('This is not an approved Testnet channel operation.')
  }
  return { hash: '0x' + hash, title, fee, expires: approval.expires, operation: approval.operation, recipient }
}
