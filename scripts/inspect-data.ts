import { getPayload } from 'payload'
import 'dotenv/config'
import configPromise from '@payload-config'

async function run() {
  const payload = await getPayload({ config: configPromise })

  // Change this to the exact ID of the account shown in your screenshots
  const accountId = '6aa4c6d1265ae7570be0a59e'

  console.log('\n--- FETCHING ACCOUNT ---')
  const account = await payload.findByID({
    collection: 'accounts',
    id: accountId,
  })

  console.log({
    debtorName: account.debtorName,
    accountNumber: account.accountNumber,
    currentBalance: account.currentBalance,
    totalCollectable: account.totalCollectable,
    paymentsReceived: account.paymentsReceived,
    status: account.status,
  })

  console.log('\n--- FETCHING PAYMENTS (Chronological) ---')
  const payments = await payload.find({
    collection: 'payments',
    where: {
      account: { equals: accountId },
    },
    sort: 'date', // oldest first
    limit: 100,
  })

  payments.docs.forEach((p: any, index: number) => {
    console.log(`\nPayment #${index + 1}`)
    console.log(`  ID: ${p.id}`)
    console.log(`  Date: ${p.date || p.createdAt}`)
    console.log(`  Amount: $${p.amount}`)
    console.log(`  Status: ${p.status}`)
    console.log(`  balanceBefore (on DB): $${p.balanceBefore ?? 'MISSING'}`)
    console.log(`  balanceAfter (on DB): $${p.balanceAfter ?? 'MISSING'}`)
  })

  // Let's also check if there are any manual adjustments (which affect the math)
  console.log('\n--- FETCHING BALANCE ADJUSTMENTS ---')
  const adjustments = await payload.find({
    collection: 'balance-adjustments',
    where: {
      account: { equals: accountId },
      status: { equals: 'approved' },
    },
    sort: 'createdAt',
  })

  if (adjustments.docs.length === 0) {
    console.log('No approved adjustments found for this account.')
  } else {
    adjustments.docs.forEach((adj: any) => {
      console.log(
        `Adjustment: ${adj.previousBalance} -> ${adj.newBalance} (Delta: ${adj.delta}) on ${adj.createdAt}`,
      )
    })
  }

  process.exit(0)
}

run().catch(console.error)
