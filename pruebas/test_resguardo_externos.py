import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3202;B='http://127.0.0.1:%d'%PORT;TOK='tok-rx-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata42',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata42 /tmp/rx && mkdir -p /tmp/nbdata42 /tmp/rx')
open('/tmp/rx/titulo.pdf','wb').write(b'%PDF-1.4 titulo escaneado');open('/tmp/rx/malo.exe','wb').write(b'MZ');open('/tmp/rx/grande.pdf','wb').write(b'%PDF'+b'0'*(11*1024*1024))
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
    open('/tmp/rx/acta.pdf','wb').write(b'%PDF-1.4 acta firmada');open('/tmp/rx/esc.jpg','wb').write(b'\xff\xd8\xff\xe0 jpg')
    ok('hay_boton_acuse_sin_registro',pg.is_visible('#rsSin') and 'sin registro' in pg.inner_text('#rsSin').lower())
    # ---- alta de una persona externa ----
    pg.click('#rsNew');pg.wait_for_selector('#dRs[open]')
    ok('por_defecto_alumno',pg.is_visible('#rsAl') and pg.is_hidden('#rsEx'))
    pg.select_option('#rsPer','externo');ok('externo_muestra_nombre_y_oculta_alumno',pg.is_visible('#rsEx') and pg.is_hidden('#rsAl') and pg.is_visible('#rsPlx') and pg.is_visible('#rsSx'))
    pg.click('#rsOk');ok('externo_exige_nombre','nombre completo' in pg.inner_text('#rsMsg'))
    pg.fill('#rsEx','Mario Pérez Núñez');pg.select_option('#rsSx','Masculino');pg.fill('#rsPlx','Licenciatura en Derecho (generación 2015)');pg.select_option('#rsTp','Título profesional');pg.fill('#rsDf','TP-2015-0777');pg.fill('#rsUb','Archivero 1');pg.set_input_files('#rsFile','/tmp/rx/esc.jpg')
    pg.click('#rsOk');W(pg,"Object.keys(RSG).length===1")
    ridE=json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))"))[0];dE=get('resguardos/'+ridE)['data']
    ok('externo_guardado',dE['externo'] is True and dE['sid']=='' and dE['mat']=='' and dE['nombre']=='Mario Pérez Núñez' and dE['plan'].startswith('Licenciatura en Derecho') and dE['sexo']=='Masculino' and dE['num']=='R-000001' and dE['estado']=='resguardo' and dE['fechaRec']==hoy and dE['archivo']['name']=='esc.jpg')
    ok('externo_en_tabla','Persona externa' in pg.inner_text('#rsTb') and 'Mario Pérez Núñez' in pg.inner_text('#rsTb') and pg.inner_text('#rsC1')=='1')
    pg.click('#rsNew');pg.select_option('#rsPer','externo');pg.fill('#rsEx','Mario  Pérez Núñez');pg.select_option('#rsTp','Título profesional');pg.fill('#rsDf','TP-2015-0777');pg.click('#rsOk');ok('externo_no_se_duplica','ya tiene ese documento' in pg.inner_text('#rsMsg'))
    pg.fill('#rsDf','TP-2015-0888');pg.fill('#rsPlx','Licenciatura en Derecho (generación 2015)');pg.click('#rsOk');W(pg,"Object.keys(RSG).length===2")
    pg.click('#rsNew');pg.fill('#rsAl','20230101 — Ana López Ramírez');pg.select_option('#rsTp','Cédula profesional');pg.fill('#rsDf','999');pg.click('#rsOk');W(pg,"Object.keys(RSG).length===3")
    ok('alumno_sigue_funcionando',[v for v in [get('resguardos/'+k)['data'] for k in json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))"))] if v.get('mat')=='20230101'][0].get('externo') is None)
    # ---- filtros y busqueda ----
    pg.select_option('#rsPl','__ext');ok('filtro_personas_externas',pg.locator('#rsTb tr').count()==2 and 'Ana López' not in pg.inner_text('#rsTb'));pg.select_option('#rsPl','Pedagogía');ok('filtro_plan_excluye_externos',pg.locator('#rsTb tr').count()==1);pg.select_option('#rsPl','')
    pg.fill('#rsQ','derecho');ok('busca_externo_por_programa',pg.locator('#rsTb tr').count()==2);pg.fill('#rsQ','')
    # ---- editar externo ----
    pg.locator('#rsTb tr:has-text("TP-2015-0888") [data-rv]').click();pg.wait_for_selector('#dRs[open]')
    ok('editar_externo_muestra_sus_campos',pg.input_value('#rsEx')=='Mario Pérez Núñez' and pg.is_disabled('#rsPer') and pg.is_visible('#rsEx') and pg.input_value('#rsPlx').startswith('Licenciatura'))
    pg.fill('#rsEx','Mario Pérez Núñez Jr.');pg.click('#rsOk');W(pg,"Object.values(RSG).some(function(x){return x.nombre==='Mario Pérez Núñez Jr.'})");pg.wait_for_timeout(200)
    # ---- constancia de recepcion de externo ----
    pg.evaluate("window.__txt=[];window.__sav=[]");pg.locator('#rsTb tr:has-text("R-000001") [data-rr]').click();pg.wait_for_timeout(300);tx=' | '.join(pg.evaluate("window.__txt"));sv=pg.evaluate("window.__sav")
    ok('constancia_externo_sin_matricula','MARIO PÉREZ NÚÑEZ' in tx and 'con matrícula' not in tx and 'Licenciatura en Derecho' in tx and sv[0][0]=='resguardo-R-000001-externo.pdf')
    # ---- entrega de un externo ----
    pg.locator('#rsTb tr:has-text("R-000001") [data-re]').click();pg.wait_for_selector('#dRsE[open]');ok('entrega_externo_prellena_nombre','persona externa' in pg.inner_text('#rsEI') and pg.input_value('#rsEN')=='Mario Pérez Núñez')
    pg.fill('#rsENm','INE-555');pg.evaluate("window.__txt=[];window.__sav=[]");pg.click('#rsEOk');W(pg,"RSG['%s'].estado==='entregado'"%ridE);pg.wait_for_timeout(300)
    tx=' | '.join(pg.evaluate("window.__txt"));sv=pg.evaluate("window.__sav")
    ok('acta_externo','MARIO PÉREZ NÚÑEZ' in tx and 'No es alumno' in tx and 'Matrícula y plan' not in tx and 'desde el' in tx and sv[0][0]=='entrega-R-000001-externo.pdf')
    # ---- acuse de entrega SIN registro previo ----
    pg.click('#rsSin');pg.wait_for_selector('#dRsX[open]');ok('dialogo_sin_registro_abre',pg.is_visible('#rxAl') and pg.is_hidden('#rxEx') and pg.input_value('#rxFe')==hoy)
    pg.click('#rxOk');ok('sin_registro_exige_persona','alumno' in pg.inner_text('#rxMsg').lower())
    pg.select_option('#rxPer','externo');pg.click('#rxOk');ok('sin_registro_externo_exige_nombre','nombre completo' in pg.inner_text('#rxMsg'))
    pg.fill('#rxEx','Laura Cruz Soto');pg.select_option('#rxSx','Femenino');pg.fill('#rxPl','Maestría en Educación');pg.select_option('#rxTp','Cédula profesional');pg.fill('#rxDf','8899001')
    pg.fill('#rxFe','2999-01-01');pg.click('#rxOk');ok('sin_registro_no_acepta_fecha_futura','futura' in pg.inner_text('#rxMsg'));pg.fill('#rxFe',hoy)
    pg.click('#rxOk');ok('sin_registro_exige_identificacion','identificación' in pg.inner_text('#rxMsg'))
    pg.fill('#rxNm','INE-ABC123');pg.set_input_files('#rxFile','/tmp/rx/malo.exe');pg.click('#rxOk');ok('sin_registro_rechaza_tipo','PDF, JPG o PNG' in pg.inner_text('#rxMsg'))
    pg.set_input_files('#rxFile','/tmp/rx/grande.pdf');pg.click('#rxOk');ok('sin_registro_rechaza_grande','10 MB' in pg.inner_text('#rxMsg'))
    pg.set_input_files('#rxFile','/tmp/rx/esc.jpg');pg.set_input_files('#rxActa','/tmp/rx/acta.pdf');pg.select_option('#rxQ','autorizado');pg.fill('#rxN','Rosa Cruz Soto');pg.fill('#rxNt','Entrega pendiente de 2024')
    pg.evaluate("window.__txt=[];window.__sav=[]");pg.click('#rxOk');W(pg,"Object.keys(RSG).length===4");pg.wait_for_timeout(400)
    dX=[v for v in [get('resguardos/'+k)['data'] for k in json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))"))] if v.get('sinRegistro')][0]
    ok('sin_registro_guardado_como_entregado',dX['estado']=='entregado' and dX['externo'] is True and dX['nombre']=='Laura Cruz Soto' and dX['fechaRec']=='' and dX['num']=='R-000004' and dX['tipo']=='Cédula profesional' and dX['docFolio']=='8899001')
    ok('sin_registro_entrega_completa',dX['entrega']['receptor']=='Rosa Cruz Soto' and dX['entrega']['quien']=='autorizado' and dX['entrega']['idNum']=='INE-ABC123' and dX['entrega']['fecha']==hoy and dX['entrega']['por']=='Administrador')
    ok('sin_registro_guarda_ambos_escaneos',dX['archivo']['name']=='esc.jpg' and dX['actaFirmada']['name']=='acta.pdf' and ctx.request.get(B+'/_blob/'+dX['actaFirmada']['id']).body()==b'%PDF-1.4 acta firmada' and ctx.request.get(B+'/_blob/'+dX['archivo']['id']).status==200)
    ok('sin_registro_bitacora',dX['mov'][0]['a'].startswith('Entrega registrada sin recepción') and any(m['a']=='Acta de entrega firmada cargada' for m in dX['mov']) and any(m['a']=='Escaneo cargado' for m in dX['mov']))
    tx=' | '.join(pg.evaluate("window.__txt"));sv=pg.evaluate("window.__sav")
    ok('sin_registro_genera_el_acta','Acta de entrega de documento en resguardo' in tx and 'LAURA CRUZ SOTO' in tx and 'ROSA CRUZ SOTO' in tx and 'persona autorizada' in tx and 'en el archivo de Control escolar' in tx and 'desde el' not in tx and sv[0][0]=='entrega-R-000004-externo.pdf')
    fila=pg.locator('#rsTb tr:has-text("R-000004")')
    ok('sin_registro_en_tabla','Registrado al entregar' in fila.inner_text() and 'Sin recepción registrada' in fila.inner_text() and fila.locator('[data-rr]').count()==0 and fila.locator('[data-ru]').count()==0 and fila.locator('[data-rn]').count()==1 and 'Acta firmada' in fila.inner_text() and 'Cambiar acta firmada' in fila.inner_text())
    pg.select_option('#rsEst','sinreg');ok('filtro_sin_recepcion_registrada',pg.locator('#rsTb tr').count()==1 and 'R-000004' in pg.inner_text('#rsTb'));pg.select_option('#rsEst','')
    # alumno sin registro, sin escaneos, y sin pdf
    pg.click('#rsSin');pg.wait_for_selector('#dRsX[open]');pg.fill('#rxAl','20220205 — Daniel Torres Vega');pg.select_option('#rxTp','Título profesional');pg.fill('#rxNm','CURP-XYZ');pg.uncheck('#rxPdf');pg.evaluate("window.__sav=[]")
    pg.click('#rxOk');W(pg,"Object.keys(RSG).length===5");pg.wait_for_timeout(300)
    d5=[v for v in [get('resguardos/'+k)['data'] for k in json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))"))] if v.get('mat')=='20220205'][0]
    ok('sin_registro_de_alumno',d5['sinRegistro'] is True and d5.get('externo') is None and d5['sid']=='s2' and d5['plan']=='Derecho' and d5['entrega']['receptor']=='Daniel Torres Vega' and d5['entrega']['quien']=='titular' and d5['archivo'] is None and 'actaFirmada' not in d5 and pg.evaluate("window.__sav")==[])
    ok('folios_consecutivos',sorted(v['num'] for v in [get('resguardos/'+k)['data'] for k in json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))"))])==['R-000001','R-000002','R-000003','R-000004','R-000005'])
    # ---- cargar el acta firmada despues ----
    fila=pg.locator('#rsTb tr:has-text("R-000005")');ok('ofrece_cargar_acta_firmada',fila.locator('[data-ra]').inner_text()=='Cargar acta firmada')
    pg.locator('#rsTb tr:has-text("R-000005") [data-ra]').click();W(pg,"RFROW.sa!==null");pg.set_input_files('#rsRowFile','/tmp/rx/malo.exe');pg.wait_for_timeout(300);ok('acta_rechaza_tipo','PDF, JPG o PNG' in pg.inner_text('#rsRowMsg'))
    pg.set_input_files('#rsRowFile','/tmp/rx/acta.pdf');W(pg,"document.getElementById('rsRowMsg').textContent.indexOf('Listo')===0")
    d5=[v for v in [get('resguardos/'+k)['data'] for k in json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))"))] if v.get('mat')=='20220205'][0]
    ok('acta_firmada_cargada',d5['actaFirmada']['name']=='acta.pdf' and d5['archivo'] is None and d5['mov'][-1]['a']=='Acta de entrega firmada cargada' and pg.locator('#rsTb tr:has-text("R-000005") [data-ra]').inner_text()=='Cambiar acta firmada')
    # el escaneo del documento sigue en su modo normal
    pg.locator('#rsTb tr:has-text("R-000005") [data-rf]').click();pg.set_input_files('#rsRowFile','/tmp/rx/esc.jpg');W(pg,"Object.values(RSG).some(function(x){return x.mat==='20220205'&&x.archivo})")
    d5=[v for v in [get('resguardos/'+k)['data'] for k in json.loads(pg.evaluate("JSON.stringify(Object.keys(RSG))"))] if v.get('mat')=='20220205'][0]
    ok('escaneo_del_documento_independiente',d5['archivo']['name']=='esc.jpg' and d5['actaFirmada']['name']=='acta.pdf')
    # acta firmada en un registro normal que se entrega
    pg.locator('#rsTb tr:has-text("R-000001") [data-ra]').click();pg.set_input_files('#rsRowFile','/tmp/rx/acta.pdf');W(pg,"RSG['%s'].actaFirmada"%ridE)
    ok('acta_firmada_en_registro_normal',get('resguardos/'+ridE)['data']['actaFirmada']['name']=='acta.pdf')
    ok('en_resguardo_no_ofrece_acta_firmada',pg.locator('#rsTb tr:has-text("R-000002") [data-ra]').count()==0)
    # ---- CSV ----
    pg.evaluate("window.__sav=[]");pg.click('#rsCsv');pg.wait_for_timeout(200);sv=pg.evaluate("window.__sav")[0][1]
    ok('csv_conserva_columnas_y_agrega',sv.lstrip('\ufeff').split('\r\n')[0].startswith('folio_resguardo,matricula,nombre,plan,documento') and sv.split('\r\n')[0].endswith('identificacion,tipo_persona,registro') and 'Externo' in sv and 'Registrado al entregar' in sv and 'Laura Cruz Soto' in sv)
    # ---- permisos ----
    def ses(u):
        cx=b.new_context();r=cx.request.post(B+'/api/login',data=json.dumps({'u':u,'clave':'clave-%s-123'%u}),headers=HDR);assert r.status==200;return cx
    E1,E2,DC=ses('esc1'),ses('esc2'),ses('doc1')
    pe=lambda cx,path,obj:cx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status
    ok('permisos_igual_que_antes',pe(E1,'resguardos/zz',{'externo':True})==403 and pe(DC,'resguardos/zz',{'externo':True})==403 and pe(E2,'resguardos/zz',{'externo':True,'nombre':'X','num':'R-999999'})==200)
    ctx.request.delete(B+'/api/doc/resguardos/zz',headers=HDR)
    aid=dX['actaFirmada']['id']
    ok('acta_firmada_solo_la_abre_quien_edita_y_admin',E2.request.get(B+'/_blob/'+aid).status==200 and ctx.request.get(B+'/_blob/'+aid).status==200 and E1.request.get(B+'/_blob/'+aid).status==403 and DC.request.get(B+'/_blob/'+aid).status==403)
    def entra(u,c):
        cx=b.new_context(viewport={'width':1100,'height':900});cx.set_default_timeout(15000);pp=pagina(cx);pp.goto(B+'/');W(pp,"typeof sesion==='function'&&document.body.classList.contains('locked')")
        pp.fill('#lgU',u);pp.fill('#lgP',c);pp.click('#lgGo');W(pp,"typeof APP!=='undefined'&&APP!==null&&!document.body.classList.contains('locked')&&S.length===2");pp.evaluate("ir('esc')");pp.wait_for_selector('#eTabs [data-et="T"]');pp.click('#eTabs [data-et="T"]');pp.wait_for_selector('#rsTb tr');return pp
    p1=entra('esc1','clave-esc1-123');ok('quien_solo_ve_no_ve_botones_de_cambio',p1.is_hidden('#rsSin') and p1.is_hidden('#rsNew') and p1.locator('#rsTb [data-ra]:visible').count()==0 and p1.locator('#rsTb tr').count()==5)
    p2=entra('esc2','clave-esc2-123');ok('quien_edita_ve_acuse_sin_registro',p2.is_visible('#rsSin') and p2.locator('#rsTb [data-ra]:visible').count()==3)
    ok('sin_identificadores_repetidos',pg.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print('ERRORES JS:',errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
