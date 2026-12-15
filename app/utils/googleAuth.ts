export const GOOGLE_DRIVE_OAUTH_SCOPES =
  'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile'

export const GOOGLE_SESSION_STORAGE_KEY = 'lotocontrol_google_session'

const GOOGLE_IDENTITY_SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
const SESSION_EXPIRY_BUFFER_MS = 60_000
const REVOKE_TIMEOUT_MS = 2_000

export interface GoogleAuthSession {
  accessToken: string
  expiresAt: number
  email?: string
  name?: string
}

interface GoogleTokenResponse {
  access_token?: string
  expires_in?: number | string
  error?: string
  error_description?: string
  scope?: string
}

interface GoogleTokenClientError {
  type?: string
  message?: string
}

interface GoogleTokenClientConfig {
  client_id: string
  scope: string
  prompt?: '' | 'consent' | 'select_account'
  hint?: string
  callback: (response: GoogleTokenResponse) => void
  error_callback?: (error: GoogleTokenClientError) => void
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: {
    prompt?: '' | 'consent' | 'select_account'
    hint?: string
  }) => void
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: GoogleTokenClientConfig) => GoogleTokenClient
  revoke: (accessToken: string, done?: () => void) => void
}

interface GoogleIdentityWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: GoogleAccountsOAuth2
    }
  }
}

let gsiScriptPromise: Promise<void> | null = null

const getGoogleOAuth2 = (): GoogleAccountsOAuth2 | null => {
  if (typeof window === 'undefined') return null
  return (window as GoogleIdentityWindow).google?.accounts?.oauth2 ?? null
}

export const isGoogleSessionValid = (
  session: GoogleAuthSession | null,
  nowMs: number = Date.now()
): boolean => {
  if (!session) return false
  if (typeof session.accessToken !== 'string' || !session.accessToken.trim()) return false
  if (typeof session.expiresAt !== 'number' || !Number.isFinite(session.expiresAt)) return false
  return session.expiresAt > nowMs + SESSION_EXPIRY_BUFFER_MS
}

export const getStoredGoogleSession = (): GoogleAuthSession | null => {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return null
  }

  try {
    const raw = sessionStorage.getItem(GOOGLE_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<GoogleAuthSession>
    if (
      !parsed
      || typeof parsed !== 'object'
      || typeof parsed.accessToken !== 'string'
      || !parsed.accessToken.trim()
      || typeof parsed.expiresAt !== 'number'
      || !Number.isFinite(parsed.expiresAt)
    ) {
      return null
    }

    return {
      accessToken: parsed.accessToken,
      expiresAt: parsed.expiresAt,
      ...(typeof parsed.email === 'string' && parsed.email ? { email: parsed.email } : {}),
      ...(typeof parsed.name === 'string' && parsed.name ? { name: parsed.name } : {})
    }
  } catch {
    return null
  }
}

export const saveStoredGoogleSession = (session: GoogleAuthSession | null): void => {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return
  }

  try {
    if (!session) {
      sessionStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY)
      return
    }
    sessionStorage.setItem(GOOGLE_SESSION_STORAGE_KEY, JSON.stringify(session))
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export const loadGoogleIdentityScript = (): Promise<void> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('El acceso con Google solo está disponible en el navegador.'))
  }

  if (getGoogleOAuth2()) {
    return Promise.resolve()
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.reject(new Error('Sin conexión a internet para conectar con Google.'))
  }

  if (gsiScriptPromise) {
    return gsiScriptPromise
  }

  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${GOOGLE_IDENTITY_SCRIPT_SRC}"]`
    )

    const handleLoad = () => {
      if (getGoogleOAuth2()) {
        resolve()
      } else {
        gsiScriptPromise = null
        reject(new Error('Google Identity Services se cargó de forma incompleta. Inténtalo de nuevo.'))
      }
    }

    const handleError = () => {
      gsiScriptPromise = null
      reject(new Error('No se pudo cargar el servicio de acceso de Google. Comprueba tu conexión.'))
    }

    if (existingScript) {
      if (getGoogleOAuth2()) {
        resolve()
        return
      }
      existingScript.addEventListener('load', handleLoad, { once: true })
      existingScript.addEventListener('error', handleError, { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = GOOGLE_IDENTITY_SCRIPT_SRC
    script.async = true
    script.defer = true
    script.addEventListener('load', handleLoad, { once: true })
    script.addEventListener('error', handleError, { once: true })
    document.head.appendChild(script)
  })

  return gsiScriptPromise
}

