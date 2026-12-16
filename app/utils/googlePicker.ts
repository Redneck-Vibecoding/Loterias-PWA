import { isValidGoogleClientId } from '~/utils/googleDriveSync'

export const GOOGLE_API_KEY_RE = /^AIza[0-9A-Za-z_-]{35}$/

const GOOGLE_API_SCRIPT_SRC = 'https://apis.google.com/js/api.js'
const PICKER_LOAD_TIMEOUT_MS = 10_000
const NUMERIC_APP_ID_RE = /^\d+$/

export interface PickedGoogleDriveFile {
  id: string
  name: string
  mimeType?: string
}

interface GoogleGapiLoadOptions {
  callback: () => void
  onerror?: () => void
  timeout?: number
  ontimeout?: () => void
}

interface GoogleGapiNamespace {
  load: (apiName: string, options: GoogleGapiLoadOptions) => void
}

interface GooglePickerDocsView {
  setIncludeFolders: (included: boolean) => GooglePickerDocsView
  setMimeTypes: (mimeTypes: string) => GooglePickerDocsView
  setOwnedByMe: (ownedByMe: boolean) => GooglePickerDocsView
  setMode: (mode: string) => GooglePickerDocsView
}

interface GooglePickerInstance {
  setVisible: (visible: boolean) => void
}

type GooglePickerCallbackData = Record<string, unknown>

interface GooglePickerBuilder {
  setOAuthToken: (token: string) => GooglePickerBuilder
  setDeveloperKey: (key: string) => GooglePickerBuilder
  setAppId: (appId: string) => GooglePickerBuilder
  setOrigin: (origin: string) => GooglePickerBuilder
  setLocale: (locale: string) => GooglePickerBuilder
  setTitle: (title: string) => GooglePickerBuilder
  addView: (view: GooglePickerDocsView) => GooglePickerBuilder
  setCallback: (callback: (data: GooglePickerCallbackData) => void) => GooglePickerBuilder
  build: () => GooglePickerInstance
}

interface GooglePickerNamespace {
  PickerBuilder: new () => GooglePickerBuilder
  DocsView: new (viewId?: string) => GooglePickerDocsView
  ViewId: {
    DOCS: string
  }
  DocsViewMode: {
    LIST: string
  }
  Action: {
    PICKED: string
    CANCEL: string
  }
  Response: {
    ACTION?: string
    DOCUMENTS: string
  }
  Document: {
    ID: string
    NAME: string
    MIME_TYPE: string
  }
}

interface GooglePickerWindow extends Window {
  gapi?: GoogleGapiNamespace
  google?: {
    picker?: GooglePickerNamespace
  }
}

let pickerLoadPromise: Promise<void> | null = null

const getGoogleApi = (): GoogleGapiNamespace | null => {
  if (typeof window === 'undefined') return null
  return (window as GooglePickerWindow).gapi ?? null
}

const getGooglePicker = (): GooglePickerNamespace | null => {
  if (typeof window === 'undefined') return null
  return (window as GooglePickerWindow).google?.picker ?? null
}

export const isValidGoogleApiKey = (candidate: string | null | undefined): boolean =>
  typeof candidate === 'string' && GOOGLE_API_KEY_RE.test(candidate.trim())

/**
 * Extracts the numeric Google Cloud project number (App ID) from a Google OAuth Client ID.
 * Required by Google Picker's setAppId so selected files are added to the app's drive.file allowlist.
 */
export const extractGoogleAppIdFromClientId = (
  clientId: string | null | undefined
): string | null => {
  if (!isValidGoogleClientId(clientId)) return null
  const trimmed = (clientId as string).trim()
  const dashIndex = trimmed.indexOf('-')
  if (dashIndex <= 0) return null
  const appId = trimmed.slice(0, dashIndex)
  return NUMERIC_APP_ID_RE.test(appId) ? appId : null
}

