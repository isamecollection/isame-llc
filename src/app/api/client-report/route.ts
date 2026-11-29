import { getPayload } from '@/payload'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { getActiveRole } from '@/lib/getActiveRole'
import { fetchLogoAsBase64, applyWatermark } from '@/lib/pdf/watermark'
import { resolveDisposition, pdfHeaders } from '@/lib/pdf/disposition'

export async function GET(request: Request) {
  const payload = await getPayload()
  const headersList = await headers()
  const { user } = await payload.auth({ headers: headersList })

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const activeRole = await getActiveRole(user)
  const { searchParams } = new URL(request.url)

  // 1. Handle Preview vs Download
  const disposition = resolveDisposition(searchParams.get('disposition'), 'inline')
  const queryClientId = searchParams.get('clientId')

  if (!queryClientId) {
    return NextResponse.json({ error: 'Missing clientId' }, { status: 400 })
  }

  let clientId: string | null = null

  // 2. Authorization Logic
  if (activeRole === 'client') {
    const userDoc = await payload.findByID({ collection: 'users', id: user.id })
    clientId =
      typeof userDoc.clientProfile === 'string'
        ? userDoc.clientProfile
        : (userDoc.clientProfile as any)?.id

    if (!clientId || clientId !== queryClientId) {
      return NextResponse.json(
        { error: 'Forbidden: You can only access your own reports' },
        { status: 403 },
      )
    }
  } else if (['admin', 'crm-manager', 'supervisor'].includes(activeRole)) {
    clientId = queryClientId
  } else {
    return NextResponse.json({ error: 'Forbidden: Insufficient permissions' }, { status: 403 })
  }

  // 3. Fetch Data
  const client = await payload.findByID({ collection: 'clients', id: clientId })
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })

  const accounts = await payload.find({
    collection: 'accounts',
    where: { client: { equals: clientId } },
    depth: 1,
    sort: '-currentBalance',
  })

  const accountDetails = await Promise.all(
    accounts.docs.map(async (acc) => {
      const [agreements, payments, legalCases] = await Promise.all([
        payload.find({ collection: 'agreements', where: { account: { equals: acc.id } } }),
        payload.find({
          collection: 'payments',
          where: { account: { equals: acc.id }, status: { equals: 'completed' } },
          sort: '-date',
        }),
        payload.find({ collection: 'legal-cases', where: { account: { equals: acc.id } } }),
      ])

      const totalRecovered = payments.docs.reduce((sum, p) => sum + (p.amount ?? 0), 0)
      const promises = agreements.docs.filter(
        (a) => a.status === 'active' || a.status === 'pending',
      ).length
      const broken = agreements.docs.filter((a) => a.status === 'breached').length
      const legalCase = legalCases.docs[0]

      const nextEvent = legalCase?.courtEvents
        ?.filter((ev: any) => new Date(ev.eventDate) > new Date())
        .sort(
          (a: any, b: any) => new Date(a.eventDate).getTime() - new Date(b.eventDate).getTime(),
        )[0]

      return {
        debtorName: acc.debtorName || 'Unknown',
        accountNumber: acc.accountNumber,
        balance: acc.currentBalance ?? 0,
        status: acc.status,
        totalRecovered,
        promises,
        broken,
        courtStatus: legalCase ? legalCase.status : '—',
        nextEventDate: nextEvent ? new Date(nextEvent.eventDate).toLocaleDateString() : '—',
        nextEventType: nextEvent ? nextEvent.eventType : '—',
      }
    }),
  )

  const totalOutstanding = accountDetails.reduce((sum, a) => sum + a.balance, 0)
  const totalRecovered = accountDetails.reduce((sum, a) => sum + a.totalRecovered, 0)
  const isameCharge = totalRecovered * 0.2

  // 4. Build PDF
  const doc = new jsPDF()

  // 5. Fetch Logo Centrally (Checks crm-settings, falls back to /isame-logo-gold.png)
  let logoUrl = '/isame-logo-gold.png'
  try {
    const settings = await payload.findGlobal({ slug: 'settings', depth: 2 })
    if ((settings as any)?.logo?.url) {
      logoUrl = (settings as any).logo.url
    }
  } catch (e) {
    // Fallback remains /isame-logo-gold.png
  }

  const { base64, format } = await fetchLogoAsBase64(logoUrl, request.url)

  // --- Header Logo (Drawn manually at 24mm for better proportion) ---
  if (base64) {
    doc.addImage(base64, format, 14, 8, 24, 24)
  }

  // --- Company info ---
  // --- Company info (Logo is now handled by applyWatermark at the end) ---
  doc.setFontSize(11)
  doc.text('Isame Credit Collection', 40, 14)
  doc.setFontSize(9)
  doc.text('Hasly Mejia', 40, 19)
  doc.text('hasly.mejia@isame.co | +501 600-6106', 40, 24)
  doc.text('www.isame.co', 40, 29)

  doc.setDrawColor(200)
  doc.line(14, 35, 196, 35)

  doc.setFontSize(14)
  doc.text(`Client Report – ${client.name}`, 14, 44)

  const rows = accountDetails.map((a) => [
    a.debtorName || 'Unknown',
    a.accountNumber || '—',
    `$${a.balance.toLocaleString()}`,
    a.status || '—',
    `$${a.totalRecovered.toLocaleString()}`,
    a.promises.toString(),
    a.broken.toString(),
    a.courtStatus || '—',
    a.nextEventDate || '—',
    a.nextEventType || '—',
  ])

  autoTable(doc, {
    startY: 50,
    head: [
      [
        'Debtor',
        'Account #',
        'Balance',
        'Status',
        'Recovered',
        'Promises',
        'Broken',
        'Court',
        'Next Event Date',
        'Type',
      ],
    ],
    body: rows,
    headStyles: { fillColor: [30, 41, 59] },
    styles: { fontSize: 7, cellPadding: 1.5 },
    columnStyles: { 8: { cellWidth: 22 }, 9: { cellWidth: 20 } },
  })

  const finalY = (doc as any).lastAutoTable?.finalY + 10 || 100
  doc.setFontSize(10)
  doc.text('Summary', 14, finalY)
  doc.setFontSize(8)
  doc.text(`Total Outstanding: $${totalOutstanding.toLocaleString()}`, 14, finalY + 5)
  doc.text(`Total Recovered: $${totalRecovered.toLocaleString()}`, 14, finalY + 10)
  doc.text(`Isame Charge (20%): $${isameCharge.toLocaleString()}`, 14, finalY + 15)

  const pageHeight = doc.internal.pageSize.height
  doc.setFontSize(8)
  doc.setTextColor(150)
  doc.text(
    `Generated on ${new Date().toLocaleDateString()} by Isame Credit Collection`,
    14,
    pageHeight - 10,
  )

  // 6. Apply Watermark (Replaces the old manual top-left logo draw)
  // 6. Apply Watermark (Text only, since we drew the logo above)
  applyWatermark(doc, {
    mode: 'external',
    companyName: 'ISAME COLLECTION LLC.',
    logoBase64: base64,
    logoFormat: format,
    logoPosition: 'none', // Prevents the utility from drawing a tiny duplicate logo
  })

  // 7. Return Response
  const pdfBuffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(pdfBuffer, {
    headers: pdfHeaders(`client-report-${client.name}.pdf`, disposition),
  })
}
