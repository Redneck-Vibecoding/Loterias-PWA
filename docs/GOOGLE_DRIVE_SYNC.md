# Sincronización de boletos compartidos con Google Drive

LotoControl permite compartir boletos de lotería entre **2 o más usuarios** (peñas, pareja, familia o amigos) utilizando un único archivo JSON alojado en **Google Drive**, sin servidores intermedios ni cuotas externas.

---

## 1. Privacidad y modelo de seguridad

LotoControl está diseñado bajo el principio de **mínimo privilegio** y almacenamiento local por defecto:

- **Privado por defecto:** todos tus boletos y fotos se guardan en el almacenamiento local de tu dispositivo (IndexedDB). Ningún boleto sale de tu navegador salvo que lo marques explícitamente como compartido.
- **Solo se sincronizan los boletos compartidos:** únicamente los boletos con la opción **«Compartir boleto en grupo (Google Drive)»** activada se incluyen en el archivo compartido. Puedes desactivarla en cualquier momento para devolver ese boleto a modo privado (se retirará del archivo común en la siguiente sincronización).
- **Permiso mínimo `drive.file` (acceso nulo al resto de tu Drive):** LotoControl solicita exclusivamente el ámbito OAuth `https://www.googleapis.com/auth/drive.file` (junto con correo y nombre básicos para identificar quién edita cada boleto). Con `drive.file`, Google impide técnicamente que la aplicación lea, liste o modifique cualquier otro archivo de tu Google Drive: solo puede acceder a archivos creados por la propia app o a los archivos que tú selecciones explícitamente una vez en **Google Picker**.
- **Tokens OAuth solo en memoria:** el token de acceso de Google nunca se guarda en `sessionStorage`, `localStorage`, cookies ni IndexedDB. Vive únicamente en memoria RAM mientras la pestaña o PWA permanece abierta (y se limpia cualquier resto heredado de almacenamiento del navegador). Al abrir la app con un archivo vinculado y sin sesión activa, puedes reconectar y sincronizar en un toque desde la ventana emergente de inicio (desactivable por dispositivo en **Ajustes → Aviso de reconexión al iniciar la app**) o desde el botón rápido en la pestaña **Inicio**; al pulsar **Cerrar sesión**, el token se revoca en Google.
- **Confirmación explícita en enlaces de invitación (`?driveFileId=...`):** al abrir un enlace de invitación, LotoControl limpia de inmediato los parámetros de la URL y muestra un panel de confirmación con el ID de archivo (y el Client ID, si corresponde) y avisos explícitos si sustituiría tu configuración actual. Nada se vincula ni se sobrescribe hasta que pulses **Aceptar y vincular**; además, si la app incluye un Client ID integrado (`NUXT_PUBLIC_GOOGLE_CLIENT_ID`), un enlace externo no puede sustituirlo.
- **Validación estricta de imágenes rasterizadas:** tanto las fotos sincronizadas en Google Drive como las importadas en copias de seguridad o mostradas en el visor se validan estrictamente para aceptar únicamente `data:image/jpeg`, `data:image/png` o `data:image/webp` en Base64 (se rechazan SVG, HTML, URLs externas, `javascript:` o `blob:`).
- **Copias de seguridad validadas y cifrado opcional AES-256-GCM:** al importar copias de seguridad JSON en **Ajustes**, todos los boletos y ajustes pasan por un saneado estricto por lista blanca (inmune a contaminación de prototipos y registros malformados). Además, al exportar copias de seguridad locales puedes protegerlas opcionalmente con contraseña mediante **AES-256-GCM** (con derivación de clave **PBKDF2-SHA256**, 150.000 iteraciones, sal de 16 bytes e IV de 12 bytes) directamente en tu navegador.
- **Desvincular o limpiar datos locales no borra el grupo:** pulsar *Desvincular archivo* mantiene intactos tus boletos locales, y *Borrar todos los boletos* en **Ajustes** limpia únicamente tu base de datos local sin eliminar el archivo compartido en Google Drive.

---

## 2. Configuración única en Google Cloud Console (5 pasos)

Para habilitar el inicio de sesión seguro con `drive.file` y la selección de archivos con **Google Picker**, solo es necesario configurar un proyecto gratuito en Google Cloud una vez:

