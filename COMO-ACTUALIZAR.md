# Cómo se actualiza el sistema en la nube

La publicación es automática: cada vez que cambia el repositorio de GitHub, Render publica la versión nueva (el sistema se interrumpe unos instantes).

## Con la conversación de Claude (sin instalar nada)
1. Pide el cambio en la conversación. Claude te entrega un ZIP con la versión nueva.
2. **Antes de subirlo, descarga un respaldo completo** del sistema (botón Respaldo > Respaldo completo del servidor).
3. Descomprime el ZIP. En GitHub abre el repositorio, pulsa Add file > Upload files y arrastra el contenido (los archivos y las carpetas). Los archivos con el mismo nombre se reemplazan.
4. Pulsa Commit changes. En Render, en la pestaña Events de tu servicio, verás la publicación nueva; cuando diga Live, recarga el sistema con Ctrl + F5.

## Con Claude Code (enlazado a tu repositorio)
Claude Code trabaja directamente en la carpeta del repositorio en tu computadora: edita, prueba y sube los cambios a GitHub; Render los publica solo. Los pasos están en la conversación.

## Si algo sale mal
En Render > Events puedes volver a publicar una versión anterior (Rollback). Los datos no se tocan: viven en el disco del servicio.
