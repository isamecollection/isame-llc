import { CollectionConfig } from 'payload'

export const LegalCases: CollectionConfig = {
  slug: 'legal-cases',
  admin: { hidden: true },
  access: {
    create: ({ req: { user } }) =>
      user?.roles?.some((r) => ['court-agent', 'claims-officer', 'admin'].includes(r)) ?? false,
    read: ({ req: { user } }) => {
      if (!user) return false
      // claims-officer and admin can see all
      if (user.roles?.some((r) => ['claims-officer', 'admin'].includes(r))) return true
      // court-agent sees only their assigned cases
      if (user.roles?.includes('court-agent')) {
        return { assignedTo: { equals: user.id } }
      }
      // other roles can see all? Or restrict to collector/supervisor? Let's allow read for any CRM role.
      return (
        user.roles?.some((r) => ['collector', 'crm-manager', 'supervisor'].includes(r)) ?? false
      )
    },
    update: ({ req: { user } }) =>
      user?.roles?.some((r) => ['court-agent', 'claims-officer', 'admin'].includes(r)) ?? false,
    delete: ({ req: { user } }) =>
      user?.roles?.some((r) => ['court-agent', 'claims-officer', 'admin'].includes(r)) ?? false,
  },
  fields: [
    {
      name: 'account',
      type: 'relationship',
      relationTo: 'accounts',
      required: true,
      unique: true,
    },
    {
      name: 'assignedTo',
      type: 'relationship',
      relationTo: 'users',
      admin: { description: 'Court agent assigned to this case' },
    },
    {
      name: 'status',
      type: 'select',
      options: [
        'new',
        'under_review',
        'filed',
        'served',
        'discovery',
        'trial',
        'settled',
        'judgment',
        'dismissed',
        'appealed',
        'closed',
      ],
      defaultValue: 'new',
    },
    {
      name: 'attorney',
      type: 'relationship',
      relationTo: 'users',
    },
    { name: 'caseNumber', type: 'text' },
    { name: 'court', type: 'text' },
    {
      name: 'caseType',
      type: 'select',
      options: ['small_claims', 'civil', 'default_judgment', 'garnishment', 'other'],
    },
    { name: 'filedDate', type: 'date' },
    { name: 'reason', type: 'textarea' },
    {
      name: 'documents',
      type: 'array',
      fields: [
        { name: 'file', type: 'upload', relationTo: 'media' },
        { name: 'description', type: 'text' },
      ],
    },
    {
      name: 'courtEvents',
      type: 'array',
      fields: [
        { name: 'eventDate', type: 'date', required: true },
        {
          name: 'eventType',
          type: 'select',
          options: ['hearing', 'trial', 'deadline', 'conference', 'other'],
        },
        { name: 'notes', type: 'textarea' },
        { name: 'outcome', type: 'text' },
      ],
    },
    // ... other fields above this ...

    {
      name: 'judgment',
      type: 'group',
      fields: [
        { name: 'amount', type: 'number' },
        { name: 'date', type: 'date' },
        {
          name: 'paymentDeadline', // <-- NEW FIELD ADDED HERE
          type: 'date',
          admin: { description: 'Date the defendant was ordered to pay in full by' },
        },
        { name: 'interestRate', type: 'number' },
      ],
    },
    { name: 'notes', type: 'textarea' },
  ],
  timestamps: true, // <-- THIS STAYS EXACTLY WHERE IT IS
}
