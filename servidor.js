'use strict';
/* ===========================================================================
   Sistema escolar Universidad Lafragua · versión para la NUBE
   Servidor Node.js sin dependencias: base SQLite, usuarios y sesiones propios,
   permisos por rol en el servidor, respaldos y cabeceras de seguridad.
   Requiere Node.js 22.13 o más nuevo y un disco persistente (DATA_DIR).
   =========================================================================== */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), https = require('https'), zlib = require('zlib');
let DatabaseSync;
try { ({ DatabaseSync } = require('node:sqlite')); }
catch (e) { console.error('Este programa necesita Node.js 22.13 o más nuevo.'); process.exit(1); }

const ENV = process.env, RAIZ = __dirname;
const PUERTO = parseInt(ENV.PORT || '3000', 10);
const DATOS = ENV.DATA_DIR ? path.resolve(ENV.DATA_DIR) : path.join(RAIZ, 'datos');
const ARCH = path.join(DATOS, 'archivos'), RESP = path.join(DATOS, 'respaldos'), TMP = path.join(DATOS, 'tmp'), PUB = path.join(RAIZ, 'publico');
const URL_PUBLICA = ENV.LF_URL_PUBLICA || '';
const CONFIAR_PROXY = ENV.LF_TRUST_PROXY !== '0';
const COOKIE_SEGURA = ENV.LF_COOKIE_SECURE === '1';
const PERMITIR_RECUPERACION = ENV.LF_PERMITIR_RECUPERACION === '1';
const CONSERVAR = parseInt(ENV.LF_RESPALDOS_CONSERVAR || '14', 10);
const IDLE_MS = 12 * 3600 * 1000, ABS_MS = 7 * 24 * 3600 * 1000;
[DATOS, ARCH, RESP, TMP].forEach(d => fs.mkdirSync(d, { recursive: true }));

