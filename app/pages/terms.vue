<template>
  <div class="max-w-4xl mx-auto py-10 px-4 sm:px-6 lg:px-8">
    <div
      class="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6 sm:p-10 border border-gray-100 dark:border-gray-700"
    >
      <h1 class="text-3xl font-extrabold text-gray-900 dark:text-white mb-8">
        {{ $t('terms.title') }}
      </h1>

      <div class="space-y-8 text-gray-600 dark:text-gray-300">
        <!-- Nature of Service -->
        <section>
          <h2 class="text-xl font-bold text-gray-900 dark:text-white mb-3">
            {{ $t('terms.nature.title') }}
          </h2>
          <p>
            {{ $t('terms.nature.p1') }}
            <a
              href="https://github.com/Redneck-Vibecoding/Loterias-PWA"
              target="_blank"
              rel="noopener noreferrer"
              class="text-primary-500 hover:underline font-medium"
            >
              GitHub
            </a>
          </p>
          <p class="mt-2">
            {{ $t('terms.nature.p2') }}
          </p>
        </section>

        <!-- Development Status -->
        <section>
          <h2 class="text-xl font-bold text-gray-900 dark:text-white mb-3">
            {{ $t('terms.beta.title') }}
          </h2>
          <p>{{ $t('terms.beta.p1') }}</p>
        </section>

        <!-- Disclaimer -->
        <section>
          <h2 class="text-xl font-bold text-gray-900 dark:text-white mb-3">
            {{ $t('terms.disclaimer.title') }}
          </h2>
          <p>{{ $t('terms.disclaimer.p1') }}</p>
          <p class="mt-2">
            {{ $t('terms.disclaimer.p2') }}
          </p>
          <div
            class="mt-4 p-4 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg text-sm border-l-4 border-emerald-500 text-emerald-800 dark:text-emerald-200"
          >
            {{ $t('terms.disclaimer.warning') }}
          </div>
        </section>

        <!-- Privacy -->
        <section>
          <h2 class="text-xl font-bold text-gray-900 dark:text-white mb-3">
            {{ $t('terms.privacy.title') }}
          </h2>
          <p>{{ $t('terms.privacy.p1') }}</p>
          <p class="mt-2">
            {{ $t('terms.privacy.p2') }}
          </p>
          <ul class="list-disc pl-5 mt-2 space-y-1">
            <li>{{ $t('terms.privacy.li1') }}</li>
            <li>{{ $t('terms.privacy.li2') }}</li>
          </ul>
        </section>

        <!-- License -->
        <section>
          <h2 class="text-xl font-bold text-gray-900 dark:text-white mb-3">
            {{ $t('terms.license.title') }}
          </h2>
          <p>
            {{ $t('terms.license.p1') }}
          </p>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const { t } = useI18n()

useHead({
  title: computed(() => `${t('terms.title')} - LotoControl`)
})
</script>
