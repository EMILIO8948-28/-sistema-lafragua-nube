import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3203;B='http://127.0.0.1:%d'%PORT;TOK='tok-rd-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata43',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata43 /tmp/rd && mkdir -p /tmp/nbdata43 /tmp/rd')
open('/tmp/rd/titulo.pdf','wb').write(b'%PDF-1.4 titulo escaneado');open('/tmp/rd/malo.exe','wb').write(b'MZ');open('/tmp/rd/grande.pdf','wb').write(b'%PDF'+b'0'*(11*1024*1024))
p=subprocess.Popen(['node','servidor.js'],cwd='/tmp/nb',env=ENVV,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
for _ in range(60):
    time.sleep(0.25)
    try:urllib.request.urlopen(B+'/salud',timeout=1);break
    except Exception:pass
R={};errs=[]
def ok(n,c):R[n]=bool(c)
def W(pg,js,t=30):
    t0=time.time()
    while time.time()-t0<t:
        try:
            if pg.evaluate(js):return
        except Exception:pass
        time.sleep(0.1)
    raise TimeoutError('espera: '+js[:90])
HDR={'Content-Type':'application/json','x-lafragua':'1'}
MOCK="""()=>{window.__txt=[];window.__sav=[];
 function mk(){return new Proxy({},{get:function(o,k){
   if(k==='text')return function(s){window.__txt.push(String(Array.isArray(s)?s.join(' '):s));return me};
   if(k==='splitTextToSize')return function(s){return [String(s)]};if(k==='getTextWidth')return function(){return 10};
   if(k==='output')return function(){return new ArrayBuffer(8)};
   return function(){return me}}})}
 var me=null;function PDF(){me=mk();return me}
 window.jspdf={jsPDF:PDF};saveFile=function(n,b){window.__sav.push([n,typeof b==='string'?b:'']);return Promise.resolve()};0}"""
hoy=time.strftime('%Y-%m-%d')
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1100,'height':900});ctx.set_default_timeout(15000)
    def pagina(c):
        pg=c.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:d.accept());return pg
    pg=pagina(ctx);pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'")
    def put(path,obj):assert ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status==200,path
    def get(path):return ctx.request.get(B+'/api/doc/'+path).json()
    put('students/s1',{'mat':'20230101','nombre':'Ana López Ramírez','carrera':'Pedagogía','programa':'Pedagogía','ingreso':2023,'nuevo':False,'sexo':'Femenino'})
    put('students/s2',{'mat':'20220205','nombre':'Daniel Torres Vega','carrera':'Derecho','programa':'Derecho','ingreso':2022,'nuevo':False,'sexo':'Masculino'})
    for u,n,r,m in [('esc1','Esc Uno','personalizado',{'escolar':'ver'}),('esc2','Esc Dos','personalizado',{'escolar':'editar'}),('caja1','Caja','caja',None),('doc1','Docente','docente',None)]:
        body={'u':u,'name':n,'rol':r,'clave':'clave-%s-123'%u}
        if m:body['modulos']=m
        if u=='doc1':body['doc']='d1'
        assert ctx.request.post(B+'/api/usuarios',data=json.dumps(body),headers=HDR).status==200
    ctx.request.post(B+'/api/usuarios/alumnos',data=json.dumps({'items':[{'u':'20230101','name':'Ana','alumno':'s1','clave':'abcd-efgh'}]}),headers=HDR)
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&S.length===2");pg.evaluate(MOCK)
    pg.evaluate("ir('esc')");pg.wait_for_selector('#eTabs [data-et="T"]');pg.click('#eTabs [data-et="T"]');pg.wait_for_selector('#eT:not([hidden])')
    for n,c in [('te.pdf',b'%PDF-1.4 titulo electronico'),('te2.pdf',b'%PDF-1.4 titulo electronico nuevo'),('ct.pdf',b'%PDF-1.4 certificado total'),('curp.pdf',b'%PDF-1.4 curp'),('acta nac.jpg',b'\xff\xd8\xff\xe0 nac')]:open('/tmp/rd/'+n,'wb').write(c)
    G=lambda:{v['num']:v for v in [get('resguardos/'+k)['data'] for k in json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))"))]}
    # ---- registrar con varios documentos ----
    pg.click('#rsNew');pg.wait_for_selector('#dRs[open]');pg.fill('#rsAl','20230101 — Ana López Ramírez');pg.select_option('#rsTp','Título profesional');pg.fill('#rsDf','TP-1');pg.fill('#rsUb','Archivero 1')
    pg.set_input_files('#rsFileTE','/tmp/rd/malo.exe');pg.click('#rsOk');ok('titulo_electronico_rechaza_tipo','PDF, JPG o PNG' in pg.inner_text('#rsMsg'))
    pg.set_input_files('#rsFileTE','/tmp/rd/te.pdf');pg.set_input_files('#rsFileCT','/tmp/rd/grande.pdf');pg.click('#rsOk');ok('certificado_total_rechaza_grande','10 MB' in pg.inner_text('#rsMsg'))
    pg.set_input_files('#rsFileCT','/tmp/rd/ct.pdf');pg.set_input_files('#rsFileOt',['/tmp/rd/curp.pdf','/tmp/rd/acta nac.jpg'])
    pg.click('#rsOk');W(pg,"Object.keys(RSG).length===1");g=G()['R-000001']
    ok('guarda_los_documentos_del_registro',len(g['docs'])==4 and [x['k'] for x in g['docs']]==['te','ct','ot','ot'] and g['docs'][0]['rot']=='Título electrónico' and g['docs'][1]['rot']=='Certificado total de estudios' and g['docs'][2]['rot']=='curp' and g['docs'][3]['rot']=='acta nac' and g['archivo'] is None)
    ok('los_archivos_quedan_privados_y_completos',ctx.request.get(B+'/_blob/'+g['docs'][0]['id']).body()==b'%PDF-1.4 titulo electronico' and ctx.request.get(B+'/_blob/'+g['docs'][1]['id']).body()==b'%PDF-1.4 certificado total')
    ok('bitacora_de_documentos',[m['a'] for m in g['mov']]==['Recibido en resguardo','Título electrónico cargado','Certificado total de estudios cargado','curp cargado','acta nac cargado'])
    fila=pg.locator('#rsTb tr:has-text("R-000001")')
    ok('fila_muestra_adjuntos',fila.locator('[data-rd]').inner_text()=='Documentos (4)' and 'Adjuntos: Título electrónico, Certificado total de estudios, curp, acta nac' in fila.inner_text())
    # ---- constancia lista los documentos ----
    pg.evaluate("window.__txt=[];window.__sav=[]");fila.locator('[data-rr]').click();pg.wait_for_timeout(300);tx=' | '.join(pg.evaluate("window.__txt"))
    ok('constancia_lista_los_documentos','También se resguarda' in tx and 'Título electrónico, Certificado total de estudios, curp, acta nac' in tx)
    # ---- ventana de documentos ----
    fila.locator('[data-rd]').click();pg.wait_for_selector('#dRsD[open]');tl=pg.inner_text('#rsDL')
    ok('ventana_lista_documentos','Título electrónico' in tl and 'Certificado total de estudios' in tl and 'curp' in tl and tl.count('Abrir')==4)
    pg.click('#rsDAdd');ok('pide_archivo','Elige el archivo' in pg.inner_text('#rsDMsg'))
    pg.select_option('#rsDK','ot');ok('otro_pide_descripcion',pg.is_visible('#rsDD'));pg.set_input_files('#rsDFile','/tmp/rd/curp.pdf');pg.click('#rsDAdd');ok('otro_exige_descripcion','qué documento es' in pg.inner_text('#rsDMsg'))
    pg.fill('#rsDD','Comprobante de domicilio');pg.click('#rsDAdd');W(pg,"RSG['%s'].docs.length===5"%list(json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))")))[0]);g=G()['R-000001']
    ok('agrega_otro_documento',g['docs'][-1]['rot']=='Comprobante de domicilio' and g['docs'][-1]['k']=='ot' and g['mov'][-1]['a']=='Comprobante de domicilio cargado' and pg.is_hidden('#rsDDW') is False)
    # reemplazar titulo electronico (no duplica)
    pg.select_option('#rsDK','te');pg.set_input_files('#rsDFile','/tmp/rd/te2.pdf');pg.click('#rsDAdd');W(pg,"Object.values(RSG)[0].mov.length>=7");g=G()['R-000001']
    ok('titulo_electronico_se_reemplaza',len(g['docs'])==5 and sum(1 for x in g['docs'] if x['k']=='te')==1 and g['docs'][0]['name']=='te2.pdf' and g['mov'][-1]['a']=='Título electrónico reemplazado' and ctx.request.get(B+'/_blob/'+g['docs'][0]['id']).body()==b'%PDF-1.4 titulo electronico nuevo')
    # quitar con confirmacion
    pg.locator('#rsDL [data-rdx="2"]').click();ok('quitar_pide_confirmar',pg.locator('#rsDL [data-rdx="2"]').inner_text()=='¿Seguro?' and len(G()['R-000001']['docs'])==5)
    pg.locator('#rsDL [data-rdx="2"]').click();W(pg,"Object.values(RSG)[0].docs.length===4");g=G()['R-000001']
    ok('quita_un_documento',[x['rot'] for x in g['docs']]==['Título electrónico','Certificado total de estudios','acta nac','Comprobante de domicilio'] and g['mov'][-1]['a']=='curp quitado del registro' and pg.locator('#rsTb tr:has-text("R-000001") [data-rd]').inner_text()=='Documentos (3)'.replace('3','4'))
    pg.click('#rsDCls')
    # ---- editar: agregar certificado desde Editar y que no borre los existentes ----
    fila.locator('[data-rv]').click();pg.wait_for_selector('#dRs[open]');ok('editar_avisa_de_adjuntos','Adjuntos en el registro' in pg.inner_text('#rsAr'))
    pg.fill('#rsUb','Bóveda');pg.click('#rsOk');W(pg,"Object.values(RSG)[0].ubic==='Bóveda'");g=G()['R-000001']
    ok('editar_conserva_los_documentos',len(g['docs'])==4)
    # ---- entrega: el acta menciona los documentos ----
    fila.locator('[data-re]').click();pg.wait_for_selector('#dRsE[open]');pg.fill('#rsENm','INE-1');pg.evaluate("window.__txt=[];window.__sav=[]");pg.click('#rsEOk');W(pg,"Object.values(RSG)[0].estado==='entregado'");pg.wait_for_timeout(300);tx=' | '.join(pg.evaluate("window.__txt"))
    ok('acta_lista_los_documentos','También se entrega' in tx and 'Certificado total de estudios' in tx)
    # ---- acuse sin registro con documentos ----
    pg.click('#rsSin');pg.wait_for_selector('#dRsX[open]');pg.select_option('#rxPer','externo');pg.fill('#rxEx','Laura Cruz Soto');pg.fill('#rxNm','INE-9');pg.set_input_files('#rxFileTE','/tmp/rd/te.pdf');pg.set_input_files('#rxFileCT','/tmp/rd/ct.pdf');pg.set_input_files('#rxFileOt',['/tmp/rd/curp.pdf']);pg.set_input_files('#rxFile','/tmp/rd/malo.exe')
    pg.click('#rxOk');ok('sin_registro_valida_archivos','PDF, JPG o PNG' in pg.inner_text('#rxMsg'));pg.set_input_files('#rxFile',[])
    pg.set_input_files('#rxFileOt',['/tmp/rd/grande.pdf']);pg.click('#rxOk');ok('sin_registro_valida_otros','10 MB' in pg.inner_text('#rxMsg'));pg.set_input_files('#rxFileOt',['/tmp/rd/curp.pdf'])
    pg.click('#rxOk');W(pg,"Object.keys(RSG).length===2");g=G()['R-000002']
    ok('sin_registro_guarda_documentos',g['sinRegistro'] is True and [x['rot'] for x in g['docs']]==['Título electrónico','Certificado total de estudios','curp'] and g['estado']=='entregado')
    # ---- permisos ----
    def ses(u):
        cx=b.new_context();r=cx.request.post(B+'/api/login',data=json.dumps({'u':u,'clave':'clave-%s-123'%u}),headers=HDR);assert r.status==200;return cx
    E1,E2,DC=ses('esc1'),ses('esc2'),ses('doc1')
    did=g['docs'][0]['id']
    ok('documentos_solo_los_abre_quien_edita_y_admin',E2.request.get(B+'/_blob/'+did).status==200 and ctx.request.get(B+'/_blob/'+did).status==200 and E1.request.get(B+'/_blob/'+did).status==403 and DC.request.get(B+'/_blob/'+did).status==403)
    def entra(u,c):
        cx=b.new_context(viewport={'width':1100,'height':900});cx.set_default_timeout(15000);pp=pagina(cx);pp.goto(B+'/');W(pp,"typeof sesion==='function'&&document.body.classList.contains('locked')")
        pp.fill('#lgU',u);pp.fill('#lgP',c);pp.click('#lgGo');W(pp,"typeof APP!=='undefined'&&APP!==null&&!document.body.classList.contains('locked')&&S.length===2");pp.evaluate("ir('esc')");pp.wait_for_selector('#eTabs [data-et="T"]');pp.click('#eTabs [data-et="T"]');pp.wait_for_selector('#rsTb tr');return pp
    p1=entra('esc1','clave-esc1-123');p1.locator('#rsTb [data-rd]').first.click();p1.wait_for_selector('#dRsD[open]')
    ok('quien_solo_ve_consulta_sin_agregar_ni_quitar',p1.is_hidden('#rsDF') and p1.is_hidden('#rsDAdd') and p1.locator('#rsDL [data-rdx]:visible').count()==0)
    p2=entra('esc2','clave-esc2-123');p2.locator('#rsTb [data-rd]').first.click();p2.wait_for_selector('#dRsD[open]');ok('quien_edita_ve_los_controles',p2.is_visible('#rsDF') and p2.is_visible('#rsDAdd'))
    ok('sin_identificadores_repetidos',pg.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print('ERRORES JS:',errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
