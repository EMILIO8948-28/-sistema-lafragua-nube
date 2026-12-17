'use strict';
/* ===========================================================================
   Evaluación docente por los alumnos (formato «EVALUACIÓN DOCENTE LAFRAGUA»).
   - El alumno evalúa al docente de cada asignatura de su grupo a partir de la fecha de evaluación de esa asignatura.
   - La evaluación es ANÓNIMA: cada respuesta se guarda en la colección «evdoc» sin matrícula, usuario ni hora. Para impedir
     que se conteste dos veces, el identificador de la respuesta es un HMAC(clave del servidor, alumno + asignatura): solo el
     servidor puede saber de quién es y nada en la base permite reconstruirlo sin esa clave (archivo evdoc.key en DATA_DIR).
   - 5 secciones de 4 aspectos (escala 1 a 5), valoración general (1 a 5) y 3 preguntas abiertas.
   - ENCUESTAS: Control escolar puede crear la encuesta de un periodo ANTES de que empiece la evaluación (colección «sistema/evdoc_enc»):
     parte del formato oficial pero es editable (secciones, aspectos, preguntas abiertas, instrucciones), queda en borrador y se publica
     cuando se quiere. Se abre «según la evaluación de cada asignatura» (como siempre) o en «fechas fijas» (desde/hasta). Si un periodo no
     tiene encuesta se usa el formato oficial tal cual (comportamiento anterior). Una encuesta con respuestas ya no puede cambiar su forma.
   =========================================================================== */
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const NSEC = 5, NASP = 4, CFG0 = { abierta: true, dias: 0 };
const LIM = { secs: 10, pregs: 12, total: 60, abiertas: 5 };
const SEC0 = [
  { t: 'I. Planeación y organización académica', a: ['Presenta el programa, los objetivos y la forma de trabajo al inicio del curso.', 'Organiza los contenidos de manera lógica y secuencial.', 'Cumple con la planeación y las actividades establecidas.', 'Distribuye adecuadamente el tiempo destinado a cada tema.'] },
  { t: 'II. Dominio y desarrollo de los contenidos', a: ['Demuestra dominio y conocimiento de los temas que imparte.', 'Explica los contenidos de manera clara y comprensible.', 'Relaciona los contenidos con situaciones reales y del ámbito profesional.', 'Resuelve las dudas de los estudiantes de manera adecuada.'] },
  { t: 'III. Estrategias de enseñanza y aprendizaje', a: ['Utiliza estrategias didácticas que facilitan la comprensión.', 'Promueve la participación de los estudiantes.', 'Emplea materiales y recursos didácticos pertinentes.', 'Relaciona la teoría con ejercicios, casos o actividades prácticas.'] },
  { t: 'IV. Evaluación y retroalimentación', a: ['Explica claramente los criterios y procedimientos de evaluación.', 'Las actividades y evaluaciones corresponden a los contenidos impartidos.', 'Entrega resultados y retroalimentación oportunamente.', 'Evalúa de manera objetiva, equitativa y transparente.'] },
  { t: 'V. Responsabilidad y actitud docente', a: ['Asiste puntualmente y respeta los horarios de clase.', 'Cumple con las sesiones y actividades académicas programadas.', 'Mantiene un trato respetuoso y profesional con los estudiantes.', 'Muestra disposición para orientar y apoyar el aprendizaje.'] }
];
const AB0 = [
  { k: 'fort', t: '¿Cuáles consideras que son las principales fortalezas del docente?' },
  { k: 'mej', t: '¿Qué aspectos de su práctica docente consideras que debería mejorar?' },
  { k: 'com', t: 'Comentarios o sugerencias adicionales' }
];
const nPreg = e => e.secciones.reduce((t, s) => t + s.a.length, 0);
function crea(ctx) {
  const { q, leeDoc, hoyMx, gruposDeAlumno, materiaDeGrupo, datos } = ctx;
  const err = (m, c) => { const e = new Error(m); e.cod = c || 400; return e; };
  let clave = null;
  function laClave() {
    if (clave) return clave;
    const f = path.join(datos, 'evdoc.key');
    try { clave = fs.readFileSync(f, 'utf8').trim(); } catch (e) { clave = ''; }
    if (!/^[0-9a-f]{64}$/.test(clave)) { clave = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(f, clave + '\n', { mode: 0o600 }); }
    return clave;
  }
  const idResp = (sid, mid) => crypto.createHmac('sha256', laClave()).update(sid + '|' + mid).digest('hex').slice(0, 32);
  const leeSis = (id, def) => { const r = q.uno.get('sistema', id); try { return r ? JSON.parse(r.data) : def; } catch (e) { return def; } };
  const cfg = () => Object.assign({}, CFG0, leeSis('evdoc', {}));
  function guardaCfg(n) {
    const c = { abierta: !!n.abierta, dias: Math.round(Number(n.dias) || 0) };
    if (!(c.dias >= 0 && c.dias <= 365)) throw err('Los días para evaluar van de 0 (sin límite) a 365.');
    q.pon.run('sistema', 'evdoc', JSON.stringify(c), Date.now()); return c;
  }
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const txt0 = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const lista = () => { const l = leeSis('evdoc_enc', {}).lista; return Array.isArray(l) ? l : []; };
  const guardaLista = l => q.pon.run('sistema', 'evdoc_enc', JSON.stringify({ lista: l }), Date.now());
  const resp = () => q.lista.all('evdoc').map(r => { try { return JSON.parse(r.data); } catch (e) { return null; } }).filter(Boolean);
  const formaIgual = (a, b) => a.secciones.length === b.secciones.length && a.secciones.every((s, i) => s.a.length === b.secciones[i].a.length) && a.abiertas.map(x => x.k).join() === b.abiertas.map(x => x.k).join();
  /* Valida y normaliza una encuesta que manda el cliente; prev = la que ya existe (si se edita) */
  function limpiaEnc(c, prev, todas) {
    const nombre = txt0(c.nombre, 120), per = txt0(c.per, 60);
    if (!nombre) throw err('Escribe el nombre de la encuesta.');
    if (!per) throw err('Elige el periodo al que pertenece la encuesta.');
    const estado = c.estado === 'publicada' ? 'publicada' : 'borrador', modo = c.modo === 'fechas' ? 'fechas' : 'asig';
    const desde = txt0(c.desde, 10), hasta = txt0(c.hasta, 10);
    if (desde && !ISO.test(desde)) throw err('La fecha de apertura no es válida.');
    if (hasta && !ISO.test(hasta)) throw err('La fecha de cierre no es válida.');
    if (modo === 'fechas' && estado === 'publicada' && !desde) throw err('Para publicarla en fechas fijas indica desde cuándo se abre.');
    if (desde && hasta && hasta < desde) throw err('La fecha de cierre no puede ser anterior a la de apertura.');
    const dias = Math.round(Number(c.dias) || 0);
    if (!(dias >= 0 && dias <= 365)) throw err('Los días para evaluar van de 0 (sin límite) a 365.');
    if (!Array.isArray(c.secciones) || !c.secciones.length) throw err('La encuesta necesita al menos una sección con aspectos.');
    if (c.secciones.length > LIM.secs) throw err('Máximo ' + LIM.secs + ' secciones.');
    const secciones = c.secciones.map((s, i) => {
      const t = txt0(s && s.t, 160), a = (Array.isArray(s && s.a) ? s.a : []).map(x => txt0(x, 240)).filter(Boolean);
      if (!t) throw err('Ponle título a la sección ' + (i + 1) + '.');
      if (!a.length) throw err('La sección «' + t + '» necesita al menos un aspecto.');
      if (a.length > LIM.pregs) throw err('Máximo ' + LIM.pregs + ' aspectos por sección.');
      return { t, a };
    });
    const e = { secciones };
    if (nPreg(e) > LIM.total) throw err('Máximo ' + LIM.total + ' aspectos en total.');
    const usadas = new Set(), abiertas = [];
    (Array.isArray(c.abiertas) ? c.abiertas : []).forEach(x => {
      const t = txt0(x && x.t, 240); if (!t) return;
      let k = /^[a-z][a-z0-9]{0,11}$/.test(String(x.k || '')) ? String(x.k) : '';
      if (!k || usadas.has(k)) { let n = 1; while (usadas.has('p' + n)) n++; k = 'p' + n; }
      usadas.add(k); abiertas.push({ k, t });
    });
    if (abiertas.length > LIM.abiertas) throw err('Máximo ' + LIM.abiertas + ' preguntas abiertas.');
    const id = prev ? prev.id : 'enc' + crypto.randomBytes(5).toString('hex');
    const nueva = { id, nombre, per, estado, modo, desde, hasta, dias, intro: txt0(c.intro, 600), secciones, abiertas, creada: prev ? prev.creada : hoyMx() };
    if (prev && resp().some(x => x.enc === id) && !formaIgual(prev, nueva)) throw err('Esta encuesta ya tiene respuestas: no se pueden agregar ni quitar aspectos o preguntas. Duplícala para hacer una nueva (sí puedes corregir la redacción, fechas y estado).', 409);
    const R0 = resp();
    if (!prev && R0.some(x => x.per === per && !x.enc)) throw err('Ese periodo ya tiene respuestas con el formato oficial: no se puede cambiar de encuesta a mitad de la evaluación.', 409);
    if (estado === 'publicada' && todas.some(x => x.id !== id && x.per === per && R0.some(y => y.enc === x.id))) throw err('Ese periodo ya tiene respuestas con otra encuesta: no se puede cambiar de encuesta a mitad de la evaluación.', 409);
    if (estado === 'publicada' && todas.some(x => x.id !== id && x.per === per && x.estado === 'publicada')) throw err('Ya hay otra encuesta publicada para ese periodo. Pásala a borrador antes de publicar esta.', 409);
    return nueva;
  }
  function guardaEnc(c) {
    const l = lista(), i = l.findIndex(x => x.id === String(c && c.id || '')), prev = i > -1 ? l[i] : null;
    if (c && c.id && !prev) throw err('No se encontró la encuesta.', 404);
    const n = limpiaEnc(c || {}, prev, l); if (prev) l[i] = n; else l.push(n);
    guardaLista(l); return n;
  }
  function borraEnc(id) {
    const l = lista(), e = l.find(x => x.id === String(id || '')); if (!e) throw err('No se encontró la encuesta.', 404);
    if (resp().some(x => x.enc === e.id)) throw err('Esta encuesta ya tiene respuestas y no se puede eliminar. Pásala a borrador si ya no quieres que se conteste.', 409);
    guardaLista(l.filter(x => x.id !== e.id)); return { ok: true };
  }
  /* Encuesta de un periodo: la publicada; si solo hay borradores, {borrador:true}; si no hay, null (formato oficial de siempre) */
  function encDe(per) {
    const l = lista().filter(x => x.per === String(per || ''));
    const p = l.find(x => x.estado === 'publicada'); if (p) return p;
    return l.length ? { borrador: true } : null;
  }
  const encuestas = () => { const R = resp(), n = {}; R.forEach(x => { if (x.enc) n[x.enc] = (n[x.enc] || 0) + 1; }); return lista().map(e => Object.assign({}, e, { n: n[e.id] || 0 })); };
  const suma = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  /* Asignaturas de los grupos del alumno con su estado: futura (aún no es la evaluación), pendiente, hecha, cerrada (venció el plazo), sin_docente */
  function materiasDe(sid) {
    const c = cfg(), hoy = hoyMx(), grupos = gruposDeAlumno(sid), out = [];
    q.lista.all('materias').forEach(r => {
      let m; try { m = JSON.parse(r.data); } catch (e) { return; }
      if (!grupos.some(g => materiaDeGrupo(m, g.d))) return;
      let estado, desde = m.ev || '', hasta = '';
      const e = encDe(m.per), dias = e && !e.borrador && e.dias > 0 ? e.dias : c.dias;
      if (!m.docId || !leeDoc('docentes', m.docId)) estado = 'sin_docente';
      else if (e && e.borrador) { estado = q.uno.get('evdoc', idResp(sid, r.id)) ? 'hecha' : 'futura'; desde = ''; }
      else if (e && e.modo === 'fechas') {
        desde = e.desde; hasta = e.hasta || '';
        if (q.uno.get('evdoc', idResp(sid, r.id))) estado = 'hecha';
        else if (hoy < e.desde) estado = 'futura';
        else if (e.hasta && hoy > e.hasta) estado = 'cerrada';
        else estado = 'pendiente';
      } else {
        hasta = dias > 0 && m.ev ? suma(m.ev, dias) : '';
        if (!m.ev) estado = 'futura';
        else if (q.uno.get('evdoc', idResp(sid, r.id))) estado = 'hecha';
        else if (hoy < m.ev) estado = 'futura';
        else if (dias > 0 && hoy > suma(m.ev, dias)) estado = 'cerrada';
        else estado = 'pendiente';
      }
      out.push({ mid: r.id, estado, desde, hasta, m, e: e && !e.borrador ? e : null, prog: !!(e && e.borrador) });
    });
    return out;
  }
  function mias(sid) {
    const it = materiasDe(sid), enc = {};
    it.forEach(x => { if (x.e && x.estado === 'pendiente') enc[x.e.id] = { id: x.e.id, nombre: x.e.nombre, intro: x.e.intro || '', secciones: x.e.secciones, abiertas: x.e.abiertas }; });
    return { abierta: cfg().abierta, items: it.map(x => ({ mid: x.mid, estado: x.estado, desde: x.desde, hasta: x.hasta, enc: x.e ? x.e.id : '', prog: x.prog })), enc };
  }
  const txt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, n);
  function envia(s, c) {
    if (s.rol !== 'alumno' || !s.alumno) throw err('Solo los alumnos evalúan a sus docentes.', 403);
    if (!cfg().abierta) throw err('La evaluación docente está cerrada por ahora.', 403);
    const mid = String(c.mid || '');
    const x = materiasDe(s.alumno).find(y => y.mid === mid);
    if (!x) throw err('Esa asignatura no es de tu grupo.', 403);
    if (x.estado === 'hecha') throw err('Ya evaluaste a este docente en esta asignatura.', 409);
    if (x.estado === 'futura') throw err('Podrás evaluar a este docente a partir de la evaluación de la asignatura' + (x.desde ? ' (' + x.desde.split('-').reverse().join('/') + ')' : '') + '.', 403);
    if (x.estado === 'cerrada') throw err('Ya terminó el plazo para evaluar esta asignatura.', 403);
    if (x.estado === 'sin_docente') throw err('Esta asignatura todavía no tiene docente asignado.', 400);
    const r = c.r, E = x.e, total = E ? nPreg(E) : NSEC * NASP;
    if (!Array.isArray(r) || r.length !== total || r.some(v => !Number.isInteger(v) || v < 1 || v > 5)) throw err('Califica todos los aspectos del 1 al 5.');
    if (!Number.isInteger(c.g) || c.g < 1 || c.g > 5) throw err('Califica el desempeño general del docente.');
    const m = x.m, hoy = hoyMx();
    const claves = (E ? E.abiertas : AB0).map(k => k.k), src = c.ab && typeof c.ab === 'object' ? c.ab : { fort: c.fort, mej: c.mej, com: c.com }, ab = {};
    claves.forEach(k => { const v = txt(src[k], 1000); if (v) ab[k] = v; });
    const d = { mid, docId: m.docId, per: m.per || '', plan: m.plan || '', cuat: m.cuat || '', nom: txt(m.nom, 120), fecha: hoy, enc: E ? E.id : '', r, g: c.g, ab, fort: ab.fort || '', mej: ab.mej || '', com: ab.com || '' };
    /* sin hora exacta: la fecha de modificación queda al inicio del día para que no sirva de rastro */
    q.pon.run('evdoc', idResp(s.alumno, mid), JSON.stringify(d), Date.parse(hoy + 'T00:00:00Z'));
    return { ok: true };
  }
  /* Respuestas sin ningún dato del alumno: las lee Control escolar */
  function resultados() { return q.lista.all('evdoc').map(r => { try { return JSON.parse(r.data); } catch (e) { return null; } }).filter(Boolean); }
  /* Resultados de un docente (los suyos): solo asignaturas con al menos MIN respuestas, para que nadie pueda adivinar quién contestó */
  const MIN = 3;
  function paraDocente(docId) {
    const por = {}; resultados().filter(x => x.docId === docId).forEach(x => { (por[x.mid] = por[x.mid] || []).push(x); });
    const prom = L => L.length ? L.reduce((t, v) => t + v, 0) / L.length : 0;
    return { minimo: MIN, materias: Object.keys(por).map(mid => {
      const R = por[mid], b = R[0], n = R.length;
      if (n < MIN) return { mid, nom: b.nom, plan: b.plan, cuat: b.cuat, per: b.per, n, oculto: true };
      const E = b.enc ? lista().find(e => e.id === b.enc) : null, tot = E ? nPreg(E) : NSEC * NASP;
      const asp = []; for (let i = 0; i < tot; i++) asp.push(prom(R.map(x => x.r[i])));
      const com = k => R.map(x => (x.ab && x.ab[k]) || x[k]).filter(Boolean), ab = {};
      (E ? E.abiertas : AB0).forEach(k => { ab[k.k] = com(k.k); });
      return { mid, nom: b.nom, plan: b.plan, cuat: b.cuat, per: b.per, n, gen: prom(R.map(x => x.g)), asp, fort: com('fort'), mej: com('mej'), com: com('com'), ab, est: E ? { secciones: E.secciones, abiertas: E.abiertas } : null };
    }) };
  }
  return { cfg, guardaCfg, mias, envia, resultados, paraDocente, clave: laClave, NSEC, NASP, encuestas, guardaEnc, borraEnc, plantilla: () => ({ secciones: SEC0, abiertas: AB0 }), LIM };
}
module.exports = { crea };
