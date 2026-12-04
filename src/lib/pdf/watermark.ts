import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import path from 'node:path'
import type jsPDF from 'jspdf'

const FRAUNCES_VFS_NAME = 'Fraunces-Bold.ttf'
const FRAUNCES_FONT_FAMILY = 'Fraunces'

let cachedFrauncesBase64: string | null | undefined

function loadFrauncesFontBase64(): string | null {
  if (cachedFrauncesBase64 !== undefined) {
    return cachedFrauncesBase64
  }

  const candidates = [
    path.join(process.cwd(), 'src', 'lib', 'pdf', 'fonts', 'Fraunces-Bold.ttf'),
    path.join(process.cwd(), 'public', 'fonts', 'Fraunces-Bold.ttf'),
  ]

  for (const fontPath of candidates) {
    try {
      if (fs.existsSync(fontPath)) {
        cachedFrauncesBase64 = fs.readFileSync(fontPath).toString('base64')
        return cachedFrauncesBase64
      }
    } catch {
      // Try next candidate
    }
  }

  console.warn('[PDF] Fraunces-Bold.ttf not found; falling back to Helvetica bold for watermarks')
  cachedFrauncesBase64 = null
  return null
}

function ensureFrauncesFont(doc: jsPDF): boolean {
  const fontBase64 = loadFrauncesFontBase64()
  if (!fontBase64) return false

  try {
    const fontList = doc.getFontList()
    if (!fontList[FRAUNCES_FONT_FAMILY]?.includes('bold')) {
      doc.addFileToVFS(FRAUNCES_VFS_NAME, fontBase64)
      doc.addFont(FRAUNCES_VFS_NAME, FRAUNCES_FONT_FAMILY, 'bold')
    }
    return true
  } catch (error) {
    console.warn('[PDF] Failed to register Fraunces font; falling back to Helvetica bold:', error)
    return false
  }
}

export type WatermarkMode = 'external' | 'internal' | 'court' | 'none'

export interface WatermarkOptions {
  mode?: WatermarkMode
  companyName?: string
  logoBase64?: string | null
  logoFormat?: 'PNG' | 'JPEG'
  logoPosition?: 'top-left' | 'top-right' | 'none'

  opacity?: number
  angle?: number
  scale?: number
  color?: [number, number, number]
  fontSize?: number
}

interface WatermarkProfile {
  text: string
  color: [number, number, number]
  opacity: number
  fontSize: number
}

const PROFILES: Record<Exclude<WatermarkMode, 'none'>, WatermarkProfile> = {
  external: {
    text: 'ISAME COLLECTION LLC.',
    color: [155, 155, 155],
    opacity: 0.09,
    fontSize: 45,
  },

  internal: {
    text: 'CONFIDENTIAL — INTERNAL USE ONLY',
    color: [125, 125, 125],
    opacity: 0.09,
    fontSize: 45,
  },

  court: {
    text: 'WITHOUT PREJUDICE',
    color: [155, 155, 155],
    opacity: 0.1,
    fontSize: 45,
  },
}

/**
 * Fetch a remote logo and convert it into a jsPDF-compatible
 * Base64 data URL.
 *
 * Supports PNG and JPEG.
 */
/**
 * Fetch a remote logo and convert it into a jsPDF-compatible
 * Base64 data URL. Supports PNG and JPEG.
 */
export async function fetchLogoAsBase64(
  url: string | null | undefined,
  baseUrl?: string, // <-- ADD THIS
): Promise<{
  base64: string | null
  format: 'PNG' | 'JPEG'
}> {
  const fallback = { base64: null, format: 'PNG' as const }
  if (!url) return fallback

  try {
    // ADD THIS LINE
    const resolvedUrl = baseUrl && url.startsWith('/') ? new URL(url, baseUrl).toString() : url

    const parsedUrl = new URL(resolvedUrl) // <-- CHANGE 'url' to 'resolvedUrl'
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return fallback
    }
    // ... keep the rest of the function exactly as is ...

    const response = await fetch(parsedUrl.toString())
    if (!response.ok) return fallback

    const buffer = Buffer.from(await response.arrayBuffer())

    // Detect PNG using its actual file signature.
    const isPng =
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))

    // Detect JPEG using its actual file signature.
    const isJpeg =
      buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff

    if (!isPng && !isJpeg) {
      console.warn('[PDF] Unsupported logo image format')
      return fallback
    }

    const format = isJpeg ? 'JPEG' : 'PNG'
    const mimeType = isJpeg ? 'image/jpeg' : 'image/png'

    return {
      base64: `data:${mimeType};base64,${buffer.toString('base64')}`,
      format,
    }
  } catch (error) {
    console.error('[PDF] Failed to fetch logo:', error)
    return fallback
  }
}

/**
 * jsPDF exposes GState at runtime, but its TypeScript
 * declaration doesn't consistently expose the constructor
 * on the document instance.
 */
type GStateConstructor = new (parameters: { opacity: number }) => object

type JsPDFWithGState = {
  GState?: GStateConstructor
}

/**
 * Apply PDF transparency without using @ts-ignore.
 *
 * Returns false when GState isn't available.
 */
