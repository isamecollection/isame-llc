import type { CollectionConfig } from 'payload'

export const BalanceAdjustments: CollectionConfig = {
  slug: 'balance-adjustments',
  admin: {
    useAsTitle: 'id',
    defaultColumns: [
      'account',
      'status',
      'previousBalance',
      'newBalance',
      'delta',
      'adjustedBy',
      'approvedBy',
      'createdAt',
    ],
    group: 'CRM',
    description: 'Audit log of manual balance adjustments (Requires Admin approval)',
  },
  access: {
    create: ({ req: { user } }) => {
      if (!user) return false
      const roles: string[] = user.roles || []
      return roles.some((r) => ['admin', 'crm-manager', 'supervisor'].includes(r))
    },
    read: ({ req: { user } }) => {
      if (!user) return false
      const roles: string[] = user.roles || []
      return roles.some((r) => ['admin', 'crm-manager', 'supervisor', 'collector'].includes(r))
    },
    // ONLY Admin (Hasly) can update (approve/reject) an adjustment
    update: ({ req: { user } }) => {
      if (!user) return false
      return user.roles?.includes('admin') ?? false
    },
    delete: ({ req: { user } }) => user?.roles?.includes('admin') ?? false,
  },
  fields: [
    {
      name: 'account',
      type: 'relationship',
      relationTo: 'accounts',
      required: true,
      index: true,
      admin: {
        description: 'The account this adjustment applies to.',
      },
    },
    {
      name: 'status',
      type: 'select',
      options: [
        { label: 'Pending Approval', value: 'pending' },
        { label: 'Approved', value: 'approved' },
        { label: 'Rejected', value: 'rejected' },
      ],
      defaultValue: 'pending',
      required: true,
      admin: {
        description: 'Adjustments only affect the account balance when Approved by an Admin.',
      },
    },
    {
      name: 'previousBalance',
      type: 'number',
      required: true,
      admin: { readOnly: true, description: 'Balance before the adjustment' },
    },
    {
      name: 'newBalance',
      type: 'number',
      required: true,
      admin: { description: 'The target balance after adjustment' },
    },
    {
      name: 'delta',
      type: 'number',
      required: true,
      admin: {
        readOnly: true,
        description: 'Change applied (newBalance − previousBalance)',
      },
    },
    {
      name: 'reason',
      type: 'textarea',
      required: true,
      admin: {
        description: 'Why is this adjustment being made? Include ticket/ref numbers.',
      },
    },
    {
      name: 'adjustedBy',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      admin: { readOnly: true, description: 'User who requested the adjustment' },
    },
    {
      name: 'approvedBy',
      type: 'relationship',
      relationTo: 'users',
      admin: { readOnly: true, description: 'Admin who approved this adjustment' },
    },
  ],
  hooks: {
    beforeChange: [
      async ({ data, req, operation, originalDoc }) => {
        const { payload, user } = req

        // ── 1. CREATE LOGIC (Calculate Math) ──
        if (operation === 'create') {
          const accountId = typeof data.account === 'string' ? data.account : data.account?.id
          if (!accountId) throw new Error('Account is required')

          const account = await payload.findByID({ collection: 'accounts', id: accountId })
          if (!account) throw new Error('Account not found')

          const previousBalance = Math.round((account.currentBalance ?? 0) * 100) / 100
          const newBalance = Math.round((data.newBalance ?? 0) * 100) / 100
          const delta = Math.round((newBalance - previousBalance) * 100) / 100

          if (Math.abs(delta) < 0.01) {
            throw new Error('Adjustment has no effect (delta is zero)')
          }
          if (newBalance < 0) {
            throw new Error('Balance cannot be negative')
          }
          if (!data.reason || !data.reason.trim()) {
            throw new Error('Reason is required')
          }
          if (!user) {
            throw new Error('No authenticated user')
          }

          // Set audit fields
          data.adjustedBy = user.id
          data.previousBalance = previousBalance
          data.delta = delta
          data.newBalance = newBalance

          // Force pending on creation
          data.status = 'pending'
        }

        // ── 2. UPDATE LOGIC (Approval) ──
        if (operation === 'update') {
          const isNowApproved = data.status === 'approved'
          const wasPreviouslyApproved = originalDoc?.status === 'approved'

          // If transitioning to approved, stamp the approver
          if (isNowApproved && !wasPreviouslyApproved && user) {
            data.approvedBy = user.id
          }
        }

        return data
      },
    ],

    afterChange: [
      async ({ doc, previousDoc, req }) => {
        const isNowApproved = doc.status === 'approved'
        const wasPreviouslyApproved = previousDoc?.status === 'approved'

        // Only run if we just transitioned TO approved
        if (isNowApproved && !wasPreviouslyApproved) {
          const { payload } = req
          const accountId = typeof doc.account === 'string' ? doc.account : doc.account?.id

          if (!accountId) return

          // 1. Update the account balance
          await payload.update({
            collection: 'accounts',
            id: accountId,
            data: { currentBalance: doc.newBalance },
            context: { __balanceAdjustment: true },
          })

          // 2. Sync account status (paid vs active)
          const account = await payload.findByID({ collection: 'accounts', id: accountId })
          if (doc.newBalance <= 0 && account.status !== 'paid') {
            await payload.update({
              collection: 'accounts',
              id: accountId,
              data: { status: 'paid' },
            })
          } else if (doc.newBalance > 0 && account.status === 'paid') {
            await payload.update({
              collection: 'accounts',
              id: accountId,
              data: { status: 'active' },
            })
          }
        }
      },
    ],
  },
  timestamps: true,
}
