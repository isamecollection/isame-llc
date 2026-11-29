'use client'
import { useState, useEffect } from 'react'

export function IndividualClientReport() {
  const [clients, setClients] = useState<any[]>([])
  const [selectedClientId, setSelectedClientId] = useState('')

  // Account Data & Pagination State
  const [accounts, setAccounts] = useState<any[]>([])
  const [loadingAccounts, setLoadingAccounts] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalDocs, setTotalDocs] = useState(0)
  const limit = 20 // Items per page

  // 1. Fetch clients on mount
  useEffect(() => {
    fetch('/api/clients?sort=name&limit=200')
      .then((r) => r.json())
      .then((d) => {
        setClients(d.docs || [])
      })
  }, [])

  // Reset page when client changes
  useEffect(() => {
    setPage(1)
  }, [selectedClientId])

  // 2. Fetch accounts when client or page changes
  useEffect(() => {
    if (!selectedClientId) {
      setAccounts([])
      setTotalPages(1)
      setTotalDocs(0)
      return
    }

    setLoadingAccounts(true)
    // Using Payload's REST API pagination
    fetch(
      `/api/accounts?where[client][equals]=${selectedClientId}&limit=${limit}&page=${page}&depth=0`,
    )
      .then((r) => r.json())
      .then((d) => {
        setAccounts(d.docs || [])
        setTotalPages(d.totalPages || 1)
        setTotalDocs(d.totalDocs || 0)
        setLoadingAccounts(false)
      })
      .catch(() => setLoadingAccounts(false))
  }, [selectedClientId, page])

  const selectedClient = clients.find((c) => c.id === selectedClientId)

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <select
            value={selectedClientId}
            onChange={(e) => setSelectedClientId(e.target.value)}
            className="w-full sm:w-72 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100"
          >
            <option value="">-- select a client --</option>
            {clients.map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.prefix})
              </option>
            ))}
          </select>
        </div>

        {selectedClientId && (
          <a
            href={`/api/client-report?clientId=${selectedClientId}&disposition=inline`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            👁️ Preview PDF
          </a>
        )}
      </div>

      {/* Screen View: The Table */}
      {selectedClientId && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="p-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 flex justify-between items-center">
            <div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Client Report — {selectedClient?.name}
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Showing {totalDocs} total account{totalDocs !== 1 ? 's' : ''}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            {loadingAccounts ? (
              <div className="p-8 text-center text-gray-500">Loading accounts...</div>
            ) : accounts.length === 0 ? (
              <div className="p-8 text-center text-gray-500">
                No accounts found for this client.
              </div>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-gray-700 uppercase bg-gray-100 dark:bg-gray-700 dark:text-gray-300">
                  <tr>
                    <th className="px-4 py-3">Debtor</th>
                    <th className="px-4 py-3">Account #</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {accounts.map((acc: any) => (
                    <tr
                      key={acc.id}
                      className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                    >
                      <td className="px-4 py-3 font-medium text-gray-900 dark:text-gray-100">
                        {acc.debtorName || '—'}
                      </td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">
                        {acc.accountNumber || '—'}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-900 dark:text-gray-100">
                        ${(acc.currentBalance || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600 dark:text-gray-400">
                        ${(acc.paymentsReceived || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            acc.status === 'active'
                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300'
                              : acc.status === 'paid'
                                ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                                : acc.status === 'legal'
                                  ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
                                  : 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300'
                          }`}
                        >
                          {acc.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Pagination Controls */}
          {!loadingAccounts && totalPages > 1 && (
            <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between bg-gray-50 dark:bg-gray-900/50">
              <div className="text-sm text-gray-700 dark:text-gray-300">
                Page <span className="font-semibold">{page}</span> of{' '}
                <span className="font-semibold">{totalPages}</span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Previous
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-3 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