const mapGoogleOAuthError = (errorCode: string, description?: string): string => {
  switch (errorCode) {
    case 'access_denied':
      return 'Acceso denegado. Debes aceptar los permisos de Google Drive para sincronizar boletos.'
    case 'interaction_required':
    case 'login_required':
    case 'consent_required':
      return 'Es necesario volver a iniciar sesión con Google para renovar los permisos.'
    case 'popup_closed':
      return 'Se cerró la ventana de acceso de Google antes de completar el inicio de sesión.'
    case 'popup_failed_to_open':
      return 'El navegador bloqueó la ventana emergente de Google. Permite ventanas emergentes e inténtalo de nuevo.'
    default:
      return description || `Error de autenticación con Google (${errorCode}).`
  }
}

export const requestGoogleAccessToken = async (options: {
  clientId: string
  prompt?: '' | 'consent' | 'select_account'
  loginHint?: string
}): Promise<{ accessToken: string, expiresAt: number }> => {
  const cleanClientId = options.clientId.trim()
  if (!cleanClientId) {
    throw new Error('Configura un Google OAuth Client ID antes de conectar.')
  }

  await loadGoogleIdentityScript()
  const oauth2 = getGoogleOAuth2()
  if (!oauth2) {
    throw new Error('El cliente OAuth de Google no está disponible en este navegador.')
  }

  return new Promise<{ accessToken: string, expiresAt: number }>((resolve, reject) => {
    let settled = false

    const finishResolve = (value: { accessToken: string, expiresAt: number }) => {
      if (settled) return
      settled = true
      resolve(value)
    }

    const finishReject = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: cleanClientId,
        scope: GOOGLE_DRIVE_OAUTH_SCOPES,
        prompt: options.prompt ?? '',
        ...(options.loginHint ? { hint: options.loginHint } : {}),
        callback: (response: GoogleTokenResponse) => {
          if (response.error) {
            finishReject(new Error(mapGoogleOAuthError(response.error, response.error_description)))
            return
          }

          if (!response.access_token) {
            finishReject(new Error('Google no devolvió un token de acceso válido.'))
            return
          }

          const expiresInSeconds = Number(response.expires_in)
          const ttlSeconds = Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
            ? expiresInSeconds
            : 3600

          finishResolve({
            accessToken: response.access_token,
            expiresAt: Date.now() + ttlSeconds * 1000
          })
        },
        error_callback: (error: GoogleTokenClientError) => {
          const errorType = error?.type || 'unknown'
          finishReject(new Error(mapGoogleOAuthError(errorType, error?.message)))
        }
      })

      tokenClient.requestAccessToken({
        prompt: options.prompt ?? '',
        ...(options.loginHint ? { hint: options.loginHint } : {})
      })
    } catch (err) {
      finishReject(err instanceof Error ? err : new Error('No se pudo iniciar la autenticación con Google.'))
    }
  })
}

export const fetchGoogleUserProfile = async (
  accessToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ email?: string, name?: string }> => {
  if (!accessToken.trim()) return {}

  try {
    const response = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    })

    if (!response.ok) return {}
    const data = await response.json() as Record<string, unknown>

    return {
      ...(typeof data.email === 'string' && data.email ? { email: data.email } : {}),
      ...(typeof data.name === 'string' && data.name ? { name: data.name } : {})
    }
  } catch {
    return {}
  }
}

export const revokeGoogleAccessToken = async (accessToken: string): Promise<void> => {
  saveStoredGoogleSession(null)

  const oauth2 = getGoogleOAuth2()
  if (!accessToken.trim() || !oauth2?.revoke) {
    return
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, REVOKE_TIMEOUT_MS)
    try {
      oauth2.revoke(accessToken, () => {
        clearTimeout(timer)
        resolve()
      })
    } catch {
      clearTimeout(timer)
      resolve()
    }
  })
}
