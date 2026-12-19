# Pruebas automáticas

Escritas con Python + Playwright (Chromium) contra el servidor real en una carpeta temporal. Se escribieron en Linux: las rutas `/tmp/...` y el nombre del proceso deben adaptarse en Windows (Claude Code puede hacerlo).

Antes de las pruebas: copiar el repositorio a una carpeta temporal (`/tmp/nb`), instalar `playwright` para Python (`pip install playwright` y `playwright install chromium`) y tener Node.js 22.13 o más nuevo.

- `test_nube.py` · permisos por rol, sesiones, bloqueos, respaldo ZIP y bitácora (76 comprobaciones).
- `test_nube_web.py` · configuración inicial, usuarios, roles, cambio de contraseña y respaldo desde la pantalla (35).
- `test_na.py` · nómina administrativa y estado de cuenta final (54).
- `test_rec.py` · recibos de nómina docente y administrativa (23).
- `test_dx.py` · expediente del docente y archivos confidenciales (42).
- `test_perm.py` · usuarios, módulos y privilegios: pantalla de usuarios, permisos del servidor por usuario y lo que ve cada uno (66).

- `test_alumnos.py` · portal del alumno: accesos por lotes, aislamiento de datos por registro, cambio obligatorio de contraseña y la pantalla del alumno (56).
- `test_acceso_ficha.py` · usuario y contraseña inicial del alumno en su ficha: cifrado, bitácora, permisos, restablecer y hoja de acceso (24).
- `test_portal_cred.py` · credencial digital y recibos descargables en el portal del alumno (19).
- `test_constancias.py` · constancia simple y con promedio, QR hacia la plataforma y verificación pública sin inicio de sesión, con verificación manual (47).
- `test_borrados.py` · borrados con autorización del encargado (contraseña o aprobación), notificaciones, vencimiento y eliminación de constancias (64). Tarda unos 40 segundos por una espera que comprueba que cada autorización sirve para una sola acción.
- `test_planeacion.py` · planeación y puntos de evaluación del docente, privacidad entre docentes, calendario escolar y que no haya identificadores repetidos (33).
- `test_revision.py` · resumen del plan de estudios, quitar materias (una, varias y con autorización) y revisión de planeaciones por el encargado (38).
- `test_carga_json.py` · carga del plan y los contenidos desde el archivo .json (con y sin materias ya cargadas) (26). Usa el archivo de Pedagogía de `/mnt/user-data/uploads` o de `outputs`; adáptalo a tu ruta.
- `test_precarga.py` · precarga automática de los planes de estudio (Pedagogía, Derecho, Psicología…) al arrancar: una sola vez, sin pisar lo existente; incluye las migraciones de Psicología (9 cuatrimestres) de Administración (personal y compras) y de claves de Enfermería (49).
- `test_historial.py` · calificaciones anteriores por alumno y por CSV, sin cobros de extraordinario, periodos y permisos (32).
- `test_boleta_qr.py` · QR de la boleta: verificación pública, PDF, lectura con cámara (necesita `opencv-python` y `numpy`) y verificación dentro de la aplicación (28).
- `test_solicitudes.py` · solicitudes del alumno (justificante, boleta, constancia), atención de Control escolar, notificaciones del alumno, QR del justificante y privacidad (59).
- `test_fusion.py` · fusión de grupos de dos licenciaturas: calendario, docente, calificaciones por plan, portal y Control escolar (30).
- `test_credencial_pvc.py` · credencial vertical CR80 para PVC (diseño A): tamaños de página (54 × 85.6, con sangrado y carta), datos, solo QR, cargo de $80 y reposición, validez al dar de baja y reincorporar (verificación pública y en pantalla) y sin credenciales de Acuerdo 286 (33). Usa un registro de dibujo en lugar de jsPDF y deja imágenes en `/tmp/cpvc_*.png`.
- `test_asistencia_personal.py` · asistencia del personal con reloj checador: configuración, carga de CSV (dos formatos), reglas de administrativos (faltas y retardos) y docentes (minutos), justificaciones, checada manual, nómina, recibos y permisos del servidor (41). Usa octubre de 2026 para no depender de la fecha de hoy. Incluye los sábados sin clase del calendario (50).
- `test_buscador_y_dias_admin.py` · buscador del panel principal (alumnos y funciones, permisos, teclado) y días de los administrativos: días de la semana, marca día por día, «Se presentó» masivo y descuento en la nómina (53).
- `test_calendario_eventos.py` · calendario de eventos: carga manual (crear, editar, eliminar, varios días), validaciones, lectura para todos (alumno, docente, caja, personal), escritura solo con permiso, portal del alumno, buscador y actualización en vivo (60).
- `test_calendario_automatico.py` · fechas automáticas del calendario: evaluaciones y plazos de captura (según Control escolar, con prórroga y agrupación), días de pago del 15 al 30 de cada mes y sus ajustes, y qué ve cada rol (alumno, docente, caja, personal) (48).
- `test_plan_nuevo.py` · crear planes nuevos (diálogo y archivos), que aparezcan en todos los módulos y sesiones, plan predeterminado que no llegaba y permisos (31).
- `test_resguardos.py` · títulos en resguardo: registro, edición, entrega, acuses en PDF, filtros, CSV, permisos y autorización para quitar (47).
- `test_resguardo_externos.py` · títulos en resguardo de personas externas (no alumnos), acuse de entrega sin registro previo con escaneos del documento y del acta firmada, filtros, CSV y permisos (44).
- `test_resguardo_docs.py` · varios documentos por registro de resguardo: título electrónico, certificado total y otros opcionales; alta, reemplazo, baja, acuses y permisos (26).
- `test_pase_de_lista.py` · pase de lista del docente en celular: lista de asignaturas, marcas con un toque, guardado con el mismo formato, cola sin internet y envío al volver la conexión, permisos y atajo de la app instalada (34).
- `test_psicologia_2009.py` · plan de Psicología 2009 (42 asignaturas en 9 cuatrimestres): estructura, seriación y carga real en la plataforma sin tocar el plan anterior (11).
- `test_psicologia_2009_contenido.py` · el plan Psicología 2009 con contenido: 42 asignaturas con contenido, 8 unidades en las 37 nuevas, 4 secciones, evaluación = 100 % y carga completa desde la plataforma (18).
- `test_foto_credencial.py` · fotografía del alumno para la credencial: recorte 300×396 centrado en el rostro, fondo claro, descentrada/pequeña/horizontal, fondo con objetos (solo recorta y avisa), sin ajuste, formulario de alumno e inscripción (20).
- `test_foto_como_imagen.py` · los documentos de inscripción (incluida la fotografía tamaño infantil) aceptan JPG/PNG además de PDF: ficha del alumno e inscripción, tipo y tamaño (11).
- `test_materia_por_grupo.py` · una misma asignatura en el calendario para dos grupos del mismo plan con docentes distintos: lista de grupos, alumnos por grupo, sin falso choque, choque real si es el mismo grupo o para todos, reinscripción, PDF y grupo borrado (16).
- `test_marca_agua.py` · marca de agua del logotipo en los PDF: en cada página, centrada, tenue, en A4/carta/horizontal; sin marca en tickets, credenciales y hojas de acceso (11).
- `test_pasar_alumnos.py` · pasar varios alumnos de un plan a otro (usa el plan Psicología 2009 real): lista solo activos, equivalencias por nombre, motivo obligatorio, grupos, movimientos, calificaciones intactas, bloqueos y permisos, y pasar también las calificaciones para poder eliminar el plan de origen (33).
- `test_eliminar_plan.py` · eliminar un plan de estudios: se bloquea si tiene registros, confirmación por nombre, borra catálogo y contenidos, planes de fábrica no reaparecen y la lista de eliminados se conserva en otros guardados (21).
- `test_resguardos_zip.py` · carga de escaneos de resguardo desde un ZIP: asignación por matrícula, nombre y palabra, reemplazo, registros nuevos y permisos (33).
- `test_cert_resguardo.py` · certificados en resguardo de Acuerdo 286: registro, certificado ya cargado, entrega, acuses, ZIP, permisos del módulo y autorización para quitar (37).
- `test_cobranza.py` · avisos de adeudo y bloqueo por falta de pago: cálculo de colegiaturas vencidas, tres avisos, abonos, bloqueo, mensaje al iniciar sesión, desbloqueo, pausas, exenciones y permisos (56). Usa un reloj simulado (`LF_RELOJ_ARCHIVO`).
- `test_renombrar_plan.py` · cambio de nombre de un plan: actualiza todos los registros, mueve el catálogo, no reaparece el nombre anterior, alias en importaciones y precarga, volver al nombre original y permisos (31).
- `test_tarifas.py` · tarifa por hora de los docentes: general, por plan, por docente y por asignatura en un mes, nóminas pagadas, recibo, renombrar un plan y permisos (29).
- `test_finanzas.py` · módulo Finanzas: tarjeta del panel, secciones (pagos, verificación, nómina docente y administrativa), acceso según permisos, título y nombres en Usuarios y permisos, y pasar también las calificaciones para poder eliminar el plan de origen (33).
- `test_cuatrimestres.py` · cuatrimestres de cada plan: cambio desde Plan de estudios y desde Costos y planes, medios cuatrimestres, mínimo por grupos y asignaturas, aviso del efecto, recálculo de cobros y permisos (31).
- `test_almacenamiento.py` · aviso de disco temporal y recordatorio de respaldo (18).
- `test_actualizacion.py` · reiniciar el servidor con los mismos datos no borra nada (8).
- `test_respaldo_boton.py` · botón de respaldo arriba a la derecha: posición, insignia roja/amarilla, tiempos, celular y permisos (23).
- `test_iconos.py` · iconos de las tarjetas del panel: uno por opción, distintos, decorativos, modo oscuro, celular y otros roles (11).
- `test_notificaciones.py` · campana de notificaciones: administrador, personal por permiso, docente (calificaciones y planeaciones), alumno (solicitudes y avisos), leídas, navegación y celular (39).
- `test_doctorado.py` · carga del Doctorado: duración de 5 cuatrimestres, aviso al cargar, precarga del servidor que no pisa duraciones, cobros sin costo (13).
- `test_contratos.py` · contratos de docentes por honorarios: dialogo, meses de servicio, folios, texto del PDF, firma, cancelación, datos fiscales y permisos (44).
- `test_firma_contrato.py` · firma electrónica en pantalla táctil, fotos de la INE, PDF firmado con anexo, bloqueo y permisos (36).
- `test_foto_docente.py` · foto del rostro del docente: cámara, expediente, Mi perfil, seguridad del servicio y credencial de docentes (34).
- `test_ficha_firma.py` · ficha de inscripción con firma electrónica: firmas del alumno o tutor y de Control escolar, PDF firmado, lista, campana y permisos (34).
- `test_a286_planes.py` · Acuerdo 286: plan mensual y Plan Express, liquidación con certificado disponible, cobro desde Finanzas, servicio de pagos y permisos (50).
- `test_respaldos_motor.js` · motor de respaldos: firma AWS oficial, ZIP, daños, cifrado, almacenamiento y correo simulados, programación (23). `test_respaldos_api.py` · API con destinos simulados, restauración real con `restaurar.js`, daños, retención y programación automática (43; usa `fake_destinos.js`). `test_respaldos_ui.py` · pantalla Respaldos y seguridad (21).
- `test_pagos_anteriores.py` · cargar pagos anteriores de colegiaturas, inscripción y reinscripciones: por alumno y por archivo CSV, fechas, folios, validaciones, duplicados, alumnos nuevos, beca y monto que paga, buscador y permisos (84).
- `test_evaluacion_docente.py` · evaluación docente por los alumnos: disponibilidad desde la evaluación de la asignatura, validaciones, anonimato, una sola vez, formulario, resultados de Control escolar, ajustes, buscador y permisos (80).
- `test_recargos.py` · recargos por mora y descuento por pronto pago: ajustes, aplicación por lote, cancelación, mismo cálculo en pantalla y servidor, validación, permisos y portal del alumno (62).
- `test_practicas_egresados_911.py` · servicio social y prácticas (horas, liberación, solo lectura, portal del alumno), seguimiento de egresados y estadística 911 con exportación (75).
- `test_pwa.py` · app instalable: manifest, iconos, service worker, caché solo del cascarón y datos siempre desde el servidor (22).
- `test_proveedores.py` · proveedores, cuentas por pagar y gastos fijos: validación, permisos, pendientes que no restan del corte, pago y vencidos (60).
- `test_buzon.py` · buzón de quejas y sugerencias: envío con nombre o anónimo con folio, atención de Control escolar, permisos y anonimato (73).
- `test_historial_qr.py` · QR del historial académico: verificación pública (sin sesión), páginas, código alterado, correcciones posteriores, PDF con su QR legible con cámara, historial largo y verificación dentro de la aplicación (30).
- `test_biblioteca_inventario.py` · biblioteca (catálogo, préstamos, límites, renovación, devolución, vencidos y multa estimada), inventario de bienes, permisos y portal del alumno (88).
- `test_estado_sistema.py` · tarjeta «Estado del sistema» (disco, respaldos, copia externa, cifrado) y permisos de admin (28).
- `test_tablero.py` · tablero de dirección con fecha fija del navegador, incluida la sección de reinscripción (36).
- `test_comunicados.py` · comunicados generales: destinatarios, vigencia, confirmación de lectura, permisos y portales (65).
- `test_doctorado_costo_aviso.py` · costos del Doctorado ($2,000 de colegiatura; $1,000 de inscripción y reinscripción; migración única que respeta costos ya definidos y planes renombrados) y contenido del aviso de privacidad público conforme a la ley de 2025 (28).
- `test_reinscripcion.py` · reinscripción en línea: configuración, ventana de fechas, revisión de adeudo, respuesta del alumno, avisos de apertura y recordatorios, asignación a grupos, baja desde la lista, permisos, cascada y pantallas (80).
- `test_certificado_parcial.py` · certificado parcial de estudios: solo aprobadas, QR tipo `k`, verificación pública y en la app, PDF con QR legible, alumno sin aprobadas (28).
- `test_portal_resumen.py` · portal del alumno: tarjetas de resumen (cuatrimestre, promedio, avisos; sin avance de pagos), menú fijo de secciones, desplazamiento y que no se dupliquen al repintar (22).
- `test_beca_desde.py` · beca que entra a medio ciclo: mes de inicio (`beca.desde`), colegiaturas anteriores completas, monto sugerido con beca, selectores `bDes`/`hcBecaDes`, columna `beca_desde` en CSV de pagos anteriores y alta masiva, y el cálculo del servidor (27).
- `test_contacto_alumno.py` · celular (10 dígitos) y correo obligatorios en el primer acceso del alumno, confirmación de WhatsApp, validación en `/api/cambiar-clave`, `/api/contacto` para alumnos que ya cambiaron su contraseña sin contacto, y bloqueo de datos hasta guardarlo (33). Las demás pruebas arrancan con `LF_SIN_CONTACTO=1` para que sus alumnos de ejemplo no tengan que capturar contacto.
- `test_descuento_recomendacion.py` · descuento al pagar por recomendar a un alumno de nuevo ingreso: validaciones, un solo descuento por alumno recomendado, tope del cargo pendiente, recibo, ingresos solo en efectivo y cancelación desde Recargos y pronto pago (24).
- `test_calendario_siguiente.py` · al cerrar el periodo se cargan en el calendario nuevo las asignaturas del cuatrimestre que sigue (bloque, docente, horario y aula copiados si ya se impartieron; el resto en 2 bloques), botón manual idempotente, y el PDF del calendario (grupos, docentes, evaluaciones; descargar y compartir) (34).
- `test_titulacion_docs.py` · documentos que pide cada grado en Titulaciones por experiencia laboral (INE, acta, CURP; certificado de prepa en licenciatura; cédula del grado anterior en maestría y doctorado), conservación de lo ya cargado y carga real de un archivo (22).
- `test_captura_estable.py` · que lo escrito en las pantallas de calificaciones (anteriores, por grupo y del docente) no desaparezca cuando llega un cambio de datos antes de guardar (9).
- `test_pagos_quitados.py` · bitácora de pagos quitados: quién, cuándo y cuánto; solo admin; no escribible por clientes (31).
- `test_via_asesor.py` · reporte de medio por el que se enteraron y asesor de los alumnos inscritos, con filtros y CSV (13).
- `test_docente_choques_llave.py` · resultados de la evaluación para el docente (mínimo de 3 respuestas, anonimato), choques de horario y llave `evdoc.key` en el respaldo y su restauración (27).

