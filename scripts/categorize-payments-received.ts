// scripts/categorize-payments-received.ts
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { MongoClient } from 'mongodb'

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

async function main() {
  const url = process.env.DATABASE_URL!
  const dbName = url.match(/\/([^/?]+)\?/)?.[1] || 'isame-llc'
  const client = new MongoClient(url)
  await client.connect()
  const db = client.db(dbName)

  const accounts = await db.collection('accounts').find({}).toArray()

  console.log('\n=== CATEGORIZE paymentsReceived ===\n')

  const cats = {
    safeFix: [] as any[], // payments > stored, and payments < totalCollectable (no double)
    legacyPositive: [] as any[], // stored > payments, stored ≈ initialAccount or ≈ totalCollectable
    double: [] as any[], // sum(payments) > totalCollectable
    test: [] as any[], // test accounts
    skip: [] as any[], // anything else
  }

  for (const a of accounts) {
    const num = (a.accountNumber || '').trim()
    const name = (a.debtorName || '').trim()

    if (/^(TEWST|TST|MickTest|Test)/i.test(num) || /^test/i.test(name)) {
      cats.test.push(a)
      continue
    }

    const payments = await db
      .collection('payments')
      .find({ account: a._id, status: 'completed' })
      .toArray()
    const paySum = round2(payments.reduce((s, p) => s + (p.amount ?? 0), 0))

    const stored = round2(a.paymentsReceived ?? 0)
    const total = round2(a.totalCollectable ?? 0)
    const initial = round2(a.initialAccount ?? a.originalBalance ?? 0)
    const drift = round2(paySum - stored)

    // Category logic
    if (Math.abs(drift) < 0.01) {
      continue // correct
    }

    if (paySum > total + 0.01) {
      // Payments collection has MORE than the account could possibly owe (duplicate entries)
      cats.double.push({ a, paySum, stored, total, drift })
      continue
    }

    if (drift > 0) {
      // payments > stored → possible missing increment
      // but need to confirm stored wasn't a legacy value
      if (
        Math.abs(stored - initial) < 0.01 ||
        Math.abs(stored - total) < 0.01 ||
        Math.abs(stored - (total - (a.currentBalance ?? 0))) < 0.01
      ) {
        // Stored matches a meaningful legacy value
        cats.legacyPositive.push({ a, paySum, stored, total, drift })
      } else {
        cats.safeFix.push({ a, paySum, stored, total, drift })
      }
      continue
    }

    // drift < 0 → stored > payments → legacy
    cats.legacyPositive.push({ a, paySum, stored, total, drift })
  }

  console.log('=== CATEGORIES ===\n')

  const print = (label: string, arr: any[]) => {
    console.log(`${label} (${arr.length}):`)
    for (const { a, paySum, stored, total, drift } of arr) {
      console.log(
        `  ${(a.accountNumber || '').trim().padEnd(18)} ${(a.debtorName || '').slice(0, 20).padEnd(22)} ` +
          `stored: $${stored.toFixed(2).padStart(9)}  ` +
          `payments: $${paySum.toFixed(2).padStart(9)}  ` +
          `totalCollect: $${total.toFixed(2).padStart(9)}  ` +
          `drift: $${drift.toFixed(2).padStart(9)}`,
      )
    }
    console.log('')
  }

  print('✅ SAFE TO FIX (missing increments)', cats.safeFix)
  print('🔴 LEGACY POSITIVE (do NOT touch)', cats.legacyPositive)
  print('🚫 DOUBLE PAYMENTS (data issue, review manually)', cats.double)
  print('⏭️  TEST ACCOUNTS (skip)', cats.test)

  await client.close()
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
