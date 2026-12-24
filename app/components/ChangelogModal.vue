<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import {
  DEFAULT_CHANGELOG_REPO_URL,
  getCommitUrl,
  type ChangelogCommitType,
  type ChangelogRelease
} from '~/utils/changelog'
import {
  closeTopLayerDialog,
  isPointerOutsideDialog,
  supportsDialogClosedBy,
  supportsTopLayerExit
} from '~/utils/topLayerDialog'

type ChangelogFilter = 'all' | 'feat' | 'fix'

const props = withDefaults(defineProps<{
  open: boolean
  releases?: ChangelogRelease[]
  version?: string
  releaseDate?: string
  repoUrl?: string
}>(), {
  releases: undefined,
  version: undefined,
  releaseDate: undefined,
  repoUrl: DEFAULT_CHANGELOG_REPO_URL
})

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const runtimeConfig = typeof useRuntimeConfig === 'function' ? useRuntimeConfig() : null
const publicConfig = (runtimeConfig?.public ?? {}) as {
  appChangelog?: ChangelogRelease[]
  appVersion?: string
  appReleaseDate?: string
}

const dialogRef = ref<HTMLDialogElement | null>(null)
const titleId = useId()
const selectedFilter = ref<ChangelogFilter>('all')
let pressedOutside = false

const displayVersion = computed(() => props.version ?? publicConfig.appVersion ?? '1.0.0')
const displayReleaseDate = computed(() => props.releaseDate ?? publicConfig.appReleaseDate ?? '')
const allReleases = computed<ChangelogRelease[]>(() => {
  if (props.releases) return props.releases
  return Array.isArray(publicConfig.appChangelog) ? publicConfig.appChangelog : []
})

const filterCounts = computed(() => {
  let all = 0
  let feat = 0
  let fix = 0

  for (const release of allReleases.value) {
    for (const commit of release.commits) {
      all += 1
      if (commit.type === 'feat') feat += 1
      else if (commit.type === 'fix') fix += 1
    }
  }

  return { all, feat, fix }
})

const filterOptions = computed<Array<{ id: ChangelogFilter, count: number }>>(() => [
  { id: 'all', count: filterCounts.value.all },
  { id: 'feat', count: filterCounts.value.feat },
  { id: 'fix', count: filterCounts.value.fix }
])

const filteredReleases = computed<ChangelogRelease[]>(() => {
  if (selectedFilter.value === 'all') return allReleases.value
  return allReleases.value
    .map(release => ({
      ...release,
      commits: release.commits.filter(commit => commit.type === selectedFilter.value)
    }))
    .filter(release => release.commits.length > 0)
})

const COMMIT_TYPE_BADGE_CLASSES: Record<ChangelogCommitType, string> = {
  feat: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70',
  fix: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70',
  perf: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70',
  refactor: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70',
  docs: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/70',
  style: 'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/60 dark:text-pink-300 dark:border-pink-800/70',
  test: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/70',
  build: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  ci: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  chore: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  revert: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
  other: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
}

const syncDialogState = (isOpen: boolean) => {
  const dialog = dialogRef.value
  if (!dialog) return

  if (isOpen) {
    if (!dialog.open) {
      selectedFilter.value = 'all'
      dialog.removeAttribute('data-closing')
      if (typeof dialog.showModal === 'function') {
        dialog.showModal()
      }
    }
    return
  }

  if (dialog.open) {
    void closeTopLayerDialog(dialog)
  }
}

onMounted(() => {
  if (props.open) {
    syncDialogState(true)
  }
})

watch(
  () => props.open,
  (isOpen) => {
    syncDialogState(isOpen)
  }
)

const handleCloseClick = () => {
  const dialog = dialogRef.value
  if (!dialog || !dialog.open) {
    if (props.open) emit('update:open', false)
    return
  }
  void closeTopLayerDialog(dialog)
}

const handleCancel = (event: Event) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (!supportsTopLayerExit()) {
    event.preventDefault()
    void closeTopLayerDialog(dialog)
  }
}

const handleClose = () => {
  const dialog = dialogRef.value
  if (dialog) {
    dialog.returnValue = ''
  }
  pressedOutside = false
  if (props.open) {
    emit('update:open', false)
  }
}

const handlePointerDown = (event: PointerEvent) => {
  const dialog = dialogRef.value
  if (!dialog || !dialog.open || supportsDialogClosedBy()) {
    pressedOutside = false
    return
  }
  pressedOutside = isPointerOutsideDialog(event, dialog)
}

const handlePointerUp = (event: PointerEvent) => {
  const dialog = dialogRef.value
  const startedOutside = pressedOutside
  pressedOutside = false
  if (!dialog || !dialog.open || supportsDialogClosedBy()) return
  if (startedOutside && isPointerOutsideDialog(event, dialog)) {
    void closeTopLayerDialog(dialog)
  }
}
</script>