export const loadGooglePickerApi = (): Promise<void> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Picker solo está disponible en el navegador.'))
  }

  if (getGooglePicker()?.PickerBuilder) {
    return Promise.resolve()
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.reject(new Error('Sin conexión a internet para cargar Google Picker.'))
  }

  if (pickerLoadPromise) {
    return pickerLoadPromise
  }

  let settledSynchronously = false

  const loadPromise = new Promise<void>((resolve, reject) => {
    let settled = false

    const finishResolve = () => {
      if (settled) return
      settled = true
      settledSynchronously = true
      pickerLoadPromise = null
      resolve()
    }

    const finishReject = (message: string) => {
      if (settled) return
      settled = true
      settledSynchronously = true
      pickerLoadPromise = null
      reject(new Error(message))
    }

    const loadPickerModule = () => {
      if (getGooglePicker()?.PickerBuilder) {
        finishResolve()
        return
      }

      const gapi = getGoogleApi()
      if (!gapi || typeof gapi.load !== 'function') {
        finishReject('La biblioteca de Google API se cargó de forma incompleta. Inténtalo de nuevo.')
        return
      }

      try {
        gapi.load('picker', {
          callback: () => {
            if (getGooglePicker()?.PickerBuilder) {
              finishResolve()
            } else {
              finishReject('Google Picker se cargó de forma incompleta. Inténtalo de nuevo.')
            }
          },
          onerror: () => {
            finishReject('No se pudo cargar el módulo de Google Picker. Inténtalo de nuevo.')
          },
          timeout: PICKER_LOAD_TIMEOUT_MS,
          ontimeout: () => {
            finishReject('Se agotó el tiempo de espera al cargar Google Picker. Inténtalo de nuevo.')
          }
        })
      } catch {
        finishReject('No se pudo inicializar Google Picker. Inténtalo de nuevo.')
      }
    }

    if (getGoogleApi()?.load) {
      loadPickerModule()
      return
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${GOOGLE_API_SCRIPT_SRC}"]`
    )

    const handleScriptError = (scriptEl: HTMLScriptElement) => {
      scriptEl.remove()
      finishReject('No se pudo cargar la biblioteca de Google Picker. Comprueba tu conexión.')
    }

    if (existingScript) {
      existingScript.addEventListener('load', loadPickerModule, { once: true })
      existingScript.addEventListener('error', () => handleScriptError(existingScript), { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = GOOGLE_API_SCRIPT_SRC
    script.async = true
    script.defer = true
    script.addEventListener('load', loadPickerModule, { once: true })
    script.addEventListener('error', () => handleScriptError(script), { once: true })
    document.head.appendChild(script)
  })

  if (!settledSynchronously) {
    pickerLoadPromise = loadPromise
  }

  return loadPromise
}

export const openGoogleDriveFilePicker = async (options: {
  accessToken: string
  apiKey: string
  appId: string
}): Promise<PickedGoogleDriveFile | null> => {
  const cleanAccessToken = options.accessToken.trim()
  if (!cleanAccessToken) {
    throw new Error('Debes iniciar sesión con Google antes de abrir Google Picker.')
  }

  const cleanApiKey = options.apiKey.trim()
  if (!isValidGoogleApiKey(cleanApiKey)) {
    throw new Error('La API Key de Google Picker no es válida. Debe empezar por AIza.')
  }

  const cleanAppId = options.appId.trim()
  if (!NUMERIC_APP_ID_RE.test(cleanAppId)) {
    throw new Error('El identificador de aplicación (App ID) de Google no es válido.')
  }

  await loadGooglePickerApi()

  const pickerApi = getGooglePicker()
  if (!pickerApi?.PickerBuilder || !pickerApi?.DocsView) {
    throw new Error('Google Picker no está disponible en este navegador.')
  }

  return new Promise<PickedGoogleDriveFile | null>((resolve, reject) => {
    let settled = false

    const finishResolve = (result: PickedGoogleDriveFile | null) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    const finishReject = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }

    try {
      const sharedWithMeView = new pickerApi.DocsView(pickerApi.ViewId.DOCS)
        .setIncludeFolders(false)
        .setMimeTypes('application/json')
        .setOwnedByMe(false)
        .setMode(pickerApi.DocsViewMode.LIST)

      const allJsonView = new pickerApi.DocsView(pickerApi.ViewId.DOCS)
        .setIncludeFolders(false)
        .setMimeTypes('application/json')
        .setMode(pickerApi.DocsViewMode.LIST)

      const actionKey = pickerApi.Response?.ACTION ?? 'action'
      const documentsKey = pickerApi.Response?.DOCUMENTS ?? 'docs'
      const idKey = pickerApi.Document?.ID ?? 'id'
      const nameKey = pickerApi.Document?.NAME ?? 'name'
      const mimeTypeKey = pickerApi.Document?.MIME_TYPE ?? 'mimeType'

      const picker = new pickerApi.PickerBuilder()
        .setOAuthToken(cleanAccessToken)
        .setDeveloperKey(cleanApiKey)
        .setAppId(cleanAppId)
        .setOrigin(window.location.origin)
        .setLocale('es')
        .setTitle('Selecciona el archivo compartido de LotoControl')
        .addView(sharedWithMeView)
        .addView(allJsonView)
        .setCallback((data: GooglePickerCallbackData) => {
          const action = data?.[actionKey]

          if (action === pickerApi.Action.CANCEL) {
            finishResolve(null)
            return
          }

          if (action === pickerApi.Action.PICKED) {
            const docs = data?.[documentsKey]
            const firstDoc = Array.isArray(docs)
              ? (docs[0] as Record<string, unknown> | undefined)
              : undefined
            const rawId = firstDoc?.[idKey]
            if (typeof rawId !== 'string' || !rawId.trim()) {
              finishReject(new Error('No se pudo obtener el identificador del archivo seleccionado.'))
              return
            }

            const rawName = firstDoc?.[nameKey]
            const rawMimeType = firstDoc?.[mimeTypeKey]

            finishResolve({
              id: rawId.trim(),
              name: typeof rawName === 'string' ? rawName : '',
              ...(typeof rawMimeType === 'string' && rawMimeType ? { mimeType: rawMimeType } : {})
            })
          }
        })
        .build()

      picker.setVisible(true)
    } catch (error) {
      finishReject(
        error instanceof Error
          ? error
          : new Error('No se pudo abrir Google Picker para seleccionar el archivo.')
      )
    }
  })
}
