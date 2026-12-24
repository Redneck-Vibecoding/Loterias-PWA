export type ChangelogCommitType =
  | 'feat'
  | 'fix'
  | 'perf'
  | 'refactor'
  | 'docs'
  | 'style'
  | 'test'
  | 'build'
  | 'ci'
  | 'chore'
  | 'revert'
  | 'other'

export interface ChangelogCommit {
  hash: string
  shortHash: string
  date: string
  type: ChangelogCommitType
  scope?: string
  description: string
  breaking?: boolean
}

export interface ChangelogRelease {
  version: string
  date: string
  isUnreleased?: boolean
  commits: ChangelogCommit[]
}

export interface BuildChangelogOptions {
  currentVersion?: string
  currentReleaseDate?: string
  maxReleases?: number
}

export const DEFAULT_CHANGELOG_REPO_URL = 'https://github.com/Redneck-Vibecoding/Loterias-PWA'

export const GIT_LOG_FIELD_SEPARATOR = '\x1f'
export const GIT_LOG_RECORD_SEPARATOR = '\x1e'
export const GIT_LOG_PRETTY_FORMAT = '%H%x1f%h%x1f%aI%x1f%D%x1f%s%x1e'

export const KNOWN_COMMIT_TYPES = [
  'feat',
  'fix',
  'perf',
  'refactor',
  'docs',
  'style',
  'test',
  'build',
  'ci',
  'chore',
  'revert'
] as const

const SEMVER_TAG_PATTERN = /\btag:\s*v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/
const RELEASE_SUBJECT_PATTERN = /^chore\(release\):\s*v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i
const CONVENTIONAL_SUBJECT_PATTERN = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/
const ISO_DATE_PREFIX_PATTERN = /^(\d{4}-\d{2}-\d{2})/
const HEX_HASH_PATTERN = /^[0-9a-f]{7,40}$/i

export function normalizeIsoDate(rawDate: string): string {
  const match = rawDate.trim().match(ISO_DATE_PREFIX_PATTERN)
  return match?.[1] ?? ''
}

export function parseConventionalCommit(subject: string): {
  type: ChangelogCommitType
  scope?: string
  description: string
  breaking: boolean
} {
  const trimmed = subject.trim()
  const match = trimmed.match(CONVENTIONAL_SUBJECT_PATTERN)
  if (!match) {
    return {
      type: 'other',
      description: trimmed,
      breaking: false
    }
  }

  const rawType = (match[1] ?? '').toLowerCase()
  const type: ChangelogCommitType = (KNOWN_COMMIT_TYPES as readonly string[]).includes(rawType)
    ? (rawType as ChangelogCommitType)
    : 'other'
  const scope = match[2]?.trim()
  const breaking = Boolean(match[3])
  const description = (match[4] ?? '').trim() || trimmed

  return {
    type,
    ...(scope ? { scope } : {}),
    description,
    breaking
  }
}

export function extractReleaseVersionFromCommit(
  refs: string,
  subject: string
): { version: string, isReleaseCommit: boolean } | null {
  const subjectMatch = subject.trim().match(RELEASE_SUBJECT_PATTERN)
  if (subjectMatch?.[1]) {
    return {
      version: subjectMatch[1],
      isReleaseCommit: true
    }
  }

  const tagMatch = refs.match(SEMVER_TAG_PATTERN)
  if (tagMatch?.[1]) {
    return {
      version: tagMatch[1],
      isReleaseCommit: false
    }
  }

  return null
}

export function shouldIgnoreChangelogCommit(subject: string): boolean {
  const trimmed = subject.trim()
  if (!trimmed) return true
  if (RELEASE_SUBJECT_PATTERN.test(trimmed)) return true
  if (/^chore\(sorteos\):.*(?:\[skip ci\]|SELAE)/i.test(trimmed)) return true
  if (/^Merge (?:pull request|branch|remote-tracking branch)\b/i.test(trimmed)) return true
  return false
}

