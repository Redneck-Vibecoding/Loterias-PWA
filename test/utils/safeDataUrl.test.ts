import { describe, expect, it } from 'vitest'
import {
  SAFE_RASTER_IMAGE_DATA_URL_RE,
  isSafeRasterImageDataUrl,
  sanitizeRasterImageDataUrl
} from '~/utils/safeDataUrl'

describe('safeDataUrl utilities', () => {
  describe('isSafeRasterImageDataUrl', () => {
    it('accepts valid base64 jpeg, jpg, png, and webp data URLs', () => {
      const validUrls = [
        'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==',
        'data:image/jpg;base64,/9j/4AAQSkZJRgABAQ==',
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
        'DATA:IMAGE/PNG;BASE64,AAAA+/==',
        '  data:image/jpeg;base64,AAAA\nBBBB==  '
      ]

      for (const url of validUrls) {
        expect(isSafeRasterImageDataUrl(url)).toBe(true)
        expect(SAFE_RASTER_IMAGE_DATA_URL_RE.test(url.trim())).toBe(true)
      }
    })

    it('rejects svg, html, javascript, remote URLs, blob URLs, invalid base64, and non-strings', () => {
      const invalidValues: unknown[] = [
        'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
        'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
        'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
        'data:text/html,<script>alert(1)</script>',
        'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
        'javascript:alert(1)',
        'JAVASCRIPT:alert(1)',
        'http://evil.test/track.png',
        'https://evil.test/track.png',
        'blob:https://example.com/1234-5678',
        'data:image/png;base64,',
        'data:image/png;base64,   ',
        'data:image/png;base64,AAAA<script>alert(1)</script>',
        'data:image/png;base64,AAAA!@#$',
        'data:image/jpeg;charset=utf-8;base64,AAAA',
        '',
        '   ',
        null,
        undefined,
        42,
        {},
        []
      ]

      for (const value of invalidValues) {
        expect(isSafeRasterImageDataUrl(value)).toBe(false)
      }
    })
  })

  describe('sanitizeRasterImageDataUrl', () => {
    it('returns trimmed data URL when valid and undefined when unsafe', () => {
      expect(sanitizeRasterImageDataUrl('  data:image/webp;base64,UklGRh4=  ')).toBe(
        'data:image/webp;base64,UklGRh4='
      )
      expect(sanitizeRasterImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeUndefined()
      expect(sanitizeRasterImageDataUrl('javascript:alert(1)')).toBeUndefined()
      expect(sanitizeRasterImageDataUrl('https://evil.test/track.png')).toBeUndefined()
      expect(sanitizeRasterImageDataUrl(null)).toBeUndefined()
      expect(sanitizeRasterImageDataUrl(undefined)).toBeUndefined()
    })
  })
})
