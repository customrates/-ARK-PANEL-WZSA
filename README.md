# ARK PANEL · WZSA ALEMÁN

Panel estático para GitHub Pages con un backend privado en Vercel.

## Cómo funciona
- GitHub Pages publica `index.html`.
- Vercel ejecuta `api/nitrado.js`; GitHub Pages por sí solo no ejecuta código de servidor.
- El token de Nitrado y la contraseña privada se guardan como variables de entorno en Vercel, nunca en el HTML.

## Preparar el backend
1. Importa este mismo repositorio en Vercel.
2. En Vercel → Project → Settings → Environment Variables, crea:
   - `NITRADO_TOKEN`: tu token de API de Nitrado. No lo pegues en GitHub ni en el chat.
   - `NITRADO_SERVICE_ID`: ID numérico del servicio de Nitrado.
   - `PANEL_PASSWORD`: contraseña larga y única para el panel.
3. Guarda las variables y haz Deploy o Redeploy.
4. Copia el dominio de Vercel, por ejemplo `https://tu-proyecto.vercel.app`.
5. En la página de GitHub Pages, introduce ese dominio y el valor de `PANEL_PASSWORD` en el bloque de conexión.

## Publicar GitHub Pages
En GitHub → Settings → Pages, selecciona Deploy from a branch, rama `main` y carpeta `/(root)`.

## Uso
1. Conecta el backend y prueba el estado del servidor.
2. Usa los marcadores o explora carpetas para encontrar las rutas reales de `GameUserSettings.ini` y `Game.ini`.
3. Carga el archivo actual antes de editarlo.
4. Genera y revisa la vista previa. Al guardar, el panel intenta crear primero una copia `.bak` y luego sube el archivo actualizado.
5. Reinicia el servidor solo cuando hayas revisado los cambios.

## Importante
La ruta y compatibilidad de cada ajuste dependen de la versión de ARK Mobile y de cómo Nitrado exponga ese servidor. El panel no puede garantizar que el juego acepte todas las claves. Prueba los cambios y conserva los respaldos. No compartas tu token ni la contraseña del panel.