export function buildChangelogFromGitLog(
  rawLog: string,
  options: BuildChangelogOptions = {}
): ChangelogRelease[] {
  const records = rawLog.split(GIT_LOG_RECORD_SEPARATOR)
  const pendingCommits: ChangelogCommit[] = []
  const releases: ChangelogRelease[] = []

  for (const rawRecord of records) {
    const trimmedRecord = rawRecord.trim()
    if (!trimmedRecord) continue

    const parts = trimmedRecord.split(GIT_LOG_FIELD_SEPARATOR)
    const hash = (parts[0] ?? '').trim()
    if (!hash) continue

    const shortHash = (parts[1] ?? '').trim() || hash.slice(0, 7)
    const date = normalizeIsoDate(parts[2] ?? '')
    const refs = (parts[3] ?? '').trim()
    const subject = parts.slice(4).join(GIT_LOG_FIELD_SEPARATOR).trim()

    const releaseMeta = extractReleaseVersionFromCommit(refs, subject)
    if (releaseMeta) {
      if (releases[releases.length - 1]?.version !== releaseMeta.version) {
        releases.push({
          version: releaseMeta.version,
          date,
          commits: []
        })
      }
      if (releaseMeta.isReleaseCommit) continue
    }

    if (shouldIgnoreChangelogCommit(subject)) continue

    const parsed = parseConventionalCommit(subject)
    const commit: ChangelogCommit = {
      hash,
      shortHash,
      date,
      type: parsed.type,
      description: parsed.description,
      ...(parsed.scope ? { scope: parsed.scope } : {}),
      ...(parsed.breaking ? { breaking: true } : {})
    }

    const activeRelease = releases[releases.length - 1]
    if (activeRelease) {
      activeRelease.commits.push(commit)
    } else {
      pendingCommits.push(commit)
    }
  }

  const nonEmptyReleases = releases.filter(release => release.commits.length > 0)

  if (pendingCommits.length > 0) {
    const latestTaggedVersion = nonEmptyReleases[0]?.version
    const curVer = options.currentVersion?.trim()
    const firstPendingDate = pendingCommits[0]?.date ?? ''

    if (curVer && curVer !== latestTaggedVersion) {
      nonEmptyReleases.unshift({
        version: curVer,
        date: options.currentReleaseDate?.trim() || firstPendingDate,
        isUnreleased: curVer.includes('-dev') || curVer.includes('-pr'),
        commits: pendingCommits
      })
    } else {
      nonEmptyReleases.unshift({
        version: 'unreleased',
        date: firstPendingDate,
        isUnreleased: true,
        commits: pendingCommits
      })
    }
  }

  const maxReleases = options.maxReleases ?? 30
  return nonEmptyReleases.slice(0, maxReleases)
}

function mapMarkdownSectionToType(sectionTitle: string): ChangelogCommitType {
  const normalized = sectionTitle.trim().toLowerCase()
  if (normalized.includes('feature')) return 'feat'
  if (normalized.includes('bug fix') || normalized === 'fixes') return 'fix'
  if (normalized.includes('performance')) return 'perf'
  if (normalized.includes('revert')) return 'revert'
  if (normalized.includes('refactor')) return 'refactor'
  if (normalized.includes('documentation') || normalized === 'docs') return 'docs'
  if (normalized.includes('test')) return 'test'
  if (normalized.includes('build')) return 'build'
  if (normalized.includes('continuous integration') || normalized === 'ci') return 'ci'
  return 'other'
}

export function parseChangelogMarkdown(markdown: string): ChangelogRelease[] {
  const lines = markdown.split(/\r?\n/)
  const releases: ChangelogRelease[] = []
  let currentRelease: ChangelogRelease | null = null
  let currentType: ChangelogCommitType = 'other'

  for (const line of lines) {
    const versionMatch = line.match(
      /^#+\s+\[?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\]?(?:\([^)]*\))?\s*\((\d{4}-\d{2}-\d{2})\)/
    )
    if (versionMatch?.[1] && versionMatch[2]) {
      currentRelease = {
        version: versionMatch[1],
        date: versionMatch[2],
        commits: []
      }
      releases.push(currentRelease)
      currentType = 'other'
      continue
    }

    if (!currentRelease) continue

    const sectionMatch = line.match(/^###\s+(.+)$/)
    if (sectionMatch?.[1]) {
      currentType = mapMarkdownSectionToType(sectionMatch[1])
      continue
    }

    const bulletMatch = line.match(/^\*\s+(.+)$/)
    if (!bulletMatch?.[1]) continue

    let body = bulletMatch[1].trim()
    let scope: string | undefined
    const scopeMatch = body.match(/^\*\*([^:*]+):\*\*\s*(.+)$/)
    if (scopeMatch?.[1] && scopeMatch[2]) {
      scope = scopeMatch[1].trim()
      body = scopeMatch[2].trim()
    }

    let hash = ''
    let shortHash = ''
    const commitLinkMatch = body.match(
      /\s*\(\[([0-9a-f]{7,40})\]\([^)]*\/commit\/([0-9a-f]{7,40})\)\)\s*$/i
    )
    if (commitLinkMatch?.[1] && commitLinkMatch[2]) {
      shortHash = commitLinkMatch[1]
      hash = commitLinkMatch[2]
      body = body.slice(0, commitLinkMatch.index).trim()
    } else {
      const bareHashMatch = body.match(/\s*\(([0-9a-f]{7,40})\)\s*$/i)
      if (bareHashMatch?.[1]) {
        hash = bareHashMatch[1]
        shortHash = hash.slice(0, 7)
        body = body.slice(0, bareHashMatch.index).trim()
      }
    }

    const description = body.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim()
    if (!description) continue

    currentRelease.commits.push({
      hash,
      shortHash: shortHash || (hash ? hash.slice(0, 7) : ''),
      date: currentRelease.date,
      type: currentType,
      ...(scope ? { scope } : {}),
      description
    })
  }

  return releases.filter(release => release.commits.length > 0)
}

export function getCommitUrl(
  hash: string,
  repoUrl: string = DEFAULT_CHANGELOG_REPO_URL
): string | null {
  const trimmedHash = hash.trim()
  if (!HEX_HASH_PATTERN.test(trimmedHash)) return null
  const normalizedRepo = repoUrl.trim().replace(/\/+$/, '')
  if (!normalizedRepo) return null
  try {
    const parsed = new URL(normalizedRepo)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }
  } catch {
    return null
  }
  return `${normalizedRepo}/commit/${trimmedHash}`
}
