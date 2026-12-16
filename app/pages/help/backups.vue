<script setup lang="ts">
definePageMeta({
  layout: 'default'
})
</script>

<template>
  <div class="space-y-6 pb-10">
    <UBreadcrumb
      :items="[
        { label: 'Inici', to: '/' },
        { label: 'Ajuda', to: '/help' },
        { label: 'Còpies de Seguretat' }
      ]"
    />
    <div class="border-b border-gray-200 dark:border-gray-800 pb-6">
      <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">Còpies de Seguretat</h1>
      <p class="text-gray-500 dark:text-gray-400 mt-2">
        Aprèn a protegir, exportar i restaurar les teues butlletes i ajustos a LotoControl.
      </p>
    </div>

    <!-- Data Exports -->
    <section>
      <UCard>
        <template #header>
          <div class="flex items-center gap-3">
            <div class="p-2 bg-primary-50 dark:bg-primary-900/40 rounded-lg">
              <UIcon name="i-heroicons-arrow-down-tray" class="w-6 h-6 text-primary-500" />
            </div>
            <div>
              <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Exportar Dades</h3>
              <p class="text-sm text-gray-500 dark:text-gray-400">
                Guarda els registres de les teues butlletes, premis i configuració a un fitxer.
              </p>
            </div>
          </div>
        </template>

        <div class="space-y-4 text-sm text-gray-600 dark:text-gray-300">
          <p>
            Pots exportar les teues dades des d'<em>Ajustos &gt; Còpia de Seguretat (Backup)</em>. L'aplicació
            genera un fitxer
            <code>.json</code> que pots guardar al teu dispositiu o al teu servei al núvol preferit.
          </p>

          <h4 class="font-medium text-gray-900 dark:text-white mt-4">Què inclou la còpia de seguretat:</h4>
          <ul class="list-disc list-inside space-y-2 ml-2">
            <li><strong>Historial de butlletes:</strong> Totes les butlletes registrades (ONLAE/SELAE, ONCE i altres sortejos) amb números, costos, premis i estat.</li>
            <li><strong>Preferències personals:</strong> Pressupost mensual objectiu i organització per defecte.</li>
            <li><strong>Sincronització compartida (opcional):</strong> Configuració bàsica de Google Drive (ID de client i fitxer vinculat, sense tokens de sessió).</li>
          </ul>

          <UAlert
            icon="i-heroicons-shield-check"
            color="success"
            variant="soft"
            title="Sempre Local"
            description="Les dades no s'envien a cap servidor extern. El fitxer es genera directament al teu navegador."
            class="mt-4"
          />
        </div>
      </UCard>
    </section>

    <!-- Config Details -->
    <section>
      <UCard>
        <template #header>
          <div class="flex items-center gap-3">
            <div class="p-2 bg-gray-100 dark:bg-gray-800 rounded-lg">
              <UIcon name="i-heroicons-cog-6-tooth" class="w-6 h-6 text-gray-600 dark:text-gray-400" />
            </div>
            <div>
              <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Configuració i Privadesa</h3>
              <p class="text-sm text-gray-500 dark:text-gray-400">
                Còpia neta de les teues preferències sense credencials temporals.
              </p>
            </div>
          </div>
        </template>

        <div class="space-y-4 text-sm text-gray-600 dark:text-gray-300">
          <p>
            L'apartat de configuració del backup guarda únicament:
          </p>
          <ul class="list-disc list-inside space-y-2 ml-2">
            <li>Pressupost mensual objectiu configurat.</li>
            <li>Organització de loteria preferida i moneda.</li>
            <li>Identificadors opcionals de sincronització amb Google Drive (mai tokens OAuth ni claus secretes).</li>
          </ul>
        </div>
      </UCard>
    </section>

    <!-- Encryption -->
    <section>
      <UCard>
        <template #header>
          <div class="flex items-center gap-3">
            <div class="p-2 bg-orange-50 dark:bg-orange-900/20 rounded-lg">
              <UIcon name="i-heroicons-lock-closed" class="w-6 h-6 text-orange-500" />
            </div>
            <div>
              <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Encriptació (AES-256-GCM)</h3>
              <p class="text-sm text-gray-500 dark:text-gray-400">
                Protegeix els teus fitxers amb contrasenya.
              </p>
            </div>
          </div>
        </template>

        <div class="space-y-4 text-sm text-gray-600 dark:text-gray-300">
          <p>
            Si vols protegir la teva còpia abans de guardar-la o compartir-la, activa l'opció
            <strong>"Proteger copia con contraseña (AES-256-GCM)"</strong> abans d'exportar.
          </p>
          <p>
            L'aplicació xifrarà el contingut del fitxer localment amb la contrasenya que triïs. Per restaurar-lo,
            necessitaràs introduir exactament la mateixa contrasenya.
          </p>
          <UAlert
            icon="i-heroicons-exclamation-triangle"
            color="warning"
            variant="soft"
            title="Important"
            description="Si oblides la contrasenya, no hi ha cap manera de recuperar les dades. Nosaltres no tenim accés a la teva contrasenya ni als teus fitxers."
            class="mt-2"
          />
        </div>
      </UCard>
    </section>

    <!-- Restoration -->
    <section>
      <UCard>
        <div class="space-y-6">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Restauració i Validació de Dades</h3>

          <div class="space-y-4 text-sm text-gray-600 dark:text-gray-300">
            <p>
              Per recuperar les teues dades, prem <strong>"Importar Copia (JSON)"</strong> a Ajustos i selecciona el
              fitxer <code>.json</code>. L'aplicació detectarà automàticament si el fitxer està xifrat i et demanarà la
              contrasenya en el mateix panell.
            </p>

            <h4 class="font-medium text-gray-900 dark:text-white">Validació de seguretat en importar</h4>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
              <div
                class="p-4 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700"
              >
                <div class="font-medium mb-1 text-gray-900 dark:text-white">Sanejament automàtic</div>
                <p class="text-sm text-gray-500 dark:text-gray-400">
                  Cada butlleta i ajust es valida abans de desar-se: s'ignoren camps desconeguts, enllaços d'imatge no
                  segurs i identificadors de Google Drive no vàlids.
                </p>
              </div>
              <div
                class="p-4 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700"
              >
                <div class="font-medium mb-1 text-gray-900 dark:text-white">Fusió per identificador</div>
                <p class="text-sm text-gray-500 dark:text-gray-400">
                  Les butlletes vàlides s'importen o s'actualitzen segons el seu identificador únic i, si hi ha entrades
                  malformades, s'ometen informant-te del resultat.
                </p>
              </div>
            </div>
          </div>
        </div>
      </UCard>
    </section>
  </div>
</template>
