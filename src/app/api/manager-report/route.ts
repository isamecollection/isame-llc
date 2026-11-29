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
  const isManagement = ['admin', 'crm-manager', 'supervisor'].includes(activeRole)

  if (!isManagement) {
    return NextResponse.json({ error: 'Forbidden: Management access required' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const disposition = resolveDisposition(searchParams.get('disposition'), 'attachment')

  // Fetch all clients
  const clients = await payload.find({
    collection: 'clients',
    sort: 'name',
  })

  const rows: any[] = []
  for (const client of clients.docs) {
    const accounts = await payload.find({
      collection: 'accounts',
      where: { client: { equals: client.id } },
      limit: 9999,
    })

    let totalCollectable = 0
    let totalCollected = 0
    let totalOutstanding = 0
    let totalIsameCharge = 0

    for (const account of accounts.docs) {
      totalCollectable += account.totalCollectable || 0
      totalCollected += account.paymentsReceived || 0
      totalOutstanding += account.currentBalance || 0
      totalIsameCharge += account.fee20Percent || 0
    }

    // Anonymize client name for the report
    const originalName = client.name || 'Unknown'
    let anonymized = ''
    if (originalName.length > 1) {
      anonymized = originalName.charAt(0) + 'xxx' + originalName.charAt(originalName.length - 1)
    } else {
      anonymized = originalName + 'xxx'
    }

    rows.push([
      anonymized,
      accounts.totalDocs,
      `$${totalCollectable.toLocaleString()}`,
      `$${totalCollected.toLocaleString()}`,
      `$${totalOutstanding.toLocaleString()}`,
      `$${totalIsameCharge.toLocaleString()}`,
    ])
  }

  // Create PDF
  const doc = new jsPDF()

  // 1. Fetch Logo Centrally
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

  // 2. Draw Header Logo Manually (24mm to match Client Report)
  if (base64) {
    doc.addImage(base64, format, 14, 8, 24, 24)
  }

  // Company info
  doc.setFontSize(11)
  doc.text('Isame Credit Collection', 42, 14)
  doc.setFontSize(9)
  doc.text('Hasy Mejia', 42, 19)
  doc.text('hasly.mejia@isame.co | +501 600-6106', 42, 24)
  doc.text('www.isame.co', 42, 29)

  doc.setDrawColor(200)
  doc.line(14, 35, 196, 35)

  // Title
  doc.setFontSize(14)
  doc.text('Client Recovery Report', 14, 44)

  // Table
  autoTable(doc, {
    startY: 50,
    head: [
      ['Client', 'Accounts', 'Total Collectable', 'Collected', 'Outstanding', 'Isame Fee (20%)'],
    ],
    body: rows,
    headStyles: { fillColor: [30, 41, 59] },
    styles: { fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 25 },
      1: { cellWidth: 18 },
      2: { cellWidth: 30 },
      3: { cellWidth: 25 },
      4: { cellWidth: 30 },
      5: { cellWidth: 30 },
    },
  })

  // Footer
  const pageHeight = doc.internal.pageSize.height
  doc.setFontSize(8)
  doc.setTextColor(150)
  doc.text(
    `Generated on ${new Date().toLocaleDateString()} by Isame Credit Collection`,
    14,
    pageHeight - 10,
  )

  // 3. Apply Internal Watermark (Text only, logo is in header)
  applyWatermark(doc, {
    mode: 'internal',
    logoPosition: 'none',
  })

  const pdfBuffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(pdfBuffer, {
    headers: pdfHeaders('isame-client-report.pdf', disposition),
  })
}
