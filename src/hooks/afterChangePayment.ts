import type { CollectionAfterChangeHook } from 'payload'

export const afterChangePayment: CollectionAfterChangeHook = async ({
  doc,
  previousDoc,
  operation,
  req,
}) => {
  if (req.context?.__paymentHookSkip) return doc

  const wasCompleted = previousDoc?.status === 'completed'
  const isCompleted = doc.status === 'completed'

  const shouldApply =
    (operation === 'create' && isCompleted) ||
    (operation === 'update' && isCompleted && !wasCompleted)

  const shouldReverse = operation === 'update' && !isCompleted && wasCompleted

  if (!shouldApply && !shouldReverse) return doc

  const accountId =
    typeof doc.account === 'object' && doc.account !== null ? doc.account.id : doc.account

  if (!accountId) return doc

  const account = await req.payload.findByID({
    collection: 'accounts',
    id: accountId,
    req,
  })

  if (!account) return doc

  const paymentAmount = doc.amount ?? 0
  const currentPaymentsReceived = account.paymentsReceived ?? 0
  const paymentDelta = shouldApply ? paymentAmount : -paymentAmount
  const newPaymentsReceived = Math.max(
    0,
    Math.round((currentPaymentsReceived + paymentDelta) * 100) / 100,
  )

  // Use the snapshot stamped by beforeChange
  const newBalance = doc.balanceAfter ?? account.currentBalance ?? 0

  const nextStatus =
    shouldApply && newBalance <= 0
      ? 'paid'
      : shouldReverse && newBalance > 0
        ? 'active'
        : account.status

  await req.payload.update({
    collection: 'accounts',
    id: account.id,
    data: {
      currentBalance: newBalance,
      paymentsReceived: newPaymentsReceived,
      ...(nextStatus !== account.status ? { status: nextStatus } : {}),
    },
    context: { __paymentHookSkip: true },
    req,
  })

  await req.payload.create({
    collection: 'events',
    data: {
      type: shouldApply ? 'payment.received' : 'payment.reversed',
      account: account.id,
      data: {
        paymentId: doc.id,
        amount: paymentAmount,
        balanceBefore: doc.balanceBefore,
        balanceAfter: newBalance,
      },
    },
    req,
  })

  return doc
}
