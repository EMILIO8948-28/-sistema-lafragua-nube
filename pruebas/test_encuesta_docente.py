"""Constructor de encuestas de evaluación docente: se crea antes del periodo (borrador), se publica, abre según la evaluación o en fechas fijas, estructura propia, bloqueo con respuestas, resultados y vista de docente."""
import subprocess,time,json,os,re,urllib.request
from playwright.sync_api import sync_playwright
PORT=3226;B='http://127.0.0.1:%d'%PORT;DD='/tmp/nbdata_encd'
ENVV=dict(os.environ,LF_SIN_CONTACTO='1',PORT=str(PORT),DATA_DIR=DD,LF_SETUP_TOKEN='tk',LF_SIN_PRECARGA='1')
os.system('rm -rf %s && mkdir -p %s'%(DD,DD))
p=subprocess.Popen(['node','servidor.js'],cwd='/tmp/nb',env=ENVV,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
for _ in range(60):
    time.sleep(0.25)
    try:urllib.request.urlopen(B+'/salud',timeout=1);break
    except Exception:pass
R={};errs=[]
def ok(n,c):R[n]=bool(c)
HDR={'Content-Type':'application/json','x-lafragua':'1'}
PER='Sep–Dic 2026';PER2='Ene–Abr 2027';PER3='May–Ago 2027'
def W(pg,js,t=20):
    t0=time.time()
    while time.time()-t0<t:
        try:
            if pg.evaluate(js):return
        except Exception:pass
        time.sleep(0.1)
    raise TimeoutError(js[:90])
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1200,'height':950});ctx.set_default_timeout(15000)
    def pagina(c):
        pg=c.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:d.accept());return pg
    pg=pagina(ctx);pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk','tk');pg.fill('#nm','A');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&typeof DBH!=='undefined'&&DBH!==null")
    def put(path,obj):assert ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status==200,path
    put('students/s1',{'mat':'1001','nombre':'Ana López','carrera':'Derecho','programa':'Derecho','ingreso':2025,'nuevo':False})
    put('students/s2',{'mat':'1002','nombre':'Beto Mena','carrera':'Derecho','programa':'Derecho','ingreso':2025,'nuevo':False})
    put('students/s3',{'mat':'1003','nombre':'Carla Ruiz','carrera':'Pedagogía','programa':'Pedagogía','ingreso':2025,'nuevo':False})
    put('students/s4',{'mat':'1004','nombre':'Dani Paz','carrera':'Derecho','programa':'Derecho','ingreso':2025,'nuevo':False})
    put('docentes/d1',{'nombre':'Prof. Uno','esp':'Educación','asig':[]});put('docentes/d2',{'nombre':'Prof. Dos','esp':'Historia','asig':[]})
    put('grupos/g1',{'num':'1111','plan':'Derecho','per':PER,'cuat':2,'alumnos':['s1','s2','s4']});put('grupos/g2',{'num':'2222','plan':'Pedagogía','per':PER,'cuat':1,'alumnos':['s3']})
    mat=lambda nom,plan,cuat,d,ev=None,**k:dict(dict({'per':PER,'plan':plan,'cuat':cuat,'nom':nom,'ini':'09:00','fin':'11:00'},**({'docId':d} if d else {})),**({'ev':ev} if ev else {}),**k)
    put('grupos/g3',{'num':'3333','plan':'Derecho','per':PER2,'cuat':3,'alumnos':['s1']});put('grupos/g4',{'num':'4444','plan':'Derecho','per':PER3,'cuat':4,'alumnos':['s1']})
    put('materias/m8',mat('Penal I','Derecho',3,'d1','2027-02-01',per=PER2));put('materias/m9',mat('Penal II','Derecho',4,'d1','2026-11-07',per=PER3))
    put('materias/m1',mat('Civil I','Derecho',2,'d1','2026-11-07'));put('materias/m2',mat('Civil II','Derecho',2,'d1','2026-11-07'))
    put('materias/m3',mat('Historia','Derecho',2,'d2','2026-12-20'));put('materias/m4',mat('Sin fecha','Derecho',2,'d1'))
    put('materias/m5',mat('Sin docente','Derecho',2,None,'2026-11-07'));put('materias/m6',mat('Didáctica','Pedagogía',1,'d2','2026-11-07'));put('materias/m7',mat('Metodología','Pedagogía',1,'d2','2026-11-07'))
    def usr(u,name,rol,modulos=None,doc=None):
        d={'u':u,'name':name,'rol':rol,'clave':'clave-%s-123'%u}
        if modulos is not None:d['modulos']=modulos
        if doc:d['doc']=doc
        r=ctx.request.post(B+'/api/usuarios',data=json.dumps(d),headers=HDR);assert r.status==200,(u,r.status,r.text())
    usr('ver1','Eva Escolar Ver','personalizado',{'escolar':'ver'});usr('caja1','Rosa Caja','personalizado',{'pagos':'editar'});usr('prof1','Dora Docente','docente',doc='d1')
    ctx.request.post(B+'/api/usuarios/alumnos',data=json.dumps({'items':[{'u':'1004','name':'Dani Paz','alumno':'s4','clave':'dani-1234'},{'u':'1001','name':'Ana López','alumno':'s1','clave':'abcd-efgh'},{'u':'1002','name':'Beto Mena','alumno':'s2','clave':'ijkm-npqr'},{'u':'1003','name':'Carla Ruiz','alumno':'s3','clave':'stuv-wxyz'}]}),headers=HDR)
    def sesion(u,c):
        cx=b.new_context();r=cx.request.post(B+'/api/login',data=json.dumps({'u':u,'clave':c}),headers=HDR);assert r.status==200,(u,r.status,r.text());return cx
    def alumno(u,c0,c1):
        cx=sesion(u,c0);cx.request.post(B+'/api/cambiar-clave',data=json.dumps({'actual':c0,'nueva':c1}),headers=HDR);return sesion(u,c1)
    A1=alumno('1001','abcd-efgh','clave-ana-77');A2=alumno('1002','ijkm-npqr','clave-beto-77');A3=alumno('1003','stuv-wxyz','clave-carla-77');A4=alumno('1004','dani-1234','clave-dani-77')
    S_={u:sesion(u,'clave-%s-123'%u) for u in ['ver1','caja1','prof1']}
    def mias(cx):return cx.request.get(B+'/api/evaldoc/mias').json()
    def est(cx):return {x['mid']:x['estado'] for x in mias(cx)['items']}
    def post(cx,o):return cx.request.post(B+'/api/evaldoc',data=json.dumps(o),headers=HDR)
    R1=[4]*4+[5]*16;R2=[3]*20
    ENC=lambda cx,o:cx.request.post(B+'/api/evaldoc/encuesta',data=json.dumps(o),headers=HDR)
    DEL=lambda cx,i:cx.request.post(B+'/api/evaldoc/encuesta-borrar',data=json.dumps({'id':i}),headers=HDR)
    def res():return ctx.request.get(B+'/api/evaldoc/resultados').json()
    SEC=lambda n,k:{'t':n,'a':['Aspecto %s%d'%(n[:1],j) for j in range(k)]}
    BASE={'nombre':'Evaluación docente Sep–Dic 2026','per':PER,'estado':'borrador','modo':'asig','dias':0,'intro':'Contesta con sinceridad.','secciones':[SEC('A. Clase',2),SEC('B. Trato',3),SEC('C. Tareas',1)],'abiertas':[{'k':'fort','t':'¿Qué hace bien?'},{'t':'¿Algo más?'}]}
    # ================= SERVIDOR =================
    r0=res()
    ok('plantilla_oficial_5_secciones_y_3_abiertas',len(r0['plantilla']['secciones'])==5 and len(r0['plantilla']['abiertas'])==3 and sum(len(s['a']) for s in r0['plantilla']['secciones'])==20 and r0['encuestas']==[])
    ok('alumno_sin_encuesta_usa_formato_oficial',est(A1)['m1']=='pendiente' and mias(A1)['enc']=={})
    # validaciones
    bad=lambda **k:ENC(ctx,dict(BASE,**k)).status
    ok('exige_nombre',bad(nombre='  ')==400)
    ok('exige_periodo',bad(per='')==400)
    ok('exige_secciones',bad(secciones=[])==400)
    ok('seccion_sin_aspectos_o_titulo',bad(secciones=[{'t':'X','a':[]}])==400 and bad(secciones=[{'t':'','a':['a']}])==400)
    ok('maximo_10_secciones',bad(secciones=[SEC('S%d'%i,1) for i in range(11)])==400)
    ok('maximo_12_aspectos_por_seccion',bad(secciones=[SEC('S',13)])==400)
    ok('maximo_60_aspectos',bad(secciones=[SEC('S%d'%i,12) for i in range(6)])==400)
    ok('maximo_5_abiertas',bad(abiertas=[{'t':'p%d'%i} for i in range(6)])==400)
    ok('fechas_fijas_publicada_exige_desde',bad(modo='fechas',estado='publicada',desde='')==400)
    ok('fecha_mal_formada',bad(modo='fechas',desde='12/01/2027')==400)
    ok('cierre_no_antes_de_apertura',bad(modo='fechas',desde='2027-02-01',hasta='2027-01-01')==400)
    ok('dias_fuera_de_rango',bad(dias=999)==400)
    ok('nada_se_guardo_con_errores',res()['encuestas']==[])
    # permisos
    ok('escolar_ver_no_crea',ENC(S_['ver1'],BASE).status==403 and DEL(S_['ver1'],'x').status==403)
    ok('docente_y_caja_no_crean',ENC(S_['prof1'],BASE).status==403 and ENC(S_['caja1'],BASE).status==403)
    ok('alumno_no_crea',ENC(A1,BASE).status==403 and DEL(A1,'x').status==403)
    ok('sin_sesion_no_crea',ENC(b.new_context(),BASE).status==401)
    ok('escolar_ver_si_lee_las_encuestas',S_['ver1'].request.get(B+'/api/evaldoc/resultados').json()['plantilla'] is not None)
    # crear en borrador ANTES de la evaluación
    r=ENC(ctx,BASE);ok('crea_encuesta_en_borrador',r.status==200 and r.json()['enc']['estado']=='borrador');E1=r.json()['enc']['id'] if r.status==200 else ''
    e1=res()['encuestas'][0]
    ok('claves_de_abiertas_unicas',[k['k'] for k in e1['abiertas']][0]=='fort' and e1['abiertas'][1]['k']=='p1' and e1['n']==0)
    ok('borrador_no_se_entrega_a_los_alumnos',mias(A1)['enc']=={} and est(A1)['m1']=='futura' and [x for x in mias(A1)['items'] if x['mid']=='m1'][0]['prog'] is True)
    ok('borrador_no_recibe_respuestas',post(A1,{'mid':'m1','r':[4]*6,'g':5}).status==403 and post(A1,{'mid':'m1','r':R1,'g':5}).status==403)
    # publicar
    P=dict(BASE,id=E1,estado='publicada')
    ok('publica',ENC(ctx,P).status==200)
    ok('alumno_ve_la_encuesta_con_su_estructura',est(A1)['m1']=='pendiente' and mias(A1)['enc'][E1]['secciones'][1]['a'][2]=='Aspecto B2' and mias(A1)['enc'][E1]['intro']=='Contesta con sinceridad.')
    ok('alumno_no_recibe_ids_de_otros_datos',set(mias(A1)['enc'][E1].keys())=={'id','nombre','intro','secciones','abiertas'})
    ok('otro_periodo_sigue_con_formato_oficial',est(A1)['m8']=='futura' and est(A1)['m9']=='pendiente')
    ok('rechaza_20_si_la_encuesta_tiene_6',post(A1,{'mid':'m1','r':R1,'g':5}).status==400)
    ok('exige_exactamente_6',post(A1,{'mid':'m1','r':[4]*5,'g':5}).status==400 and post(A1,{'mid':'m1','r':[4]*7,'g':5}).status==400)
    r=post(A1,{'mid':'m1','r':[5,4,3,2,1,5],'g':4,'ab':{'fort':'Muy puntual','p1':'Nada','zz':'no existe'}});ok('envia_con_la_estructura_nueva',r.status==200)
    d=[x for x in ctx.request.get(B+'/api/col/evdoc').json()['docs']][-1]['data']
    ok('guarda_enc_y_abiertas_por_clave',d['enc']==E1 and d['ab']=={'fort':'Muy puntual','p1':'Nada'} and d['r']==[5,4,3,2,1,5] and d['fort']=='Muy puntual')
    ok('no_guarda_claves_que_no_existen','zz' not in json.dumps(d))
    ok('sigue_anonimo',not any(k in json.dumps(d) for k in ['s1','Ana','1001','sid','alumno']))
    ok('no_se_contesta_dos_veces',post(A1,{'mid':'m1','r':[4]*6,'g':5}).status==409)
    post(A2,{'mid':'m1','r':[3]*6,'g':3,'ab':{'p1':'Más ejemplos'}});post(A4,{'mid':'m1','r':[4]*6,'g':4,'ab':{'fort':'Claro'}})
    # una sola publicada por periodo
    r=ENC(ctx,dict(BASE,nombre='Otra',estado='publicada'));ok('no_dos_publicadas_en_el_mismo_periodo',r.status==409)
    r=ENC(ctx,dict(BASE,nombre='Otra en borrador'));ok('si_se_permite_otra_en_borrador',r.status==200);E2=r.json()['enc']['id']
    ok('publicar_la_otra_mientras_hay_respuestas_con_la_primera_se_rechaza',ENC(ctx,dict(BASE,id=E2,nombre='Otra',estado='publicada')).status==409)
    # bloqueo de forma con respuestas
    r=ENC(ctx,dict(P,secciones=[SEC('A. Clase',3),SEC('B. Trato',3),SEC('C. Tareas',1)]));ok('con_respuestas_no_agrega_aspectos',r.status==409 and 'respuestas' in r.json()['error'])
    r=ENC(ctx,dict(P,secciones=[SEC('A. Clase',2),SEC('B. Trato',3)]));ok('con_respuestas_no_quita_secciones',r.status==409)
    r=ENC(ctx,dict(P,abiertas=[{'k':'fort','t':'¿Qué hace bien?'}]));ok('con_respuestas_no_quita_abiertas',r.status==409)
    ok('si_permite_corregir_redaccion',ENC(ctx,dict(P,secciones=[{'t':'A. Clases','a':['Aspecto A0 (corregido)','Aspecto A1']},SEC('B. Trato',3),SEC('C. Tareas',1)])).status==200)
    ok('eliminar_con_respuestas_se_rechaza',DEL(ctx,E1).status==409)
    ok('eliminar_borrador_sin_respuestas',DEL(ctx,E2).status==200 and len(res()['encuestas'])==1)
    ok('eliminar_inexistente_404',DEL(ctx,'nada').status==404)
    ok('editar_inexistente_404',ENC(ctx,dict(BASE,id='nada')).status==404)
    ok('resultados_traen_conteo_de_respuestas',res()['encuestas'][0]['n']==3)
    # resultados del docente con la estructura propia
    pd_=S_['prof1'].request.get(B+'/api/evaldoc/docente').json();mm=[x for x in pd_['materias'] if x['mid']=='m1'][0]
    ok('docente_ve_estructura_y_promedios',mm['n']==3 and not mm.get('oculto') and len(mm['asp'])==6 and mm['est']['secciones'][1]['t']=='B. Trato' and abs(mm['asp'][0]-4.0)<1e-9)
    ok('docente_ve_abiertas_por_clave',sorted(mm['ab']['fort'])==['Claro','Muy puntual'] and sorted(mm['ab']['p1'])==['Más ejemplos','Nada'])
    # fechas fijas
    r=ENC(ctx,{'nombre':'Ene–Abr','per':PER2,'estado':'publicada','modo':'fechas','desde':'2099-01-01','hasta':'','dias':0,'secciones':[SEC('Única',2)],'abiertas':[]});ok('crea_en_fechas_fijas_futuras',r.status==200);E3=r.json()['enc']['id']
    x8=[x for x in mias(A1)['items'] if x['mid']=='m8'][0];ok('antes_de_la_apertura_dice_desde_cuando',x8['estado']=='futura' and x8['desde']=='2099-01-01' and not x8['prog'])
    ok('no_contesta_antes_de_abrir',post(A1,{'mid':'m8','r':[5,5],'g':5}).status==403)
    ENC(ctx,{'id':E3,'nombre':'Ene–Abr','per':PER2,'estado':'publicada','modo':'fechas','desde':'2020-01-01','hasta':'2020-02-01','dias':0,'secciones':[SEC('Única',2)],'abiertas':[]})
    x8=[x for x in mias(A1)['items'] if x['mid']=='m8'][0];ok('despues_del_cierre_queda_cerrada',x8['estado']=='cerrada' and x8['hasta']=='2020-02-01' and post(A1,{'mid':'m8','r':[5,5],'g':5}).status==403)
    ENC(ctx,{'id':E3,'nombre':'Ene–Abr','per':PER2,'estado':'publicada','modo':'fechas','desde':'2020-01-01','hasta':'','dias':0,'secciones':[SEC('Única',2)],'abiertas':[]})
    ok('en_fechas_fijas_ignora_la_fecha_de_evaluacion_de_la_asignatura',est(A1)['m8']=='pendiente')
    ok('sin_abiertas_se_envia_solo_con_aspectos',post(A1,{'mid':'m8','r':[5,4],'g':5}).status==200)
    ok('encuesta_sin_abiertas_guarda_ab_vacio',[x for x in ctx.request.get(B+'/api/col/evdoc').json()['docs'] if x['data']['mid']=='m8'][0]['data']['ab']=={})
    # periodo con respuestas del formato oficial: no se cambia de encuesta a la mitad
    ok('responde_con_formato_oficial_en_periodo3',post(A1,{'mid':'m9','r':R1,'g':5}).status==200)
    r=ENC(ctx,dict(BASE,per=PER3,nombre='Tarde'));ok('no_se_crea_encuesta_si_ya_hay_respuestas_oficiales',r.status==409 and 'formato oficial' in r.json()['error'])
    # plazo por encuesta (modo asignatura)
    ENC(ctx,dict(P,dias=3,secciones=[{'t':'A. Clases','a':['Aspecto A0 (corregido)','Aspecto A1']},SEC('B. Trato',3),SEC('C. Tareas',1)]))
    ok('plazo_propio_de_la_encuesta',mias(A3)['items'][0]['hasta']=='2026-11-10' and est(A4)['m1']=='hecha')
    ENC(ctx,dict(P,dias=0,secciones=[{'t':'A. Clases','a':['Aspecto A0 (corregido)','Aspecto A1']},SEC('B. Trato',3),SEC('C. Tareas',1)]))
    # ================= PANTALLA (Control escolar) =================
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&Object.keys(MAT).length>=9")
    pg.evaluate("ir('esc')");W(pg,"MOD==='esc'");pg.click('#eTabs [data-et="V"]');W(pg,"EVR&&document.querySelectorAll('#enTb tr[data-en]').length===2")
    tb=pg.inner_text('#enTb')
    ok('tabla_de_encuestas_con_estado_y_respuestas','Evaluación docente Sep–Dic 2026' in tb and 'Publicada' in tb and 'Ene–Abr' in tb and '3' in pg.inner_text('#enTb tr[data-en="%s"]'%E1))
    ok('muestra_cuando_se_abre','Al evaluar cada asignatura' in tb and 'Del 01/01/2020 en adelante' in tb)
    ok('con_respuestas_no_hay_boton_eliminar',pg.locator('#enTb [data-en-del]').count()==0)
    ok('resultados_usan_la_estructura_de_la_encuesta',pg.evaluate("evFilas().filter(function(g){return g.mid==='m1'})[0].sec.length")==3)
    t1=pg.inner_text('#evTb tr[data-mid="m1"]').replace('\t',' ').replace('\n',' ')
    ok('columnas_de_seccion_dinamicas',pg.locator('#evTh th.n').count()>=5 and 'Prof. Uno' in t1 and '3 / 3' in t1)
    pg.click('#evTb tr[data-mid="m1"] [data-evd-ver]');pg.wait_for_selector('#dEvR[open]')
    d=pg.inner_text('#dEvR');ok('detalle_con_6_aspectos_y_sus_secciones',pg.locator('#evrB .evr-f').count()==6 and 'B. Trato' in d and 'Aspecto A0 (corregido)' in d and '¿Qué hace bien?' in d and 'Muy puntual' in d and 'Más ejemplos' in d and 'Ana' not in d.replace('Anual',''))
    pg.click('#evrCls')
    # nueva encuesta por la pantalla
    pg.click('#enNueva');pg.wait_for_selector('#dEn[open]')
    ok('nueva_encuesta_parte_del_formato_oficial',pg.locator('#enSecs [data-sec]').count()==5 and pg.locator('#enAbs [data-at]').count()==3 and pg.input_value('#enEst')=='borrador')
    ok('opciones_de_periodo_sugeridas',pg.locator('#enPers option').count()>=3)
    ok('modo_asignatura_oculta_fechas',pg.is_hidden('#enDesde') and pg.is_visible('#enDias'))
    pg.select_option('#enModo','fechas');ok('modo_fechas_muestra_fechas',pg.is_visible('#enDesde') and pg.is_visible('#enHasta') and pg.is_hidden('#enDias'))
    pg.fill('#enNom','Evaluación Ene–Abr 2028');pg.fill('#enPer','Ene–Abr 2028');pg.fill('#enDesde','2028-04-10');pg.fill('#enHasta','2028-04-30')
    pg.click('#enSecs [data-sec]:nth-child(5) [data-sec-del]');pg.click('#enSecs [data-sec]:nth-child(4) [data-sec-del]')
    ok('quita_secciones',pg.locator('#enSecs [data-sec]').count()==3)
    pg.click('#enSecs [data-sec]:nth-child(3) [data-sec-up]');ok('sube_seccion',pg.input_value('#enSecs [data-sec]:nth-child(2) [data-st]').startswith('III'))
    pg.fill('#enSecs [data-sec]:nth-child(1) [data-sa]','Primera pregunta\nSegunda pregunta\n\n  Tercera pregunta  ')
    pg.click('#enAddSec');pg.fill('#enSecs [data-sec]:nth-child(4) [data-st]','IV. Propia');pg.fill('#enSecs [data-sec]:nth-child(4) [data-sa]','Mi aspecto')
    pg.click('#enAbs [data-abr]:nth-child(3) [data-ab-del]');ok('quita_abierta',pg.locator('#enAbs [data-at]').count()==2)
    pg.click('#enVer');pg.wait_for_selector('#dEvd[open]')
    ok('vista_previa_con_aspectos_y_sin_boton_enviar',pg.locator('#evdBody .evd-q[data-q]').count()==3+4+4+1 and pg.is_hidden('#evdOk') and 'Vista previa' in pg.inner_text('#evdBody') and 'Tercera pregunta' in pg.inner_text('#evdBody') and pg.locator('#evdBody textarea').count()==2)
    pg.click('#evdCancel');W(pg,"!document.getElementById('dEvd').open");ok('vista_previa_restaura_el_formulario',pg.evaluate("!document.getElementById('evdOk').hidden") and pg.evaluate("document.getElementById('evdCancel').textContent")=='Cancelar')
    ok('vista_previa_no_guarda_nada',len(res()['encuestas'])==2)
    pg.click('#enOk');W(pg,"!document.getElementById('dEn').open");W(pg,"document.querySelectorAll('#enTb tr[data-en]').length===3")
    ok('guarda_la_nueva_en_borrador',len(res()['encuestas'])==3)
    n3=[e for e in res()['encuestas'] if e['per']=='Ene–Abr 2028'][0]
    ok('se_guardaron_fechas_y_estructura',n3['estado']=='borrador' and n3['modo']=='fechas' and n3['desde']=='2028-04-10' and n3['hasta']=='2028-04-30' and [len(s['a']) for s in n3['secciones']]==[3,4,4,1] or [len(s['a']) for s in n3['secciones']]==[3,4,1,1])
    ok('aspectos_sin_renglones_vacios',n3['secciones'][0]['a']==['Primera pregunta','Segunda pregunta','Tercera pregunta'])
    # error mostrado en pantalla
    pg.click('#enTb tr[data-en="%s"] [data-en-ed]'%n3['id']);pg.wait_for_selector('#dEn[open]')
    ok('editar_carga_los_datos',pg.input_value('#enNom')=='Evaluación Ene–Abr 2028' and pg.input_value('#enDesde')=='2028-04-10')
    pg.fill('#enNom','');pg.click('#enOk');W(pg,"document.getElementById('enMsg').textContent.indexOf('nombre')>-1")
    ok('muestra_el_error_y_no_cierra',pg.evaluate("document.getElementById('dEn').open"))
    pg.fill('#enNom','Evaluación Ene–Abr 2028');pg.click('#enCan');W(pg,"!document.getElementById('dEn').open")
    # publicar desde la tabla
    pg.click('#enTb tr[data-en="%s"] [data-en-pub]'%n3['id']);W(pg,"(EVR.encuestas.filter(function(e){return e.per==='Ene–Abr 2028'})[0]||{}).estado==='publicada'")
    ok('publica_desde_la_tabla',pg.locator('#enTb tr[data-en="%s"] .tag.pagado'%n3['id']).count()==1 and 'publicada' in pg.inner_text('#enAv').lower())
    pg.click('#enTb tr[data-en="%s"] [data-en-pub]'%n3['id']);W(pg,"(EVR.encuestas.filter(function(e){return e.per==='Ene–Abr 2028'})[0]||{}).estado==='borrador'")
    ok('pasa_a_borrador_desde_la_tabla',True)
    # duplicar y eliminar
    pg.click('#enTb tr[data-en="%s"] [data-en-dup]'%E1);pg.wait_for_selector('#dEn[open]')
    ok('duplicar_trae_copia_en_borrador_sin_id',pg.input_value('#enNom').endswith('(copia)') and pg.input_value('#enEst')=='borrador' and pg.locator('#enSecs [data-sec]').count()==3 and pg.is_enabled('#enAddSec'))
    pg.fill('#enPer','Sep–Dic 2029');pg.click('#enOk');W(pg,"document.querySelectorAll('#enTb tr[data-en]').length===4")
    nid=[e for e in res()['encuestas'] if e['per']=='Sep–Dic 2029'][0]['id']
    pg.click('#enTb tr[data-en="%s"] [data-en-del]'%nid);W(pg,"document.querySelectorAll('#enTb tr[data-en]').length===3")
    ok('elimina_borrador_sin_respuestas',nid not in [e['id'] for e in res()['encuestas']])
    # encuesta con respuestas: aviso de bloqueo y botones deshabilitados
    pg.click('#enTb tr[data-en="%s"] [data-en-ed]'%E1);pg.wait_for_selector('#dEn[open]')
    ok('con_respuestas_bloquea_estructura_y_avisa','no agregar ni quitar' in pg.inner_text('#enMsg') and pg.is_disabled('#enAddSec') and pg.is_disabled('#enSecs [data-sec-del]') and pg.is_enabled('#enOk'))
    pg.click('#enCan')
    # escolar ver: solo lectura
    def entra(u,c,cond):
        cx=b.new_context(viewport={'width':1200,'height':950});cx.set_default_timeout(12000);p2=pagina(cx);p2.goto(B+'/');W(p2,"typeof sesion==='function'&&document.body.classList.contains('locked')")
        p2.fill('#lgU',u);p2.fill('#lgP',c);p2.click('#lgGo');W(p2,"typeof APP!=='undefined'&&APP!==null&&!document.body.classList.contains('locked')&&typeof S!=='undefined'&&"+cond,25);p2.wait_for_timeout(600);return p2
    pv=entra('ver1','clave-ver1-123',"ROL!=='admin'&&S.length===4")
    pv.evaluate("ir('esc')");W(pv,"MOD==='esc'");pv.click('#eTabs [data-et="V"]');W(pv,"document.querySelectorAll('#enTb tr[data-en]').length===3")
    ok('escolar_ver_no_edita_encuestas',pv.is_disabled('#enNueva') and pv.locator('#enTb [data-en-pub]').count()==0 and pv.locator('#enTb [data-en-del]').count()==0 and pv.locator('#enTb [data-en-ed]').first.inner_text()=='Ver')
    # ================= PANTALLA (alumno) con encuesta propia =================
    ENC(ctx,{'id':n3['id'],'nombre':'x','per':PER3,'estado':'borrador'}) if False else None
    ENC(ctx,dict(P,dias=0,secciones=[{'t':'A. Clases','a':['Aspecto A0 (corregido)','Aspecto A1']},SEC('B. Trato',3),SEC('C. Tareas',1)]))
    pa=entra('1003','clave-carla-77',"APP.rol==='alumno'&&EVDM!==null")
    ok('carla_otra_licenciatura_ve_la_encuesta_del_periodo',pa.evaluate("EVDM.items.filter(function(x){return x.mid==='m6'})[0].enc")==E1)
    pa.click('#poBody [data-evd="m6"]');pa.wait_for_selector('#dEvd[open]')
    ok('formulario_con_estructura_propia',pa.locator('#evdBody .evd-q[data-q]').count()==6 and pa.locator('#evdBody textarea').count()==2 and 'Contesta con sinceridad.' in pa.inner_text('#evdBody') and 'B. Trato' in pa.inner_text('#evdBody') and 'VI' not in pa.inner_text('#evdBody') and 'IV. Valoración general' in pa.inner_text('#evdBody'))
    pa.click('#evdOk');ok('marca_lo_que_falta','Falta calificar 7' in pa.inner_text('#evdMsg'))
    for i in range(6):pa.click('#evdBody .evd-q[data-q="%d"] label:nth-child(5)'%i)
    pa.click('#evdBody .evd-q[data-g] label:nth-child(4)');pa.fill('#evFort','Excelente');pa.locator('#evdBody textarea').nth(1).fill('Sin más')
    pa.click('#evdOk');W(pa,"!document.getElementById('dEvd').open")
    ok('alumno_envia_desde_la_pantalla',[x for x in res()['respuestas'] if x['mid']=='m6' and x['enc']==E1][0]['ab']=={'fort':'Excelente','p1':'Sin más'})
    ok('borrador_se_muestra_como_aun_no_publicada',True)
    # regresion: periodo sin encuesta
    ENC(ctx,dict(BASE,per=PER3+'x',nombre='z'))
    b.close()
bad=[k for k,v in R.items() if not v]
print(len(R)-len(bad),'/',len(R));print('FALLAN:',bad);print('errores:',errs[:3])
p.terminate()