<template>
  <dialog
    ref="dialogRef"
    class="changelog-dialog"
    closedby="any"
    :aria-labelledby="titleId"
    @cancel="handleCancel"
    @close="handleClose"
    @pointerdown="handlePointerDown"
    @pointerup="handlePointerUp"
  >
    <div class="rounded-3xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[min(85dvh,44rem)] overflow-hidden">
      <!-- Header -->
      <div class="bg-gradient-to-r from-brand-700 via-brand-600 to-brand-800 text-white px-5 py-4 flex items-start justify-between gap-3 shrink-0">
        <div class="flex items-start gap-3 min-w-0">
          <div class="size-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            <UIcon name="i-heroicons-clock" class="size-5 text-white" aria-hidden="true" />
          </div>
          <div class="min-w-0">
            <h1 :id="titleId" class="text-base sm:text-lg font-black tracking-tight leading-snug">
              {{ $t('settings.changelog.title') }}
            </h1>
            <p class="text-xs text-blue-100 mt-0.5 truncate">
              v{{ displayVersion }}<template v-if="displayReleaseDate"> · {{ displayReleaseDate }}</template> — {{ $t('settings.changelog.subtitle') }}
            </p>
          </div>
        </div>
        <button
          type="button"
          autofocus
          class="size-8 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          :aria-label="$t('settings.changelog.close')"
          :title="$t('settings.changelog.close')"
          @click="handleCloseClick"
        >
          <UIcon name="i-heroicons-x-mark" class="size-4" aria-hidden="true" />
        </button>
      </div>

      <!-- Filter Pills -->
      <div
        v-if="allReleases.length > 0"
        class="px-4 sm:px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex flex-wrap items-center gap-2 shrink-0"
      >
        <button
          v-for="filter in filterOptions"
          :key="filter.id"
          type="button"
          :aria-pressed="selectedFilter === filter.id"
          class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer transition"
          :class="selectedFilter === filter.id
            ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'"
          @click="selectedFilter = filter.id"
        >
          <span>{{ $t(`settings.changelog.filters.${filter.id}`) }}</span>
          <span
            class="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none"
            :class="selectedFilter === filter.id
              ? 'bg-white/20 text-white'
              : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'"
          >
            {{ filter.count }}
          </span>
        </button>
      </div>

      <!-- Release & Commit List -->
      <div class="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5">
        <div
          v-if="filteredReleases.length === 0"
          class="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
        >
          {{ $t('settings.changelog.empty') }}
        </div>

        <section
          v-for="release in filteredReleases"
          :key="`${release.version}-${release.date}`"
          class="space-y-2.5"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-brand-50 dark:bg-brand-950/60 border border-brand-200 dark:border-brand-800 font-mono text-xs font-extrabold text-brand-700 dark:text-brand-300">
              {{ release.isUnreleased && release.version === 'unreleased' ? $t('settings.changelog.unreleased') : `v${release.version}` }}
            </span>
            <span
              v-if="!release.isUnreleased && release.version === displayVersion"
              class="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300"
            >
              {{ $t('settings.changelog.current_badge') }}
            </span>
            <time
              v-if="release.date"
              :datetime="release.date"
              class="text-xs font-medium text-slate-500 dark:text-slate-400 ml-auto"
            >
              {{ release.date }}
            </time>
          </div>

          <ul class="space-y-2">
            <li
              v-for="commit in release.commits"
              :key="commit.hash || `${commit.date}-${commit.description}`"
              class="flex items-start gap-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 px-3 py-2.5 text-xs sm:text-sm"
            >
              <span
                class="shrink-0 inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold mt-0.5"
                :class="COMMIT_TYPE_BADGE_CLASSES[commit.type]"
              >
                {{ $t(`settings.changelog.types.${commit.type}`) }}
              </span>
              <div class="min-w-0 flex-1 leading-relaxed text-slate-800 dark:text-slate-200">
                <span v-if="commit.scope" class="font-bold text-slate-900 dark:text-white mr-1">{{ commit.scope }}:</span>
                <span>{{ commit.description }}</span>
              </div>
              <template v-if="commit.shortHash">
                <a
                  v-if="getCommitUrl(commit.hash, props.repoUrl)"
                  :href="getCommitUrl(commit.hash, props.repoUrl)!"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="shrink-0 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-500 hover:text-brand-600 dark:text-slate-400 dark:hover:text-brand-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-0.5 mt-0.5 transition"
                >
                  <span>{{ commit.shortHash }}</span>
                  <UIcon name="i-heroicons-arrow-top-right-on-square" class="size-3" aria-hidden="true" />
                </a>
                <span
                  v-else
                  class="shrink-0 font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-0.5 mt-0.5"
                >
                  {{ commit.shortHash }}
                </span>
              </template>
            </li>
          </ul>
        </section>
      </div>

      <!-- Footer -->
      <div class="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
        <p class="text-[11px] text-slate-500 dark:text-slate-400">
          {{ $t('settings.changelog.generated_from_commits') }}
        </p>
        <button
          type="button"
          class="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer transition shrink-0"
          @click="handleCloseClick"
        >
          {{ $t('settings.changelog.close') }}
        </button>
      </div>
    </div>
  </dialog>
</template>
