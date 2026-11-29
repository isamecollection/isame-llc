'use client'

import { useState } from 'react'

interface LegalDocumentGeneratorProps {
  accountId: string
  legalCaseId?: string // Optional, but required for JDS/Court Dates to populate correctly
}

export function LegalDocumentGenerator({ accountId, legalCaseId }: LegalDocumentGeneratorProps) {
  const [docType, setDocType] = useState('ex-parte-regular')
  const [generating, setGenerating] = useState(false)

  const handleGenerate = () => {
    setGenerating(true)

    const params = new URLSearchParams({
      accountId,
      type: docType,
      disposition: 'inline', // Forces browser preview instead of download
    })

    if (legalCaseId) {
      params.append('legalCaseId', legalCaseId)
    }

    const url = `/api/legal/generate?${params.toString()}`
    window.open(url, '_blank')

    // Reset loading state after a brief delay
    setTimeout(() => setGenerating(false), 1000)
  }

  return (
    <div className="flex flex-col gap-3 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
        Generate Court Document
      </h3>

      <div className="flex gap-2">
        <select
          value={docType}
          onChange={(e) => setDocType(e.target.value)}
          className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 text-sm focus:ring-2 focus:ring-blue-500"
        >
          <option value="ex-parte-regular">Ex Parte (Regular Summons)</option>
          <option value="ex-parte-jds">Ex Parte (JDS - Judgment Debtor)</option>
          <option value="legal-claim">Legal Claim (Statement of Claim)</option>
        </select>

        <button
          onClick={handleGenerate}
          disabled={generating}
          className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 text-sm font-medium transition-colors whitespace-nowrap"
        >
          {generating ? 'Generating...' : '👁️ Preview PDF'}
        </button>
      </div>

      {!legalCaseId && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          Note: No active Legal Case linked. Dates and Case Numbers may be missing.
        </p>
      )}
    </div>
  )
}
