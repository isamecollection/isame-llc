import { CollectionConfig } from 'payload'
import { afterChangePayment } from '../hooks/afterChangePayment'
import { getHighestRole, canRecordPayment, isManagementRole } from '@/lib/permissions'

export const Payments: CollectionConfig = {
  slug: 'payments',
  admin: { hidden: true },
  access: {
    create: ({ req: { user } }): boolean => {
      if (!user) return false
      const roles: string[] = user.roles || []
      const effectiveRole = getHighestRole(roles)
      return canRecordPayment(effectiveRole)
    },
    read: ({ req: { user } }): boolean => {
      return !!user // All authenticated users can read
    },
    update: ({ req: { user } }): boolean => {
      if (!user) return false
      const roles: string[] = user.roles || []
      const effectiveRole = getHighestRole(roles)
      return isManagementRole(effectiveRole) // Only management can update
    },
    delete: ({ req: { user } }): boolean => {
      if (!user) return false
      return user.roles?.includes('admin') || false // Only admin can delete
    },
  },
  fields: [
    {
      name: 'account',
      type: 'relationship',
      relationTo: 'accounts',
      required: true,
    },
    {
      name: 'amount',
      type: 'number',
      required: true,
    },
    {
      name: 'balanceBefore',
      type: 'number',
      admin: { readOnly: true, description: 'Account balance before this payment was applied' },
    },
    {
      name: 'balanceAfter',
      type: 'number',
      admin: { readOnly: true, description: 'Account balance after this payment was applied' },
    },
    {
      name: 'method',
      type: 'select',
      options: ['cash', 'check', 'bank_transfer', 'credit_card', 'debit_card', 'online', 'other'],
    },
    {
      name: 'status',
      type: 'select',
      options: ['pending', 'completed', 'failed', 'refunded'],
      defaultValue: 'completed', // ← ADD
    },
    {
      name: 'transactionId',
      type: 'text',
      admin: { description: 'Check #, Transaction ID, or reference number' },
    },
    {
      name: 'reference',
      type: 'text',
      admin: { description: 'Additional reference information' },
    },
    {
      name: 'notes',
      type: 'textarea',
    },
    {
      name: 'date',
      type: 'date',
    },
    // Bank transfer details
    {
      name: 'bankFrom',
      type: 'text',
      admin: { description: 'Bank name the transfer came from' },
    },
    {
      name: 'accountFrom',
      type: 'text',
      admin: { description: 'Account number the transfer came from' },
    },
    {
      name: 'accountFromName',
      type: 'text',
      admin: { description: 'Name on the sending account' },
    },
    {
      name: 'bankTo',
      type: 'text',
      admin: { description: 'Bank name receiving the transfer' },
    },
    {
      name: 'accountTo',
      type: 'text',
      admin: { description: 'Account number receiving the transfer' },
    },
    {
      name: 'transferTime',
      type: 'text',
      admin: { description: 'Time the transfer was made' },
    },
    {
      name: 'receiptImage',
      type: 'upload',
      relationTo: 'media',
      admin: { description: 'Photo or screenshot of the transfer receipt' },
    },
    {
      name: 'collectedBy',
      type: 'relationship',
      relationTo: 'users',
      admin: { readOnly: true },
    },
  ],
  hooks: {
    beforeChange: [
      async ({ data, originalDoc, operation, req }) => {
        if (req.user && !data.collectedBy && !originalDoc?.collectedBy) {
          data.collectedBy = req.user.id
        }

        const wasCompleted = originalDoc?.status === 'completed'
        const nextStatus = data.status ?? originalDoc?.status ?? 'completed'
        const isCompleted = nextStatus === 'completed'

        const shouldApply =
          (operation === 'create' && isCompleted) ||
          (operation === 'update' && isCompleted && !wasCompleted)

        const shouldReverse = operation === 'update' && !isCompleted && wasCompleted

        if (!shouldApply && !shouldReverse) {
          return data
        }

        const rawAccount = data.account ?? originalDoc?.account
        const accountId =
          typeof rawAccount === 'object' && rawAccount !== null ? rawAccount.id : rawAccount

        if (!accountId) return data

        const account = await req.payload.findByID({
          collection: 'accounts',
          id: accountId,
          req,
        })

        if (!account) return data

        const paymentAmount = data.amount ?? originalDoc?.amount ?? 0
        const previousBalance = account.currentBalance ?? 0
        const balanceDelta = shouldApply ? -paymentAmount : paymentAmount
        const newBalance = Math.max(0, Math.round((previousBalance + balanceDelta) * 100) / 100)

        data.balanceBefore = previousBalance
        data.balanceAfter = newBalance

        return data
      },
    ],
    afterChange: [afterChangePayment],
  },
}
