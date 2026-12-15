# Sincronización de boletos compartidos con Google Drive

LotoControl permite compartir boletos de lotería entre **2 o más usuarios** (peñas, pareja, familia o amigos) utilizando un único archivo JSON alojado en **Google Drive**, sin servidores intermedios ni cuotas externas.

---

## 1. Cómo funciona la privacidad

- **Privado por defecto:** todos tus boletos y fotos se guardan en el almacenamiento local de tu dispositivo (IndexedDB). Ningún boleto sale de tu navegador a menos que lo marques explícitamente.
- **Solo se sincronizan los boletos compartidos:** únicamente los boletos con la opción **«Compartir boleto en grupo (Google Drive)»** activada se incluyen en el archivo compartido.
- **Control individual:** puedes desactivar la opción de compartido en un boleto en cualquier momento para dejarlo solo en tu dispositivo (se retirará del archivo común en la siguiente sincronización).
- **Desvincular no borra datos locales:** si pulsas *Desvincular archivo* en **Ajustes**, tus boletos locales permanecen intactos en tu dispositivo.
- **Limpiar datos locales no borra el grupo:** la acción *Borrar todos los boletos* en **Ajustes** limpia únicamente tu base de datos local y **no** elimina los boletos del archivo compartido en Google Drive.

---

## 2. Configuración única en Google Cloud Console (4 pasos)

Para habilitar el inicio de sesión con Google desde la PWA, solo es necesario crear una credencial OAuth gratuita una vez:

1. **Crea un proyecto y activa la API:**
   - Entra en [Google Cloud Console](https://console.cloud.google.com/), crea un proyecto nuevo (por ejemplo, `LotoControl`) y activa **Google Drive API** en *APIs y servicios → Biblioteca*.
2. **Configura la Pantalla de consentimiento OAuth:**
   - Ve a *APIs y servicios → Pantalla de consentimiento OAuth* (tipo **Externo**).
   - Mantén la app en estado **Pruebas (Testing)** — no hace falta pasar el proceso de verificación de Google.
   - En la sección **Usuarios de prueba**, añade las direcciones **Gmail** de las personas que vayan a usar el grupo (Google permite hasta 100 cuentas de prueba).
3. **Crea el ID de cliente OAuth 2.0 (Aplicación web):**
   - Ve a *APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth*.
   - Selecciona **Aplicación web**.
   - En **Orígenes de JavaScript autorizados**, añade:
     - `https://redneck-vibecoding.github.io`
     - `http://localhost:3000` *(opcional, solo si pruebas la app en local)*
4. **Configura el Client ID en LotoControl:**
   - **Opción A (por dispositivo):** pega el Client ID (`*.apps.googleusercontent.com`) en **Ajustes → Sincronización Compartida (Google Drive)** y pulsa **Guardar Client ID**.
   - **Opción B (para todo el despliegue):** define la variable de entorno/repositorio `NUXT_PUBLIC_GOOGLE_CLIENT_ID` en GitHub Actions / `.env` para que la aplicación ya incluya el Client ID preconfigurado para todos los usuarios.

---

## 3. Flujo de uso (Usuario A y Usuario B)

### Usuario A (creador del grupo)

1. Abre **Ajustes → Sincronización Compartida (Google Drive)**.
2. Si no está preconfigurado en la app, pega el **Client ID** y guárdalo.
3. Pulsa **Conectar con Google** e inicia sesión con tu cuenta Gmail.
4. Pulsa **Crear archivo compartido en mi Drive** (se creará `lotocontrol-compartidos.json`).
5. En el bloque **Invitar colaborador por Gmail**, escribe el correo Gmail del Usuario B y pulsa **Invitar como Editor**.
   - *(Recuerda que el correo del Usuario B también debe estar en **Usuarios de prueba** en Google Cloud si la app está en modo Pruebas).*
6. Pulsa **Compartir enlace de invitación** y envía el enlace al Usuario B (por WhatsApp, Telegram, correo, etc.).
7. Al crear o editar un boleto en **Mis Boletos**, activa **Compartir boleto en grupo (Google Drive)** y guarda.

### Usuario B (miembro invitado)

- **Opción rápida (con enlace de invitación):**
  1. Abre el enlace de invitación recibido del Usuario A. LotoControl abrirá **Ajustes** con el archivo (y el Client ID, si aplica) ya preconfigurado.
  2. Pulsa **Conectar con Google** e inicia sesión con tu cuenta Gmail.
  3. LotoControl descargará automáticamente los boletos compartidos en tu dispositivo.
- **Opción manual (sin enlace):**
  1. Abre **Ajustes → Sincronización Compartida (Google Drive)** y pulsa **Conectar con Google**.
  2. Pulsa **Buscar archivos compartidos conmigo** y haz clic en **Vincular** sobre `lotocontrol-compartidos.json` (o pega directamente el enlace/ID de Google Drive).
  3. Pulsa **Sincronizar ahora**.

Una vez vinculado, puedes filtrar tus boletos por **Todos**, **Compartidos** o **Privados** en la pantalla **Mis Boletos**, y pulsar el botón **Sincronizar** en la cabecera en cualquier momento.

---

## 4. Ediciones simultáneas, fotos y borrados

- **Resolución de conflictos (Last-Write-Wins):** cada boleto incluye su marca temporal `updatedAt`. Cuando dos usuarios editan el mismo boleto compartido, al sincronizar prevalece la modificación más reciente.
- **Protección contra sobrescrituras concurrentes:** antes de subir cambios, LotoControl comprueba la versión del archivo en Google Drive. Si otro miembro subió cambios mientras tanto, descarga automáticamente la versión nueva, vuelve a fusionar los boletos y reintenta la subida sin perder datos.
- **Sincronización automática y manual:** además del botón manual *Sincronizar*, cuando la sesión está activa LotoControl sincroniza automáticamente unos segundos después de modificar un boleto compartido, al volver a la pestaña de la app o al recuperar la conexión a internet.
- **Fotos de boletos compartidos:** puedes activar o desactivar *Incluir fotos de boletos compartidos (≤ 500 KB)*. Cada foto comprimida de hasta **500 KB** se adjunta al archivo común y se guarda en IndexedDB en el dispositivo del otro usuario. Las fotos mayores de 500 KB se omiten (y si el documento supera **8 MB**, se recortan primero las fotos más antiguas para garantizar que los datos de todos los boletos se sincronicen siempre).
- **Borrados y descompartidos (*tombstones*):** al eliminar un boleto compartido o desmarcar la opción *Compartido*, se registra una marca de borrado (*tombstone*) con fecha. Así el resto del grupo retira ese boleto de su lista al sincronizar en lugar de volver a subirlo. Las marcas de borrado se limpian automáticamente pasados **90 días**; si vuelves a compartir un boleto con el mismo ID, la marca se elimina y vuelve a sincronizarse.
