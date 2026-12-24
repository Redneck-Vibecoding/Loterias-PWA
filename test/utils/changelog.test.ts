import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildChangelogFromGitLog,
  DEFAULT_CHANGELOG_REPO_URL,
  extractReleaseVersionFromCommit,
  getCommitUrl,
  GIT_LOG_FIELD_SEPARATOR,
  GIT_LOG_RECORD_SEPARATOR,
  normalizeIsoDate,
  parseChangelogMarkdown,
  parseConventionalCommit,
  shouldIgnoreChangelogCommit
} from '~/utils/changelog'

function makeGitLogRecord(
  hash: string,
  date: string,
  refs: string,
  subject: string,
  shortHash: string = hash.slice(0, 7)
): string {
  return [hash, shortHash, date, refs, subject].join(GIT_LOG_FIELD_SEPARATOR) + GIT_LOG_RECORD_SEPARATOR
}

describe('changelog utility', () => {
  it('normalizes ISO dates and rejects invalid values', () => {
    expect(normalizeIsoDate('2026-12-17T11:55:19Z')).toBe('2026-12-17')
    expect(normalizeIsoDate(' 2026-11-24T12:26:12+01:00 ')).toBe('2026-11-24')
    expect(normalizeIsoDate('not-a-date')).toBe('')
    expect(normalizeIsoDate('')).toBe('')
  })

  it('parses conventional commits with scopes, breaking marker, and fallback type', () => {
    expect(parseConventionalCommit('feat(sync): add Google Drive sync')).toEqual({
      type: 'feat',
      scope: 'sync',
      description: 'add Google Drive sync',
      breaking: false
    })

    expect(parseConventionalCommit('FIX!: critical bug fix')).toEqual({
      type: 'fix',
      description: 'critical bug fix',
      breaking: true
    })

    expect(parseConventionalCommit('feat(api)!: change ticket format')).toEqual({
      type: 'feat',
      scope: 'api',
      description: 'change ticket format',
      breaking: true
    })

    expect(parseConventionalCommit('wip: custom commit type')).toEqual({
      type: 'other',
      description: 'custom commit type',
      breaking: false
    })

    expect(parseConventionalCommit('Initial commit')).toEqual({
      type: 'other',
      description: 'Initial commit',
      breaking: false
    })
  })

  it('extracts release versions from both release commits and git tags', () => {
    expect(extractReleaseVersionFromCommit('', 'chore(release): 1.6.2 [skip ci]')).toEqual({
      version: '1.6.2',
      isReleaseCommit: true
    })

    expect(extractReleaseVersionFromCommit('tag: v1.6.1', 'chore(release): 1.6.1 [skip ci]')).toEqual({
      version: '1.6.1',
      isReleaseCommit: true
    })

    expect(extractReleaseVersionFromCommit('HEAD -> main, tag: v2.0.0-beta.1', 'feat(ui): launch beta')).toEqual({
      version: '2.0.0-beta.1',
      isReleaseCommit: false
    })

    expect(extractReleaseVersionFromCommit('origin/main', 'feat(ui): regular commit')).toBeNull()
  })

  it('filters out release commits, SELAE automated sync commits, merge commits, and empty subjects', () => {
    expect(shouldIgnoreChangelogCommit('')).toBe(true)
    expect(shouldIgnoreChangelogCommit('   ')).toBe(true)
    expect(shouldIgnoreChangelogCommit('chore(release): 1.6.2 [skip ci]')).toBe(true)
    expect(shouldIgnoreChangelogCommit('chore(sorteos): actualizar resultados oficiales SELAE [skip ci]')).toBe(true)
    expect(shouldIgnoreChangelogCommit('chore(sorteos): update resultados SELAE')).toBe(true)
    expect(shouldIgnoreChangelogCommit('Merge pull request #12 from Redneck-Vibecoding/fix')).toBe(true)
    expect(shouldIgnoreChangelogCommit("Merge branch 'main' of github.com:org/repo")).toBe(true)

    expect(shouldIgnoreChangelogCommit('feat(sorteos): add public fallback')).toBe(false)
    expect(shouldIgnoreChangelogCommit('docs(agents): add push rule')).toBe(false)
  })

  it('builds releases from git log, groups tagless release commits, filters noise, and labels pending commits', () => {
    const rawLog = [
      makeGitLogRecord('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '2026-12-17T12:00:00Z', 'HEAD -> main', 'docs(agents): update rule'),
      makeGitLogRecord('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '2026-12-17T11:54:04Z', '', 'chore(release): 1.6.2 [skip ci]'),
      makeGitLogRecord('cccccccccccccccccccccccccccccccccccccccc', '2026-12-17T11:51:43Z', '', 'fix: fix DrawResultForm parsing'),
      makeGitLogRecord('dddddddddddddddddddddddddddddddddddddddd', '2026-12-17T01:38:20Z', '', 'chore(sorteos): actualizar resultados oficiales SELAE [skip ci]'),
      makeGitLogRecord('eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', '2026-12-16T09:00:00Z', '', 'Merge pull request #5 from user/branch'),
      makeGitLogRecord('ffffffffffffffffffffffffffffffffffffffff', '2026-12-15T22:06:52Z', 'tag: v1.6.1', 'chore(release): 1.6.1 [skip ci]'),
      makeGitLogRecord('1111111111111111111111111111111111111111', '2026-12-15T22:05:55Z', '', 'fix(tickets): remove sample tickets'),
      makeGitLogRecord('2222222222222222222222222222222222222222', '2026-12-10T10:00:00Z', 'tag: v1.0.0', 'feat(core): initial tagged release')
    ].join('')

    const whenMatchingCurrent = buildChangelogFromGitLog(rawLog, {
      currentVersion: '1.6.2',
      currentReleaseDate: '2026-12-17'
    })

    expect(whenMatchingCurrent.map(release => ({
      version: release.version,
      isUnreleased: release.isUnreleased,
      commits: release.commits.map(c => c.description)
    }))).toEqual([
      {
        version: 'unreleased',
        isUnreleased: true,
        commits: ['update rule']
      },
      {
        version: '1.6.2',
        isUnreleased: undefined,
        commits: ['fix DrawResultForm parsing']
      },
      {
        version: '1.6.1',
        isUnreleased: undefined,
        commits: ['remove sample tickets']
      },
      {
        version: '1.0.0',
        isUnreleased: undefined,
        commits: ['initial tagged release']
      }
    ])

    const whenAheadWithDevVersion = buildChangelogFromGitLog(rawLog, {
      currentVersion: '1.6.3-dev.1+aaaaaaa',
      currentReleaseDate: '2026-12-18'
    })

    expect(whenAheadWithDevVersion[0]).toMatchObject({
      version: '1.6.3-dev.1+aaaaaaa',
      date: '2026-12-18',
      isUnreleased: true
    })
  })

  it('drops empty releases and enforces maxReleases cap', () => {
    const rawLog = [
      makeGitLogRecord('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '2026-12-17T10:00:00Z', 'tag: v1.2.0', 'chore(release): 1.2.0 [skip ci]'),
      makeGitLogRecord('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '2026-12-17T09:00:00Z', '', 'chore(sorteos): actualizar resultados oficiales SELAE [skip ci]'),
      makeGitLogRecord('cccccccccccccccccccccccccccccccccccccccc', '2026-12-16T10:00:00Z', 'tag: v1.1.0', 'chore(release): 1.1.0 [skip ci]'),
      makeGitLogRecord('dddddddddddddddddddddddddddddddddddddddd', '2026-12-16T09:00:00Z', '', 'feat(a): one'),
      makeGitLogRecord('eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', '2026-12-15T10:00:00Z', 'tag: v1.0.0', 'chore(release): 1.0.0 [skip ci]'),
      makeGitLogRecord('ffffffffffffffffffffffffffffffffffffffff', '2026-12-15T09:00:00Z', '', 'feat(b): two')
    ].join('')

    const limited = buildChangelogFromGitLog(rawLog, { maxReleases: 1 })
    expect(limited).toHaveLength(1)
    expect(limited[0]?.version).toBe('1.1.0')
  })

  it('parses markdown CHANGELOG.md fallback including repository CHANGELOG.md', () => {
    const sampleMd = [
      '## [1.3.2](https://github.com/org/repo/compare/v1.3.1...v1.3.2) (2026-11-24)',
      '',
      '### Bug Fixes',
      '* **settings:** align version ([#2](https://github.com/org/repo/issues/2)) ([b01cb13](https://github.com/org/repo/commit/b01cb13f0711c4af52980754d6fd9e56dabbecb7))',
      '',
      '# 1.0.0 (2026-11-21)',
      '',
      '### Features',
      '* initial feature (1234567)'
    ].join('\n')

    expect(parseChangelogMarkdown(sampleMd)).toEqual([
      {
        version: '1.3.2',
        date: '2026-11-24',
        commits: [
          {
            hash: 'b01cb13f0711c4af52980754d6fd9e56dabbecb7',
            shortHash: 'b01cb13',
            date: '2026-11-24',
            type: 'fix',
            scope: 'settings',
            description: 'align version (#2)'
          }
        ]
      },
      {
        version: '1.0.0',
        date: '2026-11-21',
        commits: [
          {
            hash: '1234567',
            shortHash: '1234567',
            date: '2026-11-21',
            type: 'feat',
            description: 'initial feature'
          }
        ]
      }
    ])

    const repoChangelog = fs.readFileSync(path.resolve('CHANGELOG.md'), 'utf8')
    const parsedRepoChangelog = parseChangelogMarkdown(repoChangelog)
    expect(parsedRepoChangelog.length).toBeGreaterThan(5)
    expect(parsedRepoChangelog[0]?.version).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('builds commit URLs only for valid hex hashes and HTTP(S) repo URLs', () => {
    expect(getCommitUrl('817d21b')).toBe(`${DEFAULT_CHANGELOG_REPO_URL}/commit/817d21b`)
    expect(getCommitUrl('817d21b2577dc849924c8443d5083a5d5896302d', 'https://github.com/org/repo/')).toBe(
      'https://github.com/org/repo/commit/817d21b2577dc849924c8443d5083a5d5896302d'
    )
    expect(getCommitUrl('')).toBeNull()
    expect(getCommitUrl('invalid-hash')).toBeNull()
    expect(getCommitUrl('817d21b', 'javascript:alert(1)')).toBeNull()
    expect(getCommitUrl('817d21b', 'not-a-url')).toBeNull()
  })
})