function setPdfOpacity(doc: jsPDF, opacity: number): boolean {
  try {
    const GState = (doc as unknown as JsPDFWithGState).GState

    if (typeof GState !== 'function' || typeof doc.setGState !== 'function') {
      return false
    }

    doc.setGState(new GState({ opacity }))

    return true
  } catch {
    return false
  }
}

/**
 * Approximate transparency by blending a color toward white.
 * Used if jsPDF GState isn't available.
 */
function fadeColor(color: [number, number, number], opacity: number): [number, number, number] {
  return color.map((channel) => Math.round(255 - (255 - channel) * opacity)) as [
    number,
    number,
    number,
  ]
}

/**
 * Add branding and watermark to every existing PDF page.
 *
 * IMPORTANT:
 * Call this AFTER all report content and pages
 * have been generated.
 */
export function applyWatermark(doc: jsPDF, opts: WatermarkOptions = {}): void {
  const {
    mode = 'external',
    companyName = 'ISAME MANAGEMENT',
    logoBase64 = null,
    logoFormat = 'PNG',
    logoPosition = 'top-right',
    opacity,
    angle,
    scale = 0.94,
    color,
    fontSize,
  } = opts

  if (mode === 'none') return

  const profile = { ...PROFILES[mode] }

  if (mode === 'external') {
    profile.text = companyName
  }

  const hasFraunces = ensureFrauncesFont(doc)
  const pageCount = doc.getNumberOfPages()

  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page)

    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()

    doc.saveGraphicsState()

    try {
      // ==========================================
      // 1. COMPANY LOGO
      // ==========================================

      if (logoBase64 && logoPosition !== 'none') {
        const logoSize = Math.min(26, pageWidth * 0.055, pageHeight * 0.055)

        const margin = Math.max(12, pageWidth * 0.025)

        const x = logoPosition === 'top-right' ? pageWidth - margin - logoSize : margin

        doc.addImage(logoBase64, logoFormat, x, 10, logoSize, logoSize)
      }

      // ==========================================
      // 2. PAGE DIMENSIONS
      // ==========================================

      const centerX = pageWidth / 2
      const centerY = pageHeight / 2

      const diagonal = Math.hypot(pageWidth, pageHeight)

      // Calculate the actual corner-to-corner angle
      // for this particular page.
      const effectiveAngle = angle ?? (Math.atan2(pageHeight, pageWidth) * 180) / Math.PI

      const radians = (effectiveAngle * Math.PI) / 180

      // ==========================================
      // 3. WATERMARK APPEARANCE
      // ==========================================

      const watermarkOpacity = Math.max(0, Math.min(1, opacity ?? profile.opacity))

      const watermarkColor = color ?? profile.color

      doc.setFont(hasFraunces ? FRAUNCES_FONT_FAMILY : 'helvetica', 'bold')

      // ==========================================
      // 4. AUTOMATIC TEXT SIZING
      // ==========================================

      const baseSize = fontSize ?? profile.fontSize

      doc.setFontSize(baseSize)

      const originalWidth = doc.getTextWidth(profile.text)

      const targetWidth = diagonal * scale

      const calculatedSize = originalWidth > 0 ? baseSize * (targetWidth / originalWidth) : baseSize

      const finalSize = Math.max(18, Math.min(120, calculatedSize))

      doc.setFontSize(finalSize)

      const textWidth = doc.getTextWidth(profile.text)

      // ==========================================
      // 5. CENTERED DIAGONAL POSITIONING
      // ==========================================

      const startX = centerX - (textWidth / 2) * Math.cos(radians)

      const startY = centerY + (textWidth / 2) * Math.sin(radians)

      // ==========================================
      // 6. WATERMARK TRANSPARENCY
      // ==========================================

      const hasOpacity = setPdfOpacity(doc, watermarkOpacity)

      // Fallback for environments without GState.
      doc.setTextColor(
        ...(hasOpacity ? watermarkColor : fadeColor(watermarkColor, watermarkOpacity)),
      )

      // ==========================================
      // 7. DRAW WATERMARK
      // ==========================================

      doc.text(profile.text, startX, startY, {
        angle: effectiveAngle,
        renderingMode: 'fill',
      })

      // ==========================================
      // 8. COURT-SPECIFIC DRAFT LABEL
      // ==========================================

      if (mode === 'court') {
        const draftColor: [number, number, number] = [190, 35, 35]

        const draftOpacity = setPdfOpacity(doc, 0.16)

        doc.setFontSize(finalSize * 0.65)

        doc.setTextColor(...(draftOpacity ? draftColor : fadeColor(draftColor, 0.16)))

        const draft = 'DRAFT'
        const draftWidth = doc.getTextWidth(draft)

        const draftX = centerX - (draftWidth / 2) * Math.cos(radians)

        const draftY = centerY + 35

        doc.text(draft, draftX, draftY, { angle: effectiveAngle })
      }
    } catch (error) {
      console.error(`[PDF] Failed to apply watermark on page ${page}:`, error)
    } finally {
      doc.restoreGraphicsState()
    }
  }
}
