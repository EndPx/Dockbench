export function canRecoverUnusedChannel(session) {
  return Boolean(session.channel && session.fundingHash && !session.total && !session.credential &&
    !session.pendingTurn && !session.turns?.length && !session.closeAttempted &&
    (!session.closeHash || session.closeHash === session.refundHash))
}
