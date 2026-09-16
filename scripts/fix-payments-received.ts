// scripts/fix-payments-received.ts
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

async function main() {
  const url = process.env.DATABASE_URL!
  const dbName = url.match(/\/([^/?]+)\?/)?.[1] || 'isame-llc'
  const client = new MongoClient(url)
  await client.connect()
  const db = client.db(dbName)

  console.log(`\n=== Fix paymentsReceived (${FIX ? 'FIX' : 'DRY RUN'}) ===\n`)

  const accounts = await db.collection('accounts').find({}).toArray()
  console.log(`Scanning ${accounts.length} accounts...\n`)

  let correct = 0
  let wrong = 0
  const drifted: any[] = []

  for (const a of accounts) {
    const payments = await db
      .collection('payments')
      .find({ account: a._id, status: 'completed' })
      .toArray()

    const actualCollected = round2(payments.reduce((s, p) => s + (p.amount ?? 0), 0))
    const storedCollected = round2(a.paymentsReceived ?? 0)
    const drift = round2(storedCollected - actualCollected)

    if (Math.abs(drift) < 0.01) {
      correct++
      continue
    }

    drifted.push({
      accountNumber: a.accountNumber,
      debtorName: a.debtorName,
      stored: storedCollected,
      actual: actualCollected,
      drift,
    })

    if (FIX) {
      await db
        .collection('accounts')
        .updateOne({ _id: a._id }, { $set: { paymentsReceived: actualCollected } })
    }
    wrong++
  }

  console.log(`=== SUMMARY ===`)
  console.log(`  Correct: ${correct}`)
  console.log(`  Drifted: ${wrong}`)
  console.log('')

  if (drifted.length > 0) {
    console.log('=== TOP DRIFTS ===')
    drifted
      .sort((a, b) => Math.abs(b.drift) - Math.abs(a.drift))
      .slice(0, 20)
      .forEach((d) => {
        console.log(
          `${d.accountNumber.padEnd(20)} ${(d.debtorName || '').slice(0, 20).padEnd(22)} ` +
            `stored: $${d.stored.toFixed(2).padStart(10)}  ` +
            `actual: $${d.actual.toFixed(2).padStart(10)}  ` +
            `drift: $${d.drift.toFixed(2).padStart(10)}`,
        )
      })

    const totalDrift = drifted.reduce((s, d) => s + Math.abs(d.drift), 0)
    console.log(`\nTotal absolute drift: $${totalDrift.toFixed(2)}`)
  }

  if (!FIX && wrong > 0) {
    console.log('\nRun with --fix to apply.')
  } else if (FIX && wrong > 0) {
    console.log('\n✅ Fixed.')
  } else {
    console.log('\n✅ All correct.')
  }

  await client.close()
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
