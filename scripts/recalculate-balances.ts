import 'dotenv/config'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

async function run() {
  const payload = await getPayload({ config: configPromise })

  console.log('Fetching all accounts...')
  const accounts = await payload.find({
    collection: 'accounts',
    limit: 10000,
    depth: 0,
  })

  let fixedCount = 0

  for (const account of accounts.docs) {
    const paymentsRes = await payload.find({
      collection: 'payments',
      where: {
        and: [{ account: { equals: account.id } }, { status: { equals: 'completed' } }],
      },
      sort: 'date',
      limit: 10000,
    })

    const payments = paymentsRes.docs
    if (payments.length === 0) continue

    // Start with totalCollectable, fallback to current + payments
    let runningBalance =
      account.totalCollectable || (account.currentBalance ?? 0) + (account.paymentsReceived ?? 0)

    let totalPaid = 0

    console.log(`\n--- Account: ${account.debtorName} (${account.accountNumber}) ---`)
    console.log(`Starting Original Balance: $${runningBalance}`)

    for (const payment of payments) {
      const amount = payment.amount || 0
      const balanceBefore = runningBalance
      const balanceAfter = runningBalance - amount

      totalPaid += amount
      runningBalance = balanceAfter

      console.log(
        `Payment on ${new Date(payment.date || payment.createdAt).toLocaleDateString()}: $${amount} | Before: $${balanceBefore} -> After: $${balanceAfter}`,
      )

      // Update the Payment record with the snapshots
      await payload.update({
        collection: 'payments',
        id: payment.id,
        data: {
          balanceBefore,
          balanceAfter,
        },
      })
      fixedCount++
    }

    // Update the Account's final currentBalance and paymentsReceived
    await payload.update({
      collection: 'accounts',
      id: account.id,
      data: {
        currentBalance: runningBalance,
        paymentsReceived: totalPaid,
        ...(runningBalance <= 0 ? { status: 'paid' } : { status: 'active' }),
      },
    })
  }

  console.log(
    `\n✅ Finished! Fixed ${fixedCount} payments across ${accounts.docs.length} accounts.`,
  )
  process.exit(0)
}

run().catch(console.error)
