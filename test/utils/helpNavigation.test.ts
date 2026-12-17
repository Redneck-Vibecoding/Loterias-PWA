import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { helpTopics } from '~/utils/helpNavigation'

const hasNestedKey = (obj: Record<string, unknown>, dottedKey: string): boolean => {
  let cursor: unknown = obj
  for (const part of dottedKey.split('.')) {
    if (!cursor || typeof cursor !== 'object' || !(part in cursor)) {
      return false
    }
    cursor = (cursor as Record<string, unknown>)[part]
  }
  return typeof cursor === 'string' && cursor.trim().length > 0
}

describe('helpNavigation', () => {
  it('defines valid routes matching actual help pages and localized strings across all locales', () => {
    expect(helpTopics.length).toBeGreaterThanOrEqual(3)

    const locales = ['es', 'ca', 'en', 'hi'].map(code => ({
      code,
      data: JSON.parse(fs.readFileSync(path.resolve(`i18n/locales/${code}.json`), 'utf8')) as Record<string, unknown>
    }))

    for (const topic of helpTopics) {
      expect(topic.icon).toMatch(/^i-heroicons-/)
      expect(topic.to).toMatch(/^\/help\/[a-z0-9-]+$/)

      const slug = topic.to.replace(/^\/help\//, '')
      const pageFile = path.resolve(`app/pages/help/${slug}.vue`)
      expect(fs.existsSync(pageFile)).toBe(true)

      for (const locale of locales) {
        expect(hasNestedKey(locale.data, topic.title)).toBe(true)
        expect(hasNestedKey(locale.data, topic.description)).toBe(true)
      }
    }
  })
})