Regla: ninguna actualización se sube a producción sin que estas pruebas pasen (salvo que el cambio no toque lo que prueban).

- test_foto_perfil.py (13): editar alumno existente y subir foto, perfil muestra la imagen (también tras recargar), imagen en Documentos entregados > Fotografías crea la foto del perfil ajustada 300x396, botón "Usar como foto del perfil".
- test_foto_fondo_rayado.py (12): fondo de rayas, persona centrada o desplazada: rostro detectado, recorte 300x396, rostro centrado, fondo claro; sin casilla solo reduce; imagen sin rostro no truena.
- test_encuesta_docente.py (91): validaciones y permisos, borrador/publicada, estructura propia, anonimato, bloqueo con respuestas, fechas fijas, plazo propio, docente, constructor en pantalla (vista previa, publicar, duplicar, eliminar) y formulario del alumno.
- test_accesos_docentes_masivo.py (16): selección de docentes, claves nuevas que sí entran y anteriores que dejan de funcionar, CSV con contraseñas y CSV de usuarios sin contraseñas.

- `test_horarios_excel.py` (38): plantilla xlsx (hojas, listas, validaciones, formato condicional, fórmula de aviso con LibreOffice), importación, choques de docente, errores y permisos. Puerto 3228.
- `test_asignatura_otro_cuatrimestre.py` (24): asignatura tomada de otro cuatrimestre (formulario y Excel), plan intacto. Puerto 3229.
- `test_credencial_docente.py` (14): botones de credencial en Docentes, PDF frente/reverso, aviso sin foto, masivo. Puerto 3230.
