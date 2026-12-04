'use client'
import { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/components/Toast'
import { ReceiptOCR } from '@/components/crm/ReceiptOCR'

export function RecordPaymentForm({
  accountId,
  currentBalance,
  debtorName,
  onSuccess,
}: {
  accountId: string
  currentBalance: number
  debtorName?: string
  onSuccess?: () => void
}) {
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [date, setDate] = useState(new Date().toISOString().split('T')[0])
  const [submitting, setSubmitting] = useState(false)
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null)
  const [showReceiptModal, setShowReceiptModal] = useState(false)
  const receiptFrameRef = useRef<HTMLIFrameElement>(null)
  const [paymentSuccess, setPaymentSuccess] = useState(false)

  const [bankFrom, setBankFrom] = useState('')
  const [accountFrom, setAccountFrom] = useState('')
  const [accountFromName, setAccountFromName] = useState('')
  const [bankTo, setBankTo] = useState('')
  const [accountTo, setAccountTo] = useState('')
  const [transferTime, setTransferTime] = useState('')
  const [receiptImage, setReceiptImage] = useState<File | null>(null)

  const { showToast } = useToast()
  const router = useRouter()
  const isBankTransfer = method === 'bank_transfer' || method === 'online'

  const handleOCRExtracted = (data: any) => {
    if (data.bankFrom) setBankFrom(data.bankFrom)
    if (data.accountFrom) setAccountFrom(data.accountFrom)
    if (data.amount) setAmount(data.amount)
    if (data.reference) setReference(data.reference)
    if (data.date) setDate(data.date)
    showToast('Details extracted from receipt! Please verify before saving.')
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const paymentAmount = parseFloat(amount)
    if (!paymentAmount || paymentAmount <= 0) {
      showToast('Enter a valid amount', 'error')
      return
    }
    setSubmitting(true)

    const body: any = {
      account: accountId,
      amount: paymentAmount,
      method,
      reference: reference || undefined,
      notes: notes || undefined,
      date,
      status: 'completed',
    }

    if (isBankTransfer) {
      body.bankFrom = bankFrom || undefined
      body.accountFrom = accountFrom || undefined
      body.accountFromName = accountFromName || undefined
      body.bankTo = bankTo || undefined
      body.accountTo = accountTo || undefined
      body.transferTime = transferTime || undefined
    }

    if (receiptImage) {
      const formData = new FormData()
      formData.append('file', receiptImage)
      formData.append('_payload', JSON.stringify({ alt: 'Payment receipt' }))
      const uploadRes = await fetch('/api/media', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      })
      if (uploadRes.ok) {
        const mediaDoc = await uploadRes.json()
        body.receiptImage = mediaDoc.doc.id
      }
    }

    const res = await fetch('/api/payments', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (res.ok) {
      const data = await res.json()

      // 1. Build receipt URL from paymentId (more reliable than data.receiptUrl)
      const paymentId = data.paymentId || data.doc?.id
      if (paymentId) {
        setReceiptUrl(`/api/payments/receipt/${paymentId}`)
      }

      // 2. Set modal state FIRST, before any refresh
      setShowReceiptModal(true)

      // 3. Update UI
      showToast('Payment recorded!')
      setPaymentSuccess(true)
      onSuccess?.()

      // 4. Reset form fields
      setAmount('')
      setReference('')
      setNotes('')
      setBankFrom('')
      setAccountFrom('')
      setAccountFromName('')
      setBankTo('')
      setAccountTo('')
      setTransferTime('')
      setReceiptImage(null)

      // 5. Call router.refresh() LAST with a delay so React can paint the modal
      setTimeout(() => {
        router.refresh()
      }, 500)
    } else {
      const data = await res.json().catch(() => ({}))
      showToast(data.error || 'Failed to record payment', 'error')
    }
    setSubmitting(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-900 rounded-lg p-3">
        <span className="text-sm text-gray-600 dark:text-gray-400">
          {debtorName ? `${debtorName} · ` : ''}Outstanding
        </span>
        <span className="text-lg font-bold">${currentBalance?.toLocaleString()}</span>
      </div>

      <button
        type="button"
        onClick={() => setAmount(currentBalance?.toString() || '')}
        className="w-full py-2 px-4 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg hover:bg-blue-100 text-sm font-medium"
      >
        💡 Pay Full Balance
      </button>

      {!paymentSuccess ? (
        <form onSubmit={handleSubmit} className="space-y-3">
          {/* OCR Section - only for bank transfers */}
          {isBankTransfer && <ReceiptOCR onDataExtracted={handleOCRExtracted} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Amount *
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">$</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  placeholder="0.00"
                  className="w-full pl-7 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Method
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
              >
                <option value="cash">Cash</option>
                <option value="check">Check</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="online">Online Payment</option>
                <option value="credit_card">Credit Card</option>
                <option value="debit_card">Debit Card</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Reference #
              </label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Check #, Trans ID"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
              />
            </div>
          </div>

          {isBankTransfer && (
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-lg p-4 space-y-3">
              <h4 className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                🏦 Bank Transfer Details
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    Bank From
                  </label>
                  <input
                    type="text"
                    value={bankFrom}
                    onChange={(e) => setBankFrom(e.target.value)}
                    placeholder="e.g. Heritage Bank"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    Account # From
                  </label>
                  <input
                    type="text"
                    value={accountFrom}
                    onChange={(e) => setAccountFrom(e.target.value)}
                    placeholder="Sending account number"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    Account Name From
                  </label>
                  <input
                    type="text"
                    value={accountFromName}
                    onChange={(e) => setAccountFromName(e.target.value)}
                    placeholder="Name on sending account"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    Transfer Time
                  </label>
                  <input
                    type="time"
                    value={transferTime}
                    onChange={(e) => setTransferTime(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    Bank To (Receiving)
                  </label>
                  <input
                    type="text"
                    value={bankTo}
                    onChange={(e) => setBankTo(e.target.value)}
                    placeholder="e.g. Atlantic Bank"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    Account # To
                  </label>
                  <input
                    type="text"
                    value={accountTo}
                    onChange={(e) => setAccountTo(e.target.value)}
                    placeholder="Receiving account number"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
              Notes
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Payment notes..."
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-sm resize-y"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2 px-4 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold rounded-lg transition-colors text-sm"
          >
            {submitting ? 'Recording...' : '✅ Record Payment'}
          </button>
        </form>
      ) : (
        <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4 space-y-3">
          <p className="text-sm font-medium text-green-700 dark:text-green-300">
            ✅ Payment recorded successfully!
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setShowReceiptModal(true)}
              className="flex-1 py-2 px-4 bg-blue-600 text-white text-center rounded-lg hover:bg-blue-700 text-sm font-medium"
            >
              📄 View Receipt Again
            </button>
            <button
              onClick={() => setPaymentSuccess(false)}
              className="flex-1 py-2 px-4 bg-gray-200 text-gray-800 text-center rounded-lg hover:bg-gray-300 text-sm font-medium"
            >
              Record another
            </button>
          </div>
        </div>
      )}

      {/* THE POPUP MODAL */}
      {showReceiptModal && receiptUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl w-full max-w-2xl flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold">Payment Receipt</h3>
              <button
                onClick={() => setShowReceiptModal(false)}
                className="text-gray-400 hover:text-gray-600 text-2xl leading-none"
              >
                ×
              </button>
            </div>

            {/* Embedded PDF */}
            <div className="flex-1 overflow-hidden bg-gray-100 dark:bg-gray-900">
              <iframe
                ref={receiptFrameRef}
                src={receiptUrl}
                title="Payment Receipt"
                className="w-full h-[60vh] border-0"
              />
            </div>

            {/* Footer actions */}
            <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-200 dark:border-gray-700">
              <a
                href={receiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
              >
                ↗️ Open in New Tab
              </a>
              <a
                href={receiptUrl}
                download
                className="px-4 py-2 text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600"
              >
                💾 Download
              </a>
              <button
                onClick={() => receiptFrameRef.current?.contentWindow?.print()}
                className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                🖨️ Print
              </button>
              <button
                onClick={() => setShowReceiptModal(false)}
                className="px-4 py-2 text-sm font-medium bg-green-600 text-white rounded-lg hover:bg-green-700"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
