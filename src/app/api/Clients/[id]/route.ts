import { getPayload } from '@/payload'
import { headers } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { getActiveRole } from '@/lib/getActiveRole'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const payload = await getPayload()
  const headersList = await headers()
  const { user } = await payload.auth({ headers: headersList })

  // 1. Authentication Check
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // 2. Authorization Check (Admin and CRM-Manager only)
  const activeRole = await getActiveRole(user)
  if (!['admin', 'crm-manager'].includes(activeRole)) {
    return NextResponse.json(
      { error: 'Forbidden: Admin or Manager access required' },
      { status: 403 },
    )
  }

  const { id } = await params
  const body = await request.json()
  const { updateAccountPrefixes, oldPrefix, ...clientData } = body

  try {
    // Update the client
    const client = await payload.update({
      collection: 'clients',
      id,
      data: clientData,
    })

    let accountsUpdated = 0

    // If prefix changed and user wants to update accounts
    if (updateAccountPrefixes && oldPrefix && clientData.prefix) {
      const newPrefix = clientData.prefix.toUpperCase()

      // Find all accounts for this client
      const accounts = await payload.find({
        collection: 'accounts',
        where: { client: { equals: id } },
        limit: 9999,
      })

      // Update each account number
      for (const account of accounts.docs) {
        const oldAccountNumber = account.accountNumber || ''
        const newAccountNumber = oldAccountNumber.replace(new RegExp(`^${oldPrefix}`), newPrefix)

        if (newAccountNumber !== oldAccountNumber) {
          await payload.update({
            collection: 'accounts',
            id: account.id,
            data: {
              accountNumber: newAccountNumber,
            },
          })
          accountsUpdated++
        }
      }
    }

    return NextResponse.json({ ...client, accountsUpdated })
  } catch (error: any) {
    console.error('Client update error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
