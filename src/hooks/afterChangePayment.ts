import type { CollectionAfterChangeHook } from 'payload'

export const afterChangePayment: CollectionAfterChangeHook = async ({
  doc,
  previousDoc,
  operation,
  req,
}) => {
  const { payload } = req

  // 1. Prevent infinite loops (MUST match the context key used below)
  if (req.context?.__paymentHookSkip) return doc

  const wasCompleted = previousDoc?.status === 'completed'
  const isCompleted = doc.status === 'completed'

  const shouldApply =
    (operation === 'create' && isCompleted) ||
    (operation === 'update' && isCompleted && !wasCompleted)

  const shouldReverse = operation === 'update' && !isCompleted && wasCompleted

  if (!shouldApply && !shouldReverse) return doc

  const accountId = typeof doc.account === 'string' ? doc.account : doc.account?.id
  if (!accountId) return doc

  const account = await payload.findByID({ collection: 'accounts', id: accountId })
  if (!account) return doc

  const paymentAmount = doc.amount ?? 0
  const currentBalance = account.currentBalance ?? 0
  const paymentsReceived = account.paymentsReceived ?? 0

  // Calculate new balances
  const balanceDelta = shouldApply ? -paymentAmount : paymentAmount
  const paymentDelta = shouldApply ? paymentAmount : -paymentAmount

  const newBalance = Math.max(0, Math.round((currentBalance + balanceDelta) * 100) / 100)
  const newPaymentsReceived = Math.max(0, Math.round((paymentsReceived + paymentDelta) * 100) / 100)

  // 2. Update account with both new values atomically using Payload's native update
  // This works perfectly on MongoDB and avoids raw driver issues.
  await payload.update({
    collection: 'accounts',
    id: account.id,
    data: {
      currentBalance: newBalance,
      paymentsReceived: newPaymentsReceived,
    },
    context: { __paymentHookSkip: true }, // Fixed context key
  })

  // 3. Update payment with balance snapshot
  try {
    await payload.update({
      collection: 'payments',
      id: doc.id,
      data: {
        balanceBefore: currentBalance,
        balanceAfter: newBalance,
      },
      context: { __paymentHookSkip: true },
    })
  } catch (err) {
    console.error('Failed to update payment snapshot:', err)
  }

  // 4. Log event
  await payload.create({
    collection: 'events',
    data: {
      type: shouldApply ? 'payment.received' : 'payment.reversed',
      account: account.id,
      data: {
        paymentId: doc.id,
        amount: paymentAmount,
        balanceBefore: currentBalance, // Explicitly map the variable
        balanceAfter: newBalance, // Explicitly map the variable
      },
    },
  })

  // 5. Update account status if balance is paid off
  if (shouldApply && newBalance <= 0) {
    await payload.update({
      collection: 'accounts',
      id: account.id,
      data: { status: 'paid' },
      context: { __paymentHookSkip: true },
    })
  } else if (shouldReverse && newBalance > 0) {
    await payload.update({
      collection: 'accounts',
      id: account.id,
      data: { status: 'active' },
      context: { __paymentHookSkip: true },
    })
  }

  return doc
}