1. **Crea un proyecto y activa las APIs necesarias:**
   - Entra en [Google Cloud Console](https://console.cloud.google.com/), crea un proyecto nuevo (por ejemplo, `LotoControl`) y activa **ambas** APIs en *APIs y servicios → Biblioteca*:
     - **Google Drive API**
     - **Google Picker API**
2. **Configura la Pantalla de consentimiento OAuth:**
   - Ve a *APIs y servicios → Pantalla de consentimiento OAuth* y selecciona tipo **Externo**.
   - Mantén la app en estado **Pruebas (Testing)** — no hace falta pasar el proceso de verificación de Google.
   - En la sección **Usuarios de prueba**, añade las direcciones **Gmail** de las personas que vayan a usar el grupo (Google permite hasta 100 cuentas de prueba).
3. **Crea el ID de cliente OAuth 2.0 (Aplicación web):**
   - Ve a *APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth*.
   - Selecciona **Aplicación web**.
   - En **Orígenes de JavaScript autorizados**, añade **únicamente** tu origen de producción:
     - `https://redneck-vibecoding.github.io`
   - **Importante:** **NO añadas `http://localhost:3000` a tu Client ID de producción.** Si necesitas hacer pruebas en local, crea un proyecto o un Client ID separado exclusivamente para desarrollo.
   - **Nunca** incluyas ni compartas el *Client Secret* en la PWA ni en `.env` (el flujo GIS en navegador no lo utiliza).
4. **Crea una Clave de API (API Key) restringida para Google Picker:**
   - En el mismo proyecto de Google Cloud, ve a *APIs y servicios → Credenciales → Crear credenciales → Clave de API*.
   - Edita la clave creada y aplica **ambas restricciones obligatorias**:
     - **Restricciones de aplicación → Sitios web (Referentes HTTP):** añade `https://redneck-vibecoding.github.io/*` (usa una clave independiente si pruebas en local).
     - **Restricciones de API → Restringir clave:** selecciona estrictamente **Google Picker API**.
   - *Nota:* esta clave (`AIza...`) está diseñada para usarse en el navegador y queda protegida por la restricción de referente HTTP y el límite exclusivo a Google Picker API. LotoControl obtiene automáticamente el *App ID* numérico de Google Picker a partir del prefijo numérico de tu Client ID.
5. **Configura ambas credenciales en LotoControl:**
   - **Opción A (por dispositivo):** pega el **Client ID** (`*.apps.googleusercontent.com`) y la **Google Picker API Key** (`AIza...`) en **Ajustes → Sincronización Compartida (Google Drive)** y pulsa **Guardar Client ID** y **Guardar API Key**.
   - **Opción B (para todo el despliegue):** define las variables de repositorio `NUXT_PUBLIC_GOOGLE_CLIENT_ID` y `NUXT_PUBLIC_GOOGLE_API_KEY` en **GitHub Actions** (Settings → Secrets and variables → Actions → *Variables*) o en tu archivo `.env` local para que todos los usuarios dispongan ya de la configuración integrada.

---

## 3. Flujo de uso (Usuario A y Usuario B)

### Usuario A (creador del grupo)

1. Abre **Ajustes → Sincronización Compartida (Google Drive)**.
2. Si no está preconfigurado en la app, guarda tu **Client ID** (la **Google Picker API Key** es opcional para el creador del archivo, aunque recomendable si el despliegue se comparte con otros usuarios).
3. Pulsa **Conectar con Google** e inicia sesión con tu cuenta Gmail concediendo el permiso mínimo `drive.file`.
4. Pulsa **Crear archivo compartido en mi Drive** (se creará `lotocontrol-compartidos.json`, automáticamente autorizado para LotoControl al haber sido creado por la propia app).
5. En el bloque **Invitar colaborador por Gmail**, escribe el correo Gmail del Usuario B y pulsa **Invitar como Editor**.
   - *(Recuerda que el correo del Usuario B también debe figurar en **Usuarios de prueba** en Google Cloud si la app está en modo Pruebas).*
6. Pulsa **Compartir enlace de invitación** y envía el enlace al Usuario B (por WhatsApp, Telegram, correo, etc.).
7. Al crear o editar un boleto en **Mis Boletos**, activa **Compartir boleto en grupo (Google Drive)** y guarda.

### Usuario B (miembro invitado)

Debido al permiso mínimo seguro `drive.file`, LotoControl no puede leer ningún archivo compartido hasta que el Usuario B lo seleccione **una única vez** en Google Picker en su cuenta.

- **Opción rápida (con enlace de invitación):**
  1. Abre el enlace de invitación recibido del Usuario A. LotoControl retirará los parámetros de la URL y mostrará el panel **Invitación de grupo pendiente de confirmar**.
  2. Revisa el ID de archivo (y el Client ID, si el enlace incluye uno) y pulsa **Aceptar y vincular**.
  3. Asegúrate de tener configurada la **Google Picker API Key** (si no viene integrada en la app) y pulsa **Conectar con Google**.
  4. Al intentar la primera sincronización bajo `drive.file`, aparecerá el aviso **Autorización única necesaria con Google Picker**. Pulsa **Autorizar archivo con Google Picker**, elige `lotocontrol-compartidos.json` en la ventana oficial de Google (pestaña *Compartido conmigo*) y confirma.
  5. Google concederá permiso a LotoControl estrictamente sobre ese archivo y los boletos compartidos se descargarán automáticamente.
- **Opción directa con Google Picker (sin enlace de invitación):**
  1. Abre **Ajustes → Sincronización Compartida (Google Drive)** y pulsa **Conectar con Google**.
  2. Pulsa **Seleccionar archivo con Google Picker** y elige `lotocontrol-compartidos.json`.
  3. LotoControl autorizará, vinculará y sincronizará el archivo en un solo paso.
- **Archivos ya autorizados o enlace manual:**
  - El botón **Buscar archivos ya autorizados** lista únicamente archivos creados por LotoControl o ya seleccionados anteriormente en Google Picker.
  - Si pegas manualmente un enlace o ID de Google Drive de un archivo aún no autorizado, LotoControl te indicará que completes la selección única mediante Google Picker.

Una vez vinculado y autorizado, puedes filtrar tus boletos por **Todos**, **Compartidos** o **Privados** en **Mis Boletos**, y pulsar **Sincronizar** en la cabecera en cualquier momento.

---

## 4. Ediciones simultáneas, fotos y borrados

- **Resolución de conflictos (Last-Write-Wins):** cada boleto incluye su marca temporal `updatedAt`. Cuando dos usuarios editan el mismo boleto compartido, al sincronizar prevalece la modificación más reciente.
- **Protección contra sobrescrituras concurrentes:** antes de subir cambios, LotoControl comprueba la versión del archivo en Google Drive. Si otro miembro subió cambios mientras tanto, descarga automáticamente la versión nueva, vuelve a fusionar los boletos y reintenta la subida sin perder datos.
- **Sincronización automática y manual:** además del botón manual *Sincronizar*, mientras la sesión en memoria está activa LotoControl sincroniza automáticamente unos segundos después de modificar un boleto compartido, al volver a la pestaña de la app o al recuperar la conexión a internet.
- **Fotos de boletos compartidos:** puedes activar o desactivar *Incluir fotos de boletos compartidos (≤ 500 KB)*. Cada foto rasterizada válida (`JPEG`, `PNG` o `WebP`) comprimida de hasta **500 KB** se adjunta al archivo común y se guarda en IndexedDB en el dispositivo del otro usuario. Las fotos mayores de 500 KB o con formato no permitido se omiten (y si el documento supera **8 MB**, se recortan primero las fotos más antiguas para garantizar que los datos de todos los boletos se sincronicen siempre).
- **Borrados y descompartidos (*tombstones*):** al eliminar un boleto compartido o desmarcar la opción *Compartido*, se registra una marca de borrado (*tombstone*) con fecha. Así el resto del grupo retira ese boleto de su lista al sincronizar en lugar de volver a subirlo. Las marcas de borrado se limpian automáticamente pasados **90 días**; si vuelves a compartir un boleto con el mismo ID, la marca se elimina y vuelve a sincronizarse.
