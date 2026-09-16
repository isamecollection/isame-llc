// scripts/fix-payments-received-surgical.ts
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { MongoClient } from 'mongodb'

const FIX = process.argv.includes('--fix')

function loadEnvLocal() {
  try {
    const content = readFileSync(resolve(process.cwd(), '.env.local'), 'utf-8')
    for (const line of content.split('\n')) {
      const t = line.trim()
      if (!t || t.startsWith('#')) continue
      const eq = t.indexOf('=')
      if (eq === -1) continue
      const k = t.slice(0, eq).trim()
      let v = t.slice(eq + 1).trim()
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1)
      }
      if (!process.env[k]) process.env[k] = v
    }
  } catch {}
}
loadEnvLocal()

const round2 = (n: number) => Math.round(n * 100) / 100

// Explicitly-listed accounts to fix. Everything else is left alone.
const ACCOUNTS_TO_FIX = ['JMS06', 'B18QB']

async function main() {
  const url = process.env.DATABASE_URL!
  const dbName = url.match(/\/([^/?]+)\?/)?.[1] || 'isame-llc'
  const client = new MongoClient(url)
  await client.connect()
  const db = client.db(dbName)

  console.log(`\n=== SURGICAL FIX (${FIX ? 'FIX' : 'DRY RUN'}) ===\n`)
  console.log(`Target accounts: ${ACCOUNTS_TO_FIX.join(', ')}\n`)

  for (const accountNumber of ACCOUNTS_TO_FIX) {
    const a = await db
      .collection('accounts')
      .findOne({ accountNumber: { $regex: `^${accountNumber.trim()}\\s*$`, $options: 'i' } })

    if (!a) {
      console.log(`  ❌ ${accountNumber} — NOT FOUND`)
      continue
    }

    const payments = await db
      .collection('payments')
      .find({ account: a._id, status: 'completed' })
      .toArray()
    const paySum = round2(payments.reduce((s, p) => s + (p.amount ?? 0), 0))
    const stored = round2(a.paymentsReceived ?? 0)
    const drift = round2(paySum - stored)

    console.log(`  ${accountNumber}`)
    console.log(`    current paymentsReceived: $${stored.toFixed(2)}`)
    console.log(`    sum of completed payments: $${paySum.toFixed(2)}`)
    console.log(`    drift: $${drift.toFixed(2)}`)

    if (FIX) {
      await db
        .collection('accounts')
        .updateOne({ _id: a._id }, { $set: { paymentsReceived: paySum } })
      console.log(`    ✅ FIXED → paymentsReceived = $${paySum.toFixed(2)}`)
    } else {
      console.log(`    (dry run — not changed)`)
    }
    console.log('')
  }

  if (!FIX) {
    console.log('Run with --fix to apply.')
  } else {
    console.log('✅ Applied.')
  }

  await client.close()
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
