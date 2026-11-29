import { getPayload } from '@/payload'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { getActiveRole } from '@/lib/getActiveRole' // <-- Import this

export async function GET() {
  const payload = await getPayload()
  const headersList = await headers()

  // 1. Auth Check
  const { user } = await payload.auth({ headers: headersList })
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // 2. Role Check
  const activeRole = await getActiveRole(user)
  if (!['claims-officer', 'court-agent', 'admin'].includes(activeRole)) {
    return NextResponse.json({ error: 'Forbidden: Legal access required' }, { status: 403 })
  }

  // 1. Pending Review - Accounts sent to legal by collectors
  const pendingAccounts = await payload.find({
    collection: 'accounts',
    where: {
      and: [{ status: { equals: 'legal' } }, { legalStatus: { equals: 'pending_review' } }],
    },
    sort: '-currentBalance',
    limit: 100,
    depth: 1,
  })

  // 2. Court Ready - Accounts with court documents, not yet assigned to court agent
  const courtReadyAccounts = await payload.find({
    collection: 'accounts',
    where: {
      and: [
        {
          or: [
            { suitNo: { exists: true, not_equals: '' } },
            { courtReceiptNo: { exists: true, not_equals: '' } },
          ],
        },
        {
          or: [{ assignedCourtAgent: { exists: false } }],
        },
      ],
    },
    sort: '-currentBalance',
    limit: 100,
    depth: 1,
  })

  // 3. Active Legal Cases - Already assigned or in court
  const activeLegalCases = await payload.find({
    collection: 'legal-cases',
    where: { status: { not_equals: 'closed' } },
    sort: '-createdAt',
    limit: 50,
    depth: 2,
  })

  // 4. Court agents for assignment
  const courtAgents = await payload.find({
    collection: 'users',
    where: { roles: { contains: 'court-agent' } },
  })

  return NextResponse.json({
    courtReadyAccounts: courtReadyAccounts.docs,
    pendingAccounts: pendingAccounts.docs,
    activeLegalCases: activeLegalCases.docs,
    courtAgents: courtAgents.docs,
  })
}