const db = new DatabaseSync(path.join(DATOS, 'lafragua.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
db.exec(`
CREATE TABLE IF NOT EXISTS docs (coleccion TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, actualizado INTEGER NOT NULL, PRIMARY KEY (coleccion, id));
CREATE TABLE IF NOT EXISTS archivos (id TEXT PRIMARY KEY, nombre TEXT, tipo TEXT, tamano INTEGER, creado INTEGER);
CREATE TABLE IF NOT EXISTS usuarios (u TEXT PRIMARY KEY, nombre TEXT NOT NULL, rol TEXT NOT NULL, doc TEXT, salt TEXT NOT NULL, hash TEXT NOT NULL, creado INTEGER NOT NULL, modulos TEXT, alumno TEXT, forzar INTEGER NOT NULL DEFAULT 0, temporal TEXT);
CREATE TABLE IF NOT EXISTS sesiones (token TEXT PRIMARY KEY, u TEXT NOT NULL, creado INTEGER NOT NULL, expira INTEGER NOT NULL, ultimo INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, fecha INTEGER NOT NULL, u TEXT, ip TEXT, accion TEXT NOT NULL, detalle TEXT);
`);
try { db.exec('ALTER TABLE archivos ADD COLUMN privado INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* la columna ya existe */ }
try { db.exec('ALTER TABLE archivos ADD COLUMN dueno TEXT'); } catch (e) { /* la columna ya existe */ }
try { db.exec('ALTER TABLE archivos ADD COLUMN cat TEXT'); } catch (e) { /* la columna ya existe */ }
try { db.exec('ALTER TABLE usuarios ADD COLUMN modulos TEXT'); } catch (e) { /* la columna ya existe */ }
try { db.exec('ALTER TABLE usuarios ADD COLUMN temporal TEXT'); } catch (e) { /* la columna ya existe */ }
try { db.exec('ALTER TABLE usuarios ADD COLUMN alumno TEXT'); } catch (e) { /* la columna ya existe */ }
try { db.exec('ALTER TABLE usuarios ADD COLUMN forzar INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* la columna ya existe */ }
for (const c of ['totp TEXT', 'totp_resp TEXT', 'totp_ult INTEGER']) { try { db.exec('ALTER TABLE usuarios ADD COLUMN ' + c); } catch (e) { /* la columna ya existe */ } }
db.exec(`CREATE TABLE IF NOT EXISTS borrados (id TEXT PRIMARY KEY, u TEXT NOT NULL, nombre TEXT, creado INTEGER NOT NULL, estado TEXT NOT NULL, via TEXT, descripcion TEXT NOT NULL, detalle TEXT, resuelto_por TEXT, resuelto INTEGER, motivo TEXT, expira INTEGER, ops TEXT)`);
db.exec('CREATE INDEX IF NOT EXISTS ix_borrados_estado ON borrados (estado, creado)');
const q = {
  lista: db.prepare('SELECT id, data FROM docs WHERE coleccion = ? ORDER BY id'),
  uno: db.prepare('SELECT data FROM docs WHERE coleccion = ? AND id = ?'),
  pon: db.prepare('INSERT INTO docs (coleccion, id, data, actualizado) VALUES (?, ?, ?, ?) ON CONFLICT(coleccion, id) DO UPDATE SET data = excluded.data, actualizado = excluded.actualizado'),
  borra: db.prepare('DELETE FROM docs WHERE coleccion = ? AND id = ?'),
  ponArch: db.prepare('INSERT INTO archivos (id, nombre, tipo, tamano, creado, privado, dueno, cat) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET nombre = excluded.nombre, tipo = excluded.tipo, tamano = excluded.tamano, privado = excluded.privado'),
  uArch: db.prepare('SELECT nombre, tipo, tamano, privado, dueno, cat FROM archivos WHERE id = ?'),
  bArch: db.prepare('DELETE FROM archivos WHERE id = ?'),
  todosArch: db.prepare('SELECT id, nombre, privado FROM archivos ORDER BY id'),
  cuenta: db.prepare('SELECT coleccion, COUNT(*) AS n FROM docs GROUP BY coleccion ORDER BY coleccion'),
  usr: db.prepare('SELECT * FROM usuarios WHERE u = ?'),
  usrs: db.prepare('SELECT u, nombre, rol, doc, modulos, alumno, forzar, (temporal IS NOT NULL) AS tmp, (totp IS NOT NULL) AS dos FROM usuarios ORDER BY nombre'),
  nUsr: db.prepare('SELECT COUNT(*) AS n FROM usuarios'),
  nAdm: db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin'"),
  admins: db.prepare("SELECT * FROM usuarios WHERE rol = 'admin'"),
  insUsr: db.prepare('INSERT INTO usuarios (u, nombre, rol, doc, salt, hash, creado, modulos) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(u) DO UPDATE SET nombre = excluded.nombre, rol = excluded.rol, doc = excluded.doc, salt = excluded.salt, hash = excluded.hash, modulos = excluded.modulos'),
  updUsr: db.prepare('UPDATE usuarios SET nombre = ?, rol = ?, doc = ?, modulos = ? WHERE u = ?'),
  borUsr: db.prepare('DELETE FROM usuarios WHERE u = ?'),
  insBor: db.prepare('INSERT INTO borrados (id, u, nombre, creado, estado, descripcion, detalle) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  getBor: db.prepare('SELECT * FROM borrados WHERE id = ?'),
  updBor: db.prepare('UPDATE borrados SET estado = ?, via = ?, resuelto_por = ?, resuelto = ?, motivo = ?, expira = ? WHERE id = ?'),
  opsBor: db.prepare('UPDATE borrados SET ops = ? WHERE id = ?'),
  pasaBor: db.prepare("UPDATE borrados SET estado = 'pendiente', creado = ? WHERE id = ? AND estado = 'borrador'"),
  listaBor: db.prepare("SELECT * FROM borrados WHERE estado != 'borrador' ORDER BY creado DESC LIMIT 200"),
  limpiaBor: db.prepare("DELETE FROM borrados WHERE estado = 'borrador' AND creado < ?"),
  archRef: db.prepare('SELECT 1 FROM docs WHERE data LIKE ? LIMIT 1'),
  cuentaArch: db.prepare('SELECT COUNT(*) AS n FROM archivos WHERE dueno = ? AND creado > ?'),
  setForzar: db.prepare('UPDATE usuarios SET forzar = ? WHERE u = ?'),
  setAlumno: db.prepare('UPDATE usuarios SET alumno = ? WHERE u = ?'),
  setTemporal: db.prepare('UPDATE usuarios SET temporal = ? WHERE u = ?'),
  usrDeAlumno: db.prepare("SELECT u, forzar, temporal FROM usuarios WHERE rol = 'alumno' AND alumno = ?"),
  usrAlumno: db.prepare("SELECT u, nombre, alumno FROM usuarios WHERE rol = 'alumno'"),
  insSes: db.prepare('INSERT INTO sesiones (token, u, creado, expira, ultimo) VALUES (?, ?, ?, ?, ?)'),
  getSes: db.prepare('SELECT * FROM sesiones WHERE token = ?'),
  tocaSes: db.prepare('UPDATE sesiones SET ultimo = ? WHERE token = ?'),
  borSes: db.prepare('DELETE FROM sesiones WHERE token = ?'),
  borSesU: db.prepare('DELETE FROM sesiones WHERE u = ?'),
  borSesUmenos: db.prepare('DELETE FROM sesiones WHERE u = ? AND token <> ?'),
  limpiaSes: db.prepare('DELETE FROM sesiones WHERE expira < ?'),
  audit: db.prepare('INSERT INTO auditoria (fecha, u, ip, accion, detalle) VALUES (?, ?, ?, ?, ?)'),
  auditoria: db.prepare('SELECT fecha, u, ip, accion, detalle FROM auditoria ORDER BY id DESC LIMIT 200')
};

/* ---------- Utilidades ---------- */
const hoy = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const dormir = ms => new Promise(r => setTimeout(r, ms));
const NOMBRE_OK = /^[A-Za-z0-9_.@+:~-]{1,200}$/, ID_ARCH = /^[0-9a-f]{32}$/, USUARIO_OK = /^[a-z0-9._-]{3,40}$/;
const ROLES = ['admin', 'caja', 'consulta', 'docente', 'personalizado'];   // 'alumno' solo se crea con /api/usuarios/alumnos
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const clientes = new Set();
function ipDe(req) { if (CONFIAR_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim(); return req.socket.remoteAddress || ''; }
function audita(u, req, accion, detalle) { try { q.audit.run(Date.now(), u || null, req ? ipDe(req) : null, accion, detalle ? String(detalle).slice(0, 400) : null); } catch (e) {} }
function responde(res, cod, obj) { const b = Buffer.from(JSON.stringify(obj)); res.writeHead(cod, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); res.end(b); }
function leeCuerpo(req, max) {
  return new Promise((ok, mal) => {
    const trozos = []; let n = 0;
    let cortado = false;
    req.on('data', c => { if (cortado) return; n += c.length; if (n > max) { cortado = true; trozos.length = 0; mal(Object.assign(new Error('Archivo demasiado grande'), { cod: 413 })); } else trozos.push(c); });
    req.on('end', () => ok(Buffer.concat(trozos))); req.on('error', mal);
  });
}
async function leeJSON(req, max) { try { const o = JSON.parse((await leeCuerpo(req, max || 100000)).toString('utf8') || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { if (e.cod) throw e; return {}; } }
function cookies(req) { const o = {}; String(req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); }); return o; }
const sha = t => crypto.createHash('sha256').update(t).digest('hex');

/* ---------- Contraseña inicial de los alumnos ----------
   Se guarda cifrada (AES-256-GCM, con una llave que vive solo en el disco del servidor y no entra a los respaldos)
   únicamente mientras el alumno no la cambia; al cambiarla se borra y la contraseña propia del alumno nunca se puede ver. */
const LLAVE_ARCH = path.join(DATOS, 'secreto.key');
let LLAVE = null;
function llave() {
  if (LLAVE) return LLAVE;
  if (ENV.LF_CLAVE_SECRETA && /^[0-9a-f]{64}$/i.test(ENV.LF_CLAVE_SECRETA)) { LLAVE = Buffer.from(ENV.LF_CLAVE_SECRETA, 'hex'); return LLAVE; }
  if (fs.existsSync(LLAVE_ARCH)) LLAVE = Buffer.from(fs.readFileSync(LLAVE_ARCH, 'utf8').trim(), 'hex');
  if (!LLAVE || LLAVE.length !== 32) { LLAVE = crypto.randomBytes(32); fs.writeFileSync(LLAVE_ARCH, LLAVE.toString('hex'), { mode: 0o600 }); }
  return LLAVE;
}
function cifra(txt) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', llave(), iv), ct = Buffer.concat([c.update(String(txt), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64'); }
function descifra(b64) { try { const b = Buffer.from(String(b64), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', llave(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch (e) { return null; } }

/* ---------- Contraseñas y sesiones ---------- */
function hashClave(clave, salt) { return crypto.scryptSync(String(clave), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex'); }
function hashClaveAsync(clave, salt) { return new Promise((ok, mal) => crypto.scrypt(String(clave), salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => e ? mal(e) : ok(k.toString('hex')))); }
function claveOk(clave, u) { const a = Buffer.from(hashClave(clave, u.salt), 'hex'), b = Buffer.from(u.hash, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); }
function validaClave(c, u) { if (typeof c !== 'string' || c.length < 8) return 'La contraseña debe tener al menos 8 caracteres.'; if (c.length > 200) return 'La contraseña es demasiado larga.'; if (u && c.toLowerCase() === u) return 'La contraseña no puede ser igual al usuario.'; return ''; }
function esSegura(req) { return COOKIE_SEGURA || (CONFIAR_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https'); }
function ponCookie(req, res, token, maxAge) { res.setHeader('Set-Cookie', 'lf_sid=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + maxAge + (esSegura(req) ? '; Secure' : '')); }
function nuevaSesion(req, res, u) {
  const t = crypto.randomBytes(32).toString('hex'), ahora = Date.now();
  q.insSes.run(sha(t), u, ahora, ahora + ABS_MS, ahora); ponCookie(req, res, t, Math.floor(ABS_MS / 1000)); return t;
}
function sesionDe(req) {
  const t = cookies(req).lf_sid; if (!t || !/^[0-9a-f]{64}$/.test(t)) return null;
  const s = q.getSes.get(sha(t)), ahora = Date.now(); if (!s) return null;
  if (s.expira < ahora || ahora - s.ultimo > IDLE_MS) { q.borSes.run(s.token); return null; }
  const u = q.usr.get(s.u); if (!u) { q.borSes.run(s.token); return null; }
  if (u.rol === 'alumno' && bloqueadoPorPago(u.alumno)) { q.borSes.run(s.token); return null; }
  if (ahora - s.ultimo > 60000) q.tocaSes.run(ahora, s.token);
  const modulos = parseModulos(u.modulos);
  return { u: u.u, name: u.nombre, rol: u.rol, doc: u.doc || '', modulos, perm: permisosDe(u.rol, modulos), alumno: u.alumno || '', forzar: !!u.forzar, contacto: u.rol === 'alumno' && contactoFalta(u.alumno), _token: s.token };
}
const intentos = new Map();
function limite(clave, max, ventanaMs) { const a = intentos.get(clave), ahora = Date.now(); if (!a || ahora - a.desde > ventanaMs) return false; return a.n >= max; }
function falla(clave, ventanaMs) { const a = intentos.get(clave), ahora = Date.now(); if (!a || ahora - a.desde > ventanaMs) intentos.set(clave, { n: 1, desde: ahora }); else a.n++; }
setInterval(() => { const ahora = Date.now(); intentos.forEach((v, k) => { if (ahora - v.desde > 3600000) intentos.delete(k); }); q.limpiaSes.run(ahora); }, 600000).unref();
/* Datos de contacto del alumno: celular de 10 dígitos (con WhatsApp) y correo. Sin ellos no entra al portal (se piden en el primer ingreso). */
const MAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const telDiez = t => { let d = String(t || '').replace(/\D/g, ''); if (d.length === 13 && d.startsWith('521')) d = d.slice(3); else if (d.length === 12 && d.startsWith('52')) d = d.slice(2); return d.length === 10 ? d : ''; };
function contactoFalta(alumnoId) { if (!alumnoId || process.env.LF_SIN_CONTACTO === '1') return false; const st = leeDoc('students', alumnoId); if (!st) return false; return !telDiez(st.tel) || !MAIL_OK.test(String(st.mail || '').trim()); }
function validaContacto(c) {
  const tel = telDiez(c && c.tel), mail = String((c && c.mail) || '').trim();
  if (!tel) return { error: 'Escribe tu número de celular a 10 dígitos (el que tiene WhatsApp).' };
  if (!MAIL_OK.test(mail) || mail.length > 120) return { error: 'Escribe un correo electrónico válido.' };
  if (!(c && (c.wa === true || c.wa === 'true' || c.wa === 1))) return { error: 'Confirma que ese número tiene WhatsApp.' };
  return { tel, mail: mail.toLowerCase() };
}
function guardaContacto(s, v, req) {
  const st = leeDoc('students', s.alumno); if (!st) return false;
  st.tel = v.tel; st.mail = v.mail; st.contactoTs = new Date().toISOString();
  q.pon.run('students', s.alumno, JSON.stringify(st), Date.now()); difunde('students', s.alumno);
  audita(s.u, req, 'Registró sus datos de contacto', st.mat || s.alumno); return true;
}
const publicoUsuario = u => { const m = u.perm ? u.modulos : parseModulos(u.modulos); return { u: u.u, name: u.nombre || u.name, rol: u.rol, doc: u.doc || '', modulos: m || null, perm: permisosDe(u.rol, m), alumno: u.alumno || '', forzar: !!u.forzar, contacto: !!u.contacto, temporal: !!u.tmp, dosPasos: !!u.dos }; };
const listaUsuarios = () => q.usrs.all().map(x => publicoUsuario(x));

/* ---------- Permisos por módulo (se aplican aquí, no solo en la pantalla) ----------
   Cada usuario tiene un nivel por módulo: "ver" (solo lectura) o "editar" (lectura y escritura).
   L = colecciones que lee; E = colecciones que además escribe cuando el nivel es "editar". */
const MODULOS = {
  pagos:        { L: ['students', 'ledger', 'fotos', 'grupos', 'materias', 'calif', 'catalogo', 'contenidos', 'egresados', 'constancias', 'recargos', 'cobranza', 'avisos', 'acuerdo286', 'fiscal', 'facturas'], E: ['ledger', 'meta', 'constancias', 'recargos'], plans: true },
  corte:        { L: ['gastos', 'proveedores', 'cortes', 'ledger', 'students'], E: ['gastos', 'proveedores', 'cortes'], plans: true },
  estado:       { L: ['students', 'ledger', 'gastos', 'proveedores', 'cortes', 'nomina', 'nomina_admin', 'titulaciones', 'acuerdo286', 'docentes', 'materias', 'calif', 'catalogo', 'constancias', 'recargos', 'egresados'], E: [], plans: true, nomina: true },
  ver:          { L: ['students', 'ledger'], E: ['ledger'], plans: true },
  inscripcion:  { L: ['students', 'fotos', 'grupos', 'ledger', 'catalogo', 'materias', 'calif', 'egresados', 'constancias', 'recargos'], E: ['students', 'fotos', 'ledger', 'meta', 'grupos'], plans: true, archivos: true },
  escolar:      { L: ['students', 'fotos', 'grupos', 'materias', 'calif', 'catalogo', 'contenidos', 'criterios', 'docentes', 'egresados', 'constancias', 'recargos', 'practicas', 'seguim', 'quejas', 'comunicados', 'comlec', 'reinscripciones', 'justificantes', 'ledger', 'resguardos', 'ciclos', 'bajas'], E: ['students', 'fotos', 'grupos', 'materias', 'calif', 'catalogo', 'contenidos', 'criterios', 'docentes', 'egresados', 'constancias', 'practicas', 'seguim', 'quejas', 'comunicados', 'reinscripciones', 'justificantes', 'ledger', 'meta', 'planeaciones', 'resguardos', 'asistencia', 'ciclos'], plans: true, archivos: true },
  biblioteca:   { L: ['libros', 'prestamos', 'inventario', 'students', 'docentes'], E: ['libros', 'prestamos', 'inventario'] },
  constancias:  { L: ['constancias', 'recargos', 'students', 'ledger', 'calif', 'catalogo', 'materias', 'grupos', 'fotos', 'egresados'], E: ['constancias', 'ledger', 'meta'], plans: true },
  acuerdos:     { L: ['acuerdos', 'ledger', 'students', 'calif', 'catalogo', 'materias', 'grupos', 'fotos', 'egresados', 'constancias', 'recargos'], E: ['acuerdos', 'ledger', 'meta'], plans: true },
  a286:         { L: ['acuerdo286', 'resguardos286'], E: ['acuerdo286', 'meta', 'resguardos286'], archivos: true },
  titulaciones: { L: ['titulaciones'], E: ['titulaciones', 'meta'], archivos: true },
  nomina_doc:   { L: ['nomina', 'docentes', 'materias', 'checadas', 'asistpers'], E: ['nomina', 'meta', 'checadas', 'asistpers'], nomina: true, nominaE: true },
  nomina_adm:   { L: ['empleados', 'nomina_admin', 'checadas', 'asistpers'], E: ['empleados', 'nomina_admin', 'meta', 'checadas', 'asistpers'] },
  docente:      { L: ['students', 'grupos', 'materias', 'docentes', 'calif', 'criterios', 'catalogo', 'contenidos', 'ciclos', 'justificantes'], E: ['calif', 'criterios'] },
  expedientes:  { L: ['docentes_docs'], E: ['docentes_docs'], archivos: true, privados: true },
  atencion:     { L: ['atencion', 'students', 'grupos', 'egresados'], E: ['atencion'] },
  prospectos:   { L: ['prospectos', 'campanas', 'students'], E: ['prospectos', 'campanas'], plans: true },
  calendario:   { L: ['agenda'], E: ['agenda'] }   /* Calendario de eventos: lo LEE todo el que tenga sesión (alumnos, docentes y personal); este permiso solo da el derecho a cargar y editar eventos */
};
const VER_ALUMNOS_COMPLETOS = ['pagos', 'corte', 'estado', 'ver', 'inscripcion', 'escolar', 'constancias', 'acuerdos'];
const PLANTILLAS = {
  caja: { pagos: 'editar', corte: 'editar', ver: 'editar', acuerdos: 'editar', escolar: 'ver', constancias: 'editar' },
  consulta: { pagos: 'ver', escolar: 'ver' },
  docente: { docente: 'editar' },
  personalizado: {}
};
function permisosDe(rol, modulos) {
  if (rol === 'admin') { const t = {}; Object.keys(MODULOS).forEach(k => { t[k] = 'editar'; }); return t; }
  if (modulos && typeof modulos === 'object') return modulos;
  return PLANTILLAS[rol] || {};
}
function parseModulos(txt) { if (!txt) return null; try { const o = JSON.parse(txt); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
function nivel(s, m) { return s.rol === 'admin' ? 'editar' : ((s.perm || {})[m] || 'none'); }
function tiene(s, m, min) { const n = nivel(s, m); return min === 'editar' ? n === 'editar' : n !== 'none'; }
/* ---- Alumnos: solo ven lo suyo (filtro por registro) ---- */
function gruposDeAlumno(sid) { return q.lista.all('grupos').map(r => ({ id: r.id, d: JSON.parse(r.data) })).filter(g => Array.isArray(g.d.alumnos) && g.d.alumnos.includes(sid)); }
/* Una materia del calendario es de un grupo si coincide su plan, periodo y cuatrimestre, o si está fusionada con ese plan y cuatrimestre */
function materiaDeGrupo(m, g) {
  if (m.per !== g.per) return false;
  if (m.plan === g.plan && m.cuat === g.cuat) return true;
  return Array.isArray(m.fus) && m.fus.some(f => f.plan === g.plan && f.cuat === g.cuat);
}
function contextoAlumno(s) {
  const grupos = gruposDeAlumno(s.alumno), mats = q.lista.all('materias').map(r => ({ id: r.id, d: JSON.parse(r.data) })).filter(m => grupos.some(g => materiaDeGrupo(m.d, g.d)));
  return { grupos, docIds: new Set(mats.map(m => m.d.docId).filter(Boolean)) };
}
const CAMPOS_ALUMNO = ['mat', 'nombre', 'carrera', 'programa', 'ingreso', 'nuevo', 'sexo', 'edad', 'beca', 'tut', 'tutTel'];
function filtraAlumno(s, col, id, data, ctx) {
  const sid = s.alumno;
  if (!sid) return null;
  switch (col) {
    case 'students': { if (id !== sid) return null; const o = {}; CAMPOS_ALUMNO.forEach(k => { if (data[k] !== undefined) o[k] = data[k]; }); return o; }
    case 'ledger': { if (id !== sid) return null; return { pagos: (data.pagos || []).map(g => { const o = Object.assign({}, g); delete o.by; delete o.confPor; return o; }) }; }
    case 'calif': case 'constancias': case 'egresados': case 'fotos': case 'recargos': case 'practicas': case 'prestamos': return id === sid ? data : null;
    case 'libros': return String(id).charAt(0) === '_' ? null : { titulo: data.titulo, autor: data.autor, editorial: data.editorial, anio: data.anio, categoria: data.categoria, ubicacion: data.ubicacion, ejemplares: data.ejemplares, disp: data.disp, activo: data.activo };
    case 'solicitudes': case 'avisos': case 'facturas': return data.sid === sid ? data : null;
    case 'fiscal': return id === sid ? data : null;
    case 'justificantes': { if (data.sid !== sid || data.estado !== 'Aprobado') return null; const o = {}; ['id', 'num', 'sid', 'nombre', 'mat', 'plan', 'sexo', 'grupo', 'fecha', 'desde', 'hasta', 'motivo', 'estado', 'solicitud'].forEach(k => { if (data[k] !== undefined) o[k] = data[k]; }); return o; }
    case 'grupos': return (data.alumnos || []).includes(sid) ? Object.assign({}, data, { alumnos: [sid] }) : null;
    case 'materias': return ctx.grupos.some(g => materiaDeGrupo(data, g.d)) ? data : null;
    case 'docentes': return ctx.docIds.has(id) ? { nombre: data.nombre, esp: data.esp || '' } : null;
    case 'catalogo': case 'agenda': return data;
    case 'config': return (id === 'plans' || id === 'app') ? data : null;
    default: return null;
  }
}
function eventoAlumno(s, c, id) {
  if (['students', 'ledger', 'calif', 'constancias', 'egresados', 'fotos', 'recargos', 'practicas', 'prestamos'].includes(c)) return id === s.alumno;
  if (c === 'fiscal') return id === s.alumno;
  if (c === 'solicitudes' || c === 'justificantes' || c === 'avisos' || c === 'facturas') { const r = q.uno.get(c, id || ''); if (!r) return false; try { return JSON.parse(r.data).sid === s.alumno; } catch (e) { return false; } }
  if (['grupos', 'materias', 'docentes', 'catalogo', 'agenda', 'libros'].includes(c)) return true;
  if (c === 'config') return id === 'plans' || id === 'app';
  return false;
}
function esPlaneacionPropia(s, id) { if (!s.doc) return false; if (!id) return true; const r = q.uno.get('materias', id); if (!r) return false; try { return JSON.parse(r.data).docId === s.doc; } catch (e) { return false; } }
/* Calendario de eventos: forma y tamaño de cada evento (lo escribe el personal autorizado, lo leen todos) */
/* Ajustes del calendario (agenda/_ajustes): días de pago de colegiatura que se muestran cada mes */
function validaAjustes(e) {
  const dia = v => Number.isInteger(v) && v >= 1 && v <= 31;
  if (typeof e.pagoOn !== 'boolean') return 'Indica si se muestran los días de pago.';
  if (!dia(e.pagoIni) || !dia(e.pagoFin)) return 'Los días de pago deben ser números del 1 al 31.';
  if (e.pagoIni > e.pagoFin) return 'El primer día de pago no puede ser posterior al último.';
  return '';
}
/* Servicio social y prácticas profesionales: un documento por alumno con sus programas y las horas registradas */
/* Proveedores (catálogo, más las plantillas de gastos fijos) y los campos de cuentas por pagar de los gastos */
function validaProveedor(id, d) {
  if (!d || typeof d !== 'object') return 'Datos no válidos.';
  const t = (v, n) => v == null || (typeof v === 'string' && v.length <= n);
  if (id === '_plantillas') {
    if (!Array.isArray(d.items) || d.items.length > 100) return 'Lista no válida.';
    for (const x of d.items) if (!x || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || typeof x.concepto !== 'string' || !x.concepto || x.concepto.length > 300 || typeof x.monto !== 'number' || !(x.monto > 0) || x.monto > 100000000 || !Number.isInteger(x.dia) || x.dia < 1 || x.dia > 28 || !t(x.cat, 80) || !t(x.prov, 40)) return 'Un gasto fijo no es válido.';
    return '';
  }
  if (typeof d.nombre !== 'string' || !d.nombre.trim() || d.nombre.length > 160) return 'El proveedor necesita un nombre.';
  if (d.rfc && !/^[A-ZÑ&0-9]{12,13}$/i.test(d.rfc)) return 'RFC no válido.';
  if (!t(d.tel, 30) || !t(d.correo, 120) || !t(d.contacto, 120) || !t(d.cat, 80) || !t(d.nota, 500) || (d.activo != null && typeof d.activo !== 'boolean')) return 'Datos no válidos.';
  return '';
}
function validaGastos(d) {
  if (!d || typeof d !== 'object') return 'Datos no válidos.';
  if (d.items == null) return '';
  if (!Array.isArray(d.items)) return 'Datos no válidos.';
  for (const x of d.items) {
    if (!x || typeof x !== 'object') return 'Gasto no válido.';
    if (x.pend != null && typeof x.pend !== 'boolean') return 'Estado de pago no válido.';
    if (x.vence != null && x.vence !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(x.vence)) return 'Fecha de vencimiento no válida.';
    if (x.prov != null && (typeof x.prov !== 'string' || x.prov.length > 40)) return 'Proveedor no válido.';
  }
  return '';
}
const BZ_TIPOS = ['Queja', 'Sugerencia', 'Felicitación', 'Otro'], BZ_AREAS = ['Control escolar', 'Caja y pagos', 'Docentes', 'Instalaciones', 'Servicios y sistemas', 'Dirección', 'Otro'], BZ_ESTADOS = ['nuevo', 'en revisión', 'resuelto', 'cerrado'], BZ_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/* Buzón: Control escolar solo puede responder, cambiar el estado y anotar; lo que escribió el alumno no se toca */
const RQ_DEC = ['continuo', 'no_continuo'], RQ_CFG0 = { abierta: false, periodo: '', desde: '', hasta: '', mensaje: '', bloquea: true };
function validaReinsc(id, d) {
  if (!/^[\w-]{1,60}$/.test(String(id || ''))) return 'Identificador no válido.';
  if (!d || typeof d !== 'object' || Array.isArray(d)) return 'Datos no válidos.';
  const t = (v, n) => typeof v === 'string' && v.length <= n;
  if (id === '_config') {
    if (typeof d.abierta !== 'boolean') return 'Indica si la reinscripción está abierta.';
    if (!t(d.periodo, 40)) return 'El periodo no es válido.';
    for (const k of ['desde', 'hasta']) if (d[k] != null && d[k] !== '' && !fechaOk(d[k])) return 'La fecha no es válida.';
    if (d.desde && d.hasta && d.desde > d.hasta) return 'El cierre no puede ser antes de la apertura.';
    if (d.mensaje != null && !t(d.mensaje, 1000)) return 'El mensaje es demasiado largo.';
    if (d.bloquea != null && typeof d.bloquea !== 'boolean') return 'Valor no válido.';
    return '';
  }
  if (!RQ_DEC.includes(d.decision)) return 'La decisión no es válida.';
  if (!t(d.periodo || '', 40) || (d.motivo != null && !t(d.motivo, 300))) return 'Datos no válidos.';
  if (d.fecha != null && d.fecha !== '' && !fechaOk(d.fecha)) return 'La fecha no es válida.';
  return '';
}
/* Avisos de reinscripción: al abrir el periodo, recordatorio manual y recordatorio automático 2 días antes del cierre */
const rqSis = () => { const r = q.uno.get('sistema', 'reinsc_avisos'); try { return r ? JSON.parse(r.data) : {}; } catch (e) { return {}; } };
const rqSisPon = o => q.pon.run('sistema', 'reinsc_avisos', JSON.stringify(o), Date.now());
const rqSuma = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const rqFl = f => String(f || '').split('-').reverse().join('/');
const rqCfgSrv = () => Object.assign({}, RQ_CFG0, leeDoc('reinscripciones', '_config') || {});
const rqVentana = (c, hoy) => !!c.abierta && !!c.periodo && (!c.desde || c.desde <= hoy) && (!c.hasta || hoy <= c.hasta);
function rqActivos() {
  const out = [];
  q.lista.all('students').forEach(r => { try { const st = JSON.parse(r.data); if (st.baja && !st.baja.revertida) return; const e = leeDoc('egresados', r.id); if (e && !e.revertido) return; out.push(r.id); } catch (err) { /* registro dañado */ } });
  return out;
}
function rqSinResponder(c) { return rqActivos().filter(sid => { const r = leeDoc('reinscripciones', sid); return !(r && r.periodo === c.periodo); }); }
function rqAvisa(sids, titulo, texto, ref) { sids.forEach(sid => { try { avisaAlumnoSrv('manual', sid, titulo, texto, ref); } catch (e) { /* un aviso fallido no detiene al resto */ } }); return sids.length; }
function reinscRevisa() {
  const c = rqCfgSrv(), hoy = hoyMx(); if (!rqVentana(c, hoy)) return { abrio: 0, recordo: 0 };
  let mk = rqSis(); if (mk.periodo !== c.periodo) mk = { periodo: c.periodo, abrio: '', recordado: '', auto: false };
  const fin = c.hasta ? ' Tienes hasta el ' + rqFl(c.hasta) + '.' : '', res = { abrio: 0, recordo: 0 };
  if (!mk.abrio) { res.abrio = rqAvisa(rqSinResponder(c), 'Reinscripción abierta: ' + c.periodo, 'Ya puedes confirmar desde tu portal si continuarás el siguiente periodo (' + c.periodo + ').' + fin + (c.mensaje ? ' ' + c.mensaje : ''), 'rq:' + c.periodo + ':abre'); mk.abrio = hoy; }
  if (!mk.auto && c.hasta && hoy >= rqSuma(c.hasta, -2) && mk.recordado !== hoy) { res.recordo = rqAvisa(rqSinResponder(c), 'Recordatorio: reinscripción ' + c.periodo, 'Aún no confirmas si continuarás el siguiente periodo.' + fin + ' Entra a tu portal y responde.', 'rq:' + c.periodo + ':rec:' + hoy); mk.auto = true; mk.recordado = hoy; }
  rqSisPon(mk); return res;
}
const COM_PARA = ['todos', 'alumnos', 'docentes', 'plan', 'grupo'];
function validaComunicado(id, d) {
  if (!/^[\w-]{1,60}$/.test(String(id || ''))) return 'Identificador no válido.';
  if (!d || typeof d !== 'object' || Array.isArray(d)) return 'Datos no válidos.';
  const t = (v, n) => typeof v === 'string' && v.length <= n;
  if (!t(d.titulo, 120) || d.titulo.trim().length < 3) return 'El título debe tener entre 3 y 120 caracteres.';
  if (!t(d.cuerpo, 5000) || d.cuerpo.trim().length < 3) return 'El mensaje debe tener entre 3 y 5000 caracteres.';
  if (!d.para || typeof d.para !== 'object' || !COM_PARA.includes(d.para.tipo)) return 'Elige a quién va dirigido.';
  if (d.para.tipo === 'plan' && !(t(d.para.plan, 80) && d.para.plan.trim())) return 'Elige el plan de estudios.';
  if (d.para.tipo === 'grupo' && !(t(d.para.grupo, 60) && d.para.grupo.trim())) return 'Elige el grupo.';
  if (d.fecha != null && d.fecha !== '' && !fechaOk(d.fecha)) return 'Fecha no válida.';
  if (d.hasta != null && d.hasta !== '' && !fechaOk(d.hasta)) return 'La fecha de vigencia no es válida.';
  if (d.importante != null && typeof d.importante !== 'boolean') return 'Importancia no válida.';
  if (d.activo != null && typeof d.activo !== 'boolean') return 'Estado no válido.';
  if (d.autor != null && !t(d.autor, 100)) return 'Autor no válido.';
  return '';
}
/* ¿Le toca este comunicado a esta sesión (alumno o docente)? */
function comunicadoPara(d, s) {
  if (!d || d.activo === false || (d.hasta && d.hasta < hoyMx())) return false;
  const esAl = s.rol === 'alumno' && !!s.alumno, esDoc = s.rol === 'docente' && !!s.doc;
  if (!esAl && !esDoc) return false;
  const tp = d.para && d.para.tipo;
  if (tp === 'todos') return true;
  if (tp === 'docentes') return esDoc;
  if (!esAl) return false;
  if (tp === 'alumnos') return true;
  if (tp === 'plan') { const al = leeDoc('students', s.alumno) || {}; return String(al.programa || al.carrera || '') === d.para.plan; }
  if (tp === 'grupo') { const g = leeDoc('grupos', d.para.grupo); return !!(g && Array.isArray(g.alumnos) && g.alumnos.includes(s.alumno)); }
  return false;
}
function validaQueja(id, d) {
  const ex = leeDoc('quejas', id);
  if (!ex) return 'Los mensajes los crean los alumnos desde su portal.';
  if (!d || typeof d !== 'object') return 'Datos no válidos.';
  for (const k of ['folio', 'fecha', 'tipo', 'area', 'asunto', 'texto', 'anonimo', 'sid', 'nombre', 'mat']) if (JSON.stringify(d[k]) !== JSON.stringify(ex[k])) return 'No se puede cambiar lo que escribió el alumno.';
  if (!BZ_ESTADOS.includes(d.estado)) return 'Estado no válido.';
  const t = (v, n) => typeof v === 'string' && v.length <= n;
  for (const [campo, pub] of [['respuestas', true], ['interna', false]]) {
    if (!Array.isArray(d[campo]) || d[campo].length > 100) return 'Lista no válida.';
    for (const r of d[campo]) if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(r.f || '') || !t(r.por, 120) || typeof r.texto !== 'string' || !r.texto.trim() || r.texto.length > 2000 || (pub && r.publica != null && typeof r.publica !== 'boolean')) return 'Una respuesta o nota no es válida.';
  }
  return '';
}
/* Biblioteca (libros, préstamos por persona, ajustes) e inventario de bienes */
function validaLibro(id, d) {
  if (!d || typeof d !== 'object') return 'Datos no válidos.';
  const t = (v, n) => v == null || (typeof v === 'string' && v.length <= n), ent = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
  if (id === '_config') return (ent(d.dias, 1, 90) && ent(d.max, 1, 20) && typeof d.multa === 'number' && d.multa >= 0 && d.multa <= 10000) ? '' : 'Ajustes no válidos.';
  if (typeof d.titulo !== 'string' || !d.titulo.trim() || d.titulo.length > 200) return 'El libro necesita un título.';
  if (!ent(d.ejemplares, 1, 1000)) return 'Los ejemplares deben ser de 1 a 1000.';
  if (d.anio != null && d.anio !== '' && !ent(d.anio, 0, 2100)) return 'Año no válido.';
  if (d.disp != null && !ent(d.disp, 0, 1000)) return 'Disponibles no válido.';
  if (!t(d.autor, 160) || !t(d.editorial, 120) || !t(d.isbn, 20) || !t(d.categoria, 80) || !t(d.ubicacion, 80) || !t(d.nota, 500) || (d.activo != null && typeof d.activo !== 'boolean')) return 'Datos no válidos.';
  return '';
}
function validaPrestamos(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.items) || d.items.length > 300) return 'Lista no válida.';
  const f = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  if (typeof d.nombre !== 'string' || d.nombre.length > 160 || !['alumno', 'docente', 'otro'].includes(d.tipo)) return 'Datos de la persona no válidos.';
  for (const x of d.items) {
    if (!x || typeof x.id !== 'string' || !/^[\w-]{1,40}$/.test(x.id) || typeof x.libro !== 'string' || !/^[\w-]{1,60}$/.test(x.libro) || !f(x.fecha) || !f(x.vence) || (x.devuelto && !f(x.devuelto)) || !Number.isInteger(x.renovaciones || 0) || (x.renovaciones || 0) < 0 || (x.renovaciones || 0) > 5 || (x.nota != null && (typeof x.nota !== 'string' || x.nota.length > 300))) return 'Un préstamo no es válido.';
    if (x.vence < x.fecha) return 'El vencimiento no puede ser anterior al préstamo.';
  }
  return '';
}
function validaInventario(d) {
  if (!d || typeof d !== 'object') return 'Datos no válidos.';
  const t = (v, n) => v == null || (typeof v === 'string' && v.length <= n), f = v => v == null || v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (typeof d.nombre !== 'string' || !d.nombre.trim() || d.nombre.length > 200) return 'El bien necesita un nombre.';
  if (!Number.isInteger(d.cantidad) || d.cantidad < 1 || d.cantidad > 100000) return 'La cantidad debe ser de 1 en adelante.';
  if (!['Bueno', 'Regular', 'Malo', 'Baja'].includes(d.estado)) return 'Estado no válido.';
  if (d.costo != null && d.costo !== '' && (typeof d.costo !== 'number' || d.costo < 0 || d.costo > 1e9)) return 'Costo no válido.';
  if (!f(d.fechaAdq) || !f(d.bajaFecha) || !t(d.codigo, 40) || !t(d.categoria, 80) || !t(d.ubicacion, 100) || !t(d.responsable, 120) || !t(d.serie, 60) || !t(d.nota, 500) || !t(d.bajaMotivo, 300)) return 'Datos no válidos.';
  return '';
}
function validaPracticas(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.items) || d.items.length > 20) return 'Lista no válida.';
  const f = v => v === '' || v == null || /^\d{4}-\d{2}-\d{2}$/.test(v), t = (v, n) => v == null || (typeof v === 'string' && v.length <= n);
  for (const i of d.items) {
    if (!i || typeof i.id !== 'string' || !/^[\w-]{1,40}$/.test(i.id) || !['ss', 'pp'].includes(i.tipo)) return 'Un programa no es válido.';
    if (!['en curso', 'liberado', 'cancelado'].includes(i.estado)) return 'Estado no válido.';
    if (typeof i.horasReq !== 'number' || !(i.horasReq >= 0) || i.horasReq > 5000) return 'Las horas requeridas no son válidas.';
    if (!f(i.inicio) || !f(i.fin) || !f(i.liberacion) || !t(i.inst, 160) || !t(i.resp, 120) || !t(i.obs, 800) || !t(i.proyecto, 200)) return 'Datos no válidos.';
    if (!Array.isArray(i.registros) || i.registros.length > 600) return 'Registros no válidos.';
    for (const r of i.registros) if (!r || typeof r.id !== 'string' || !/^[\w-]{1,40}$/.test(r.id) || !f(r.f) || !r.f || typeof r.h !== 'number' || !(r.h > 0) || r.h > 24 || !t(r.act, 300)) return 'Un registro de horas no es válido.';
    if (i.estado === 'liberado' && i.registros.reduce((a, r) => a + r.h, 0) + 1e-9 < i.horasReq) return 'No se puede liberar con menos horas de las requeridas.';
  }
  return '';
}
/* Seguimiento de egresados: contactos con el egresado y su situación laboral o de estudios */
function validaSeguim(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.contactos) || d.contactos.length > 100) return 'Lista no válida.';
  const t = (v, n) => v == null || (typeof v === 'string' && v.length <= n);
  for (const c of d.contactos) {
    if (!c || typeof c.id !== 'string' || !/^[\w-]{1,40}$/.test(c.id) || !/^\d{4}-\d{2}-\d{2}$/.test(c.f || '')) return 'Un contacto no es válido.';
    if (!['Teléfono', 'Correo', 'WhatsApp', 'Presencial', 'Encuesta'].includes(c.medio)) return 'Medio de contacto no válido.';
    if (!['Trabaja en su área', 'Trabaja en otra área', 'Estudia posgrado', 'Trabaja y estudia', 'Busca empleo', 'Sin dato'].includes(c.situacion)) return 'Situación no válida.';
    if (!t(c.empresa, 160) || !t(c.puesto, 120) || !t(c.estudios, 160) || !t(c.nota, 800)) return 'Datos no válidos.';
    if (c.ingreso != null && (typeof c.ingreso !== 'number' || c.ingreso < 0 || c.ingreso > 10000000)) return 'Ingreso no válido.';
  }
  return '';
}
function validaRecargos(id, d) {
  if (!d || typeof d !== 'object') return 'Datos no válidos.';
  if (id === '_config') {
    const n = (v, a, b) => typeof v === 'number' && v >= a && v <= b;
    if (!d.rec || !d.pp) return 'Faltan los ajustes.';
    if (!n(d.diaLimite, 1, 28) || !n(d.rec.valor, 0, 100000) || !['pct', 'fijo'].includes(d.rec.tipo) || !n(d.pp.pct, 0, 100) || !n(d.pp.dia, 1, 28)) return 'Ajustes no válidos.';
    if (d.rec.tipo === 'pct' && d.rec.valor > 100) return 'El recargo no puede pasar de 100 %.';
    return '';
  }
  if (!Array.isArray(d.items) || d.items.length > 300) return 'Lista no válida.';
  for (const i of d.items) {
    if (!i || typeof i.id !== 'string' || !/^[\w-]{1,40}$/.test(i.id) || !['rec', 'desc'].includes(i.tipo) || typeof i.c !== 'string' || i.c.length > 160 || typeof i.m !== 'number' || !(i.m > 0) || i.m > 100000) return 'Un recargo o descuento no es válido.';
    if (i.tipo === 'desc' && !/^[\w-]{1,40}$/.test(String(i.cid || ''))) return 'Falta el cargo del descuento.';
  }
  return '';
}
function validaEvento(e) {
  const f = /^\d{4}-\d{2}-\d{2}$/, h = /^\d{1,2}:\d{2}$/;
  if (typeof e.titulo !== 'string' || !e.titulo.trim() || e.titulo.length > 120) return 'El evento necesita un título (máximo 120 caracteres).';
  if (typeof e.fecha !== 'string' || !f.test(e.fecha)) return 'La fecha del evento no es válida.';
  if (e.fin !== undefined && e.fin !== null && e.fin !== '' && (typeof e.fin !== 'string' || !f.test(e.fin) || e.fin < e.fecha)) return 'La fecha final no es válida (debe ser igual o posterior al inicio).';
  for (const k of ['hora', 'horaFin']) if (e[k] !== undefined && e[k] !== null && e[k] !== '' && (typeof e[k] !== 'string' || !h.test(e[k]))) return 'La hora no es válida.';
  for (const [k, n] of [['lugar', 120], ['desc', 800], ['cat', 20], ['por', 80]]) if (e[k] !== undefined && e[k] !== null && (typeof e[k] !== 'string' || e[k].length > n)) return 'Un texto del evento es demasiado largo.';
  return '';
}
function puedeLeer(s, col, id) {
  if (col === 'config' && id === 'users') return false;
  if (col === '_borrados') return s.rol === 'admin' || id === s.u;
  if (col === 'agenda') return true;   /* el calendario de eventos es de todos */
  if (s.rol === 'alumno') return eventoAlumno(s, col, id);
  if (s.rol === 'admin') return true;
  const P = s.perm || {};
  if (col === 'planeaciones') return P.escolar === 'editar' || (!!(P.docente && P.docente !== 'none') && esPlaneacionPropia(s, id));
  /* Asistencia: Control escolar la ve; cada docente solo la de sus propias asignaturas */
  if (col === 'asistencia') return (!!P.escolar && P.escolar !== 'none') || (!!(P.docente && P.docente !== 'none') && esPlaneacionPropia(s, id));
  if (col === 'solicitudes') return P.escolar === 'editar';
  /* El buzón lo atiende solo Control escolar con edición (puede haber quejas sobre otras áreas) */
  if (col === 'quejas') return P.escolar === 'editar';
  /* Los contratos llevan datos fiscales y honorarios: solo Control escolar (editar) y la nómina docente los leen */
  if (col === 'contratos') return P.escolar === 'editar' || (!!P.nomina_doc && P.nomina_doc !== 'none');
  /* Las fichas de inscripción firmadas llevan firmas: las lee Inscripción (cualquier nivel) y Control escolar con edición; las escribe Inscripción con edición */
  if (col === 'fichasins') return P.escolar === 'editar' || (!!P.inscripcion && P.inscripcion !== 'none');
  if (col === 'config') {
    if (id === 'nomina') return Object.keys(P).some(m => P[m] !== 'none' && MODULOS[m] && MODULOS[m].nomina);
    if (id === 'plans') return Object.keys(P).some(m => P[m] !== 'none' && MODULOS[m] && MODULOS[m].plans);
    return Object.keys(P).some(m => P[m] !== 'none');
  }
  if (col === 'meta') return Object.keys(P).some(m => P[m] === 'editar' && MODULOS[m] && MODULOS[m].E.includes('meta'));
  return Object.keys(P).some(m => P[m] !== 'none' && MODULOS[m] && MODULOS[m].L.includes(col));
}
function puedeEscribir(s, col, id) {
  if (col === 'config' && id === 'users') return false;
  if (s.rol === 'alumno') return false;
  if (s.rol === 'admin') return true;
  const P = s.perm || {};
  if (col === 'planeaciones' && P.escolar !== 'editar') return P.docente === 'editar' && esPlaneacionPropia(s, id);
  if (col === 'asistencia' && P.escolar !== 'editar') return P.docente === 'editar' && esPlaneacionPropia(s, id);
  if (col === 'solicitudes') return P.escolar === 'editar';
  if (col === 'contratos') return P.escolar === 'editar';
  if (col === 'fichasins') return P.inscripcion === 'editar';
  if (col === 'config') return id === 'nomina' && P.nomina_doc === 'editar';
  return Object.keys(P).some(m => P[m] === 'editar' && MODULOS[m] && MODULOS[m].E.includes(col));
}
function puedeArchivos(s, privado) {
  if (s.rol === 'alumno') return false;
  if (s.rol === 'admin') return true;
  const P = s.perm || {};
  if (privado) return P.expedientes === 'editar' || P.docente === 'editar' || P.escolar === 'editar' || P.a286 === 'editar';
  return Object.keys(P).some(m => P[m] === 'editar' && MODULOS[m] && MODULOS[m].archivos && !MODULOS[m].privados);
}
const CAMPOS_DOCENTE = ['mat', 'nombre', 'carrera', 'programa', 'ingreso', 'sexo', 'nuevo'];
function reduce(s, col, data) {
  /* El docente solo necesita saber qué faltas están justificadas (no el motivo ni los documentos) */
  if (col === 'justificantes' && s.rol === 'docente') { const o = {}; ['id', 'sid', 'num', 'desde', 'hasta', 'estado'].forEach(k => { if (data[k] !== undefined) o[k] = data[k]; }); return o; }
  /* Quien cobra desde Finanzas ve de Acuerdo 286 solo lo necesario para cobrar (sin foto, documentos ni archivos) */
  if (col === 'acuerdo286' && s.rol !== 'admin') {
    const P0 = s.perm || {};
    if ((P0.a286 && P0.a286 !== 'none') || (P0.estado && P0.estado !== 'none')) return data;
    const o = {}; ['id', 'num', 'nombre', 'apPat', 'apMat', 'tel', 'fecha', 'plan', 'nCol', 'pagos', 'enviado'].forEach(k => { if (data[k] !== undefined) o[k] = data[k]; });
    o.certListo = !!data.cert || !!q.lista.all('resguardos286').some(r => { try { return JSON.parse(r.data).sid === data.id; } catch (e) { return false; } });
    return o;
  }
  if (col !== 'students' || s.rol === 'admin') return data;
  const P = s.perm || {};
  if (VER_ALUMNOS_COMPLETOS.some(m => P[m] && P[m] !== 'none')) return data;
  const o = {}; CAMPOS_DOCENTE.forEach(k => { if (data[k] !== undefined) o[k] = data[k]; }); if (data.baja && !data.baja.revertida) o.baja = { fecha: data.baja.fecha }; return o;
}
function validaModulos(m) {
  if (m === undefined || m === null) return { ok: true, valor: null };
  if (typeof m !== 'object' || Array.isArray(m)) return { ok: false };
  const o = {};
  for (const k of Object.keys(m)) {
    if (!MODULOS[k]) return { ok: false };
    const v = m[k]; if (!['none', 'ver', 'editar'].includes(v)) return { ok: false };
    if ((k === 'estado' || k === 'expedientes') && false) return { ok: false };
    if (v !== 'none') o[k] = v;
  }
  return { ok: true, valor: o };
}

/* ---------- Borrados protegidos ----------
   Nadie que no sea Administrador borra nada sin autorización: o la contraseña del encargado, o su aprobación.
   Es un borrado: eliminar un documento o un archivo, o quitar elementos de un documento (un pago, un gasto, un documento cargado…). */
const NOMBRES_COL = { reinscripciones: 'Reinscripción', comunicados: 'Comunicado', comlec: 'Lecturas de comunicados', libros: 'Libro de la biblioteca', prestamos: 'Préstamos de biblioteca', inventario: 'Bien del inventario', quejas: 'Mensaje del buzón', proveedores: 'Proveedor o gasto fijo', atencion: 'Registro de atención personalizada', prospectos: 'Prospecto', campanas: 'Campaña', students: 'Alumno', ledger: 'Pagos del alumno', calif: 'Calificaciones del alumno', constancias: 'Constancias del alumno', fotos: 'Fotografía del alumno', egresados: 'Registro de egresado', gastos: 'Gastos del mes', cortes: 'Corte de caja', grupos: 'Grupo', materias: 'Materia del calendario', catalogo: 'Plan de estudios', docentes: 'Docente', docentes_docs: 'Expediente del docente', titulaciones: 'Titulación', acuerdo286: 'Acuerdo 286', acuerdos: 'Acuerdo de pago', justificantes: 'Justificante', empleados: 'Empleado', nomina: 'Nómina docente', nomina_admin: 'Nómina administrativa', criterios: 'Puntos de evaluación', contenidos: 'Contenido de asignatura', contratos: 'Contrato de docente', fichasins: 'Ficha de inscripción firmada' };
const visibleAtencion = (s, d) => s.rol === 'admin' || !d.privado || d.creador === s.u;
const idPer = per => String(per || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
const cicloDe = per => { if (!per) return null; const r = q.uno.get('ciclos', idPer(per)); try { return r ? JSON.parse(r.data) : null; } catch (e) { return null; } };
const perCerrado = per => { const c = cicloDe(per); return !!(c && c.cerrado); };
/* El cuatrimestre se evalúa en dos bloques de asignaturas (meses 1-2 y 3-4): el bloque sale de la asignatura o de su fecha de evaluación */
const mitadPer = per => { const m = /^(Sep–Dic|Ene–Abr|May–Ago) (\d{4})$/.exec(String(per || '')); return m ? m[2] + (m[1] === 'Sep–Dic' ? '-10-31' : m[1] === 'Ene–Abr' ? '-02-29' : '-06-30') : ''; };
const bloqueDe = m => { if (!m) return 0; if (m.bl === 1 || m.bl === 2) return m.bl; const x = mitadPer(m.per); return m.ev && x ? (m.ev <= x ? 1 : 2) : 0; };
const matCerrada = (mid, cache) => { const r = q.uno.get('materias', mid); let m = null; try { m = r ? JSON.parse(r.data) : null; } catch (e) {} if (!m) return false; if (perCerrado(m.per)) return true; const b = bloqueDe(m), c = cicloDe(m.per); return !!(b && c && c.bloques && c.bloques[b] && c.bloques[b].cerrado); };
const EXENTAS_PUT = new Set(['meta', 'calif', 'criterios', 'contenidos', 'cortes', 'config', 'fotos', 'planeaciones', 'agenda']);
const VENTANA_BORRADO = 10 * 60000, RACHA_BORRADO = 15000;
function alumnoDe(col, id) { if (['students', 'ledger', 'calif', 'constancias', 'fotos', 'egresados'].includes(col)) { const r = q.uno.get('students', id); if (r) { try { return JSON.parse(r.data).nombre || ''; } catch (e) {} } } return ''; }
function resumenReg(o, col) {
  if (o === null || o === undefined) return '';
  if (typeof o !== 'object') { const r = (col === 'grupos') ? q.uno.get('students', String(o)) : null; if (r) { try { return JSON.parse(r.data).nombre; } catch (e) {} } return String(o).slice(0, 60); }
  const p = [];
  if (o.folio) p.push('folio ' + o.folio);
  if (o.num && o.num !== o.folio) p.push(String(o.num));
  const nom = o.nombre || o.emp || o.concepto || o.c || o.name || o.nom; if (nom) p.push(String(nom).slice(0, 60) + (o.apPat ? ' ' + o.apPat : ''));
  if (o.mat && !o.nombre) p.push('matrícula ' + o.mat);
  const mon = typeof o.monto === 'number' ? o.monto : (typeof o.neto === 'number' ? o.neto : null); if (mon !== null) p.push(dinero(mon));
  if (o.fecha) p.push(String(o.fecha));
  return p.join(' · ') || (o.id ? 'registro ' + String(o.id).slice(0, 12) : 'elemento');
}
function esRegistro(a) { return a && typeof a === 'object' && !Array.isArray(a) && (a.id !== undefined || (Object.keys(a).length && Object.values(a).every(v => v && typeof v === 'object' && !Array.isArray(v)))); }
function quitados(v, n, ruta, out, prof) {
  if (prof > 4) return;
  if (Array.isArray(v)) {
    if (!Array.isArray(n)) { if (v.length) out.push({ ruta, item: v[0], n: v.length }); return; }
    const conId = v.length > 0 && v.every(x => x && typeof x === 'object' && x.id !== undefined);
    if (conId) { const ids = new Set(n.filter(x => x && typeof x === 'object').map(x => x.id)); v.forEach(x => { if (!ids.has(x.id)) out.push({ ruta, item: x }); else quitados(x, n.find(z => z && z.id === x.id), ruta + '[' + x.id + ']', out, prof + 1); }); }
    else if (v.length > 0 && v.every(x => x === null || typeof x !== 'object')) { const set = new Set(n); v.forEach(x => { if (!set.has(x)) out.push({ ruta, item: x }); }); }
    else if (n.length < v.length) out.push({ ruta, item: null, n: v.length - n.length });
    return;
  }
  if (v && typeof v === 'object') {
    if (!n || typeof n !== 'object' || Array.isArray(n)) { if (esRegistro(v)) out.push({ ruta, item: v }); return; }
    Object.keys(v).forEach(k => {
      const a = v[k], b = n[k];
      if (a && typeof a === 'object' && (Array.isArray(a) ? a.length : Object.keys(a).length)) {
        if (b === undefined || b === null) { if (Array.isArray(a) || esRegistro(a)) out.push({ ruta: ruta + '.' + k, item: Array.isArray(a) ? a[0] : a, n: Array.isArray(a) ? a.length : undefined }); }
        else quitados(a, b, ruta + '.' + k, out, prof + 1);
      }
    });
  }
}
const TIPO_RUTA = { pagos: 'pago', items: 'registro', abonos: 'abono', docs: 'documento', tram: 'documento', obt: 'documento', asig: 'asignatura', alumnos: 'alumno del grupo', cuotas: 'parcialidad', filas: 'fila de nómina', cert: 'certificado' };
const dinero = n => '$' + Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function describeBorrado(m, col, id, viejo, nuevo) {
  const colN = NOMBRES_COL[col] || col, quien = alumnoDe(col, id), de = quien ? ' · ' + quien : '';
  if (m === 'DELETE') return 'Eliminar ' + colN.toLowerCase() + (col === 'students' && viejo && viejo.nombre ? ' ' + viejo.nombre + (viejo.mat ? ' (matrícula ' + viejo.mat + ')' : '') : de.replace(' · ', ' de ')) + (viejo && col !== 'students' ? ' — ' + resumenReg(viejo, col) : '');
  const out = []; quitados(viejo, nuevo, '', out, 0);
  const tr = out.slice(0, 3).map(o => {
    const ult = String(o.ruta || '').split(/[.[]/).filter(Boolean).pop() || '', tipo = TIPO_RUTA[ult] || 'elemento';
    return tipo + ': ' + (o.item !== undefined && o.item !== null ? resumenReg(o.item, col) : (o.n + ' elemento(s)'));
  });
  return 'Quitar ' + tr.join('; ') + (out.length > 3 ? ' y ' + (out.length - 3) + ' más' : '') + ' (' + colN + de + ')';
}
function envioBorrado(u) { difunde('_borrados', u); difunde('_borrados', '*'); }
/* Devuelve true si ya respondió (403) porque el borrado necesita autorización. */
/* Al eliminar un alumno se borra también lo suyo en estas colecciones, aunque quien lo elimina no tenga permiso sobre alguna */
const COLS_DEL_ALUMNO = ['ledger', 'fotos', 'calif', 'constancias', 'recargos', 'practicas', 'seguim', 'prestamos', 'egresados', 'reinscripciones'];
/* Bitácora de pagos: cada pago que se quita o se cambia (monto, o deja de estar confirmado) queda registrado aparte, con quién, cuándo y cómo era, aunque lo haga el Administrador. Solo el servidor escribe aquí (colección `pagosquit`); solo el Administrador la lee. */
function bitacoraPagos(s, req, sid, viejo, nuevo, via) {
  try {
    const vp = viejo && Array.isArray(viejo.pagos) ? viejo.pagos : []; if (!vp.length) return;
    const np = nuevo && Array.isArray(nuevo.pagos) ? nuevo.pagos : [], nm = new Map(np.filter(x => x && x.id != null).map(x => [String(x.id), x]));
    const rs = q.uno.get('students', sid); let al = {}; try { al = rs ? JSON.parse(rs.data) : {}; } catch (e) { /* alumno dañado */ }
    const conf = x => x.estado !== 'pendiente';
    vp.forEach(p => {
      if (!p || typeof p !== 'object' || p.id == null) return;
      const n = nm.get(String(p.id)); let tipo = '', antes = null, despues = null;
      if (!n) tipo = 'quitado';
      else if (Number(n.monto) !== Number(p.monto)) { tipo = 'monto'; antes = Number(p.monto) || 0; despues = Number(n.monto) || 0; }
      else if (conf(p) && !conf(n)) { tipo = 'estado'; antes = String(p.estado || 'confirmado'); despues = String(n.estado); }
      if (!tipo) return;
      const ts = Date.now(), id = ts.toString(36) + crypto.randomBytes(3).toString('hex');
      q.pon.run('pagosquit', id, JSON.stringify({ id, ts, fecha: new Date(ts).toISOString(), u: s ? s.u : 'sistema', nombre: s ? (s.name || s.u) : 'Sistema', rol: s ? s.rol : '', sid, alumno: al.nombre || '', mat: al.mat || '', tipo, via: via || 'Edición del historial de pagos', antes, despues, pago: { id: p.id, folio: p.folio || '', monto: Number(p.monto) || 0, fecha: p.fecha || '', metodo: p.metodo || '', estado: p.estado || 'confirmado', concepto: p.concepto || p.c || '', nota: String(p.nota || '').slice(0, 200) } }), ts);
      difunde('pagosquit', id);
    });
  } catch (e) { console.error('Bitácora de pagos:', e.message); }
}
function protegeBorrado(s, req, res, o) {
  if (s.rol === 'admin') return false;
  let esBorrado = false;
  if (o.accion === 'DELETE') esBorrado = o.col !== 'meta' && o.col !== 'agenda';
  else if (o.accion === 'PUT') { if (!EXENTAS_PUT.has(o.col) && o.viejo) { const out = []; quitados(o.viejo, o.nuevo, '', out, 0); esBorrado = out.length > 0; } }
  else if (o.accion === 'ARCHIVO') esBorrado = true;
  if (!esBorrado) return false;
  const id = String(req.headers['x-autoriza'] || '');
  if (id) {
    const b = q.getBor.get(id), ahora = Date.now();
    if (b && b.u === s.u && b.estado === 'aprobada' && b.expira > ahora) {
      /* Autoriza una acción, no una ventana de tiempo: tras la primera operación, las siguientes deben seguir de inmediato */
      const ops = JSON.parse(b.ops || '[]'), ultima = ops.length ? ops[ops.length - 1].t : 0;
      if (ops.length < 80 && (!ultima || ahora - ultima <= RACHA_BORRADO)) { ops.push({ t: ahora, op: o.accion, col: o.col, id: o.id }); q.opsBor.run(JSON.stringify(ops), id); audita(s.u, req, 'Borrado autorizado', o.accion + ' ' + o.col + '/' + o.id + ' · solicitud ' + id); envioBorrado(s.u); return false; }
    }
  }
  q.limpiaBor.run(Date.now() - 3600000);
  const d = o.descripcion || describeBorrado(o.accion, o.col, o.id, o.viejo, o.nuevo), bid = crypto.randomBytes(8).toString('hex');
  q.insBor.run(bid, s.u, s.name, Date.now(), 'borrador', d, JSON.stringify({ op: o.accion, col: o.col, id: o.id }));
  audita(s.u, req, 'Borrado bloqueado: necesita autorización', d);
  responde(res, 403, { error: 'Esta acción necesita la autorización del encargado.', requiereAutorizacion: true, solicitud: bid, descripcion: d });
  return true;
}
function vistaBorrado(b) {
  const ahora = Date.now(); let estado = b.estado;
  if (estado === 'aprobada' && b.expira && b.expira < ahora) estado = 'vencida';
  const _o = JSON.parse(b.ops || '[]'); if (estado === 'aprobada' && _o.length && ahora - _o[_o.length - 1].t > RACHA_BORRADO) estado = 'usada';
  return { id: b.id, u: b.u, nombre: b.nombre, creado: new Date(b.creado).toISOString(), estado, via: b.via || '', descripcion: b.descripcion, resueltoPor: b.resuelto_por || '', resuelto: b.resuelto ? new Date(b.resuelto).toISOString() : '', motivo: b.motivo || '', expira: b.expira ? new Date(b.expira).toISOString() : '', ops: JSON.parse(b.ops || '[]') };
}

/* ---------- Solicitudes de los alumnos (justificante, boleta, constancia) ----------
   El alumno solo puede crear solicitudes propias en estado «pendiente» y marcarlas como leídas; la respuesta la da Control escolar. */
const MOTIVOS_JUST = ['Enfermedad', 'Cita médica', 'Asunto familiar', 'Trámite personal o laboral', 'Otro'];
const fechaOk = f => /^\d{4}-\d{2}-\d{2}$/.test(f) && !isNaN(Date.parse(f + 'T00:00:00Z'));
const txt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
async function guardaSolicitudAlumno(s, req, res, id, m) {
  let c; try { c = JSON.parse((await leeCuerpo(req, 30000)).toString('utf8') || '{}'); } catch (e) { if (e.cod) throw e; return responde(res, 400, { error: 'JSON no válido' }); }
  if (!c || typeof c !== 'object' || Array.isArray(c)) return responde(res, 400, { error: 'Se esperaba un objeto' });
  const previo = q.uno.get('solicitudes', id);
  if (previo) {
    const d = JSON.parse(previo.data);
    if (d.sid !== s.alumno) return responde(res, 403, { error: 'No es tu solicitud.' });
    if (m !== 'PATCH' || Object.keys(c).some(k => k !== 'leida') || typeof c.leida !== 'boolean') return responde(res, 403, { error: 'Solo puedes marcar tus notificaciones como leídas.' });
    d.leida = c.leida; q.pon.run('solicitudes', id, JSON.stringify(d), Date.now()); difunde('solicitudes', id); return responde(res, 200, { ok: true });
  }
  if (m !== 'PUT') return responde(res, 403, { error: 'No tienes permiso para hacer esto.' });
  const st = q.uno.get('students', s.alumno); if (!st) return responde(res, 400, { error: 'No se encontró tu registro de alumno.' });
  const al = JSON.parse(st.data), ahora = Date.now(), hoy = new Date(ahora).toISOString().slice(0, 10);
  const mias = q.lista.all('solicitudes').map(r => JSON.parse(r.data)).filter(d => d.sid === s.alumno);
  if (mias.filter(d => d.estado === 'pendiente').length >= 5) return responde(res, 429, { error: 'Ya tienes 5 solicitudes pendientes. Espera a que Control escolar las atienda.' });
  if (mias.filter(d => Date.parse(d.creada) > ahora - 86400000).length >= 10) return responde(res, 429, { error: 'Hiciste demasiadas solicitudes hoy. Inténtalo mañana.' });
  const tipo = txt(c.tipo, 20);
  if (!['justificante', 'boleta', 'constancia'].includes(tipo)) return responde(res, 400, { error: 'Tipo de solicitud no válido.' });
  const d = { id, tipo, sid: s.alumno, nombre: al.nombre || '', mat: al.mat || '', plan: al.programa || al.carrera || '', creada: new Date(ahora).toISOString(), estado: 'pendiente', leida: false, nota: txt(c.nota, 300) };
  if (tipo === 'justificante') {
    const dias = 86400000, f = Date.parse(hoy + 'T00:00:00Z');
    if (!fechaOk(c.desde) || !fechaOk(c.hasta) || c.hasta < c.desde) return responde(res, 400, { error: 'Revisa las fechas de las faltas.' });
    if (Date.parse(c.desde + 'T00:00:00Z') < f - 90 * dias || Date.parse(c.hasta + 'T00:00:00Z') > f + 30 * dias) return responde(res, 400, { error: 'Las fechas deben estar dentro de los últimos 90 días o los próximos 30.' });
    if (!MOTIVOS_JUST.includes(c.motivo)) return responde(res, 400, { error: 'Elige el motivo de tu falta.' });
    const ids = Array.isArray(c.docs) ? c.docs.map(x => String((x && x.id) || x)).slice(0, 3) : [];
    const docs = ids.map(i => { const a = ID_ARCH.test(i) ? q.uArch.get(i) : null; return a && a.dueno === s.u && a.cat === 'solicitud' ? { id: i, name: a.nombre, size: a.tamano, type: a.tipo } : null; });
    if (!docs.length || docs.some(x => !x)) return responde(res, 400, { error: 'Anexa tu comprobante (PDF, JPG o PNG).' });
    Object.assign(d, { desde: c.desde, hasta: c.hasta, motivo: c.motivo, docs });
  } else if (tipo === 'boleta') {
    if (!/^(Sep–Dic|Ene–Abr|May–Ago) \d{4}$/.test(String(c.periodo || ''))) return responde(res, 400, { error: 'Elige el periodo de tu boleta.' });
    d.periodo = c.periodo;
  } else {
    if (!['simple', 'promedio'].includes(c.tipoC)) return responde(res, 400, { error: 'Elige el tipo de constancia.' });
    d.tipoC = c.tipoC; d.dest = txt(c.dest, 120);
  }
  q.pon.run('solicitudes', id, JSON.stringify(d), ahora); difunde('solicitudes', id);
  audita(s.u, req, 'Solicitud de alumno', tipo + ' · ' + d.nombre);
  return responde(res, 200, { ok: true });
}

/* ---------- Eventos en tiempo real ---------- */
function difunde(c, id) { const m = 'data: ' + JSON.stringify({ c, id }) + '\n\n'; clientes.forEach(cl => { if (!puedeLeer(cl.s, c, id)) return; try { cl.res.write(m); } catch (e) { clientes.delete(cl); } }); }
const candados = new Map();

/* ---------- Respaldos ---------- */
function respaldar() {
  const dir = path.join(RESP, hoy()); fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, 'lafragua.db'); if (fs.existsSync(dest)) fs.unlinkSync(dest);
  db.exec("VACUUM INTO '" + dest.replace(/'/g, "''") + "'");
  const dias = fs.readdirSync(RESP).filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().reverse();
  dias.slice(Math.max(1, CONSERVAR)).forEach(n => fs.rmSync(path.join(RESP, n), { recursive: true, force: true }));
  return dir;
}
function respaldoDiario() { try { if (!fs.existsSync(path.join(RESP, hoy(), 'lafragua.db'))) console.log('Respaldo automático en', respaldar()); } catch (e) { console.error('No se pudo hacer el respaldo automático:', e.message); } }

/* ---------- ZIP (sin compresión) para descargar el respaldo completo ---------- */
function dosFecha(d) { return [((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff, (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff]; }
async function enviaZip(res, nombreZip, entradas) {
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + nombreZip + '"', 'Cache-Control': 'no-store' });
  const escribe = b => new Promise(ok => { if (res.write(b)) ok(); else res.once('drain', ok); });
  let desp = 0; const central = [], [hora, fecha] = dosFecha(new Date());
  for (const e of entradas) {
    const nom = Buffer.from(e.nombre, 'utf8'), pos = desp, h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0808, 6); h.writeUInt16LE(0, 8); h.writeUInt16LE(hora, 10); h.writeUInt16LE(fecha, 12); h.writeUInt16LE(nom.length, 26);
    await escribe(h); await escribe(nom); desp += 30 + nom.length;
    let crc = 0, tam = 0;
    if (e.datos) { crc = zlib.crc32(e.datos, 0); tam = e.datos.length; await escribe(e.datos); }
    else for await (const trozo of fs.createReadStream(e.ruta)) { crc = zlib.crc32(trozo, crc); tam += trozo.length; await escribe(trozo); }
    desp += tam;
    const d = Buffer.alloc(16); d.writeUInt32LE(0x08074b50, 0); d.writeUInt32LE(crc >>> 0, 4); d.writeUInt32LE(tam, 8); d.writeUInt32LE(tam, 12); await escribe(d); desp += 16;
    central.push({ nom, crc: crc >>> 0, tam, pos });
  }
  const inicio = desp;
  for (const c of central) {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x0808, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(hora, 12); h.writeUInt16LE(fecha, 14);
    h.writeUInt32LE(c.crc, 16); h.writeUInt32LE(c.tam, 20); h.writeUInt32LE(c.tam, 24); h.writeUInt16LE(c.nom.length, 28); h.writeUInt32LE(c.pos, 42);
    await escribe(h); await escribe(c.nom); desp += 46 + c.nom.length;
  }
  const fin = Buffer.alloc(22); fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(central.length, 8); fin.writeUInt16LE(central.length, 10); fin.writeUInt32LE(desp - inicio, 12); fin.writeUInt32LE(inicio, 16);
  res.end(fin);
}
async function respaldoCompleto(res) {
  const tmp = path.join(TMP, 'dl-' + crypto.randomBytes(6).toString('hex') + '.db');
  db.exec("VACUUM INTO '" + tmp.replace(/'/g, "''") + "'");
  const entradas = [{ nombre: 'lafragua.db', ruta: tmp }], indice = [];
  q.todosArch.all().forEach(a => { const ruta = path.join(ARCH, a.id); if (!fs.existsSync(ruta)) return; const nom = 'archivos/' + a.id + '-' + String(a.nombre || 'archivo').replace(/[^\w.\- áéíóúñÁÉÍÓÚÑ]/g, '_'); entradas.push({ nombre: nom, ruta }); indice.push({ id: a.id, archivo: nom, nombre: a.nombre, origen: '', privado: a.privado ? 1 : 0 }); });
  entradas.push({ nombre: 'indice-1.json', datos: Buffer.from(JSON.stringify(indice)) });
  try { await enviaZip(res, 'respaldo-completo-' + hoy() + '.zip', entradas); } finally { try { fs.unlinkSync(tmp); } catch (e) {} }
}

/* ---------- Respaldos automáticos, verificados y con copia fuera del servidor ---------- */
const RESPA = require('./respaldos.js'), AUTO = path.join(RESP, 'auto'); fs.mkdirSync(AUTO, { recursive: true });
const CFG_RESP0 = { activo: false, hora: 2, conservar: 14, cifrar: false, claveCif: '', s3: { activo: false, endpoint: '', region: 'us-east-1', bucket: '', prefijo: 'respaldos/', acceso: '', secreto: '' }, correo: { activo: false, host: '', puerto: 587, seguro: false, usuario: '', clave: '', de: '', para: [], adjuntar: true } };
const SECRETOS_RESP = [['claveCif'], ['s3', 'acceso'], ['s3', 'secreto'], ['correo', 'clave']];
function leeSis(id, def) { const r = q.uno.get('sistema', id); try { return r ? JSON.parse(r.data) : def; } catch (e) { return def; } }
function ponSis(id, o) { q.pon.run('sistema', id, JSON.stringify(o), Date.now()); }
const getP = (o, r) => r.reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, r, v) { let x = o; r.slice(0, -1).forEach(k => { x = x[k]; }); x[r[r.length - 1]] = v; }
function cfgResp() {  /* configuración con los secretos ya descifrados (solo para uso interno) */
  const g = leeSis('respaldos', {}), c = JSON.parse(JSON.stringify(CFG_RESP0));
  ['activo', 'hora', 'conservar', 'cifrar', 'claveCif'].forEach(k => { if (g[k] !== undefined) c[k] = g[k]; }); Object.assign(c.s3, g.s3 || {}); Object.assign(c.correo, g.correo || {});
  SECRETOS_RESP.forEach(r => { const v = getP(c, r); setP(c, r, v ? (descifra(v) || '') : ''); }); return c;
}
function cfgRespPublica() {
  const c = cfgResp(), p = JSON.parse(JSON.stringify(c));
  p.claveGuardada = !!c.claveCif; p.s3.accesoGuardado = !!c.s3.acceso; p.s3.secretoGuardado = !!c.s3.secreto; p.correo.claveGuardada = !!c.correo.clave;
  SECRETOS_RESP.forEach(r => setP(p, r, '')); p.s3.acceso = ''; return p;
}
function guardaCfgResp(n) {  /* n: lo que manda la pantalla; un secreto vacío conserva el que ya estaba */
  const act = cfgResp(), c = JSON.parse(JSON.stringify(CFG_RESP0)), err = m => { const e = new Error(m); e.cod = 400; throw e; };
  c.activo = !!n.activo; c.cifrar = !!n.cifrar;
  c.hora = Math.round(Number(n.hora)); if (!(c.hora >= 0 && c.hora <= 23)) err('La hora va de 0 a 23.');
  c.conservar = Math.round(Number(n.conservar)); if (!(c.conservar >= 1 && c.conservar <= 60)) err('Los respaldos que se conservan en el servidor van de 1 a 60.');
  const s = n.s3 || {}, m = n.correo || {};
  c.s3 = { activo: !!s.activo, endpoint: String(s.endpoint || '').trim().replace(/\/+$/, ''), region: String(s.region || 'us-east-1').trim(), bucket: String(s.bucket || '').trim(), prefijo: String(s.prefijo || '').trim().replace(/^\/+/, ''), acceso: '', secreto: '' };
  c.correo = { activo: !!m.activo, host: String(m.host || '').trim(), puerto: Math.round(Number(m.puerto) || 587), seguro: !!m.seguro, usuario: String(m.usuario || '').trim(), clave: '', de: String(m.de || '').trim(), para: (Array.isArray(m.para) ? m.para : String(m.para || '').split(/[,;\s]+/)).map(x => String(x).trim()).filter(Boolean), adjuntar: m.adjuntar !== false };
  if (c.s3.activo || c.s3.endpoint) { if (!/^https?:\/\/[^\s/]+/i.test(c.s3.endpoint)) err('La dirección del almacenamiento debe empezar con https://'); if (!/^[A-Za-z0-9._-]{3,63}$/.test(c.s3.bucket)) err('El nombre del «bucket» no es válido.'); if (!/^[a-z0-9-]{2,30}$/i.test(c.s3.region)) err('La región no es válida.'); if (c.s3.prefijo.length > 80) err('La carpeta es demasiado larga.'); }
  if (c.correo.activo) { if (!/^[A-Za-z0-9.-]+$/.test(c.correo.host)) err('Escribe el servidor de correo (por ejemplo smtp.gmail.com).'); if (!(c.correo.puerto >= 1 && c.correo.puerto <= 65535)) err('El puerto del correo no es válido.'); if (!/@/.test(c.correo.de)) err('Escribe el correo del remitente.'); if (!c.correo.para.length || c.correo.para.length > 5 || !c.correo.para.every(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))) err('Escribe de 1 a 5 correos de destino válidos.'); }
  const nuevo = (v, a) => (typeof v === 'string' && v.length ? v : a);
  c.claveCif = nuevo(n.claveCif, act.claveCif); c.s3.acceso = nuevo(s.acceso, act.s3.acceso); c.s3.secreto = nuevo(s.secreto, act.s3.secreto); c.correo.clave = nuevo(m.clave, act.correo.clave);
  if (c.cifrar && String(c.claveCif).length < 10) err('Escribe una contraseña de cifrado de al menos 10 caracteres.');
  if (c.s3.activo && (!c.s3.acceso || !c.s3.secreto)) err('Escribe la llave de acceso y la llave secreta del almacenamiento.');
  if (c.correo.activo && c.correo.usuario && !c.correo.clave) err('Escribe la contraseña del correo.');
  const g = JSON.parse(JSON.stringify(c)); SECRETOS_RESP.forEach(r => { const v = getP(g, r); setP(g, r, v ? cifra(v) : ''); }); ponSis('respaldos', g);
}
const EST_RESP0 = { corriendo: false, paso: '', ultimoIntento: 0, ultimoAutoOk: '', ultimoOk: 0, ultimoVerificado: 0, ultimaExterna: 0, ultimaPrueba: null, historial: [] };
const estResp = () => Object.assign({}, EST_RESP0, leeSis('respaldos_estado', {}));
function ponEst(e) { ponSis('respaldos_estado', e); }
function resumenAuto() {
  const c = cfgResp(), e = estResp(), ult = (e.historial || [])[0] || null;
  return { activo: c.activo, hora: c.hora, s3: !!(c.s3.activo), correo: !!(c.correo.activo), cifrado: !!c.cifrar, corriendo: !!e.corriendo, ultimoOk: e.ultimoOk, ultimoVerificado: e.ultimoVerificado, ultimaExterna: e.ultimaExterna, ultimoError: ult && !ult.ok ? ult.msg : '', ultimaPrueba: e.ultimaPrueba };
}
function crcRuta(ruta) { return new Promise((ok, mal) => { let c = 0; fs.createReadStream(ruta).on('data', d => { c = zlib.crc32(d, c); }).on('end', () => ok(c >>> 0)).on('error', mal); }); }
function listaLocales() { try { return fs.readdirSync(AUTO).filter(n => /^respaldo-\d{4}-\d{2}-\d{2}-\d{4}-[0-9a-f]{4}\.zip$/.test(n)).map(n => { const s = fs.statSync(path.join(AUTO, n)); return { nombre: n, bytes: s.size, fecha: s.mtimeMs }; }).sort((a, b) => b.fecha - a.fecha); } catch (e) { return []; } }
async function creaPaquete() {
  const mx = RESPA.fechaMx(new Date()), nombre = 'respaldo-' + mx.dia + '-' + new Date().toISOString().slice(11, 16).replace(':', '') + '-' + crypto.randomBytes(2).toString('hex') + '.zip', destino = path.join(AUTO, nombre);
  const tdb = path.join(TMP, 'paq-' + crypto.randomBytes(5).toString('hex') + '.db'); db.exec("VACUUM INTO '" + tdb.replace(/'/g, "''") + "'");
  const d = new DatabaseSync(tdb, { readOnly: true }); const filas = {}; d.prepare('SELECT coleccion, COUNT(*) AS n FROM docs GROUP BY coleccion').all().forEach(r => { filas[r.coleccion] = r.n; });
  const usuarios = d.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n, registrosArchivos = d.prepare('SELECT COUNT(*) AS n FROM archivos').get().n, archs = d.prepare('SELECT id, nombre FROM archivos ORDER BY id').all(); d.close();
  const entradas = [{ nombre: 'lafragua.db', ruta: tdb }], man = { version: 1, sistema: 'lafragua', fecha: new Date().toISOString(), filas, usuarios, registrosArchivos, sha256Db: await RESPA.shaArchivo(tdb), archivos: [] };
  for (const a of archs) { const ruta = path.join(ARCH, a.id); if (!fs.existsSync(ruta)) continue; const ent = 'archivos/' + a.id + '-' + String(a.nombre || 'archivo').replace(/[^\w.\- áéíóúñÁÉÍÓÚÑ]/g, '_'); entradas.push({ nombre: ent, ruta }); man.archivos.push({ id: a.id, entrada: ent, tam: fs.statSync(ruta).size, crc: await crcRuta(ruta) }); }
  entradas.push({ nombre: 'evdoc.key', datos: Buffer.from(EVD.clave() + '\n') }); /* sin esta clave, tras restaurar un alumno podría evaluar otra vez a un docente */
  entradas.push({ nombre: 'manifest.json', datos: Buffer.from(JSON.stringify(man)) });
  const w = await RESPA.escribeZip(destino, entradas); return { nombre, destino, tdb, bytes: w.bytes };
}
function recorta(e) { e.historial = (e.historial || []).slice(0, 40); return e; }
async function ejecutaRespaldo(tipo, quien) {
  let e = estResp(); if (e.corriendo && Date.now() - (e.ultimoIntento || 0) < 3600000) { const x = new Error('Ya hay un respaldo en curso.'); x.cod = 409; throw x; }
  const c = cfgResp(), reg = { ts: Date.now(), tipo, quien: quien || '', ok: false, msg: '', archivo: '', bytes: 0, verif: null, cifrado: false, destinos: [] }; let pq = null, cif = null, gz = null;
  e.corriendo = true; e.paso = 'Creando el respaldo…'; e.ultimoIntento = Date.now(); if (tipo === 'auto') e.ultimoIntentoAuto = Date.now(); ponEst(e);
  try {
    pq = await creaPaquete(); reg.archivo = pq.nombre; reg.bytes = pq.bytes;
    e = estResp(); e.paso = 'Verificando que se pueda restaurar…'; ponEst(e);
    reg.verif = RESPA.verificaZip(pq.destino, DatabaseSync, TMP); if (!reg.verif.ok) throw new Error('El respaldo no pasó la verificación: ' + reg.verif.errores[0]);
    let ofrece = pq.destino, nombreExt = pq.nombre;
    if (c.cifrar && (c.s3.activo || c.correo.activo)) {
      if (String(c.claveCif || '').length < 10) throw new Error('Falta la contraseña de cifrado de los respaldos (en Respaldos y seguridad).');
      e = estResp(); e.paso = 'Cifrando el respaldo…'; ponEst(e);
      cif = pq.destino + '.cif'; await RESPA.cifraArchivo(pq.destino, cif, c.claveCif);
      const prueba = path.join(TMP, 'dec-' + crypto.randomBytes(4).toString('hex')); try { await RESPA.descifraArchivo(cif, prueba, c.claveCif); if ((await RESPA.shaArchivo(prueba)) !== (await RESPA.shaArchivo(pq.destino))) throw new Error('El cifrado no devolvió el mismo respaldo.'); } finally { try { fs.unlinkSync(prueba); } catch (x) {} }
      reg.cifrado = true; ofrece = cif; nombreExt = pq.nombre + '.cif';
    }
    const dia = RESPA.fechaMx(new Date()).dia;
    if (c.s3.activo) {
      e = estResp(); e.paso = 'Subiendo la copia al almacenamiento externo…'; ponEst(e);
      try { const clave = (c.s3.prefijo ? c.s3.prefijo.replace(/\/*$/, '/') : '') + dia + '/' + nombreExt; await RESPA.s3Pon(c.s3, clave, ofrece, 'application/octet-stream'); reg.destinos.push({ tipo: 's3', ok: true, msg: 'Subido a ' + c.s3.bucket + '/' + clave, bytes: fs.statSync(ofrece).size }); }
      catch (x) { reg.destinos.push({ tipo: 's3', ok: false, msg: x.message }); }
    }
    if (c.correo.activo) {
      e = estResp(); e.paso = 'Enviando el correo…'; ponEst(e);
      try {
        const adj = []; let nota = '';
        if (c.correo.adjuntar) { gz = path.join(TMP, 'mail-' + crypto.randomBytes(4).toString('hex') + '.gz'); const dbx = pq.tdb; fs.writeFileSync(gz, zlib.gzipSync(fs.readFileSync(dbx)));
          let envio = gz, nom = 'lafragua-' + dia + '.db.gz'; if (c.cifrar) { await RESPA.cifraArchivo(gz, gz + '.cif', c.claveCif); envio = gz + '.cif'; nom += '.cif'; }
          if (fs.statSync(envio).size <= 20 * 1024 * 1024) adj.push({ nombre: nom, datos: fs.readFileSync(envio), tipo: 'application/octet-stream' }); else nota = '\nLa base de datos pesa demasiado para ir por correo: la copia completa va solo al almacenamiento externo.'; if (envio !== gz) try { fs.unlinkSync(envio); } catch (x) {} }
        await RESPA.smtpEnvia(c.correo, { asunto: 'Respaldo de la plataforma · ' + dia + ' · verificado', texto: 'El respaldo automático de ' + dia + ' se hizo y se verificó correctamente.\n\nRegistros: ' + reg.verif.filas + ' · Archivos: ' + reg.verif.archivos + ' · Tamaño: ' + Math.round(reg.bytes / 1024) + ' KB' + (reg.cifrado ? '\nLos archivos adjuntos van cifrados con la contraseña de respaldos que guardaste.' : '') + nota + '\n\nPlataforma escolar.', adjuntos: adj });
        reg.destinos.push({ tipo: 'correo', ok: true, msg: 'Enviado a ' + c.correo.para.join(', ') + (adj.length ? ' con la base de datos adjunta' : ''), bytes: adj.length ? adj[0].datos.length : 0 });
      } catch (x) { reg.destinos.push({ tipo: 'correo', ok: false, msg: x.message }); }
    }
    reg.ok = true; reg.msg = reg.destinos.some(x => !x.ok) ? 'Respaldo verificado, pero falló una copia externa.' : (reg.destinos.length ? 'Respaldo verificado y copiado fuera del servidor.' : 'Respaldo verificado en el servidor (sin copia externa configurada).');
    const dias = listaLocales(); dias.slice(Math.max(1, c.conservar)).forEach(f => { try { fs.unlinkSync(path.join(AUTO, f.nombre)); } catch (x) {} });
  } catch (x) {
    reg.ok = false; reg.msg = x.message; if (pq) { try { fs.unlinkSync(pq.destino); } catch (y) {} }
    if (c.correo.activo) { try { await RESPA.smtpEnvia(c.correo, { asunto: '⚠ Falló el respaldo de la plataforma', texto: 'El respaldo de hoy no se pudo completar:\n' + x.message + '\n\nEntra a Respaldos y seguridad para revisarlo.' }); } catch (y) {} }
  } finally {
    [pq && pq.tdb, cif, gz].forEach(f => { if (f) try { fs.unlinkSync(f); } catch (x) {} });
    e = estResp(); e.corriendo = false; e.paso = ''; e.historial = [reg].concat(e.historial || []);
    if (reg.ok) { e.ultimoOk = reg.ts; e.ultimoVerificado = reg.ts; if (tipo === 'auto') e.ultimoAutoOk = RESPA.fechaMx(new Date()).dia; if (reg.destinos.some(x => x.ok)) e.ultimaExterna = reg.ts; }
    ponEst(recorta(e));
  }
  return reg;
}
function pruebaRestauracion() {
  const e = estResp(), l = listaLocales()[0]; let r;
  if (!l) r = { ts: Date.now(), ok: false, msg: 'Todavía no hay respaldos en el servidor para probar.' };
  else { const v = RESPA.verificaZip(path.join(AUTO, l.nombre), DatabaseSync, TMP); r = { ts: Date.now(), ok: v.ok, archivo: l.nombre, filas: v.filas, archivos: v.archivos, ms: v.ms, msg: v.ok ? 'El respaldo «' + l.nombre + '» se abrió como si se restaurara: base íntegra, ' + v.filas + ' registros y ' + v.archivos + ' archivos completos.' : 'La prueba falló: ' + v.errores[0] }; }
  e.ultimaPrueba = r; ponEst(e); return r;
}
let TICK_RESP = null;
function programaRespaldos() {
  const tick = () => { try { const c = cfgResp(), e = estResp(); if (e.corriendo && Date.now() - (e.ultimoIntento || 0) > 3600000) { e.corriendo = false; ponEst(e); } if (RESPA.debeCorrer(c, e, Date.now())) ejecutaRespaldo('auto', 'automático').catch(x => console.error('Respaldo automático:', x.message)); } catch (x) { console.error('Programación de respaldos:', x.message); } };
  TICK_RESP = setInterval(tick, parseInt(ENV.LF_RESPALDO_TICK_MS || '600000', 10)); TICK_RESP.unref(); setTimeout(tick, 20000).unref();
  const e = estResp(); if (e.corriendo) { e.corriendo = false; e.paso = ''; ponEst(e); }   /* quedó a medias por un reinicio */
}

/* ---------- Librerías de PDF y Excel (se descargan una vez si faltan) ---------- */
const LIBS = [['jspdf.umd.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'], ['xlsx.full.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js']];
function descarga(url, dest, saltos) {
  return new Promise((ok, mal) => {
    https.get(url, r => {
      if ([301, 302, 307, 308].includes(r.statusCode) && r.headers.location && (saltos || 0) < 4) { r.resume(); return descarga(r.headers.location, dest, (saltos || 0) + 1).then(ok, mal); }
      if (r.statusCode !== 200) { r.resume(); return mal(new Error('estado ' + r.statusCode)); }
      const t = dest + '.tmp', w = fs.createWriteStream(t); r.pipe(w); w.on('finish', () => { fs.renameSync(t, dest); ok(); }); w.on('error', mal);
    }).on('error', mal).setTimeout(20000, function () { this.destroy(new Error('sin respuesta')); });
  });
}
async function aseguraLibs() { for (const [n, u] of LIBS) { const d = path.join(PUB, 'lib', n); if (fs.existsSync(d)) continue; try { await descarga(u, d); console.log('Librería descargada:', n); } catch (e) { console.log('No se pudo descargar ' + n + ' (' + e.message + '); se usará internet desde el navegador.'); } } }

/* ---------- Cabeceras de seguridad ---------- */
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
function cabeceras(req, res) {
  const base = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()' };
  if (esSegura(req)) base['Strict-Transport-Security'] = 'max-age=31536000';
  const wh = res.writeHead.bind(res); res.writeHead = (cod, h) => wh(cod, Object.assign({}, base, h || {}));
}

/* ---------- API ---------- */
function origenOk(req) {
  if (!req.headers.origin) return true; let o; try { o = new URL(req.headers.origin).host; } catch (e) { return false; }
  if (o === req.headers.host) return true;
  if (URL_PUBLICA) { try { return o === new URL(URL_PUBLICA).host; } catch (e) {} }
  return false;
}
function tokenSetupOk(t) { const esp = ENV.LF_SETUP_TOKEN || SETUP_AUTO; if (typeof t !== 'string' || !esp) return false; const a = Buffer.from(t), b = Buffer.from(esp); return a.length === b.length && crypto.timingSafeEqual(a, b); }
let SETUP_AUTO = '';

/* ---------- Verificación pública de documentos (el QR de recibos, constancias y credenciales) ----------
   Cualquiera que lea el código QR puede comprobar que el documento es auténtico, sin iniciar sesión.
   Solo responde si el código del QR coincide con el registro, y devuelve únicamente lo que ya trae el documento impreso. */
const CAL_APROBATORIA = 8;   // calificación aprobatoria mínima (la misma que MINAP en la pantalla)
const ORDINAL = ['', 'primer', 'segundo', 'tercer', 'cuarto', 'quinto', 'sexto', 'séptimo', 'octavo', 'noveno', 'décimo', 'undécimo', 'duodécimo'];
function chkTxt(t) { t = String(t); let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return ('00000000' + h.toString(16)).slice(-8); }
function enmascara(m) { m = String(m || ''); return m.length > 3 ? '•'.repeat(m.length - 3) + m.slice(-3) : m; }
function hoyISO() { const d = new Date(Date.now() - 6 * 3600000); return d.toISOString().slice(0, 10); }   // hora del centro de México
function verificaDoc(t, id, code, vig, fecha) {
  const no = { ok: false, motivo: 'No se encontró un documento que coincida con este código. Si tienes el documento en papel, puede no ser auténtico.' };
  const nombreAl = sid => { const r = q.uno.get('students', sid); return r ? JSON.parse(r.data) : null; };
  if (t === 'c') {
    for (const r of q.lista.all('constancias')) {
      const x = ((JSON.parse(r.data).items) || []).find(i => String(i.num).toUpperCase() === id.toUpperCase());
      if (!x) continue;
      if (code !== chkTxt('C|' + x.num + '|' + x.mat + '|' + x.fecha)) return no;
      const conProm = (x.tipo || (x.prom != null ? 'promedio' : 'simple')) === 'promedio' && x.prom != null;
      return { ok: true, tipo: 'constancia', titulo: 'Constancia de estudios' + (conProm ? ' con promedio' : ''), folio: x.num, fecha: x.fecha, nombre: x.nombre, matricula: enmascara(x.mat), plan: x.plan, periodo: x.cuat ? (ORDINAL[x.cuat] || x.cuat + '.º') + ' cuatrimestre · ' + (x.per || '') : '', grupo: x.grupo || '', promedio: conProm ? Number(x.prom).toFixed(1) : null, dirigida: x.dest || 'A quien corresponda' };
    }
    return no;
  }
  if (t === 'v') {
    const dentro = (origen, nombre, folio, monto, fecha, metodo, estado) => ({ ok: true, tipo: 'recibo', titulo: 'Recibo de pago', origen, folio, fecha, monto: Number(monto), metodo, nombre, estado: estado !== 'pendiente' ? 'Pago registrado' : 'Transferencia pendiente de confirmar' });
    const buscar = (coleccion, sacar) => { for (const r of q.lista.all(coleccion)) { const d = JSON.parse(r.data); for (const g of sacar(d)) { if (String(g.folio || '').toUpperCase() === id.toUpperCase()) return { r, d, g }; } } return null; };
    let h = buscar('ledger', d => d.pagos || []);
    if (h) { if (code !== chkTxt(h.g.folio + '|' + Number(h.g.monto).toFixed(2) + '|' + h.g.fecha)) return no; const a = nombreAl(h.r.id); return dentro('Finanzas', a ? a.nombre : '', h.g.folio, h.g.monto, h.g.fecha, h.g.metodo, h.g.estado); }
    h = buscar('titulaciones', d => d.abonos || []);
    if (h) { if (code !== chkTxt(h.g.folio + '|' + Number(h.g.monto).toFixed(2) + '|' + h.g.fecha)) return no; return dentro('Titulaciones', [h.d.nombre, h.d.apPat, h.d.apMat].filter(Boolean).join(' '), h.g.folio, h.g.monto, h.g.fecha, h.g.metodo, h.g.estado); }
    h = buscar('acuerdo286', d => d.pagos || []);
    if (h) { if (code !== chkTxt(h.g.folio + '|' + Number(h.g.monto).toFixed(2) + '|' + h.g.fecha)) return no; return dentro('Acuerdo 286', [h.d.nombre, h.d.apPat, h.d.apMat].filter(Boolean).join(' '), h.g.folio, h.g.monto, h.g.fecha, h.g.metodo, h.g.estado); }
    return no;
  }
  if (t === 'b') {
    if (code !== chkTxt('B|' + id + '|' + vig + '|' + fecha)) return no;
    const a = nombreAl(id); if (!a) return no;
    const per = (vig[0] === 'S' ? 'Sep–Dic ' : vig[0] === 'E' ? 'Ene–Abr ' : 'May–Ago ') + vig.slice(1);
    const rc = q.uno.get('calif', id), items = (rc ? (JSON.parse(rc.data).items || []) : []).filter(x => x.per === per);
    if (!items.length) return { ok: false, motivo: 'El sistema no tiene calificaciones registradas de ese alumno en ese periodo. La boleta puede no ser auténtica.' };
    const grupo = q.lista.all('grupos').map(r => JSON.parse(r.data)).find(g => g.per === per && Array.isArray(g.alumnos) && g.alumnos.includes(id));
    const con = items.filter(x => x.cal != null), prom = con.length ? Math.round(con.reduce((t2, x) => t2 + x.cal, 0) / con.length * 10) / 10 : null;
    const cuat = (items.find(x => x.cuat) || {}).cuat || (grupo && grupo.cuat) || '';
    return { ok: true, tipo: 'boleta', titulo: 'Boleta de calificaciones', nombre: a.nombre, matricula: enmascara(a.mat), plan: a.programa || a.carrera || '', periodo: per, cuatrimestre: cuat ? String(cuat) : '', grupo: grupo ? String(grupo.num || '') : '', emitida: fecha.slice(0, 4) + '-' + fecha.slice(4, 6) + '-' + fecha.slice(6, 8), promedio: prom === null ? null : prom.toFixed(1), materias: items.slice().sort((x, y) => String(x.mat).localeCompare(String(y.mat))).map(x => ({ asignatura: x.mat, docente: x.doc || '', cal: x.cal == null ? null : x.cal, estatus: x.cal == null ? 'En curso' : (x.cal >= CAL_APROBATORIA ? 'Aprobada' : 'Reprobada') })) };
  }
  if (t === 'h') {
    /* Historial académico: el código cubre alumno y fecha de emisión; se devuelven las calificaciones registradas hoy */
    if (code !== chkTxt('H|' + id + '|' + vig)) return no;
    const a = nombreAl(id); if (!a) return no;
    const rc = q.uno.get('calif', id), items = (rc ? (JSON.parse(rc.data).items || []) : []);
    if (!items.length) return { ok: false, motivo: 'El sistema no tiene calificaciones registradas de ese alumno. El historial puede no ser auténtico.' };
    const clave = per => { const m = /^(Sep|Ene|May)[–-](Dic|Abr|Ago) (\d{4})$/.exec(String(per || '')); return m ? Number(m[3]) * 10 + (m[1] === 'Ene' ? 1 : m[1] === 'May' ? 2 : 3) : 0; };
    const pers = [...new Set(items.map(x => x.per))].sort((x, y) => clave(x) - clave(y));
    const grupos = q.lista.all('grupos').map(r => JSON.parse(r.data));
    const estat = c => c == null ? 'En curso' : (c >= CAL_APROBATORIA ? 'Aprobada' : 'Reprobada');
    const media = a2 => { const con = a2.filter(x => x.cal != null); return con.length ? Math.round(con.reduce((t2, x) => t2 + x.cal, 0) / con.length * 10) / 10 : null; };
    const periodos = pers.map(per => {
      const its = items.filter(x => x.per === per).sort((x, y) => String(x.mat).localeCompare(String(y.mat)));
      const g = grupos.find(g2 => g2.per === per && Array.isArray(g2.alumnos) && g2.alumnos.includes(id)), cuat = (its.find(x => x.cuat) || {}).cuat || (g && g.cuat) || '';
      const pm = media(its);
      return { periodo: per, cuatrimestre: cuat ? String(cuat) : '', promedio: pm === null ? null : pm.toFixed(1), materias: its.map(x => ({ asignatura: x.mat, cal: x.cal == null ? null : x.cal, estatus: estat(x.cal) })) };
    });
    const con = items.filter(x => x.cal != null), gen = media(items);
    return { ok: true, tipo: 'historial', titulo: 'Historial académico', nombre: a.nombre, matricula: enmascara(a.mat), plan: a.programa || a.carrera || '', emitido: vig.slice(0, 4) + '-' + vig.slice(4, 6) + '-' + vig.slice(6, 8), promedioGeneral: gen === null ? null : gen.toFixed(1), aprobadas: con.filter(x => x.cal >= CAL_APROBATORIA).length, reprobadas: con.filter(x => x.cal < CAL_APROBATORIA).length, periodos };
  }
  if (t === 'k') {
    /* Certificado parcial de estudios: solo asignaturas aprobadas; el código cubre alumno y fecha de emisión */
    if (code !== chkTxt('K|' + id + '|' + vig)) return no;
    const a = nombreAl(id); if (!a) return no;
    const rc = q.uno.get('calif', id), items = (rc ? (JSON.parse(rc.data).items || []) : []).filter(x => x.cal != null && x.cal >= CAL_APROBATORIA);
    if (!items.length) return { ok: false, motivo: 'El sistema no tiene asignaturas aprobadas de ese alumno. El certificado puede no ser auténtico.' };
    const clave = per => { const m = /^(Sep|Ene|May)[–-](Dic|Abr|Ago) (\d{4})$/.exec(String(per || '')); return m ? Number(m[3]) * 10 + (m[1] === 'Ene' ? 1 : m[1] === 'May' ? 2 : 3) : 0; };
    const pers = [...new Set(items.map(x => x.per))].sort((x, y) => clave(x) - clave(y));
    const prom = Math.round(items.reduce((t2, x) => t2 + x.cal, 0) / items.length * 10) / 10;
    return { ok: true, tipo: 'certificado', titulo: 'Certificado parcial de estudios', nombre: a.nombre, matricula: enmascara(a.mat), plan: a.programa || a.carrera || '', emitido: vig.slice(0, 4) + '-' + vig.slice(4, 6) + '-' + vig.slice(6, 8), aprobadas: items.length, promedio: prom.toFixed(1), periodos: pers.map(per => ({ periodo: per, materias: items.filter(x => x.per === per).sort((x, y) => String(x.mat).localeCompare(String(y.mat))).map(x => ({ asignatura: x.mat, cal: x.cal })) })) };
  }
  if (t === 'j') {
    for (const r of q.lista.all('justificantes')) {
      const x = JSON.parse(r.data);
      if (String(x.num).toUpperCase() !== id.toUpperCase()) continue;
      if (code !== chkTxt('J|' + x.num + '|' + x.sid + '|' + x.desde + '|' + x.hasta)) return no;
      if (x.estado !== 'Aprobado') return { ok: false, motivo: 'Este justificante existe, pero ya no está vigente en el sistema.' };
      return { ok: true, tipo: 'justificante', titulo: 'Justificante de inasistencia', folio: x.num, nombre: x.nombre, matricula: enmascara(x.mat), plan: x.plan || '', grupo: x.grupo || '', desde: x.desde, hasta: x.hasta, emitido: x.fecha || '' };
    }
    return no;
  }
  if (t === 'a') {
    if (code !== chkTxt('CR|' + id + '|' + vig)) return no;
    const a = nombreAl(id); if (!a) return no;
    const eg = q.uno.get('egresados', id), egresado = !!(eg && !JSON.parse(eg.data).revertido), v = vig.slice(0, 4) + '-' + vig.slice(4, 6) + '-' + vig.slice(6, 8);
    /* Una credencial deja de ser válida cuando el alumno causa baja (si se reincorpora, vuelve a serlo) */
    if (BJ.esBaja(a)) return { ok: true, tipo: 'credencial', titulo: 'Credencial de estudiante', baja: true, vigente: false, egresado: false };
    return { ok: true, tipo: 'credencial', titulo: 'Credencial de estudiante', nombre: a.nombre, matricula: enmascara(a.mat), plan: a.programa || a.carrera || '', vigencia: v, vigente: !egresado && v >= hoyISO(), egresado };
  }
  return no;
}

async function api(req, res, partes) {
  const m = req.method, [tipo, a, b] = partes, ip = ipDe(req);
  /* El aviso de Stripe llega sin sesión ni encabezados propios: se acepta solo con su firma */
  if (tipo === 'pagos-linea' && a === 'webhook' && m === 'POST') { if (limite('whk|' + ip, 300, 60000)) return responde(res, 429, { error: 'Demasiadas solicitudes' }); falla('whk|' + ip, 60000); return PL.webhook(req, res, leeCuerpo, responde); }
  if (m !== 'GET' && !req.headers['x-lafragua']) return responde(res, 403, { error: 'Solicitud no permitida' });
  if (!origenOk(req)) return responde(res, 403, { error: 'Origen no permitido' });

  /* --- públicas --- */
  if (tipo === 'yo' && m === 'GET') {
    const s = sesionDe(req), hay = q.nUsr.get().n > 0;
    return responde(res, 200, { modo: 'nube', urlPublica: String(ENV.LF_URL_PUBLICA || ''), inscribete: CAP.inicioActivo(), setup: !hay, usuario: s ? Object.assign(publicoUsuario(s), { dosPasos: SEG.tiene(s.u), debeActivar2fa: s.rol === 'admin' && SEG.cfgSeg().exigir2fa && !SEG.tiene(s.u), privacidadPendiente: SEG.pendienteDe(s.u) }) : null, usuarios: s ? (s.rol === 'admin' ? listaUsuarios() : [publicoUsuario(s)]) : [{ u: '_', name: '', rol: 'consulta', doc: '' }] });
  }
  if (tipo === 'verificar' && m === 'GET') {
    if (limite('ver|' + ip, 60, 60000)) return responde(res, 429, { ok: false, motivo: 'Demasiadas consultas. Espera un minuto e inténtalo de nuevo.' });
    falla('ver|' + ip, 60000);
    const u = new URL(req.url, 'http://x').searchParams, t = u.get('t') || '', id = u.get('id') || '', code = (u.get('c') || '').toLowerCase(), vig = u.get('v') || '', fechaB = u.get('f') || '';
    if (!/^[vcabjhk]$/.test(t) || !/^[A-Za-z0-9_~-]{1,60}$/.test(id) || !/^[0-9a-f]{8}$/.test(code) || ((t === 'a' || t === 'h' || t === 'k') && !/^\d{8}$/.test(vig)) || (t === 'b' && (!/^[SEM]\d{4}$/.test(vig) || !/^\d{8}$/.test(fechaB)))) return responde(res, 400, { ok: false, motivo: 'El código no es válido.' });
    res.setHeader('Cache-Control', 'no-store');
    return responde(res, 200, Object.assign({ consultado: new Date().toISOString() }, verificaDoc(t, id, code, vig, fechaB)));
  }
  if (tipo === 'login' && m === 'POST') {
    const c = await leeJSON(req), u = String(c.u || '').trim().toLowerCase(), clave = typeof c.clave === 'string' ? c.clave : '';
    if (limite('ip|' + ip, 30, 900000) || limite('u|' + ip + '|' + u, 5, 900000)) { audita(u, req, 'Inicio de sesión bloqueado por intentos'); return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.' }); }
    const usr = USUARIO_OK.test(u) ? q.usr.get(u) : null;
    let ok = false;
    if (usr) ok = claveOk(clave, usr); else hashClave(clave, 'sin-usuario-sal');
    if (!ok) { falla('ip|' + ip, 900000); falla('u|' + ip + '|' + u, 900000); audita(u, req, 'Inicio de sesión fallido'); await dormir(400); return responde(res, 401, { error: 'Usuario o contraseña incorrectos.' }); }
    if (usr.rol === 'alumno' && BJ.bajaDe(usr.alumno)) { intentos.delete('u|' + ip + '|' + u); audita(usr.u, req, 'Inicio de sesión rechazado: alumno dado de baja'); return responde(res, 403, { error: MSG_BAJA, bloqueado: true }); }
    if (usr.rol === 'alumno' && bloqueadoPorPago(usr.alumno)) { intentos.delete('u|' + ip + '|' + u); audita(usr.u, req, 'Inicio de sesión rechazado: acceso bloqueado por falta de pago'); return responde(res, 403, { error: MSG_BLOQUEO, bloqueado: true }); }
    intentos.delete('u|' + ip + '|' + u);
    if (usr.totp) return responde(res, 200, { requiere2fa: true, ticket: SEG.emiteTicket(usr.u) });
    nuevaSesion(req, res, usr.u); audita(usr.u, req, 'Inicio de sesión');
    return responde(res, 200, { usuario: publicoUsuario(usr) });
  }
  if (tipo === 'registro' && m === 'POST') {
    if (limite('reg|' + ip, 40, 3600000)) return responde(res, 429, { error: 'Demasiados registros desde esta conexión. Inténtalo más tarde.' });
    const c = await leeJSON(req, 6000); falla('reg|' + ip, 3600000);
    try { return responde(res, 200, CAP.registra(c)); } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  if (tipo === 'login2fa' && m === 'POST') {
    const c = await leeJSON(req, 2000);
    if (limite('f2|' + ip, 40, 900000)) return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' }); falla('f2|' + ip, 900000);
    try {
      const r = SEG.usaTicket(c.ticket, c.codigo), usr = q.usr.get(r.u); if (!usr) return responde(res, 401, { error: 'Usuario no encontrado.' });
      if (usr.rol === 'alumno' && BJ.bajaDe(usr.alumno)) return responde(res, 403, { error: MSG_BAJA, bloqueado: true });
      if (usr.rol === 'alumno' && bloqueadoPorPago(usr.alumno)) return responde(res, 403, { error: MSG_BLOQUEO, bloqueado: true });
      nuevaSesion(req, res, usr.u); audita(usr.u, req, 'Inicio de sesión con verificación en dos pasos' + (r.recuperacion ? ' (código de recuperación)' : ''));
      return responde(res, 200, { usuario: publicoUsuario(usr), recuperacion: r.recuperacion, restantes: SEG.restantes(usr.u) });
    } catch (e) { audita(null, req, 'Código de verificación incorrecto'); await dormir(300); return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  if (tipo === 'configurar' && m === 'POST') {
    const c = await leeJSON(req), hay = q.nUsr.get().n > 0;
    if (hay && !PERMITIR_RECUPERACION) return responde(res, 403, { error: 'El sistema ya está configurado.' });
    if (limite('cfg|' + ip, 8, 900000)) return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });
    if (!tokenSetupOk(c.token)) { falla('cfg|' + ip, 900000); audita(null, req, 'Configuración inicial rechazada (código incorrecto)'); await dormir(400); return responde(res, 403, { error: 'El código de configuración no es correcto.' }); }
    const u = String(c.u || '').trim().toLowerCase(), nombre = String(c.name || '').trim().slice(0, 80), err = validaClave(c.clave, u);
    if (!USUARIO_OK.test(u)) return responde(res, 400, { error: 'El usuario solo puede llevar letras sin acentos, números, punto, guion y guion bajo (3 a 40 caracteres).' });
    if (!nombre) return responde(res, 400, { error: 'Escribe el nombre.' });
    if (err) return responde(res, 400, { error: err });
    const salt = crypto.randomBytes(16).toString('hex'); q.insUsr.run(u, nombre, 'admin', '', salt, hashClave(c.clave, salt), Date.now(), null);
    audita(u, req, hay ? 'Administrador restablecido por recuperación' : 'Configuración inicial: administrador creado'); nuevaSesion(req, res, u);
    return responde(res, 200, { ok: true });
  }

  /* --- requieren sesión --- */
  const s = sesionDe(req);
  if (!s) return responde(res, 401, { error: 'Sesión requerida' });
  const rol = s.rol;
  if (s.forzar && !['logout', 'cambiar-clave'].includes(tipo)) return responde(res, 403, { error: 'Debes cambiar tu contraseña antes de continuar.', forzar: true });
  if (s.contacto && !['logout', 'cambiar-clave', 'contacto'].includes(tipo)) return responde(res, 403, { error: 'Antes de continuar registra tu teléfono (con WhatsApp) y tu correo.', contacto: true });
  if (s.rol === 'admin' && !['logout', 'cambiar-clave', '2fa', 'yo', 'privacidad'].includes(tipo) && SEG.cfgSeg().exigir2fa && !SEG.tiene(s.u)) return responde(res, 403, { error: 'La escuela exige la verificación en dos pasos para los administradores. Actívala para continuar.', requiere2fa: true });

  if (tipo === 'logout' && m === 'POST') { q.borSes.run(s._token); ponCookie(req, res, '', 0); audita(s.u, req, 'Cierre de sesión'); return responde(res, 200, { ok: true }); }

  if (tipo === 'eventos' && m === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n'); const cl = { res, s, u: s.u }; clientes.add(cl); req.on('close', () => clientes.delete(cl)); return;
  }
  if (tipo === 'col' && m === 'GET' && NOMBRE_OK.test(a || '')) {
    if (s.rol === 'alumno') {
      if (!eventoAlumno(s, a, null) && !['students', 'ledger', 'calif', 'constancias', 'egresados', 'fotos', 'recargos', 'practicas', 'prestamos', 'libros', 'grupos', 'materias', 'docentes', 'catalogo', 'solicitudes', 'justificantes', 'avisos', 'facturas', 'fiscal'].includes(a)) return responde(res, 200, { docs: [] });
      const ctx = contextoAlumno(s), docs = [];
      q.lista.all(a).forEach(r => { const d = filtraAlumno(s, a, r.id, JSON.parse(r.data), ctx); if (d) docs.push({ id: r.id, data: d }); });
      return responde(res, 200, { docs });
    }
    if (!puedeLeer(s, a, null)) return responde(res, 200, { docs: [] });
    return responde(res, 200, { docs: q.lista.all(a).filter(r => ((a !== 'planeaciones' && a !== 'asistencia') || puedeLeer(s, a, r.id)) && (a !== 'atencion' || visibleAtencion(s, JSON.parse(r.data)))).map(r => ({ id: r.id, data: reduce(s, a, JSON.parse(r.data)) })) });
  }
  if (tipo === 'doc' && NOMBRE_OK.test(a || '') && NOMBRE_OK.test(b || '')) {
    if (m === 'GET' && s.rol === 'alumno') { const r0 = q.uno.get(a, b), d0 = r0 ? filtraAlumno(s, a, b, JSON.parse(r0.data), contextoAlumno(s)) : null; return responde(res, 200, d0 ? { exists: true, data: d0 } : { exists: false, data: null }); }
    if (m === 'GET') { if (!puedeLeer(s, a, b)) return responde(res, 200, { exists: false, data: null }); const r = q.uno.get(a, b); if (r && a === 'atencion' && !visibleAtencion(s, JSON.parse(r.data))) return responde(res, 200, { exists: false, data: null }); return responde(res, 200, r ? { exists: true, data: reduce(s, a, JSON.parse(r.data)) } : { exists: false, data: null }); }
    if (s.rol === 'alumno' && a === 'solicitudes' && (m === 'PUT' || m === 'PATCH')) return guardaSolicitudAlumno(s, req, res, b, m);
    if (s.rol === 'alumno' && a === 'avisos' && m === 'PATCH') return guardaAvisoLeido(s, req, res, b);
    if ((m === 'PUT' || m === 'PATCH' || m === 'DELETE') && a === 'pagosquit') { audita(s.u, req, 'Intento de cambiar la bitácora de pagos', m + ' ' + b); return responde(res, 403, { error: 'La bitácora de pagos solo la escribe el sistema.' }); }
    if (m === 'PUT' || m === 'PATCH' || m === 'DELETE') {
      if (!puedeEscribir(s, a, b)) { audita(s.u, req, 'Escritura denegada', m + ' ' + a + '/' + b); return responde(res, 403, { error: 'No tienes permiso para hacer esto.' }); }
      if (m === 'DELETE') { const r0 = q.uno.get(a, b); if (protegeBorrado(s, req, res, { accion: 'DELETE', col: a, id: b, viejo: r0 ? JSON.parse(r0.data) : null })) return; if (a === 'ledger' && r0) bitacoraPagos(s, req, b, JSON.parse(r0.data), null, 'Se eliminó el historial de pagos'); if (a === 'students') { const rl = q.uno.get('ledger', b); if (rl) bitacoraPagos(s, req, b, JSON.parse(rl.data), null, 'Se eliminó al alumno'); } q.borra.run(a, b); difunde(a, b); if (a === 'students') for (const c of COLS_DEL_ALUMNO) { q.borra.run(c, b); difunde(c, b); } cobHook(a, b); return responde(res, 200, { ok: true }); }
      let cuerpo; try { cuerpo = JSON.parse((await leeCuerpo(req, 6 * 1024 * 1024)).toString('utf8') || '{}'); } catch (e) { if (e.cod) throw e; return responde(res, 400, { error: 'JSON no válido' }); }
      if (cuerpo === null || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return responde(res, 400, { error: 'Se esperaba un objeto' });
      let nuevo = cuerpo; if (m === 'PATCH') { const r = q.uno.get(a, b); nuevo = Object.assign(r ? JSON.parse(r.data) : {}, cuerpo); }
      if (a === 'libros' || a === 'prestamos' || a === 'inventario') { const er = a === 'libros' ? validaLibro(b, nuevo) : a === 'prestamos' ? validaPrestamos(nuevo) : validaInventario(nuevo); if (er) return responde(res, 400, { error: er }); }
      if (a === 'reinscripciones') { const er = validaReinsc(b, nuevo); if (er) return responde(res, 400, { error: er }); }
      if (a === 'comunicados') { const er = validaComunicado(b, nuevo); if (er) return responde(res, 400, { error: er }); }
      if (a === 'quejas') { const er = validaQueja(b, nuevo); if (er) return responde(res, er.startsWith('Los mensajes') ? 403 : 400, { error: er }); }
      if (a === 'proveedores' || a === 'gastos') { const er = a === 'proveedores' ? validaProveedor(b, nuevo) : validaGastos(nuevo); if (er) return responde(res, 400, { error: er }); }
      if (a === 'practicas' || a === 'seguim') { const er = a === 'practicas' ? validaPracticas(nuevo) : validaSeguim(nuevo); if (er) return responde(res, 400, { error: er }); }
      if (a === 'recargos') { if (b === '_config' && s.rol !== 'admin') return responde(res, 403, { error: 'Solo el administrador cambia los ajustes de recargos.' }); const er = validaRecargos(b, nuevo); if (er) return responde(res, 400, { error: er }); }
      if (a === 'agenda') { const er = b === '_ajustes' ? validaAjustes(nuevo) : validaEvento(nuevo); if (er) return responde(res, 400, { error: er }); }
      if (s.rol !== 'admin') { const r1 = q.uno.get(a, b); if (protegeBorrado(s, req, res, { accion: 'PUT', col: a, id: b, viejo: r1 ? JSON.parse(r1.data) : null, nuevo })) return; }
      /* Planeaciones: quien las sube no puede aprobarlas; si cambia sus archivos, vuelven a revisión */
      if (a === 'planeaciones' && s.rol !== 'admin' && (s.perm || {}).escolar !== 'editar') {
        const r2 = q.uno.get(a, b), viejo2 = r2 ? JSON.parse(r2.data) : {}, ids = x => ((x && x.files) || []).map(f => f.id).sort().join(',');
        ['estado', 'revisor', 'revFecha', 'motivo'].forEach(k => { if (viejo2[k] !== undefined) nuevo[k] = viejo2[k]; else delete nuevo[k]; });
        if (ids(nuevo) !== ids(viejo2) || (!viejo2.estado && ids(nuevo))) { if (ids(nuevo)) { nuevo.estado = 'pendiente'; delete nuevo.revisor; delete nuevo.revFecha; delete nuevo.motivo; } else { delete nuevo.estado; delete nuevo.revisor; delete nuevo.revFecha; delete nuevo.motivo; } }
      }
      /* Si el docente cambia sus puntos de evaluación, la planeación aprobada o denegada vuelve a revisión */
      let reabre = null;
      if (a === 'criterios' && s.rol !== 'admin' && (s.perm || {}).escolar !== 'editar') {
        const rc = q.uno.get(a, b), vc = rc ? JSON.parse(rc.data) : {}, rp = q.uno.get('planeaciones', b);
        if (rp && JSON.stringify(vc.items || []) !== JSON.stringify(nuevo.items || [])) { const dp = JSON.parse(rp.data); if (dp.estado === 'aprobada' || dp.estado === 'denegada') { dp.estado = 'pendiente'; delete dp.revisor; delete dp.revFecha; delete dp.motivo; reabre = dp; } }
      }
      /* Atención personalizada y prospectos: el autor queda fijo; lo confidencial es solo de su autor; las notas del seguimiento solo se agregan */
      if (a === 'atencion' || a === 'prospectos') {
        const rv3 = q.uno.get(a, b); let v3 = null; try { v3 = rv3 ? JSON.parse(rv3.data) : null; } catch (e) {}
        if (a === 'atencion') { if (v3) { nuevo.creador = v3.creador; if (v3.privado && v3.creador !== s.u && s.rol !== 'admin') return responde(res, 403, { error: 'Este registro es confidencial.' }); if (nuevo.privado !== v3.privado && v3.creador !== s.u && s.rol !== 'admin') nuevo.privado = v3.privado; } else nuevo.creador = s.u; }
        if (s.rol !== 'admin') { const ant = (v3 && v3.notas) || [], nvas = Array.isArray(nuevo.notas) ? nuevo.notas : []; if (nvas.length < ant.length || ant.some((n, i) => JSON.stringify(n) !== JSON.stringify(nvas[i]))) return responde(res, 403, { error: 'Las notas del seguimiento no se pueden editar ni borrar: agrega una nota nueva.' }); }
      }
      /* La baja de un alumno solo se registra con la decisión de Control escolar (API de bajas): editar el alumno no la quita ni la pone */
      if (a === 'students' && s.rol !== 'admin') { const rv4 = q.uno.get('students', b); let v4 = null; try { v4 = rv4 ? JSON.parse(rv4.data) : null; } catch (e) {} if (v4 && v4.baja) nuevo.baja = v4.baja; else delete nuevo.baja; if (v4 && v4.movimientos) nuevo.movimientos = v4.movimientos; else delete nuevo.movimientos; }
      /* Un periodo cerrado ya no admite cambios de calificaciones ni de asistencia (solo el Administrador lo puede reabrir) */
      if (s.rol !== 'admin') {
        if (a === 'asistencia') { const rm = q.uno.get('materias', b); let mm = null; try { mm = rm ? JSON.parse(rm.data) : null; } catch (e) {} if (mm && matCerrada(b)) return responde(res, 403, { error: 'Esa asignatura está cerrada (su bloque o el periodo ' + mm.per + '): la asistencia ya no se puede cambiar.' }); }
        if (a === 'calif') { const rv = q.uno.get('calif', b); let vv = {}; try { vv = rv ? JSON.parse(rv.data) : {}; } catch (e) {} const ci = d => ((d && d.items) || []).filter(i => i && ((i.per && perCerrado(i.per)) || (i.mid && matCerrada(i.mid)))).map(i => JSON.stringify(i)).sort().join('|'); if (ci(vv) !== ci(nuevo)) return responde(res, 403, { error: 'Hay calificaciones de un periodo cerrado: ya no se pueden cambiar. El Administrador puede reabrir el periodo.' }); }
        if (a === 'ciclos') { const rc2 = q.uno.get('ciclos', b); let vc = {}; try { vc = rc2 ? JSON.parse(rc2.data) : {}; } catch (e) {} const abiertos = Object.keys((vc.bloques || {})).filter(k => vc.bloques[k] && vc.bloques[k].cerrado && !((nuevo.bloques || {})[k] && nuevo.bloques[k].cerrado)); if ((vc.cerrado && !nuevo.cerrado) || abiertos.length) return responde(res, 403, { error: 'Solo el Administrador puede reabrir un periodo o un bloque.' }); }
      }
      /* Plazo para capturar calificaciones: 3 días después de la evaluación (o la prórroga que dé Control escolar). Solo rige para docentes */
      if (a === 'calif' && s.rol !== 'admin' && (s.perm || {}).escolar !== 'editar') {
        const rv2 = q.uno.get('calif', b); let v2 = {}; try { v2 = rv2 ? JSON.parse(rv2.data) : {}; } catch (e) {}
        const mapa = d => { const o = {}; ((d && d.items) || []).forEach(i => { if (i && i.id) o[i.id] = JSON.stringify(i); }); return o; }, A = mapa(v2), N = mapa(nuevo), hoyS = hoyMx();
        for (const k of new Set([...Object.keys(A), ...Object.keys(N)])) {
          if (A[k] === N[k]) continue; const it = JSON.parse(N[k] || A[k]), rm = it.mid ? q.uno.get('materias', it.mid) : null; let mm = null; try { mm = rm ? JSON.parse(rm.data) : null; } catch (e) {}
          if (mm && mm.ev) { const def = sumaDias(mm.ev, 3), lim = mm.prorroga && mm.prorroga > def ? mm.prorroga : def; if (hoyS > lim) return responde(res, 403, { error: 'El plazo para capturar las calificaciones de «' + mm.nom + '» venció el ' + lim.split('-').reverse().join('/') + '. Pide una prórroga a Control escolar.' }); }
        }
      }
      const viejoAv = (a === 'solicitudes' || a === 'planeaciones' || a === 'materias') ? q.uno.get(a, b) : null;
      if (a === 'ledger') { const rv = q.uno.get(a, b); if (rv) bitacoraPagos(s, req, b, JSON.parse(rv.data), nuevo, ''); }
      q.pon.run(a, b, JSON.stringify(nuevo), Date.now()); difunde(a, b); cobHook(a, b);
      if (a === 'reinscripciones' && b === '_config') { try { reinscRevisa(); } catch (e) { console.error('Reinscripción:', e.message); } }
      if (a === 'solicitudes' || (a === 'planeaciones' && (s.rol === 'admin' || (s.perm || {}).escolar === 'editar'))) { try { const vv = viejoAv ? JSON.parse(viejoAv.data) : null; if (a === 'solicitudes') AV.hookSolicitud(b, vv, nuevo); else AV.hookPlaneacion(b, vv, nuevo); } catch (e) { console.error('Avisos:', e.message); } }
      if (a === 'materias') { try { AV.hookEvaluacion(b, viejoAv ? JSON.parse(viejoAv.data) : null, nuevo); } catch (e) { console.error('Avisos:', e.message); } }
      if (reabre) { q.pon.run('planeaciones', b, JSON.stringify(reabre), Date.now()); difunde('planeaciones', b); }
      return responde(res, 200, { ok: true });
    }
  }
  if (tipo === 'lock' && m === 'POST' && NOMBRE_OK.test(a || '') && NOMBRE_OK.test(b || '')) {
    if (!puedeEscribir(s, a, b)) return responde(res, 403, { error: 'No tienes permiso para hacer esto.' });
    const c = await leeJSON(req, 10000), k = a + '/' + b, ahora = Date.now(), v = candados.get(k);
    if (!v || v.exp < ahora || v.holder === c.holder) { candados.set(k, { holder: String(c.holder || ''), exp: ahora + Math.min(Number(c.ttlMs) || 4000, 30000) }); return responde(res, 200, { acquired: true }); }
    return responde(res, 200, { acquired: false });
  }
  if (tipo === 'archivo') {
    const privSolicitado = req.headers['x-privado'] === '1';
    if (m === 'DELETE') { const inf = q.uArch.get(a || ''); if (!puedeArchivos(s, !!(inf && inf.privado))) return responde(res, 403, { error: 'No tienes permiso para quitar archivos.' }); if (inf && inf.privado && s.rol !== 'admin' && inf.dueno !== s.u && !(inf.cat === 'certificado' ? nivel(s, 'a286') === 'editar' : (inf.cat === 'planeacion' || inf.cat === 'solicitud' || inf.cat === 'resguardo') ? nivel(s, 'escolar') === 'editar' : nivel(s, 'expedientes') === 'editar')) return responde(res, 403, { error: 'Ese archivo no es tuyo.' }); }
    else if (s.rol === 'alumno') {
      /* Un alumno solo puede anexar comprobantes (PDF, JPG o PNG, hasta 10 MB) a sus solicitudes */
      if (m !== 'POST' || a || !privSolicitado || req.headers['x-categoria'] !== 'solicitud') return responde(res, 403, { error: 'No tienes permiso para subir archivos.' });
      if (!/^(application\/pdf|image\/jpeg|image\/png)/.test(String(req.headers['content-type'] || ''))) return responde(res, 400, { error: 'El archivo debe ser PDF, JPG o PNG.' });
      if (q.cuentaArch.get(s.u, Date.now() - 86400000).n >= 20) return responde(res, 429, { error: 'Subiste demasiados archivos hoy. Inténtalo mañana.' });
    }
    else if (!puedeArchivos(s, privSolicitado) && !(privSolicitado && req.headers['x-categoria'] === 'factura' && nivel(s, 'pagos') === 'editar')) return responde(res, 403, { error: 'No tienes permiso para subir archivos.' });
    if (m === 'DELETE' && ID_ARCH.test(a || '') && s.rol !== 'admin') { const inf2 = q.uArch.get(a); if (q.archRef.get('%' + a + '%') && protegeBorrado(s, req, res, { accion: 'ARCHIVO', col: 'archivo', id: a, descripcion: 'Eliminar el archivo «' + ((inf2 && inf2.nombre) || a) + '»' })) return; }
    const nombre = () => decodeURIComponent(String(req.headers['x-nombre'] || 'archivo')).slice(0, 200), mime = () => String(req.headers['content-type'] || 'application/octet-stream').slice(0, 100), priv = () => (req.headers['x-privado'] === '1' ? 1 : 0), cat = () => (['planeacion', 'solicitud', 'resguardo', 'certificado', 'contrato', 'factura'].includes(req.headers['x-categoria']) ? req.headers['x-categoria'] : '');
    if (m === 'POST' && !a) { const buf = await leeCuerpo(req, s.rol === 'alumno' ? 10 * 1024 * 1024 : 26 * 1024 * 1024), id = crypto.randomBytes(16).toString('hex'); fs.writeFileSync(path.join(ARCH, id), buf); q.ponArch.run(id, nombre(), mime(), buf.length, Date.now(), priv(), s.u, cat()); return responde(res, 200, { id, sizeBytes: buf.length }); }
    if (ID_ARCH.test(a || '')) {
      if (m === 'PUT') { const buf = await leeCuerpo(req, 26 * 1024 * 1024); fs.writeFileSync(path.join(ARCH, a), buf); q.ponArch.run(a, nombre(), mime(), buf.length, Date.now(), priv(), s.u, cat()); return responde(res, 200, { id: a, sizeBytes: buf.length }); }
      if (m === 'DELETE') { try { fs.unlinkSync(path.join(ARCH, a)); } catch (e) {} q.bArch.run(a); return responde(res, 200, { ok: true }); }
    }
  }

  /* --- usuarios y seguridad --- */
  if (tipo === 'usuarios') {
    if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador puede administrar usuarios.' });
    if (m === 'GET' && !a) return responde(res, 200, { usuarios: listaUsuarios() });
    /* Acceso de un alumno: usuario, estado y, si aún no la cambia, su contraseña inicial */
    if (m === 'GET' && a === 'alumno' && b && NOMBRE_OK.test(b)) {
      const r = q.usrDeAlumno.get(b);
      if (!r) return responde(res, 200, { tiene: false });
      const temporal = r.temporal ? descifra(r.temporal) : null;
      if (temporal) audita(s.u, req, 'Consultó la contraseña inicial de un alumno', 'usuario ' + r.u);
      return responde(res, 200, { tiene: true, u: r.u, forzar: !!r.forzar, temporal });
    }
    /* Accesos de alumnos: usuario y contraseña inicial (deben cambiarla al entrar) */
    if (m === 'POST' && a === 'alumnos') {
      const c = await leeJSON(req, 400000), items = Array.isArray(c.items) ? c.items.slice(0, 40) : [], hechos = [], omitidos = [];
      for (const it of items) {
        const u = String(it.u || '').trim().toLowerCase(), alumno = String(it.alumno || ''), nombre = String(it.name || '').trim().slice(0, 80), clave = String(it.clave || '');
        if (!USUARIO_OK.test(u)) { omitidos.push({ u, motivo: 'El usuario no es válido' }); continue; }
        if (!NOMBRE_OK.test(alumno) || !q.uno.get('students', alumno)) { omitidos.push({ u, motivo: 'El alumno no existe' }); continue; }
        const err = validaClave(clave, u); if (err) { omitidos.push({ u, motivo: err }); continue; }
        const ex = q.usr.get(u);
        if (ex && !(ex.rol === 'alumno' && ex.alumno === alumno)) { omitidos.push({ u, motivo: 'Ese usuario ya existe y pertenece a otra persona' }); continue; }
        const previo = q.usrAlumno.all().find(x => x.alumno === alumno && x.u !== u);
        if (previo) { omitidos.push({ u, motivo: 'El alumno ya tiene el usuario ' + previo.u }); continue; }
        const salt = crypto.randomBytes(16).toString('hex'), hash = await hashClaveAsync(clave, salt);
        q.insUsr.run(u, nombre || u, 'alumno', '', salt, hash, ex ? ex.creado : Date.now(), null); q.setAlumno.run(alumno, u); q.setForzar.run(1, u); q.setTemporal.run(cifra(clave), u);
        if (ex) q.borSesU.run(u);
        hechos.push(u);
      }
      audita(s.u, req, 'Accesos de alumnos', hechos.length + ' creados o restablecidos' + (omitidos.length ? ' · ' + omitidos.length + ' omitidos' : ''));
      return responde(res, 200, { ok: hechos, omitidos });
    }
    if (m === 'POST' && !a) {
      const c = await leeJSON(req), u = String(c.u || '').trim().toLowerCase(), nombre = String(c.name || '').trim().slice(0, 80), r = String(c.rol || ''), doc = String(c.doc || '');
      if (!USUARIO_OK.test(u)) return responde(res, 400, { error: 'El usuario solo puede llevar letras sin acentos, números, punto, guion y guion bajo (3 a 40 caracteres).' });
      if (!nombre) return responde(res, 400, { error: 'Escribe el nombre.' });
      if (!ROLES.includes(r)) return responde(res, 400, { error: 'Rol no válido.' });
      const ex = q.usr.get(u);
      if (ex && ex.rol === 'alumno') return responde(res, 400, { error: 'Los accesos de alumnos se administran desde «Accesos de alumnos».' });
      /* Si la solicitud no trae módulos (por ejemplo al restablecer una clave), se conservan los que ya tenía */
      const vm = (c.modulos === undefined && ex) ? { ok: true, valor: parseModulos(ex.modulos) } : validaModulos(c.modulos); if (!vm.ok) return responde(res, 400, { error: 'Los permisos de módulos no son válidos.' });
      const mods = r === 'admin' ? null : vm.valor;
      const docUsar = doc || ((c.modulos === undefined && ex) ? (ex.doc || '') : '');
      const necesitaDoc = r === 'docente' || !!(mods && mods.docente === 'editar');
      if (necesitaDoc && !docUsar) return responde(res, 400, { error: 'Elige el docente al que pertenece este usuario.' });
      if (ex && ex.rol === 'admin' && r !== 'admin' && q.nAdm.get().n < 2) return responde(res, 400, { error: 'Debe quedar al menos un administrador.' });
      if (!ex || c.clave) { const err = validaClave(c.clave, u); if (err) return responde(res, 400, { error: err }); }
      if (!ex) { const salt = crypto.randomBytes(16).toString('hex'); q.insUsr.run(u, nombre, r, necesitaDoc ? docUsar : '', salt, hashClave(c.clave, salt), Date.now(), mods ? JSON.stringify(mods) : null); audita(s.u, req, 'Usuario creado', u + ' (' + r + ')' + (mods ? ' · módulos: ' + Object.keys(mods).map(k => k + '=' + mods[k]).join(', ') : '')); }
      else {
        q.updUsr.run(nombre, r, necesitaDoc ? docUsar : '', mods ? JSON.stringify(mods) : null, u);
        if (c.clave) { const salt = crypto.randomBytes(16).toString('hex'); q.insUsr.run(u, nombre, r, necesitaDoc ? docUsar : '', salt, hashClave(c.clave, salt), ex.creado, mods ? JSON.stringify(mods) : null); q.borSesU.run(u); }
        audita(s.u, req, 'Usuario modificado', u + ' (' + r + ')' + (mods ? ' · módulos: ' + Object.keys(mods).map(k => k + '=' + mods[k]).join(', ') : '') + (c.clave ? ' · nueva contraseña' : ''));
        clientes.forEach(cl => { if (cl.u === u) { try { cl.res.end(); } catch (e) {} clientes.delete(cl); } });
      }
      return responde(res, 200, { usuarios: listaUsuarios() });
    }
    if (m === 'DELETE' && a) {
      const ex = q.usr.get(String(a).toLowerCase()); if (!ex) return responde(res, 404, { error: 'No existe ese usuario.' });
      if (ex.u === s.u) return responde(res, 400, { error: 'No puedes eliminar tu propio usuario.' });
      if (ex.rol === 'admin' && q.nAdm.get().n < 2) return responde(res, 400, { error: 'Debe quedar al menos un administrador.' });
      q.borUsr.run(ex.u); q.borSesU.run(ex.u); audita(s.u, req, 'Usuario eliminado', ex.u); return responde(res, 200, { usuarios: listaUsuarios() });
    }
  }
  if (tipo === 'cambiar-clave' && m === 'POST') {
    const c = await leeJSON(req), usr = q.usr.get(s.u);
    if (limite('pw|' + s.u, 5, 900000)) return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });
    if (!claveOk(String(c.actual || ''), usr)) { falla('pw|' + s.u, 900000); await dormir(400); return responde(res, 400, { error: 'La contraseña actual no es correcta.' }); }
    const err = validaClave(c.nueva, s.u); if (err) return responde(res, 400, { error: err });
    const vct = s.contacto ? validaContacto(c) : null; if (vct && vct.error) return responde(res, 400, { error: vct.error });
    const salt = crypto.randomBytes(16).toString('hex'); q.insUsr.run(s.u, usr.nombre, usr.rol, usr.doc, salt, hashClave(c.nueva, salt), usr.creado, usr.modulos || null); q.borSesUmenos.run(s.u, s._token); q.setForzar.run(0, s.u); q.setTemporal.run(null, s.u);
    if (vct) guardaContacto(s, vct, req);
    audita(s.u, req, 'Cambió su contraseña'); return responde(res, 200, { ok: true });
  }
  if (tipo === 'contacto' && m === 'POST') {
    if (s.rol !== 'alumno' || !s.alumno) return responde(res, 403, { error: 'Solo los alumnos registran su contacto aquí.' });
    const v = validaContacto(await leeJSON(req)); if (v.error) return responde(res, 400, { error: v.error });
    if (!guardaContacto(s, v, req)) return responde(res, 404, { error: 'No se encontró tu expediente.' });
    return responde(res, 200, { ok: true });
  }
  if (tipo === 'cobranza') return rutaCobranza(s, req, res, m, a);
  if (tipo === 'borrados') {
    if (m === 'GET' && !a) {
      if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador.' });
      const L = q.listaBor.all().map(vistaBorrado);
      return responde(res, 200, { pendientes: L.filter(x => x.estado === 'pendiente'), historial: L.filter(x => x.estado !== 'pendiente') });
    }
    const bo = a && NOMBRE_OK.test(a) ? q.getBor.get(a) : null;
    if (!bo) return responde(res, 404, { error: 'No existe esa solicitud.' });
    if (m === 'GET' && !b) { if (bo.u !== s.u && rol !== 'admin') return responde(res, 404, { error: 'No existe esa solicitud.' }); return responde(res, 200, vistaBorrado(bo)); }
    if (m === 'POST' && b === 'solicitar') {
      if (bo.u !== s.u) return responde(res, 403, { error: 'No es tu solicitud.' });
      if (bo.estado !== 'borrador') return responde(res, 409, { error: 'La solicitud ya fue enviada.' });
      q.pasaBor.run(Date.now(), bo.id); audita(s.u, req, 'Solicitó autorización para borrar', bo.descripcion); envioBorrado(s.u);
      return responde(res, 200, vistaBorrado(q.getBor.get(bo.id)));
    }
    if (m === 'POST' && b === 'clave') {
      if (bo.u !== s.u) return responde(res, 403, { error: 'No es tu solicitud.' });
      if (!['borrador', 'pendiente'].includes(bo.estado)) return responde(res, 409, { error: 'La solicitud ya fue resuelta.' });
      const c = await leeJSON(req), adm = q.admins.all();
      if (!adm.length) return responde(res, 409, { error: 'No hay un usuario administrador configurado.' });
      if (limite('aut|' + s.u, 5, 900000)) return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });
      const hit = adm.find(x => claveOk(String(c.clave || ''), x));
      if (!hit) { falla('aut|' + s.u, 900000); audita(s.u, req, 'Autorización de borrado con contraseña fallida', bo.descripcion); await dormir(400); return responde(res, 403, { error: 'Contraseña del encargado incorrecta.' }); }
      q.updBor.run('aprobada', 'clave', hit.u, Date.now(), '', Date.now() + VENTANA_BORRADO, bo.id);
      audita(s.u, req, 'Borrado autorizado con la contraseña del encargado', bo.descripcion + ' · ' + hit.u); envioBorrado(s.u);
      return responde(res, 200, vistaBorrado(q.getBor.get(bo.id)));
    }
    if (m === 'POST' && b === 'resolver') {
      if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador puede aprobar o denegar.' });
      if (bo.estado !== 'pendiente') return responde(res, 409, { error: 'La solicitud ya fue resuelta.' });
      const c = await leeJSON(req), ap = c.accion === 'aprobar';
      if (!ap && c.accion !== 'denegar') return responde(res, 400, { error: 'Acción no válida.' });
      q.updBor.run(ap ? 'aprobada' : 'denegada', 'solicitud', s.u, Date.now(), String(c.motivo || '').slice(0, 200), ap ? Date.now() + VENTANA_BORRADO : null, bo.id);
      audita(s.u, req, ap ? 'Aprobó un borrado' : 'Denegó un borrado', bo.u + ': ' + bo.descripcion); envioBorrado(bo.u);
      return responde(res, 200, vistaBorrado(q.getBor.get(bo.id)));
    }
    return responde(res, 404, { error: 'No encontrado' });
  }
  if (tipo === 'autoriza-admin' && m === 'POST') {
    if (rol !== 'admin' && nivel(s, 'pagos') !== 'editar') return responde(res, 403, { error: 'No tienes permiso para hacer esto.' });
    const c = await leeJSON(req), adm = q.admins.all();
    if (!adm.length) return responde(res, 409, { error: 'No hay un usuario administrador configurado.' });
    if (limite('aut|' + s.u, 5, 900000)) return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });
    const hit = adm.find(x => claveOk(String(c.clave || ''), x));
    if (!hit) { falla('aut|' + s.u, 900000); audita(s.u, req, 'Autorización de administrador fallida'); await dormir(400); return responde(res, 403, { error: 'Contraseña de administrador incorrecta.' }); }
    audita(s.u, req, 'Autorización de administrador', 'autorizó: ' + hit.u + (c.motivo ? ' · ' + String(c.motivo).slice(0, 120) : '')); return responde(res, 200, { ok: true, nombre: hit.nombre });
  }
  if (tipo === 'auditoria' && m === 'GET') { if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador.' }); return responde(res, 200, { registros: q.auditoria.all().map(r => ({ fecha: new Date(r.fecha).toISOString(), u: r.u, ip: r.ip, accion: r.accion, detalle: r.detalle })) }); }
  if (tipo === 'respaldo') {
    if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador.' });
    if (m === 'POST' && !a) { try { const d = respaldar(); audita(s.u, req, 'Respaldo manual en el servidor'); return responde(res, 200, { ok: true, carpeta: d }); } catch (e) { return responde(res, 500, { error: e.message }); } }
    if (m === 'GET' && a === 'descargar') { audita(s.u, req, 'Descargó el respaldo completo'); try { await respaldoCompleto(res); } catch (e) { console.error(e.message); try { res.end(); } catch (x) {} } return; }
  }

  /* Botón «Inscríbete» del inicio: lo configura quien administra prospectos */
  if (tipo === 'captacion' && a === 'inicio') {
    if (m === 'GET' && nivel(s, 'prospectos') !== 'none') return responde(res, 200, CAP.cfgInicio());
    if (m === 'PUT' && nivel(s, 'prospectos') === 'editar') { try { CAP.guardaInicio(await leeJSON(req, 500)); audita(s.u, req, 'Cambió el botón Inscríbete del inicio'); return responde(res, 200, Object.assign({ ok: true }, CAP.cfgInicio())); } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); } }
    return responde(res, 403, { error: 'No tienes permiso.' });
  }
  /* Cambios de grupo y de plan de un alumno */
  if (tipo === 'alumnos' && a === 'mover' && m === 'POST') {
    if (!(rol === 'admin' || nivel(s, 'escolar') === 'editar')) return responde(res, 403, { error: 'Solo Control escolar con permiso de edición.' });
    try {
      const c = await leeJSON(req, 2000); if (!NOMBRE_OK.test(String(c.sid || ''))) return responde(res, 400, { error: 'Alumno no válido.' });
      const st = c.tipo === 'plan' ? MOV.cambiaPlan(String(c.sid), c.plan, c.grupo ? String(c.grupo) : '', c.motivo, s) : (c.tipo === 'grupo' ? MOV.cambiaGrupo(String(c.sid), c.grupo, c.motivo, s) : null);
      if (!st) return responde(res, 400, { error: 'Acción no válida.' }); return responde(res, 200, { ok: true });
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Evaluación docente: el alumno evalúa de forma anónima; Control escolar lee los resultados */
  if (tipo === 'evaldoc') {
    try {
      if (rol === 'alumno') {
        if (!s.alumno) return responde(res, 403, { error: 'No permitido.' });
        if (m === 'GET' && a === 'mias') return responde(res, 200, EVD.mias(s.alumno));
        if (m === 'POST' && !a) {
          if (limite('evd|' + s.u, 40, 3600000)) return responde(res, 429, { error: 'Demasiados intentos. Inténtalo más tarde.' });
          falla('evd|' + s.u, 3600000);
          return responde(res, 200, EVD.envia(s, await leeJSON(req, 8000)));
        }
        return responde(res, 403, { error: 'No permitido.' });
      }
      const edE = rol === 'admin' || nivel(s, 'escolar') === 'editar';
      if (m === 'POST' && (a === 'encuesta' || a === 'encuesta-borrar')) {
        if (!edE) return responde(res, 403, { error: 'Solo Control escolar con permiso de edición.' });
        const c = await leeJSON(req, 60000);
        if (a === 'encuesta') { const n = EVD.guardaEnc(c); audita(s.u, req, (c.id ? 'Editó' : 'Creó') + ' la encuesta de evaluación docente «' + n.nombre + '» (' + n.per + ', ' + n.estado + ')'); return responde(res, 200, { ok: true, enc: n }); }
        const r0 = EVD.borraEnc(c.id); audita(s.u, req, 'Eliminó una encuesta de evaluación docente'); return responde(res, 200, r0);
      }
      if (m === 'POST') return responde(res, 403, { error: 'Solo los alumnos evalúan a sus docentes.' });
      if (rol === 'docente' && m === 'GET' && a === 'docente') return s.doc ? responde(res, 200, EVD.paraDocente(s.doc)) : responde(res, 403, { error: 'Tu usuario no está ligado a un docente.' });
      const ed = rol === 'admin' || nivel(s, 'escolar') === 'editar', ver = ed || nivel(s, 'escolar') !== 'none';
      if (!ver) return responde(res, 403, { error: 'No tienes permiso.' });
      if (m === 'GET' && a === 'resultados') return responde(res, 200, { cfg: EVD.cfg(), respuestas: EVD.resultados(), encuestas: EVD.encuestas(), plantilla: EVD.plantilla() });
      if (m === 'GET' && a === 'config') return responde(res, 200, EVD.cfg());
      if (m === 'PUT' && a === 'config') { if (!ed) return responde(res, 403, { error: 'Solo Control escolar con permiso de edición.' }); const c = EVD.guardaCfg(await leeJSON(req, 500)); audita(s.u, req, 'Cambió la configuración de la evaluación docente'); return responde(res, 200, Object.assign({ ok: true }, c)); }
      return responde(res, 404, { error: 'No encontrado' });
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Buzón de quejas y sugerencias: el alumno escribe (con su nombre o de forma anónima con folio); Control escolar atiende */
  if (tipo === 'buzon') {
    try {
      if (rol !== 'alumno' || !s.alumno) return responde(res, 403, { error: 'El buzón es para alumnos. El personal atiende los mensajes desde Control escolar.' });
      const vista = d => ({ folio: d.folio, fecha: d.fecha, tipo: d.tipo, area: d.area, asunto: d.asunto, texto: d.texto, anonimo: !!d.anonimo, estado: d.estado, respuestas: (d.respuestas || []).filter(r => r.publica !== false).map(r => ({ f: r.f, por: r.por, texto: r.texto })) });
      if (m === 'GET' && a === 'mias') {
        const o = q.lista.all('quejas').map(r => { try { return JSON.parse(r.data); } catch (e) { return null; } }).filter(d => d && !d.anonimo && d.sid === s.alumno).sort((x, y) => String(y.fecha).localeCompare(String(x.fecha)) || String(y.folio).localeCompare(String(x.folio)));
        return responde(res, 200, { mensajes: o.map(vista) });
      }
      if (m === 'GET' && a === 'folio') {
        if (limite('bzf|' + s.u, 30, 3600000)) return responde(res, 429, { error: 'Demasiadas consultas. Inténtalo más tarde.' });
        falla('bzf|' + s.u, 3600000);
        const f = String(b || '').toUpperCase().trim(), d = /^BZ-[A-Z0-9]{8}$/.test(f) ? leeDoc('quejas', f) : null;
        if (!d || !(d.anonimo || d.sid === s.alumno)) return responde(res, 404, { error: 'No encontramos ese folio.' });
        return responde(res, 200, { mensaje: vista(d) });
      }
      if (m === 'POST' && !a) {
        if (limite('bz|' + s.u, 10, 3600000)) return responde(res, 429, { error: 'Enviaste muchos mensajes. Inténtalo más tarde.' });
        const c = await leeJSON(req, 6000), t = v => String(v == null ? '' : v).trim();
        if (!BZ_TIPOS.includes(c.tipo)) return responde(res, 400, { error: 'Elige el tipo de mensaje.' });
        if (!BZ_AREAS.includes(c.area)) return responde(res, 400, { error: 'Elige el área a la que va dirigido.' });
        if (t(c.asunto).length < 3 || t(c.asunto).length > 120) return responde(res, 400, { error: 'El asunto debe tener entre 3 y 120 caracteres.' });
        if (t(c.texto).length < 10 || t(c.texto).length > 2000) return responde(res, 400, { error: 'El mensaje debe tener entre 10 y 2000 caracteres.' });
        falla('bz|' + s.u, 3600000);
        let folio; do { const b8 = crypto.randomBytes(8); folio = 'BZ-' + Array.from(b8, x => BZ_ABC[x % BZ_ABC.length]).join(''); } while (leeDoc('quejas', folio));
        const anon = c.anonimo === true, d = { folio, fecha: hoyMx(), tipo: c.tipo, area: c.area, asunto: t(c.asunto), texto: t(c.texto), anonimo: anon, estado: 'nuevo', respuestas: [], interna: [] };
        if (!anon) { d.sid = s.alumno; const al = leeDoc('students', s.alumno) || {}; d.nombre = al.nombre || ''; d.mat = al.mat || ''; }
        q.pon.run('quejas', folio, JSON.stringify(d), Date.now());
        if (!anon) audita(s.u, req, 'Envió un mensaje al buzón (' + folio + ')');
        return responde(res, 200, { ok: true, folio, anonimo: anon });
      }
      return responde(res, 404, { error: 'No encontrado' });
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Reinscripción en línea: el alumno confirma si continúa el siguiente periodo (con ventana de fechas y revisión de adeudo) */
  if (tipo === 'reinscripcion') {
    try {
      if (m === 'POST' && a === 'recordar') {
        if (!(rol === 'admin' || nivel(s, 'escolar') === 'editar')) return responde(res, 403, { error: 'Solo Control escolar con permiso de edición.' });
        const c = rqCfgSrv(), hoy = hoyMx(); if (!rqVentana(c, hoy)) return responde(res, 409, { error: 'La reinscripción no está abierta: no hay a quién recordar.' });
        const mk = rqSis(), mk2 = mk.periodo === c.periodo ? mk : { periodo: c.periodo, abrio: '', recordado: '', auto: false };
        if (mk2.recordado === hoy) return responde(res, 409, { error: 'Hoy ya se envió un recordatorio. Inténtalo mañana.' });
        const n = rqAvisa(rqSinResponder(c), 'Recordatorio: reinscripción ' + c.periodo, 'Aún no confirmas si continuarás el siguiente periodo.' + (c.hasta ? ' Tienes hasta el ' + rqFl(c.hasta) + '.' : '') + ' Entra a tu portal y responde.', 'rq:' + c.periodo + ':rec:' + hoy);
        mk2.recordado = hoy; rqSisPon(mk2); audita(s.u, req, 'Envió recordatorio de reinscripción', c.periodo + ' · ' + n + ' alumnos');
        return responde(res, 200, { ok: true, n });
      }
      if (rol !== 'alumno' || !s.alumno) return responde(res, 403, { error: 'La reinscripción en línea es para alumnos. Control escolar revisa las respuestas desde su pestaña.' });
      const cfg = Object.assign({}, RQ_CFG0, leeDoc('reinscripciones', '_config') || {}), hoy = hoyMx();
      const ventana = !!cfg.abierta && (!cfg.desde || cfg.desde <= hoy) && (!cfg.hasta || hoy <= cfg.hasta);
      const adeudo = () => { const p = pendientesSrv(s.alumno), ven = p ? p.pend.filter(x => x.vencido) : [], cargo = p ? p.pend.find(x => /^Reinscripci/.test(x.c)) : null; return { n: ven.length, total: Math.round(ven.reduce((t, x) => t + x.monto, 0) * 100) / 100, cargo: cargo ? { c: cargo.c, monto: cargo.monto } : null }; };
      if (m === 'GET' && a === 'estado') {
        const ad = adeudo(), r = leeDoc('reinscripciones', s.alumno), vale = r && r.periodo === cfg.periodo;
        let enLinea = false; try { enLinea = !!PL.estado(s.alumno).activo; } catch (e) { /* sin pagos en línea */ }
        return responde(res, 200, { abierta: ventana, periodo: cfg.periodo, desde: cfg.desde || '', hasta: cfg.hasta || '', mensaje: cfg.mensaje || '', bloquea: !!cfg.bloquea, vencidas: ad.n, vencido: ad.total, cargo: ad.cargo, enLinea, respuesta: vale ? { decision: r.decision, motivo: r.motivo || '', fecha: r.fecha } : null });
      }
      if (m === 'POST' && a === 'responder') {
        if (limite('rq|' + s.u, 20, 3600000)) return responde(res, 429, { error: 'Demasiados intentos. Inténtalo más tarde.' }); falla('rq|' + s.u, 3600000);
        if (!ventana) return responde(res, 409, { error: 'La reinscripción no está abierta en este momento.' });
        const c = await leeJSON(req, 1500), dec = String(c.decision || ''), motivo = String(c.motivo == null ? '' : c.motivo).trim().slice(0, 300);
        if (!RQ_DEC.includes(dec)) return responde(res, 400, { error: 'Elige si continuarás o no.' });
        if (dec === 'no_continuo' && motivo.length < 3) return responde(res, 400, { error: 'Cuéntanos brevemente el motivo.' });
        const ad = adeudo();
        if (dec === 'continuo' && cfg.bloquea && ad.n > 0) return responde(res, 409, { error: 'Tienes ' + ad.n + (ad.n === 1 ? ' colegiatura vencida' : ' colegiaturas vencidas') + ' por ' + ad.total.toFixed(2) + ' pesos. Regulariza tu pago (en caja o en línea) para confirmar tu reinscripción.', vencidas: ad.n, vencido: ad.total });
        const al = leeDoc('students', s.alumno) || {}, prev = leeDoc('reinscripciones', s.alumno);
        const d = { sid: s.alumno, nombre: al.nombre || '', mat: al.mat || '', plan: al.programa || al.carrera || '', periodo: cfg.periodo, decision: dec, motivo: dec === 'no_continuo' ? motivo : '', fecha: hoy, ts: Date.now(), cambios: prev && prev.periodo === cfg.periodo ? (prev.cambios || 0) + 1 : 0, vencidas: ad.n, vencido: ad.total };
        q.pon.run('reinscripciones', s.alumno, JSON.stringify(d), Date.now()); difunde('reinscripciones', s.alumno);
        audita(s.u, req, 'Respondió la reinscripción (' + (dec === 'continuo' ? 'continuará' : 'no continuará') + ')', cfg.periodo);
        return responde(res, 200, { ok: true });
      }
      return responde(res, 404, { error: 'No encontrado' });
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Comunicados generales: Control escolar publica; alumnos y docentes los leen y confirman la lectura */
  if (tipo === 'comunicados') {
    try {
      const ed = rol === 'admin' || nivel(s, 'escolar') === 'editar';
      const todos = () => q.lista.all('comunicados').map(r => { try { return Object.assign({ id: r.id }, JSON.parse(r.data)); } catch (e) { return null; } }).filter(Boolean);
      if (m === 'GET' && a === 'mios') {
        const o = todos().filter(d => comunicadoPara(d, s)).sort((x, y) => String(y.fecha).localeCompare(String(x.fecha)) || String(y.id).localeCompare(String(x.id))).slice(0, 50);
        return responde(res, 200, { comunicados: o.map(d => { const l = (leeDoc('comlec', d.id) || {}).lect || {}; return { id: d.id, titulo: d.titulo, cuerpo: d.cuerpo, fecha: d.fecha, autor: d.autor || '', importante: !!d.importante, hasta: d.hasta || '', leido: !!l[s.u] }; }) });
      }
      if (m === 'POST' && a === 'leido') {
        if (limite('cml|' + s.u, 200, 3600000)) return responde(res, 429, { error: 'Demasiadas acciones. Inténtalo más tarde.' });
        const c = await leeJSON(req, 500), id = String(c.id || ''), d = /^[\w-]{1,60}$/.test(id) ? leeDoc('comunicados', id) : null;
        if (!d || !comunicadoPara(d, s)) return responde(res, 404, { error: 'No encontrado.' });
        const doc = leeDoc('comlec', id) || { lect: {} }; doc.lect = doc.lect || {};
        if (!doc.lect[s.u]) { doc.lect[s.u] = { n: s.name || s.u, t: Date.now(), r: rol }; q.pon.run('comlec', id, JSON.stringify(doc), Date.now()); difunde('comlec', id); }
        return responde(res, 200, { ok: true });
      }
      if (m === 'GET' && a === 'resumen') {
        if (!ed && nivel(s, 'escolar') === 'none') return responde(res, 403, { error: 'No tienes permiso.' });
        const us = db.prepare("SELECT u, nombre, rol, doc, alumno FROM usuarios WHERE (rol = 'alumno' AND alumno IS NOT NULL AND alumno <> '') OR (rol = 'docente' AND doc IS NOT NULL AND doc <> '')").all(), out = {};
        for (const d of todos()) {
          const dest = us.filter(u => comunicadoPara(Object.assign({}, d, { activo: true, hasta: '' }), { rol: u.rol, alumno: u.alumno, doc: u.doc, u: u.u })), l = (leeDoc('comlec', d.id) || {}).lect || {};
          out[d.id] = { total: dest.length, leidos: dest.filter(u => l[u.u]).length, leyeron: dest.filter(u => l[u.u]).map(u => ({ n: u.nombre, t: new Date(l[u.u].t).toISOString() })).slice(0, 300), pendientes: dest.filter(u => !l[u.u]).map(u => u.nombre).slice(0, 300) };
        }
        return responde(res, 200, { resumen: out });
      }
      return responde(res, 404, { error: 'No encontrado' });
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Bajas y regularización: Control escolar decide */
  if (tipo === 'bajas') {
    const ed = rol === 'admin' || nivel(s, 'escolar') === 'editar', ver = ed || nivel(s, 'escolar') !== 'none';
    if (!ver) return responde(res, 403, { error: 'No tienes permiso.' });
    try {
      if (m === 'GET' && a === 'config') return responde(res, 200, Object.assign({ motivos: BJ.MOTIVOS }, BJ.cfg()));
      if (!ed) return responde(res, 403, { error: 'Solo Control escolar con permiso de edición.' });
      if (m === 'PUT' && a === 'config') { const c = BJ.guardaCfg(await leeJSON(req, 500)); audita(s.u, req, 'Cambió la configuración de bajas'); return responde(res, 200, Object.assign({ ok: true }, c)); }
      if (m === 'POST' && a === 'revisar') return responde(res, 200, Object.assign({ ok: true }, BJ.revisa()));
      if (m === 'POST' && a === 'decidir') { const c = await leeJSON(req, 3000); if (!NOMBRE_OK.test(String(c.sid || ''))) return responde(res, 400, { error: 'Alumno no válido.' }); return responde(res, 200, { ok: true, caso: BJ.decide(String(c.sid), String(c.accion || ''), c, s) }); }
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Verificación en dos pasos de cada usuario */
  if (tipo === '2fa') {
    try {
      if (m === 'GET' && a === 'estado') return responde(res, 200, { activo: SEG.tiene(s.u), restantes: SEG.restantes(s.u), exigida: s.rol === 'admin' && SEG.cfgSeg().exigir2fa });
      if (m === 'POST' && a === 'iniciar') { if (SEG.tiene(s.u)) return responde(res, 400, { error: 'Ya tienes la verificación en dos pasos activa.' }); return responde(res, 200, SEG.iniciar(s.u)); }
      if (m === 'POST' && a === 'activar') { if (limite('2fa|' + s.u, 10, 900000)) return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' }); falla('2fa|' + s.u, 900000); const c = await leeJSON(req, 1000), cods = SEG.activar(s.u, c.codigo); audita(s.u, req, 'Activó la verificación en dos pasos'); return responde(res, 200, { ok: true, codigos: cods }); }
      if (m === 'POST' && (a === 'desactivar' || a === 'codigos')) {
        if (limite('2fa|' + s.u, 10, 900000)) return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' }); falla('2fa|' + s.u, 900000);
        const c = await leeJSON(req, 1000), f = q.usr.get(s.u); if (!f.totp) return responde(res, 400, { error: 'No tienes la verificación en dos pasos activa.' });
        if (!claveOk(String(c.clave || ''), f)) { await dormir(300); return responde(res, 403, { error: 'La contraseña no es correcta.' }); }
        SEG.usaTicket(SEG.emiteTicket(s.u), c.codigo);
        if (a === 'desactivar') { if (s.rol === 'admin' && SEG.cfgSeg().exigir2fa) return responde(res, 400, { error: 'La escuela exige la verificación en dos pasos para los administradores.' }); SEG.desactivar(s.u); audita(s.u, req, 'Desactivó la verificación en dos pasos'); return responde(res, 200, { ok: true }); }
        audita(s.u, req, 'Generó códigos de recuperación nuevos'); return responde(res, 200, { ok: true, codigos: SEG.regenerar(s.u) });
      }
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Aviso de privacidad: cualquiera con sesión lo acepta */
  if (tipo === 'privacidad' && m === 'POST' && a === 'aceptar') { try { const c = await leeJSON(req, 500); SEG.aceptar(s.u, Number(c.version)); audita(s.u, req, 'Aceptó el aviso de privacidad', 'versión ' + c.version); return responde(res, 200, { ok: true }); } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); } }
  /* Seguridad y privacidad (solo el Administrador) */
  if (tipo === 'seguridad') {
    if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador.' });
    try {
      if (m === 'GET' && !a) return responde(res, 200, { config: SEG.cfgSeg(), usuarios: listaUsuarios().filter(x => x.rol !== 'alumno').map(x => ({ u: x.u, name: x.name, rol: x.rol, dosPasos: !!x.dosPasos })), privacidad: Object.assign(SEG.cfgPriv(), { aceptaciones: SEG.aceptaciones() }), conservacion: { config: SEG.cfgCons(), candidatos: SEG.candidatos() } });
      if (m === 'PUT' && a === 'config') { SEG.guardaSeg(await leeJSON(req, 500)); audita(s.u, req, 'Cambió la política de verificación en dos pasos'); return responde(res, 200, { ok: true, config: SEG.cfgSeg() }); }
      if (m === 'PUT' && a === 'privacidad') { SEG.guardaPriv(await leeJSON(req, 6000)); audita(s.u, req, 'Cambió el aviso de privacidad'); return responde(res, 200, { ok: true, privacidad: Object.assign(SEG.cfgPriv(), { aceptaciones: SEG.aceptaciones() }) }); }
      if (m === 'PUT' && a === 'conservacion') { SEG.guardaCons(await leeJSON(req, 1000)); audita(s.u, req, 'Cambió los plazos de conservación de datos'); return responde(res, 200, { ok: true, conservacion: { config: SEG.cfgCons(), candidatos: SEG.candidatos() } }); }
      if (m === 'POST' && a === 'reset') { const c = await leeJSON(req, 500), u = String(c.u || '').toLowerCase(); if (!USUARIO_OK.test(u) || !q.usr.get(u)) return responde(res, 404, { error: 'No existe ese usuario.' }); SEG.desactivar(u); audita(s.u, req, 'Reinició la verificación en dos pasos de un usuario', u); return responde(res, 200, { ok: true }); }
      if (m === 'POST' && a === 'depurar') {
        if (limite('dep|' + s.u, 5, 900000)) return responde(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' }); const c = await leeJSON(req, 2000);
        if (!claveOk(String(c.clave || ''), q.usr.get(s.u))) { falla('dep|' + s.u, 900000); await dormir(300); return responde(res, 403, { error: 'Tu contraseña no es correcta.' }); }
        const cats = (Array.isArray(c.categorias) ? c.categorias : []).filter(x => ['ine', 'firmasContrato', 'firmasFicha', 'mensajes', 'sesionesPago', 'auditoria', 'prospectos'].includes(x)); if (!cats.length) return responde(res, 400, { error: 'Elige qué depurar.' });
        const r = SEG.depura(cats); audita(s.u, req, 'Depuró datos por plazo de conservación', JSON.stringify(r)); return responde(res, 200, { ok: true, resultado: r, conservacion: { config: SEG.cfgCons(), candidatos: SEG.candidatos() } });
      }
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Pagos en línea (Stripe), datos fiscales y facturas */
  if (tipo === 'pagos-linea') {
    if (s.rol === 'alumno') {
      if (!s.alumno) return responde(res, 403, { error: 'No tienes un expediente de alumno.' });
      if (m === 'GET' && a === 'estado') return responde(res, 200, PL.estado(s.alumno));
      if (m === 'POST' && a === 'checkout') {
        if (limite('plk|' + s.u, 8, 60000)) return responde(res, 429, { error: 'Demasiados intentos. Espera un minuto.' }); falla('plk|' + s.u, 60000);
        const c = await leeJSON(req, 2000); try { return responde(res, 200, await PL.checkout(s.alumno, String(c.opcion || ''), req)); } catch (e) { return responde(res, e.cod || 502, { error: e.cod ? e.message : 'No se pudo iniciar el pago: ' + e.message }); }
      }
      return responde(res, 403, { error: 'No permitido.' });
    }
    const adm = rol === 'admin', ver = adm || nivel(s, 'pagos') !== 'none';
    if (!ver) return responde(res, 403, { error: 'No tienes permiso.' });
    if (m === 'GET' && !a) return responde(res, 200, { config: adm ? PL.cfgPublica(baseUrlReq(req)) : { activo: PL.cfg().activo }, sesiones: PL.sesiones(), esAdmin: adm });
    if (!adm) return responde(res, 403, { error: 'Solo el Administrador.' });
    if (m === 'PUT' && a === 'config') { try { PL.guardaCfg(await leeJSON(req, 5000)); audita(s.u, req, 'Cambió la configuración de pagos en línea'); return responde(res, 200, { ok: true, config: PL.cfgPublica(baseUrlReq(req)) }); } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); } }
    if (m === 'POST' && a === 'probar') { try { return responde(res, 200, Object.assign({ ok: true }, await PL.probar())); } catch (e) { return responde(res, 200, { ok: false, msg: e.message }); } }
  }
  if (tipo === 'fiscal') {
    try {
      if (s.rol === 'alumno' && m === 'PUT' && !a) { if (!s.alumno) return responde(res, 403, { error: 'No permitido.' }); PL.guardaFiscal(s.alumno, await leeJSON(req, 3000)); return responde(res, 200, { ok: true }); }
      if (s.rol !== 'alumno' && m === 'PUT' && a && NOMBRE_OK.test(a) && (rol === 'admin' || nivel(s, 'pagos') === 'editar')) { PL.guardaFiscal(a, await leeJSON(req, 3000)); audita(s.u, req, 'Editó los datos fiscales de un alumno', a); return responde(res, 200, { ok: true }); }
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
    return responde(res, 403, { error: 'No permitido.' });
  }
  if (tipo === 'facturas') {
    try {
      if (s.rol === 'alumno') { if (m === 'POST' && a === 'solicitar' && s.alumno) { const c = await leeJSON(req, 2000), f = PL.solicita(s.alumno, String(c.pagoId || '')); audita(s.u, req, 'Pidió una factura', f.folioPago); return responde(res, 200, { ok: true, id: f.id }); } return responde(res, 403, { error: 'No permitido.' }); }
      const ed = rol === 'admin' || nivel(s, 'pagos') === 'editar', ver = ed || nivel(s, 'pagos') !== 'none'; if (!ver) return responde(res, 403, { error: 'No tienes permiso.' });
      if (m === 'GET' && !a) return responde(res, 200, { facturas: PL.facturas(new URL(req.url, 'http://x').searchParams.get('estado') || ''), regimenes: PL.REGIMENES, usos: PL.USOS });
      if (!ed) return responde(res, 403, { error: 'No tienes permiso para emitir facturas.' });
      if (m === 'POST' && a === 'emitir') { const c = await leeJSON(req, 3000); return responde(res, 200, { ok: true, factura: PL.emitir(String(c.id || ''), c, s.u) }); }
      if (m === 'POST' && a === 'rechazar') { const c = await leeJSON(req, 3000); return responde(res, 200, { ok: true, factura: PL.rechaza(String(c.id || ''), c.motivo, s.u) }); }
    } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); }
  }
  /* Avisos por correo y WhatsApp */
  if (tipo === 'avisos') {
    const adm = rol === 'admin', staff = adm || (s.perm || {}).escolar === 'editar';
    if (!staff) return responde(res, 403, { error: 'No tienes permiso para los avisos.' });
    const limita = c => { if (adm) return c; const o = JSON.parse(JSON.stringify(c)); o.correo = { activo: c.correo.activo, usarRespaldos: c.correo.usarRespaldos }; o.whatsapp = { activo: c.whatsapp.activo }; o.resumen = { activo: c.resumen.activo, hora: c.resumen.hora, para: [] }; return o; };
    if (m === 'GET' && !a) return responde(res, 200, { config: limita(AV.cfgPublica()), resumen: AV.resumen(), esAdmin: adm });
    if (m === 'GET' && a === 'mensajes') { const u = new URL(req.url, 'http://x').searchParams; return responde(res, 200, { mensajes: AV.mensajes({ estado: u.get('estado') || '', canal: u.get('canal') || '', evento: u.get('evento') || '', q: u.get('q') || '', limite: u.get('limite') || 100 }) }); }
    if (m === 'PUT' && a === 'config') { if (!adm) return responde(res, 403, { error: 'Solo el Administrador.' }); try { AV.guardaCfg(await leeJSON(req, 20000)); audita(s.u, req, 'Cambió la configuración de avisos'); return responde(res, 200, { ok: true, config: AV.cfgPublica() }); } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); } }
    if (m === 'PUT' && a === 'sin') { const c = await leeJSON(req, 400000); const n = AV.setSin(Array.isArray(c.ids) ? c.ids : []); audita(s.u, req, 'Actualizó la lista de personas sin avisos', n + ' personas'); return responde(res, 200, { ok: true, total: n }); }
    if (m === 'POST' && a === 'probar') { if (!adm) return responde(res, 403, { error: 'Solo el Administrador.' }); const c = await leeJSON(req, 5000); try { await AV.probar(c.canal === 'whatsapp' ? 'whatsapp' : 'correo', c.para); return responde(res, 200, { ok: true, msg: 'Mensaje de prueba enviado.' }); } catch (e) { return responde(res, 200, { ok: false, msg: e.message }); } }
    if (m === 'POST' && a === 'enviar') { try { const c = await leeJSON(req, 20000), r = AV.enviarManual(s.u, c); if (!c.simular) { audita(s.u, req, 'Envió un aviso', (c.destino && c.destino.tipo) + ' · ' + r.personas + ' personas'); AV.procesa(40).catch(() => {}); } return responde(res, 200, r); } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); } }
    if (m === 'POST' && a === 'reintentar') { const c = await leeJSON(req, 20000); const n = AV.reintenta(c.todos ? 'todos' : c.ids); AV.procesa(40).catch(() => {}); return responde(res, 200, { ok: true, reintentados: n }); }
    if (m === 'POST' && a === 'procesar') { if (!adm) return responde(res, 403, { error: 'Solo el Administrador.' }); return responde(res, 200, await AV.procesa(100)); }
    if (m === 'POST' && a === 'diario') { if (!adm) return responde(res, 403, { error: 'Solo el Administrador.' }); const c = await leeJSON(req, 2000); const r = AV.diarios(c.job === 'resumen' ? 'resumen' : 'calificaciones'); AV.procesa(60).catch(() => {}); return responde(res, 200, r); }
  }
  /* Respaldos automáticos (solo el Administrador) */
  if (tipo === 'respaldos') {
    if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador.' });
    if (m === 'GET' && !a) return responde(res, 200, { config: cfgRespPublica(), estado: Object.assign(estResp(), { historial: (estResp().historial || []).slice(0, 15) }), locales: listaLocales(), bd: (() => { try { return fs.statSync(path.join(DATOS, 'lafragua.db')).size; } catch (e) { return 0; } })() });
    if (m === 'PUT' && a === 'config') { try { guardaCfgResp(await leeJSON(req, 20000)); audita(s.u, req, 'Cambió la configuración de respaldos'); return responde(res, 200, { ok: true, config: cfgRespPublica() }); } catch (e) { return responde(res, e.cod || 500, { error: e.cod ? e.message : 'Error interno' }); } }
    if (m === 'POST' && a === 'ejecutar') { if (estResp().corriendo) return responde(res, 409, { error: 'Ya hay un respaldo en curso.' }); audita(s.u, req, 'Pidió un respaldo ahora'); ejecutaRespaldo('manual', s.nombre || s.u).catch(x => console.error('Respaldo manual:', x.message)); return responde(res, 200, { ok: true, iniciado: true }); }
    if (m === 'POST' && a === 'restauracion') { audita(s.u, req, 'Probó la restauración de un respaldo'); return responde(res, 200, pruebaRestauracion()); }
    if (m === 'POST' && a === 'probar') {
      const c = cfgResp(), cuerpo = await leeJSON(req, 5000);
      try {
        if (cuerpo.destino === 's3') { if (!c.s3.endpoint || !c.s3.bucket || !c.s3.acceso || !c.s3.secreto) return responde(res, 400, { error: 'Guarda primero los datos del almacenamiento.' }); const tmp = path.join(TMP, 'prueba-' + crypto.randomBytes(4).toString('hex') + '.txt'); fs.writeFileSync(tmp, 'Prueba de conexión de la plataforma escolar · ' + new Date().toISOString()); try { await RESPA.s3Pon(c.s3, (c.s3.prefijo ? c.s3.prefijo.replace(/\/*$/, '/') : '') + 'prueba-de-conexion.txt', tmp, 'text/plain'); } finally { try { fs.unlinkSync(tmp); } catch (e) {} } return responde(res, 200, { ok: true, msg: 'Conexión correcta: se subió un archivo de prueba a «' + c.s3.bucket + '».' }); }
        if (cuerpo.destino === 'correo') { if (!c.correo.host || !c.correo.para.length) return responde(res, 400, { error: 'Guarda primero los datos del correo.' }); await RESPA.smtpEnvia(c.correo, { asunto: 'Prueba de correo · respaldos de la plataforma', texto: 'Si recibes este mensaje, los respaldos automáticos podrán avisarte y enviarte la copia de la base de datos.\n\nPlataforma escolar.' }); return responde(res, 200, { ok: true, msg: 'Correo de prueba enviado a ' + c.correo.para.join(', ') + '.' }); }
        return responde(res, 400, { error: 'Elige qué probar.' });
      } catch (e) { return responde(res, 200, { ok: false, msg: e.message }); }
    }
    if (m === 'GET' && a === 'descargar' && /^respaldo-\d{4}-\d{2}-\d{2}-\d{4}-[0-9a-f]{4}\.zip$/.test(b || '') && fs.existsSync(path.join(AUTO, b))) { audita(s.u, req, 'Descargó un respaldo del servidor', b); res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + b + '"', 'Content-Length': fs.statSync(path.join(AUTO, b)).size, 'Cache-Control': 'no-store' }); fs.createReadStream(path.join(AUTO, b)).pipe(res); return; }
  }
  /* Fotografía del rostro del docente: él mismo la ve y la cambia (solo ese campo de su expediente) */
  if (tipo === 'docente' && a === 'foto') {
    const did = s.rol === 'docente' ? s.doc : '';
    if (!did || !NOMBRE_OK.test(did)) return responde(res, 403, { error: 'Solo un docente con su usuario puede cambiar su fotografía.' });
    const rg = q.uno.get('docentes_docs', did); let exp = {}; try { exp = rg ? JSON.parse(rg.data) : {}; } catch (e) { exp = {}; }
    if (m === 'GET') return responde(res, 200, { foto: exp.foto || null });
    if (m === 'PUT') {
      const c = await leeJSON(req, 400000), f = String(c.foto || '');
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(f) || f.length > 250000) return responde(res, 400, { error: 'La fotografía no es válida (debe ser una imagen JPG de tamaño normal).' });
      exp.foto = f; exp.fotoPor = s.u; exp.fotoFecha = new Date().toISOString();
      q.pon.run('docentes_docs', did, JSON.stringify(exp), Date.now()); difunde('docentes_docs', did);
      audita(s.u, req, 'Cambió su fotografía de perfil', 'docente ' + did);
      return responde(res, 200, { ok: true });
    }
  }
  /* Cobro de Acuerdo 286 desde Finanzas: solo agrega un pago a la inscripción (no toca documentos ni datos) */
  if (tipo === 'a286' && a === 'pago' && m === 'POST') {
    const P = s.perm || {};
    if (!(s.rol === 'admin' || P.pagos === 'editar' || P.a286 === 'editar')) return responde(res, 403, { error: 'No tienes permiso para registrar pagos de Acuerdo 286.' });
    const c = await leeJSON(req, 20000), g = (c.pago && typeof c.pago === 'object') ? c.pago : {}, id = String(c.id || '');
    const r0 = NOMBRE_OK.test(id) ? q.uno.get('acuerdo286', id) : null;
    if (!r0) return responde(res, 404, { error: 'No existe esa inscripción.' });
    const monto = Number(g.monto), cc = Array.isArray(g.cc) ? g.cc : [];
    const valido = typeof g.id === 'string' && /^[A-Za-z0-9]{4,40}$/.test(g.id) && /^\d{4}-\d{2}-\d{2}$/.test(String(g.fecha || '')) && monto > 0 && monto <= 100000 && ['Efectivo', 'Transferencia', 'Tarjeta', 'Depósito'].includes(g.metodo) && /^R286-\d{6}$/.test(String(g.folio || '')) && cc.length <= 40 && cc.every(x => typeof x === 'string' && /^[A-Za-z0-9]{1,12}$/.test(x)) && String(g.ref || '').length <= 120 && String(g.byn || '').length <= 80 && (g.estado === undefined || g.estado === 'pendiente') && ((g.metodo === 'Transferencia') === (g.estado === 'pendiente'));
    if (!valido) return responde(res, 400, { error: 'El pago no es válido.' });
    let d; try { d = JSON.parse(r0.data); } catch (e) { return responde(res, 500, { error: 'Error interno' }); }
    d.pagos = Array.isArray(d.pagos) ? d.pagos : [];
    if (d.pagos.some(x => x && (x.id === g.id || x.folio === g.folio))) return responde(res, 409, { error: 'Ese pago o ese folio ya están registrados.' });
    const nuevo = { id: g.id, fecha: g.fecha, monto: Math.round(monto * 100) / 100, metodo: g.metodo, ref: String(g.ref || ''), folio: g.folio, cc, byn: String(g.byn || '') };
    if (g.liq) nuevo.liq = 1; if (g.estado) nuevo.estado = 'pendiente';
    d.pagos.push(nuevo);
    q.pon.run('acuerdo286', id, JSON.stringify(d), Date.now()); difunde('acuerdo286', id);
    audita(s.u, req, 'Registró un pago de Acuerdo 286', g.folio + ' · ' + dinero(monto));
    return responde(res, 200, { ok: true });
  }
  if (tipo === 'almacenamiento' && m === 'GET') {
    if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador.' });
    const a1 = infoAlmacenamiento(), c = qCreada.get(), d = qUltDesc.get();
    return responde(res, 200, Object.assign(a1, { creada: c && c.f ? new Date(c.f).toISOString() : null, ultimaDescarga: d && d.f ? new Date(d.f).toISOString() : null, auto: resumenAuto(), respaldosEnServidor: (() => { try { return fs.readdirSync(RESP).filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).length; } catch (e) { return 0; } })() }));
  }
  if (tipo === 'estado-sistema' && m === 'GET') {
    if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador.' });
    return responde(res, 200, estadoSistema());
  }
  if (tipo === 'info' && m === 'GET') {
    if (rol !== 'admin') return responde(res, 403, { error: 'Solo el Administrador.' });
    let disco = 0; try { fs.readdirSync(ARCH).forEach(f => { disco += fs.statSync(path.join(ARCH, f)).size; }); } catch (e) {}
    let bd = 0; try { bd = fs.statSync(path.join(DATOS, 'lafragua.db')).size; } catch (e) {}
    return responde(res, 200, { colecciones: q.cuenta.all(), bytesArchivos: disco, bytesBaseDatos: bd, respaldos: fs.readdirSync(RESP).filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().reverse() });
  }
  return responde(res, 404, { error: 'No encontrado' });
}

const servidor = http.createServer(async (req, res) => {
  try {
    cabeceras(req, res);
    const url = new URL(req.url, 'http://localhost'), ruta = decodeURIComponent(url.pathname);
    if (ruta === '/salud') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
    if (ruta.startsWith('/api/')) return await api(req, res, ruta.slice(5).split('/'));
    if (ruta === '/config-local.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('window.LOCAL_APPURL=' + JSON.stringify(URL_PUBLICA || '') + ';'); }
    if (ruta.startsWith('/_blob/')) {
      const sBlob = sesionDe(req);
      if (!sBlob) { res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Inicia sesión para ver este archivo.'); }
      const id = ruta.slice(7), f = path.join(ARCH, id);
      if (!ID_ARCH.test(id) || !fs.existsSync(f)) { res.writeHead(404); return res.end('No encontrado'); }
      const info = q.uArch.get(id) || {};
      const facturaPropia = info.cat === 'factura' && sBlob.rol === 'alumno' && q.lista.all('facturas').some(r => { try { const d = JSON.parse(r.data); return d.sid === sBlob.alumno && d.estado === 'emitida' && ((d.xml && d.xml.id === id) || (d.pdf && d.pdf.id === id)); } catch (e) { return false; } });
      const verPriv = sBlob.rol === 'admin' || info.dueno === sBlob.u || facturaPropia || (info.cat === 'factura' ? nivel(sBlob, 'pagos') !== 'none' : info.cat === 'certificado' ? nivel(sBlob, 'a286') === 'editar' : (info.cat === 'planeacion' || info.cat === 'solicitud' || info.cat === 'resguardo' || info.cat === 'contrato') ? nivel(sBlob, 'escolar') === 'editar' : nivel(sBlob, 'expedientes') !== 'none');
      if (info.privado && !verPriv) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Este archivo es confidencial: solo lo puede ver el Administrador.'); }
      res.writeHead(200, { 'Content-Type': info.tipo || 'application/octet-stream', 'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(info.nombre || id), 'Cache-Control': 'private, no-store' });
      return fs.createReadStream(f).pipe(res);
    }
    if (ruta === '/registro') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(CAP.pagina(new URL(req.url, 'http://x').searchParams.get('c') || '', new URL(req.url, 'http://x').searchParams.get('o') || '')); }
    if (ruta === '/privacidad') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(SEG.paginaPrivacidad()); }
    const rel = ruta === '/' ? '/index.html' : (ruta === '/configurar' ? '/configurar.html' : (ruta === '/verificar' ? '/verificar.html' : ruta));
    const f = path.normalize(path.join(PUB, rel));
    if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
    res.writeHead(200, Object.assign({ 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' }, rel === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : {}));
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    console.error('Error:', e.message);
    if (!res.headersSent) { if (e.cod === 413) res.setHeader('Connection', 'close'); responde(res, e.cod || 500, { error: e.cod === 413 ? 'El archivo es demasiado grande' : 'Error interno' }); } else try { res.end(); } catch (x) {}
  }
});
servidor.on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'El puerto ' + PUERTO + ' ya está en uso.' : e); process.exit(1); });
/* ---------- Precarga de planes de estudio ----------
   Los archivos .json de la carpeta «precarga» (el mismo formato de «Cargar contenido de las materias») se aplican UNA sola vez,
   al arrancar, y solo a los planes que todavía no tienen asignaturas. Nunca reemplazan ni borran lo que ya existe, y si después
   quitas materias no vuelven a aparecer. Para desactivarla: variable de entorno LF_SIN_PRECARGA=1. */
function precarga() {
  if (ENV.LF_SIN_PRECARGA === '1') return;
  const dir = path.join(__dirname, 'precarga');
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir).filter(x => /^[A-Za-z0-9_.-]+\.json$/.test(x)).sort()) {
    const marca = 'precarga-' + f.replace(/\.json$/, '');
    if (q.uno.get('meta', marca)) continue;
    let D; try { D = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { continue; }
    if (!D || D.app !== 'colegiaturas-universidad-lafragua' || !D.colecciones || !D.colecciones.catalogo) continue;
    const hechos = [], omitidos = [];
    for (const k of Object.keys(D.colecciones.catalogo)) {
      if (!NOMBRE_OK.test(k)) continue;
      let cat = D.colecciones.catalogo[k], clave = k;
      /* Si el Administrador cambió el nombre de este plan, la carga se hace con el nombre nuevo */
      try { const pl = q.uno.get('config', 'plans'), ren = (pl && JSON.parse(pl.data).ren) || {}; if (cat && ren[cat.plan]) { const nuevo = String(ren[cat.plan]), kn = nuevo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); if (kn && NOMBRE_OK.test(kn)) { clave = kn; cat = Object.assign({}, cat, { plan: nuevo }); } } } catch (e) {}
      /* Si el plan existe sin duración (0 colegiaturas) y la carga trae su duración, se fija (nunca pisa una duración ya definida) */
      try {
        const dur = Number(cat && cat.config && cat.config.n);
        if (dur > 0) { const pr = q.uno.get('config', 'plans'); if (pr) { const P = JSON.parse(pr.data), nm = (P.ren && P.ren[cat.plan]) || cat.plan, pl = (P.plans || []).find(x => x.k === nm); if (pl && Number(pl.n) === 0) { pl.n = dur; q.pon.run('config', 'plans', JSON.stringify(P), Date.now()); hechos.push(nm + ': duración fijada en ' + dur + ' colegiaturas'); } } }
      } catch (e) {}
      const previo = q.uno.get('catalogo', clave);
      if (previo && ((JSON.parse(previo.data).items) || []).length) { omitidos.push(clave); continue; }
      let n = 0;
      for (const it of (cat.items || [])) {
        const cd = D.contenidos && D.contenidos[it.id];
        if (cd && cd.txt && NOMBRE_OK.test(String(it.id)) && !q.uno.get('contenidos', String(it.id))) { q.pon.run('contenidos', String(it.id), JSON.stringify({ txt: String(cd.txt), pdf: null, ts: new Date().toISOString(), byn: 'Carga inicial del programa de estudios' }), Date.now()); n++; }
      }
      q.pon.run('catalogo', clave, JSON.stringify(cat), Date.now());
      hechos.push(clave + ' (' + (cat.items || []).length + ' asignaturas, ' + n + ' contenidos)');
    }
    q.pon.run('meta', marca, JSON.stringify({ fecha: new Date().toISOString(), cargados: hechos, omitidos }), Date.now());
    audita('sistema', null, 'Precarga de plan de estudios', f + ': ' + (hechos.join('; ') || 'nada que cargar') + (omitidos.length ? ' · ya tenían materias: ' + omitidos.join(', ') : ''));
    if (hechos.length) console.log('Precarga aplicada:', f, hechos.join('; '));
  }
}

let cobUltimaCorrida = '';
/* ---------- Cobranza: avisos de adeudo y bloqueo del acceso por falta de pago ----------
   Cuando un alumno con acceso a la plataforma debe `umbral` colegiaturas vencidas (2 por defecto), se le envía un aviso a su portal pidiéndole que
   pase a Control escolar; si pasados los plazos no hace ni un abono tras tres avisos, se bloquea su usuario. Solo actúa si el Administrador la activa. */
const TZ_MX = 'America/Mexico_City';
const fmtFechaMx = new Intl.DateTimeFormat('en-CA', { timeZone: TZ_MX, year: 'numeric', month: '2-digit', day: '2-digit' });
/* Solo para pruebas: LF_RELOJ_ARCHIVO apunta a un archivo con la fecha simulada (AAAA-MM-DD) */
const RELOJ_PRUEBA = ENV.LF_RELOJ_ARCHIVO || '';
const hoyMx = ms => { if (RELOJ_PRUEBA && !ms) { try { const t = fs.readFileSync(RELOJ_PRUEBA, 'utf8').trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t; } catch (e) {} } return fmtFechaMx.format(new Date(ms || Date.now())); };
const horaMx = () => RELOJ_PRUEBA ? 12 : parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: TZ_MX, hour: '2-digit', hourCycle: 'h23' }).format(new Date()), 10);
const sumaDias = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dineroMx = n => '$' + Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaLargaMx = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const MESES_C = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const COB0 = { activa: false, umbral: 2, diaLimite: 10, intervaloDias: 7, graciaDias: 7, reinicioDias: 30 };
const MSG_BAJA = 'Tu usuario ya no tiene acceso porque causaste baja de la escuela. Si crees que es un error o quieres reincorporarte, acude a Control escolar.';
const MSG_BLOQUEO = 'Tu acceso a la plataforma se ha bloqueado por falta de pago. Para recuperarlo, pasa a Control escolar a regularizar tu situación. De no hacerlo, podría proceder una baja temporal.';
function leeDoc(col, id) { const r = q.uno.get(col, id); if (!r) return null; try { return JSON.parse(r.data); } catch (e) { return null; } }
function cobCfg() {
  const c = Object.assign({}, COB0, leeDoc('config', 'cobranza') || {});
  const n = (v, d, lo, hi) => { v = Math.floor(Number(v)); return Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : d; };
  return { activa: c.activa === true, umbral: n(c.umbral, 2, 1, 12), diaLimite: n(c.diaLimite, 10, 1, 28), intervaloDias: n(c.intervaloDias, 7, 1, 60), graciaDias: n(c.graciaDias, 7, 1, 60), reinicioDias: n(c.reinicioDias, 30, 0, 365) };
}
const mesAnioC = (k, ing) => { const t = 8 + k - 1; return MESES_C[t % 12] + ' ' + (ing + Math.floor(t / 12)); };
const cicloMx = hoy => { const y = +hoy.slice(0, 4), m = +hoy.slice(5, 7); return m >= 9 ? y : y - 1; };
function fechaLimiteCol(k, ing, dia) { const t = 8 + k - 1, y = ing + Math.floor(t / 12), m = (t % 12) + 1; return y + '-' + String(m).padStart(2, '0') + '-' + String(dia).padStart(2, '0'); }
/* Misma regla de cargos que la pantalla: inscripción, reinscripciones, colegiaturas mensuales, titulación, extraordinarios y constancias (con beca) */
function cargosAlumnoSrv(st, planes, EXTRA, cal, con, hoy, rec) {
  const P = (planes || []).find(p => p.k === st.programa) || null;
  let L = [];
  if (!P) L.push({ id: 'c0', c: 'Colegiatura', m: st.total || 0 });
  else {
    const ing = st.ingreso || cicloMx(hoy), C = Math.ceil(P.n / 4); let k = 0;
    if (st.nuevo !== false && P.ins > 0) L.push({ id: 'i', c: 'Inscripción', m: P.ins });
    for (let q2 = 1; q2 <= C; q2++) {
      if (q2 > 1 && P.rein > 0) L.push({ id: 'r' + q2, c: 'Reinscripción cuatrimestre ' + q2 + ' (' + mesAnioC(4 * (q2 - 1) + 1, ing) + ')', m: P.rein });
      for (let i = 0; i < 4 && k < P.n; i++) { k++; L.push({ id: 'c' + k, c: 'Colegiatura ' + mesAnioC(k, ing), k, m: P.col }); }
    }
    if (P.tit > 0) L.push({ id: 't', c: 'Pago de derecho a título', m: P.tit });
  }
  if (EXTRA && EXTRA.costo > 0) (cal.items || []).filter(x => x.cal != null && x.cal < EXTRA.min && (!x.hist || x.exCobro)).forEach(x => L.push({ id: 'x' + x.mid, c: 'Examen extraordinario: ' + x.mat + ' (' + x.per + ')', m: EXTRA.costo }));
  (con.items || []).forEach(x => L.push({ id: 'k' + x.id, c: 'Constancia de estudios (' + x.num + ')', m: x.monto }));
  (st.credCargos || []).forEach(x => L.push({ id: 'cr' + x.id, c: 'Credencial de estudiante (' + (x.motivo || 'primera') + ')', m: x.monto }));
  const b = st.beca, bk = parseInt(b && b.desde, 10) > 0 ? parseInt(b.desde, 10) : 1;   /* la beca aplica desde la colegiatura bk (sin `desde`, desde la primera) */
  if (b && b.monto > 0) L = L.map(x => /^Colegiatura/.test(x.c) && (x.k == null || x.k >= bk) ? Object.assign({}, x, { m: Math.max(Math.round((x.m - b.monto) * 100) / 100, 0) }) : x);
  const ri = (rec && rec.items) || [];   /* recargos por mora (cargos nuevos) y descuentos por pronto pago (reducen el cargo) */
  if (ri.length) {
    L = L.map(x => { const d = ri.filter(i => i.tipo === 'desc' && i.cid === x.id).reduce((t, i) => t + (Number(i.m) || 0), 0); return d ? Object.assign({}, x, { m: Math.max(Math.round((x.m - d) * 100) / 100, 0) }) : x; });
    ri.filter(i => i.tipo === 'rec').forEach(i => L.push({ id: 'g' + i.id, c: i.c, m: Number(i.m) || 0 }));
  }
  return L;
}
function restanteCargos(L, pagos) {
  const rem = L.map(c => c.m), primero = () => rem.findIndex(r => r > 0.004);
  (pagos || []).filter(g => g.estado !== 'pendiente').forEach(g => {
    let amt = Number(g.monto) || 0; const pon = i => { const t = Math.min(amt, rem[i]); if (t <= 0.004) return; rem[i] -= t; amt -= t; };
    (g.cc || []).forEach(lab => { if (amt > 0.004) { const i = L.findIndex(c => c.id === lab); if (i > -1) pon(i); } });
    let j; while (amt > 0.004 && (j = primero()) > -1) pon(j);
  });
  return rem;
}
function planesYExtra() { const d = leeDoc('config', 'plans') || {}; return { planes: d.plans || [], extra: d.extra || { costo: 300, min: 8 } }; }
function acuerdoVigenteSrv(sid, hoy, pagos) {
  const conf = pid => { const g = pagos.find(p => p.id === pid); return !g || g.estado !== 'pendiente'; };
  const ok = x => !!x.pagada && (!x.pid || conf(x.pid));
  return q.lista.all('acuerdos').some(r => {
    try { const a = JSON.parse(r.data); if (a.sid !== sid || a.cancelado) return false; const c = a.cuotas || []; if (c.length && c.every(ok)) return false; if (c.some(x => !ok(x) && x.fecha < hoy)) return false; return true; } catch (e) { return false; }
  });
}
function adeudoDe(sid, hoy, cfg, pe) {
  const st = leeDoc('students', sid); if (!st) return null;
  const led = leeDoc('ledger', sid) || { pagos: [] }, cal = leeDoc('calif', sid) || { items: [] }, con = leeDoc('constancias', sid) || { items: [] };
  const ing = st.ingreso || cicloMx(hoy), L = cargosAlumnoSrv(st, pe.planes, pe.extra, cal, con, hoy, leeDoc('recargos', sid)), rem = restanteCargos(L, led.pagos || []), meses = [];
  L.forEach((c, i) => { if (c.k && rem[i] > 0.004) { const v = fechaLimiteCol(c.k, ing, cfg.diaLimite); if (v < hoy) meses.push({ c: c.c, rem: Math.round(rem[i] * 100) / 100, vence: v }); } });
  return { st, pagos: led.pagos || [], n: meses.length, total: Math.round(meses.reduce((a, x) => a + x.rem, 0) * 100) / 100, meses };
}
function textoAviso(n, est, ad, cfg, hoy) {
  const nom = String(est.nombre || '').trim().split(/\s+/)[0] || '', k = ad.n, lista = ad.meses.map(m => m.c.replace(/^Colegiatura /, '') + ': ' + dineroMx(m.rem)).join('; ');
  const base = 'a la fecha tienes adeudo de ' + k + (k === 1 ? ' colegiatura' : ' colegiaturas') + ' (' + lista + '), por un total de ' + dineroMx(ad.total) + '.';
  if (n === 1) return { titulo: 'Aviso de adeudo', mensaje: 'Hola, ' + nom + '. De acuerdo con nuestros registros, ' + base + ' Te pedimos amablemente que pases a Control escolar a realizar tu pago o, al menos, un abono para regularizar tu situación. ¡Gracias por tu apoyo!' };
  if (n === 2) return { titulo: 'Recordatorio de adeudo (2 de 3)', mensaje: 'Hola, ' + nom + '. Te recordamos que ' + base + ' Aún no registramos tu pago ni un abono. Te invitamos amablemente a pasar a Control escolar para regularizar tu situación.' };
  return { titulo: 'Último aviso de adeudo (3 de 3)', mensaje: 'Hola, ' + nom + '. Este es tu último aviso: ' + base + ' Si antes del ' + fechaLargaMx(sumaDias(hoy, cfg.graciaDias)) + ' no pasas a Control escolar a realizar al menos un abono, tu usuario y contraseña de la plataforma se bloquearán por falta de pago y, de no regularizar tu situación, podría proceder una baja temporal.' };
}
function guardaAviso(id, doc) { q.pon.run('avisos', id, JSON.stringify(doc), Date.now()); difunde('avisos', id); try { AV.hookAviso(id, doc); } catch (e) { console.error('Avisos:', e.message); } }
function bloqueadoPorPago(sid) { if (!sid) return false; const d = leeDoc('cobranza', sid); return !!(d && d.estado === 'bloqueado'); }
/* Evalúa a un alumno. opciones: { simular } no escribe nada; { alivio } solo permite cerrar avisos o desbloquear (cuando se registra un pago). Devuelve la acción propuesta/ejecutada. */
function evaluaAlumnoCob(sid, ctx, op) {
  op = op || {};
  const { hoy, cfg, pe } = ctx, cuentas = q.usrDeAlumno.all(sid); if (!cuentas.length) return null;
  const ad = adeudoDe(sid, hoy, cfg, pe); if (!ad) return null;
  const previo = leeDoc('cobranza', sid), est = Object.assign({ sid, estado: 'ok', ciclo: 0, avisos: [] }, previo || {});
  est.mat = ad.st.mat; est.nombre = ad.st.nombre; est.plan = ad.st.programa || ad.st.carrera || ''; est.adeudo = { n: ad.n, total: ad.total, meses: ad.meses }; est.revisado = hoy;
  const eg = leeDoc('egresados', sid), egresado = !!(eg && !eg.revertido), acVig = !est.exento && !egresado && acuerdoVigenteSrv(sid, hoy, ad.pagos), baja = BJ.bajaDe(sid), pro = BJ.prorrogaVigente(sid, hoy), exento = !!est.exento || egresado || baja || !!pro || acVig, motivoEx = est.exento ? 'manual' : egresado ? 'egresado' : baja ? 'baja' : pro ? 'prórroga de Control escolar vigente' : acVig ? 'acuerdo de pago vigente' : '';
  const abonoDesde = f => ad.pagos.some(g => g.estado !== 'rechazado' && Number(g.monto) > 0 && String(g.confFecha || g.fecha || '') >= f);
  let accion = '';
  if (est.estado === 'bloqueado') {
    if (exento || ad.n < cfg.umbral) accion = 'desbloqueo:' + (exento ? 'exento' : 'al corriente');
    else if (abonoDesde(est.bloqueadoEn || hoy)) accion = 'desbloqueo:abono';
  } else if (est.estado === 'avisando') {
    const av = est.avisos || [];
    if (exento) accion = 'cierre:exento';
    else if (ad.n < cfg.umbral) accion = 'cierre:al corriente';
    else if (abonoDesde(est.inicio || hoy)) accion = 'cierre:abono';
    else if (!op.alivio && av.length < 3 && hoy >= sumaDias(av[av.length - 1].fecha, cfg.intervaloDias)) accion = 'aviso';
    else if (!op.alivio && av.length >= 3 && hoy >= sumaDias(av[2].fecha, cfg.graciaDias)) accion = 'bloqueo';
  } else {
    const pausa = est.cerrado && est.cerrado.fecha && hoy < sumaDias(est.cerrado.fecha, cfg.reinicioDias);
    if (!op.alivio && !exento && ad.n >= cfg.umbral && !pausa && !abonoDesde(hoy)) accion = 'inicio';
  }
  const resumen = { sid, mat: est.mat, nombre: est.nombre, plan: est.plan, adeudo: est.adeudo, estado: est.estado, ciclo: est.ciclo, avisos: est.avisos, bloqueadoEn: est.bloqueadoEn || null, cerrado: est.cerrado || null, exento: exento, motivoExento: motivoEx, exentoInfo: est.exento || null, accion };
  if (op.simular) return resumen;
  const [tipo, motivo] = accion.split(':');
  if (tipo === 'inicio') { est.estado = 'avisando'; est.ciclo = (previo ? previo.ciclo || 0 : 0) + 1; est.inicio = hoy; est.avisos = []; delete est.cerrado; }
  if (tipo === 'inicio' || tipo === 'aviso') {
    const n = (est.avisos || []).length + 1, t = textoAviso(n, est, ad, cfg, hoy), id = sid + '-' + est.ciclo + '-' + n;
    guardaAviso(id, { sid, tipo: 'adeudo', n, ciclo: est.ciclo, fecha: hoy, creada: new Date().toISOString(), titulo: t.titulo, mensaje: t.mensaje, meses: ad.meses, total: ad.total, leida: false });
    est.avisos = (est.avisos || []).concat([{ n, fecha: hoy, id }]); audita(null, null, 'Cobranza: aviso ' + n + ' de 3', est.mat + ' · ' + est.nombre + ' · adeuda ' + ad.n + ' colegiaturas');
  } else if (tipo === 'bloqueo') {
    est.estado = 'bloqueado'; est.bloqueadoEn = hoy; cuentas.forEach(c => q.borSesU.run(c.u));
    audita(null, null, 'Cobranza: acceso bloqueado por falta de pago', est.mat + ' · ' + est.nombre);
  } else if (tipo === 'cierre' || tipo === 'desbloqueo') {
    const bloq = est.estado === 'bloqueado'; est.estado = 'ok'; est.cerrado = { fecha: hoy, motivo }; delete est.bloqueadoEn;
    if (bloq) { guardaAviso(sid + '-' + est.ciclo + '-d' + Date.now(), { sid, tipo: 'info', n: 0, ciclo: est.ciclo, fecha: hoy, creada: new Date().toISOString(), titulo: 'Acceso restablecido', mensaje: 'Gracias por pasar a regularizar tu situación. Tu acceso a la plataforma está activo de nuevo.', leida: false }); audita(null, null, 'Cobranza: acceso restablecido (' + motivo + ')', est.mat + ' · ' + est.nombre); }
  }
  const previoTxt = previo ? JSON.stringify(previo) : '';
  if (!previo && ad.n === 0 && !accion) return resumen;
  if (JSON.stringify(est) !== previoTxt) { q.pon.run('cobranza', sid, JSON.stringify(est), Date.now()); difunde('cobranza', sid); }
  resumen.estado = est.estado; resumen.avisos = est.avisos; resumen.bloqueadoEn = est.bloqueadoEn || null; resumen.cerrado = est.cerrado || null;
  return resumen;
}
function ctxCobranza() { return { hoy: hoyMx(), cfg: cobCfg(), pe: planesYExtra() }; }
function sidsConAcceso() { const set = new Set(); q.usrAlumno.all().forEach(u => { if (u.alumno) set.add(u.alumno); }); return [...set]; }
function corridaCobranza(op) {
  const ctx = ctxCobranza(), out = []; if (!ctx.cfg.activa && !(op && op.simular)) return { activa: false, acciones: [] };
  sidsConAcceso().forEach(sid => { try { const r = evaluaAlumnoCob(sid, ctx, op); if (r && r.accion) out.push(r); } catch (e) { console.error('Cobranza (' + sid + '):', e.message); } });
  return { activa: ctx.cfg.activa, acciones: out };
}
/* ---------- Bajas y regularización de alumnos ---------- */
const BJ = require('./bajas.js').crea({ q, leeDoc, difunde, audita, hoyMx: () => hoyMx(), adeudoDe, cobCfg, planesYExtra, avisaAlumno: (e, sid, t, m, r) => avisaAlumnoSrv(e, sid, t, m, r), avisaDireccion: (e, a, t, r) => AV.avisaDireccion(e, a, t, r), cierraSesiones: sid => q.usrDeAlumno.all(sid).forEach(c => q.borSesU.run(c.u)), evaluaCob: sid => evaluaAlumnoCob(sid, ctxCobranza(), { alivio: true }) });
setTimeout(() => { try { BJ.revisa(); } catch (e) { console.error('Bajas:', e.message); } }, Number(ENV.LF_BAJAS_ARRANQUE_MS) || 8000).unref();
setInterval(() => { try { reinscRevisa(); } catch (e) { console.error('Reinscripción:', e.message); } }, Number(ENV.LF_REINSC_TICK_MS) || 3600000).unref();
setInterval(() => { try { BJ.revisa(); } catch (e) { console.error('Bajas:', e.message); } }, Number(ENV.LF_BAJAS_TICK_MS) || 3600000).unref();
const MOV = require('./movimientos.js').crea({ q, leeDoc, difunde, audita, hoyMx: () => hoyMx(), planesYExtra, perCerrado, hook: (c, i) => cobHook(c, i) });
/* ---------- Evaluación docente (anónima) ---------- */
const EVD = require('./evaldoc.js').crea({ q, leeDoc, hoyMx: () => hoyMx(), gruposDeAlumno, materiaDeGrupo, datos: DATOS });
/* ---------- Avisos fuera de la plataforma (correo y WhatsApp) ---------- */
const AV = require('./avisos.js').crea({ db, q, leeDoc, cifra, descifra, smtpEnvia: RESPA.smtpEnvia, hoyMx: () => hoyMx(), horaMx: () => RESPA.fechaMx(new Date()).hora, audita, cfgCorreoRespaldos: () => cfgResp().correo, ENV });
/* ---------- Pagos en línea y facturas ---------- */
const baseUrlReq = req => { const h = String(req.headers['x-forwarded-host'] || req.headers.host || ''); return (String(req.headers['x-forwarded-proto'] || 'http').split(',')[0]) + '://' + h; };
function pendientesSrv(sid) {
  const st = leeDoc('students', sid); if (!st) return null;
  const hoy = hoyMx(), pe = planesYExtra(), cfg = cobCfg(), led = leeDoc('ledger', sid) || { pagos: [] }, cal = leeDoc('calif', sid) || { items: [] }, con = leeDoc('constancias', sid) || { items: [] };
  const ing = st.ingreso || cicloMx(hoy), L = cargosAlumnoSrv(st, pe.planes, pe.extra, cal, con, hoy, leeDoc('recargos', sid)), rem = restanteCargos(L, led.pagos || []), pend = [];
  L.forEach((c, i) => { if (rem[i] > 0.004) pend.push({ id: c.id, c: c.c, monto: Math.round(rem[i] * 100) / 100, vencido: !!(c.k && fechaLimiteCol(c.k, ing, cfg.diaLimite) < hoy) }); });
  return { st, hoy, pend };
}
function avisaAlumnoSrv(evento, sid, titulo, mensaje, ref) {
  const id = sid + '-' + String(ref || Date.now()).replace(/[^A-Za-z0-9:_-]/g, '_');
  if (!q.uno.get('avisos', id)) { q.pon.run('avisos', id, JSON.stringify({ sid, tipo: 'info', n: 0, fecha: hoyMx(), creada: new Date().toISOString(), titulo, mensaje, leida: false }), Date.now()); difunde('avisos', id); }
  try { AV.avisaAlumno(evento, sid, titulo, mensaje, ref); } catch (e) { console.error('Avisos:', e.message); }
}
const PL = require('./pagoslinea.js').crea({ q, leeDoc, cifra, descifra, hoyMx: () => hoyMx(), audita, difunde, cobHook: (c, i) => cobHook(c, i), pendientesSrv, avisaAlumno: avisaAlumnoSrv, candados, ENV });
/* ---------- Seguridad y privacidad ---------- */
const SEG = require('./seguridad.js').crea({ db, q, leeDoc, cifra, descifra, audita, claveOk, ARCH, difunde, hoyMx: () => hoyMx(), ENV }); SEG.reiniciarPorEntorno();
/* ---------- Captación de prospectos (formulario público por campaña) ---------- */
const CAP = require('./captacion.js').crea({ q, leeDoc, difunde, audita, avisaProspecto: p => AV.avisaProspecto(p), version: () => SEG.cfgPriv().version });
const cobPend = new Set(); let cobTodos = false, cobTimer = null;
function cobHook(col, id) {
  try { BJ.hook(col, id); } catch (e) { console.error('Bajas:', e.message); }
  if (!['ledger', 'students', 'calif', 'constancias', 'recargos', 'acuerdos', 'config', 'egresados'].includes(col)) return;
  if (col === 'recargos' && String(id).startsWith('_')) return;
  if (col === 'config') { if (id !== 'plans' && id !== 'cobranza') return; cobTodos = true; if (id === 'cobranza') cobUltimaCorrida = ''; }
  else if (col === 'acuerdos') { const a = leeDoc('acuerdos', id); if (a && a.sid) cobPend.add(a.sid); else cobTodos = true; }
  else cobPend.add(id);
  clearTimeout(cobTimer);
  cobTimer = setTimeout(() => {
    try {
      const ctx = ctxCobranza(); if (!ctx.cfg.activa) { cobPend.clear(); cobTodos = false; return; }
      const sids = cobTodos ? sidsConAcceso() : [...cobPend]; cobPend.clear(); cobTodos = false;
      sids.forEach(sid => { try { evaluaAlumnoCob(sid, ctx, { alivio: true }); } catch (e) { console.error('Cobranza (' + sid + '):', e.message); } });
    } catch (e) { console.error('Cobranza:', e.message); }
  }, 2500); cobTimer.unref && cobTimer.unref();
}
function programaCobranza() {
  const rev = () => { try { const hoy = hoyMx(); if (hoy !== cobUltimaCorrida && horaMx() >= 7) { cobUltimaCorrida = hoy; corridaCobranza({}); } } catch (e) { console.error('Cobranza:', e.message); } };
  setTimeout(rev, 45000).unref(); setInterval(rev, 15 * 60000).unref();
}
function guardaAvisoLeido(s, req, res, id) {
  return leeJSON(req).then(c => {
    const d = leeDoc('avisos', id); if (!d || d.sid !== s.alumno) return responde(res, 403, { error: 'No es tu aviso.' });
    if (!c || Object.keys(c).some(k => k !== 'leida') || typeof c.leida !== 'boolean') return responde(res, 403, { error: 'Solo puedes marcar tus avisos como leídos.' });
    d.leida = c.leida; q.pon.run('avisos', id, JSON.stringify(d), Date.now()); difunde('avisos', id); return responde(res, 200, { ok: true });
  });
}
async function rutaCobranza(s, req, res, m, a) {
  const P = s.perm || {}, esAdm = s.rol === 'admin', ver = esAdm || (P.pagos && P.pagos !== 'none'), edita = esAdm || P.pagos === 'editar';
  if (s.rol === 'alumno' || !ver) return responde(res, 403, { error: 'No tienes permiso para ver la cobranza.' });
  if (m === 'GET' && a === 'vista') {
    const ctx = ctxCobranza(), filas = [];
    sidsConAcceso().forEach(sid => { try { const r = evaluaAlumnoCob(sid, ctx, { simular: true }); if (r) filas.push(r); } catch (e) {} });
    return responde(res, 200, { cfg: ctx.cfg, hoy: ctx.hoy, filas });
  }
  if (m === 'POST' && a === 'accion') {
    const c = await leeJSON(req), ac = String(c.accion || ''), sid = String(c.sid || ''), ctx = ctxCobranza(), hoy = ctx.hoy;
    if (ac === 'evaluar') {
      if (!esAdm) return responde(res, 403, { error: 'Solo el Administrador puede ejecutar la revisión.' });
      if (!ctx.cfg.activa) return responde(res, 409, { error: 'La cobranza automática está desactivada.' });
      const r = corridaCobranza({}); audita(s.u, req, 'Cobranza: revisión manual', r.acciones.length + ' acciones'); return responde(res, 200, { ok: true, acciones: r.acciones.length });
    }
    const st = leeDoc('students', sid); if (!st || !q.usrDeAlumno.all(sid).length) return responde(res, 404, { error: 'No se encontró al alumno o no tiene acceso a la plataforma.' });
    const est = Object.assign({ sid, estado: 'ok', ciclo: 0, avisos: [] }, leeDoc('cobranza', sid) || {}); est.mat = st.mat; est.nombre = st.nombre;
    if (ac === 'desbloquear') {
      if (!edita) return responde(res, 403, { error: 'No tienes permiso para desbloquear.' });
      if (est.estado !== 'bloqueado') return responde(res, 409, { error: 'Ese alumno no está bloqueado.' });
      est.estado = 'ok'; est.cerrado = { fecha: hoy, motivo: 'desbloqueo manual (' + s.name + ')' }; delete est.bloqueadoEn;
      guardaAviso(sid + '-' + est.ciclo + '-d' + Date.now(), { sid, tipo: 'info', n: 0, ciclo: est.ciclo, fecha: hoy, creada: new Date().toISOString(), titulo: 'Acceso restablecido', mensaje: 'Control escolar restableció tu acceso a la plataforma. Te recordamos pasar a regularizar tus pagos.', leida: false });
      audita(s.u, req, 'Cobranza: acceso desbloqueado manualmente', st.mat + ' · ' + st.nombre);
    } else if (ac === 'exentar') {
      if (!esAdm) return responde(res, 403, { error: 'Solo el Administrador puede exentar a un alumno.' });
      const motivo = String(c.motivo || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 160); if (motivo.length < 3) return responde(res, 400, { error: 'Escribe el motivo de la exención.' });
      est.exento = { por: s.name, fecha: hoy, motivo }; if (est.estado !== 'ok') { est.estado = 'ok'; est.cerrado = { fecha: hoy, motivo: 'exención' }; delete est.bloqueadoEn; }
      audita(s.u, req, 'Cobranza: alumno exento', st.mat + ' · ' + motivo);
    } else if (ac === 'quitar-exencion') {
      if (!esAdm) return responde(res, 403, { error: 'Solo el Administrador puede quitar la exención.' });
      delete est.exento; audita(s.u, req, 'Cobranza: exención retirada', st.mat);
    } else return responde(res, 400, { error: 'Acción no reconocida.' });
    q.pon.run('cobranza', sid, JSON.stringify(est), Date.now()); difunde('cobranza', sid);
    return responde(res, 200, { ok: true });
  }
  return responde(res, 404, { error: 'No existe.' });
}

/* ---------- Dónde viven los datos: aviso si el disco es temporal ---------- */
function leeMontajes() {
  const arch = ENV.LF_MOUNTINFO_ARCHIVO || '/proc/self/mountinfo';
  const dec = s => String(s).replace(/\\([0-7]{3})/g, (m, o) => String.fromCharCode(parseInt(o, 8)));
  return fs.readFileSync(arch, 'utf8').split('\n').filter(Boolean).map(l => { const p = l.split(' '), g = p.indexOf('-'); return { punto: dec(p[4]), fs: p[g + 1], fuente: p[g + 2] }; });
}
/* Panel «Estado del sistema»: semáforo con lo que protege los datos y lo que está configurado (solo lectura; nunca devuelve llaves) */
function estadoSistema() {
  const it = [], ahora = Date.now(), H36 = 36 * 3600000;
  const add = (id, nivel, titulo, detalle, accion) => it.push({ id, nivel, titulo, detalle, accion: accion || '' });
  const al = infoAlmacenamiento();
  if (al.persistente === true) add('disco', 'ok', 'Disco persistente', 'Los datos están en un disco aparte y sobreviven a reinicios y actualizaciones.');
  else if (al.persistente === false) add('disco', 'mal', 'Los datos están en un disco temporal', 'Se borrarán cuando el servicio se actualice o se reinicie.', 'En Render: tu servicio > Disks > agrega un disco con ruta /var/data y define DATA_DIR=/var/data.');
  else add('disco', al.motivo === 'No es un servidor en la nube.' ? 'info' : 'aviso', 'No se pudo confirmar el disco', al.motivo || '', 'Si estás en Render, confirma que el servicio tiene un disco persistente (Disks).');
  const a = resumenAuto(), ver = a.ultimoVerificado && ahora - a.ultimoVerificado < H36;
  if (!a.activo) add('respaldo', 'mal', 'El respaldo automático está apagado', 'No se está creando ningún respaldo diario.', 'Actívalo abajo, en «Respaldo automático».');
  else if (ver) add('respaldo', 'ok', 'Respaldo diario verificado', 'El último respaldo se verificó como si se fuera a restaurar y es de las últimas 36 horas.');
  else add('respaldo', 'mal', 'No hay un respaldo verificado reciente', a.ultimoError ? 'Último error: ' + a.ultimoError : 'Ninguno en las últimas 36 horas.', 'Pulsa «Respaldar ahora» y revisa el resultado.');
  const ext = a.s3 || a.correo;
  if (!ext) add('externa', 'mal', 'Sin copia fuera del servidor', 'Si el servidor se pierde, los respaldos se pierden con él.', 'Configura el almacenamiento externo (S3, Backblaze, R2…) o el correo en «Respaldo automático».');
  else if (a.ultimaExterna && ahora - a.ultimaExterna < H36) add('externa', 'ok', 'Copia fuera del servidor al día', 'Se envía a ' + [a.s3 ? 'almacenamiento externo' : '', a.correo ? 'correo' : ''].filter(Boolean).join(' y ') + '.');
  else add('externa', 'aviso', 'La copia externa no se ha entregado en 36 horas', 'Está configurada pero no se completó recientemente.', 'Usa «Probar» en el destino y revisa las llaves.');
  if (ext) { if (a.cifrado) add('cifrado', 'ok', 'Copias cifradas', 'Solo quien tiene la clave puede abrir los respaldos externos.'); else add('cifrado', 'aviso', 'Copias externas sin cifrar', 'Los respaldos contienen datos personales de alumnos.', 'Activa el cifrado y guarda la clave en un lugar seguro.'); }
  let cf = null; try { cf = AV.cfg(); } catch (e) { /* sin módulo */ }
  if (cf && cf.activo && cf.correo && cf.correo.activo && (cf.correo.usarRespaldos || (cf.correo.host && cf.correo.de))) add('correo', 'ok', 'Avisos por correo listos', 'Cobranza, solicitudes y calificaciones pueden avisar por correo.');
  else add('correo', 'aviso', 'Avisos por correo sin configurar', 'Los alumnos y docentes no reciben correos de la plataforma.', 'Configúralos en «Avisos por correo y WhatsApp».');
  if (cf && cf.activo && cf.whatsapp && cf.whatsapp.activo && cf.whatsapp.phoneId && cf.whatsapp.token) add('whatsapp', 'ok', 'WhatsApp Business conectado', 'Los avisos pueden enviarse también por WhatsApp.');
  else add('whatsapp', 'info', 'WhatsApp no está configurado', 'Es opcional.', 'Si lo quieres, conéctalo en «Avisos por correo y WhatsApp».');
  let pc = null; try { pc = PL.cfg(); } catch (e) { /* sin módulo */ }
  if (pc && pc.activo && pc.stripeKey) add('stripe', 'ok', 'Pagos en línea activos', 'Los alumnos pueden pagar con tarjeta' + (pc.metodos && pc.metodos.oxxo ? ' u OXXO' : '') + '.');
  else add('stripe', 'info', 'Pagos en línea apagados', 'Es opcional.', 'Si los quieres, configura Stripe en Finanzas.');
  let sin2 = []; try { sin2 = db.prepare("SELECT u FROM usuarios WHERE rol = 'admin'").all().map(r => r.u).filter(u => !SEG.tiene(u)); } catch (e) { /* sin módulo */ }
  if (!sin2.length) add('dospasos', 'ok', 'Administradores con verificación en dos pasos', 'Todas las cuentas de administrador la tienen activa.');
  else add('dospasos', 'aviso', sin2.length === 1 ? 'Un administrador sin verificación en dos pasos' : sin2.length + ' administradores sin verificación en dos pasos', 'Usuarios: ' + sin2.join(', ') + '.', 'Actívala desde tu cuenta: protege contra contraseñas robadas.');
  let bd = 0, arch = 0; try { bd = fs.statSync(path.join(DATOS, 'lafragua.db')).size; } catch (e) {} try { fs.readdirSync(ARCH).forEach(f => { arch += fs.statSync(path.join(ARCH, f)).size; }); } catch (e) {}
  const mb = n => (n / 1048576).toFixed(1) + ' MB';
  add('datos', 'info', 'Tamaño de los datos', 'Base de datos ' + mb(bd) + ' · archivos ' + mb(arch) + '.');
  const cuenta = n => it.filter(x => x.nivel === n).length;
  return { generado: new Date().toISOString(), mal: cuenta('mal'), aviso: cuenta('aviso'), ok: cuenta('ok'), items: it };
}
function infoAlmacenamiento() {
  const r = { persistente: null, montaje: '', sistema: '', ruta: DATOS, motivo: '' };
  if (ENV.LF_DISCO_OK === '1') { r.persistente = true; r.motivo = 'Confirmado por LF_DISCO_OK.'; return r; }
  if (!(ENV.RENDER || ENV.LF_MODO === 'nube' || ENV.LF_VERIFICAR_DISCO === '1')) { r.motivo = 'No es un servidor en la nube.'; return r; }
  try {
    let mejor = null;
    leeMontajes().forEach(m => { const ok = DATOS === m.punto || DATOS.startsWith(m.punto === '/' ? '/' : m.punto + '/'); if (ok && (!mejor || m.punto.length > mejor.punto.length)) mejor = m; });
    if (!mejor) { r.motivo = 'No se pudo ubicar el disco.'; return r; }
    r.montaje = mejor.punto; r.sistema = mejor.fs;
    r.persistente = mejor.punto !== '/' && !['tmpfs', 'ramfs', 'overlay'].includes(mejor.fs);
    r.motivo = r.persistente ? 'Los datos están en un disco montado aparte (' + mejor.punto + ').' : 'Los datos están en el almacenamiento temporal del contenedor.';
  } catch (e) { r.motivo = 'No se pudo revisar el disco.'; }
  return r;
}
const qCreada = db.prepare('SELECT MIN(creado) AS f FROM usuarios'), qUltDesc = db.prepare("SELECT MAX(fecha) AS f FROM auditoria WHERE accion = 'Descargó el respaldo completo'");

try { precarga(); } catch (e) { console.error('No se pudo aplicar la precarga:', e.message); }
/* Migración única: el Doctorado en Educación pasa de 5 a 4 cuatrimestres (4 seminarios por cuatrimestre). Solo si el plan sigue tal cual
   se cargó la primera vez (mismas 16 claves en la distribución anterior); si el Administrador ya lo cambió, no se toca nada. */
function migraDoctorado4() {
  const marca = 'migracion-doctorado-4cuat'; if (q.uno.get('meta', marca)) return;
  try {
    const ANT = {}, NUE = {}; for (let i = 1; i <= 16; i++) { const k = 'ED' + String(i).padStart(2, '0'); NUE[k] = Math.floor((i - 1) / 4) + 1; ANT[k] = i <= 4 ? 1 : i <= 7 ? 2 : i <= 10 ? 3 : i <= 13 ? 4 : 5; }
    const r = q.uno.get('catalogo', 'doctorado');
    if (r) {
      const cat = JSON.parse(r.data), items = cat.items || [];
      if (items.length === 16 && items.every(i => ANT[i.clave] === i.cuat)) {
        items.forEach(i => { i.cuat = NUE[i.clave]; }); q.pon.run('catalogo', 'doctorado', JSON.stringify(cat), Date.now());
        let dur = '';
        const pr = q.uno.get('config', 'plans'); if (pr) { const P = JSON.parse(pr.data), nm = (P.ren && P.ren[cat.plan]) || cat.plan, pl = (P.plans || []).find(x => x.k === nm); if (pl && Number(pl.n) === 20) { pl.n = 16; q.pon.run('config', 'plans', JSON.stringify(P), Date.now()); dur = ' y la duración pasó de 20 a 16 colegiaturas'; difunde('config', 'plans'); } }
        difunde('catalogo', 'doctorado'); audita(null, null, 'Migración: Doctorado en Educación redistribuido en 4 cuatrimestres', '16 seminarios, 4 por cuatrimestre' + dur); console.log('Migración: Doctorado en Educación redistribuido en 4 cuatrimestres' + dur + '.');
      }
    }
    q.pon.run('meta', marca, JSON.stringify({ fecha: new Date().toISOString() }), Date.now());
  } catch (e) { console.error('No se pudo migrar el Doctorado:', e.message); }
}
try { migraDoctorado4(); } catch (e) { console.error('Migración del Doctorado:', e.message); }
/* Migración única: costos del Doctorado (colegiatura $2,000; inscripción y reinscripción $1,000). Solo toca lo que sigue sin definir ($0) o con la colegiatura provisional de $1,800 que puso la migración anterior; cualquier otro monto ya capturado se respeta. */
function migraDoctoradoCostos() {
  const marca = 'migracion-doctorado-costos-1000-2000'; if (q.uno.get('meta', marca)) return;
  try {
    const pr = q.uno.get('config', 'plans');
    if (pr) {
      const P = JSON.parse(pr.data), nm = (P.ren && P.ren['Doctorado']) || 'Doctorado', pl = (P.plans || []).find(x => x.k === nm);
      if (pl) {
        let cambio = false;
        if (!(Number(pl.col) > 0) || Number(pl.col) === 1800) { pl.col = 2000; cambio = true; }
        if (!(Number(pl.ins) > 0)) { pl.ins = 1000; cambio = true; }
        if (!(Number(pl.rein) > 0)) { pl.rein = 1000; cambio = true; }
        if (cambio) { q.pon.run('config', 'plans', JSON.stringify(P), Date.now()); difunde('config', 'plans'); cobHook('config', 'plans'); audita(null, null, 'Migración: costos del Doctorado (colegiatura $2,000, inscripción y reinscripción $1,000)', nm); console.log('Migración: costos del Doctorado actualizados'); }
      }
    }
    q.pon.run('meta', marca, JSON.stringify({ fecha: new Date().toISOString() }), Date.now());
  } catch (e) { console.error('No se pudieron fijar los costos del Doctorado:', e.message); }
}
try { migraDoctoradoCostos(); } catch (e) { console.error('Migración costos Doctorado:', e.message); }
/* Migración única: Psicología en 9 cuatrimestres (máximo 6 materias por cuatrimestre). Solo redistribuye si el plan sigue tal cual lo cargó la precarga anterior
   (49 materias LP01–LP49 en 7 cuatrimestres: 8,8,6,9,4,11,3); si el Administrador ya movió, quitó o agregó materias, no se toca nada. */
function migraPsicologia9() {
  const marca = 'migracion-psicologia-9-cuatrimestres'; if (q.uno.get('meta', marca)) return;
  try {
    const ANT = {"LP01":1,"LP02":1,"LP03":1,"LP04":1,"LP05":1,"LP06":1,"LP07":1,"LP08":1,"LP09":2,"LP10":2,"LP11":2,"LP12":2,"LP13":2,"LP14":2,"LP15":2,"LP16":2,"LP17":3,"LP18":3,"LP19":3,"LP20":3,"LP21":3,"LP22":3,"LP23":4,"LP24":4,"LP25":4,"LP26":4,"LP27":4,"LP28":4,"LP29":4,"LP31":4,"LP32":4,"LP30":5,"LP33":5,"LP34":5,"LP35":5,"LP36":6,"LP37":6,"LP38":6,"LP39":6,"LP40":6,"LP41":6,"LP42":6,"LP44":6,"LP45":6,"LP47":6,"LP48":6,"LP43":7,"LP46":7,"LP49":7}, NUE = {"LP01":1,"LP02":1,"LP03":1,"LP04":1,"LP05":1,"LP06":1,"LP07":2,"LP08":2,"LP09":2,"LP10":2,"LP11":2,"LP12":2,"LP13":3,"LP14":3,"LP15":3,"LP16":3,"LP17":3,"LP18":3,"LP19":4,"LP20":4,"LP21":4,"LP22":4,"LP23":4,"LP24":4,"LP25":5,"LP26":5,"LP27":5,"LP28":5,"LP29":5,"LP30":6,"LP31":6,"LP32":6,"LP33":6,"LP34":6,"LP35":7,"LP36":7,"LP37":7,"LP38":7,"LP39":7,"LP40":8,"LP41":8,"LP42":8,"LP44":8,"LP45":8,"LP47":9,"LP48":9,"LP43":9,"LP46":9,"LP49":9};
    const r = q.uno.get('catalogo', 'psicologia');
    if (r) {
      const cat = JSON.parse(r.data), items = cat.items || [];
      if (items.length === 49 && items.every(i => ANT[i.clave] === i.cuat && NUE[i.clave])) {
        items.forEach(i => { i.cuat = NUE[i.clave]; });
        items.sort((a, b) => a.cuat - b.cuat || String(a.clave).localeCompare(String(b.clave)));
        q.pon.run('catalogo', 'psicologia', JSON.stringify(cat), Date.now());
        difunde('catalogo', 'psicologia'); audita(null, null, 'Migración: Psicología redistribuida en 9 cuatrimestres', '49 materias, máximo 6 por cuatrimestre'); console.log('Migración: Psicología redistribuida en 9 cuatrimestres.');
      }
    }
    q.pon.run('meta', marca, JSON.stringify({ fecha: new Date().toISOString() }), Date.now());
  } catch (e) { console.error('No se pudo migrar Psicología:', e.message); }
}
try { migraPsicologia9(); } catch (e) { console.error('Migración de Psicología:', e.message); }
/* Migración única: Administración de personal (4.º) y Administración de compras (5.º) en el plan de Administración. Las instalaciones que ya cargaron el plan las reciben desde precarga/administracion.json;
   solo se agregan si el plan ya tiene materias y no existe una con ese id, esa clave o ese nombre (nunca se pisa ni se duplica nada); los contenidos ya existentes se respetan. */
function migraAdmPersonalCompras() {
  const marca = 'migracion-administracion-personal-compras'; if (q.uno.get('meta', marca)) return;
  try {
    const f = path.join(__dirname, 'precarga', 'administracion.json');
    if (ENV.LF_SIN_PRECARGA !== '1' && fs.existsSync(f)) {
      const D = JSON.parse(fs.readFileSync(f, 'utf8')), nuevas = ((D.colecciones.catalogo.administracion || {}).items || []).filter(i => i.id === 'adm-cp419' || i.id === 'adm-compras');
      let clave = 'administracion';
      try { const pl = q.uno.get('config', 'plans'), ren = (pl && JSON.parse(pl.data).ren) || {}; if (ren['Administración']) { const kn = String(ren['Administración']).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); if (kn && NOMBRE_OK.test(kn)) clave = kn; } } catch (e) {}
      const r = q.uno.get('catalogo', clave);
      if (r && nuevas.length === 2) {
        const cat = JSON.parse(r.data), items = cat.items || [], nz = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(), hechas = [];
        if (items.length) {
          nuevas.forEach(n => {
            if (items.some(i => i.id === n.id || (n.clave && i.clave === n.clave) || nz(i.nom) === nz(n.nom))) return;
            items.push(Object.assign({}, n)); hechas.push(n.nom);
            const cd = D.contenidos && D.contenidos[n.id];
            if (cd && cd.txt && !q.uno.get('contenidos', n.id)) q.pon.run('contenidos', n.id, JSON.stringify({ txt: String(cd.txt), pdf: null, ts: new Date().toISOString(), byn: 'Carga inicial del programa de estudios' }), Date.now());
          });
          if (hechas.length) {
            items.sort((a, b) => a.cuat - b.cuat || String(a.clave || 'ZZZ').localeCompare(String(b.clave || 'ZZZ'), undefined, { numeric: true }) || String(a.nom).localeCompare(String(b.nom)));
            q.pon.run('catalogo', clave, JSON.stringify(Object.assign(cat, { items })), Date.now());
            difunde('catalogo', clave); audita(null, null, 'Migración: materias agregadas al plan de Administración', hechas.join(', ')); console.log('Migración: agregadas al plan de Administración: ' + hechas.join(', ') + '.');
          }
        }
      }
    }
    q.pon.run('meta', marca, JSON.stringify({ fecha: new Date().toISOString() }), Date.now());
  } catch (e) { console.error('No se pudo migrar el plan de Administración:', e.message); }
}
try { migraAdmPersonalCompras(); } catch (e) { console.error('Migración del plan de Administración:', e.message); }
/* Migración única: claves LE01–LE54 en las materias del plan de Enfermería (que se cargó sin clave). Solo pone la clave a las materias de la precarga (por id) que siguen sin ella;
   una clave que el Administrador ya haya escrito no se toca. */
function migraEnfermeriaClaves() {
  const marca = 'migracion-enfermeria-claves-le'; if (q.uno.get('meta', marca)) return;
  try {
    const f = path.join(__dirname, 'precarga', 'enfermeria.json');
    if (ENV.LF_SIN_PRECARGA !== '1' && fs.existsSync(f)) {
      const D = JSON.parse(fs.readFileSync(f, 'utf8')), mapa = {};
      (((D.colecciones.catalogo.enfermeria || {}).items) || []).forEach(i => { if (i.clave) mapa[i.id] = i.clave; });
      let clave = 'enfermeria';
      try { const pl = q.uno.get('config', 'plans'), ren = (pl && JSON.parse(pl.data).ren) || {}; if (ren['Enfermería']) { const kn = String(ren['Enfermería']).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); if (kn && NOMBRE_OK.test(kn)) clave = kn; } } catch (e) {}
      const r = q.uno.get('catalogo', clave);
      if (r) {
        const cat = JSON.parse(r.data); let n = 0;
        (cat.items || []).forEach(i => { if (mapa[i.id] && !String(i.clave || '').trim()) { i.clave = mapa[i.id]; n++; } });
        if (n) { q.pon.run('catalogo', clave, JSON.stringify(cat), Date.now()); difunde('catalogo', clave); audita(null, null, 'Migración: claves de materia del plan de Enfermería', n + ' materias (LE01 a LE54)'); console.log('Migración: ' + n + ' claves de materia en Enfermería.'); }
      }
    }
    q.pon.run('meta', marca, JSON.stringify({ fecha: new Date().toISOString() }), Date.now());
  } catch (e) { console.error('No se pudieron poner las claves de Enfermería:', e.message); }
}
try { migraEnfermeriaClaves(); } catch (e) { console.error('Migración de claves de Enfermería:', e.message); }

servidor.listen(PUERTO, '0.0.0.0', () => {
  console.log('Sistema escolar Lafragua (nube) escuchando en el puerto ' + PUERTO + '. Datos en ' + DATOS);
  if (q.nUsr.get().n === 0) {
    if (!ENV.LF_SETUP_TOKEN) { SETUP_AUTO = crypto.randomBytes(9).toString('hex'); console.log('==> Aún no hay usuarios. Código de configuración inicial: ' + SETUP_AUTO + ' (usa la página /configurar)'); }
    else console.log('==> Aún no hay usuarios. Abre /configurar y usa el código de configuración de tus variables de entorno (LF_SETUP_TOKEN).');
  }
  respaldoDiario(); setInterval(respaldoDiario, 3600000).unref(); aseguraLibs(); programaCobranza(); programaRespaldos(); AV.programa();
});
function cierra() { try { respaldar(); } catch (e) {} try { db.close(); } catch (e) {} process.exit(0); }
process.on('SIGINT', cierra); process.on('SIGTERM', cierra);
