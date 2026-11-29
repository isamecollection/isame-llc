import { getPayload } from '@/payload'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import jsPDF from 'jspdf'
import fs from 'fs'
import path from 'path'
import { getActiveRole } from '@/lib/getActiveRole'
import { applyWatermark } from '@/lib/pdf/watermark'
import { resolveDisposition, pdfHeaders } from '@/lib/pdf/disposition'

// Agency constants (Update these if they change)
const AGENCY_NAME = 'ISAME Credit Collection Ltd'
const AGENCY_ADDRESS = '49 Lords Bank, Belize City, Belize'
const DEFAULT_LEGAL_REP = 'Hasly Mejia'

// Helper to format dates like "16th of June 2026"
function formatLegalDate(dateString: string | null | undefined): string {
  if (!dateString) return '[Date]'
  const date = new Date(dateString)
  const day = date.getDate()
  const month = date.toLocaleString('en-US', { month: 'long' })
  const year = date.getFullYear()

  let suffix = 'th'
  if (day === 1 || day === 21 || day === 31) suffix = 'st'
  else if (day === 2 || day === 22) suffix = 'nd'
  else if (day === 3 || day === 23) suffix = 'rd'

  return `${day}${suffix} of ${month} ${year}`
}

export async function GET(request: Request) {
  const payload = await getPayload()
  const headersList = await headers()
  const { user } = await payload.auth({ headers: headersList })

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const activeRole = await getActiveRole(user)
  if (!['court-agent', 'claims-officer', 'admin'].includes(activeRole)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const accountId = searchParams.get('accountId')
  const legalCaseId = searchParams.get('legalCaseId')
  const type = searchParams.get('type') || 'ex-parte-regular' // ex-parte-regular, ex-parte-jds, legal-claim
  const disposition = resolveDisposition(searchParams.get('disposition'), 'inline')

  if (!accountId) return NextResponse.json({ error: 'Missing accountId' }, { status: 400 })

  // 1. Fetch Data
  const account = await payload.findByID({ collection: 'accounts', id: accountId, depth: 1 })
  const legalCase = legalCaseId
    ? await payload.findByID({ collection: 'legal-cases', id: legalCaseId, depth: 1 })
    : null

  // Fetch agreements for loan details
  const agreements = await payload.find({
    collection: 'agreements',
    where: { account: { equals: accountId } },
    limit: 1,
  })
  const agreement = agreements.docs[0]

  // Fetch Process Server (if assigned)
  let processServerName = '[Process Server Name]'
  if (account.assignedProcessServer) {
    const psId =
      typeof account.assignedProcessServer === 'string'
        ? account.assignedProcessServer
        : account.assignedProcessServer.id
    const psUser = await payload.findByID({ collection: 'users', id: psId })
    processServerName = psUser?.name || processServerName
  }

  // Legal Rep (Use assignedTo from legal case, or default)
  const legalRep = legalCase?.assignedTo
    ? (typeof legalCase.assignedTo === 'string'
        ? await payload.findByID({ collection: 'users', id: legalCase.assignedTo })
        : legalCase.assignedTo
      )?.name
    : DEFAULT_LEGAL_REP // ... (keep the fetch logic above this) ...

  // 2. Calculate Fees (20% of ORIGINAL loan amount)
  const originalLoan = account.totalCollectable || 0
  const collectionFee = originalLoan * 0.2
  const isJDS = type === 'ex-parte-jds'

  const courtCost = isJDS ? 5.5 : 4.0
  const serviceCost = isJDS ? 25.0 : 50.0

  let totalClaim = 0
  if (isJDS && legalCase?.judgment?.amount) {
    totalClaim = (legalCase.judgment.amount || 0) + collectionFee + courtCost + serviceCost
  } else {
    totalClaim = (account.currentBalance || 0) + collectionFee + courtCost + serviceCost
  }

  // 3. Load Letterhead
  let letterheadBase64 = ''
  try {
    const logoPath = path.join(process.cwd(), 'public', 'legal-letterhead.png')
    const logoData = fs.readFileSync(logoPath)
    letterheadBase64 = `data:image/png;base64,${logoData.toString('base64')}`
  } catch (e) {
    console.warn('[Legal PDF] Letterhead image not found at public/legal-letterhead.png')
  }

  // 4. Build PDF
  const doc = new jsPDF()
  const pageWidth = doc.internal.pageSize.getWidth()

  // Draw Letterhead
  if (letterheadBase64) {
    doc.addImage(letterheadBase64, 'PNG', 0, 0, pageWidth, 40)
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  let y = 55 // Start below letterhead

  const clientName = (account.client as any)?.name || '[Client Name]'
  const defendantName = account.debtorName || '[Defendant Name]'
  const defendantAddress = account.address || '[Address]'
  const ssn = account.ssn || '[SSN]'

  // Safely format dates (handles null/undefined)
  const serviceDate = formatLegalDate(account.serviceDate)
  const courtEvent = legalCase?.courtEvents?.[0]
  const courtDate = formatLegalDate(courtEvent?.eventDate)
  const agreementDate = formatLegalDate(agreement?.createdAt || account.createdAt)

  // Fallback for item description since 'notes' isn't on the Account schema
  const itemDesc = '[Item Description]'
  const instalment = agreement?.payments?.[0]?.amount || 200 // Fallback to sample value

  // ... (rest of the PDF generation logic remains the same) ...

  if (type === 'legal-claim') {
    // --- LEGAL CLAIM TABLE FORMAT ---
    doc.setFontSize(14)
    doc.text('STATEMENT OF CLAIM', pageWidth / 2, y, { align: 'center' })
    y += 15

    doc.setFontSize(10)
    doc.text(`Plaintiff: ${clientName}`, 14, y)
    doc.text(`Defendant: ${defendantName}`, 120, y)
    y += 7
    doc.text(`Address: ${defendantAddress}`, 14, y)
    doc.text(`SSN: ${ssn}`, 120, y)
    y += 7
    doc.text(`DOB: [Not Recorded]`, 14, y)
    doc.text(`Amount Claimed: $${totalClaim.toFixed(2)}`, 120, y)
    y += 15

    doc.setFont('helvetica', 'bold')
    doc.text('Particulars of Claim:', 14, y)
    y += 7
    doc.setFont('helvetica', 'normal')

    const particulars = `On ${agreementDate}, the defendant entered into a loan agreement with ${clientName}. ${clientName} provided the defendant with ${itemDesc} totalling $${originalLoan.toFixed(2)}. The loan was subject to an interest of 4%. The defendant agreed to repay in instalments of $${instalment.toFixed(2)}. The defendant has failed to keep up with the payments. The account has been transferred to ${AGENCY_NAME} for processing. ${clientName} requests payment of the outstanding loan plus accrued interest, reimbursement of legal fees, service cost ($${serviceCost.toFixed(2)}), and the collection fee.`

    const splitText = doc.splitTextToSize(particulars, pageWidth - 28)
    doc.text(splitText, 14, y)
  } else {
    // --- EX PARTE NARRATIVE FORMAT ---
    doc.setFontSize(11)
    const intro = `My Name Is ${legalRep}, Legal Representative for ${AGENCY_NAME}, a collection agency duly incorporated under the Belize Business and Corporate Affairs Registry, on behalf of ${clientName}. I would like to apply for an application to proceed Ex-Parte trial against the Defendant ${defendantName} on the grounds that the defendant was served personally, by ${processServerName}, on ${serviceDate}, to appear before the court ${courtDate}, however the defendant has failed to appear before the court.`

    let body = ''

    if (isJDS && legalCase?.judgment) {
      // Note: Your LegalCases schema doesn't have a 'deadline' date in the judgment group.
      // If you add { name: 'deadline', type: 'date' } to LegalCases.ts, replace '[Deadline Date]' below.
      const deadlineDate = '[Deadline Date]'

      body = `On ${formatLegalDate(legalCase.judgment.date)}, Judgment passed for the defendant to clear the sum of $${(legalCase.judgment.amount || 0).toFixed(2)} to be paid in full by ${deadlineDate}. The defendant has since made no payment and therefore the matter was brought back on a JDS. The plaintiff is now claiming $${totalClaim.toFixed(2)} which includes the cost of court $${courtCost.toFixed(2)} and Cost of Service $${serviceCost.toFixed(2)}.`
    } else {
      body = `On ${agreementDate}, the defendant entered into an agreement with ${clientName}. ${clientName} provided the defendant with ${itemDesc} totalling $${originalLoan.toFixed(2)}. The said balance was to be paid in bi-weekly instalments of $${instalment.toFixed(2)}. The defendant has since made payment of $${(account.paymentsReceived || 0).toFixed(2)} towards the debt bringing the total balance to $${(account.currentBalance || 0).toFixed(2)}. The plaintiff is now claiming the sum of $${totalClaim.toFixed(2)} which includes the cost of court $${courtCost.toFixed(2)} and cost of service $${serviceCost.toFixed(2)} and the collection fee. The Plaintiff has made several requests to the defendant to recover the said balance, however the defendant refuses to comply with the contractual obligations in regards to the payment. Here is the loan agreement, the defendant ID and the loan breakdown.`
    }

    const outro = `Your Honor, this is my matter. Presenting for ${AGENCY_NAME} on behalf of ${clientName}.`

    const fullText = `${intro}\n\n${body}\n\n${outro}`
    const splitText = doc.splitTextToSize(fullText, pageWidth - 28)
    doc.text(splitText, 14, y)
  }

  // 5. Apply Court Watermark
  applyWatermark(doc, {
    mode: 'court',
    logoPosition: 'none', // Letterhead is already at the top
  })

  const pdfBuffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(pdfBuffer, {
    headers: pdfHeaders(`legal-${type}-${account.accountNumber || 'doc'}.pdf`, disposition),
  })
}
