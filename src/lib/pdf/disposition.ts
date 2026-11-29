// src/lib/pdf/disposition.ts
export type Disposition = 'inline' | 'attachment'

export function resolveDisposition(
  requested: string | null,
  fallback: Disposition = 'inline',
): Disposition {
  return requested === 'inline' || requested === 'attachment' ? requested : fallback
}

export function pdfHeaders(filename: string, disposition: Disposition = 'inline') {
  return {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${disposition}; filename="${filename}"`,
  }
}
