import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3207;B='http://127.0.0.1:%d'%PORT;TOK='tok-bm-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata47',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata47 && mkdir -p /tmp/nbdata47')
p=subprocess.Popen(['node','servidor.js'],cwd='/tmp/nb',env=ENVV,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
for _ in range(60):
    time.sleep(0.25)
    try:urllib.request.urlopen(B+'/salud',timeout=1);break
    except Exception:pass
R={};errs=[];dlg=[]
def ok(n,c):R[n]=bool(c)
def W(pg,js,t=40):
    t0=time.time()
    while time.time()-t0<t:
        try:
            if pg.evaluate(js):return
        except Exception:pass
        time.sleep(0.1)
    raise TimeoutError('espera: '+js[:90])
HDR={'Content-Type':'application/json','x-lafragua':'1'}
J=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','planes-de-estudio','psicologia_plan2009_9cuatrimestres.json'),encoding='utf-8'))
NEW=J['colecciones']['catalogo']['psicologia2009']
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1100,'height':900});ctx.set_default_timeout(15000)
    def pagina(c):
        pg=c.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:(dlg.append(d.message),d.accept()));return pg
    pg=pagina(ctx);pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1.5)
    def put(path,obj):assert ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status==200,path
    def get(path):return ctx.request.get(B+'/api/doc/'+path).json()
    ctx.request.post(B+'/api/usuarios',data=json.dumps({'u':'esc2','name':'Esc Dos','rol':'personalizado','modulos':{'escolar':'editar'},'clave':'clave-esc2-123'}),headers=HDR)
    PER=pg.evaluate("perAct()")
    # plan anterior (factory 'Psicología') con 2 asignaturas y plan nuevo con el JSON real
    put('catalogo/psicologia',{'plan':'Psicología','items':[{'id':'o1','cuat':1,'clave':'LP01','nom':'Introducción al estudio de la psicología','cred':None,'hrs':None,'ct':0,'pdf':0},{'id':'o2','cuat':2,'clave':'LP11','nom':'Psicología educativa','cred':None,'hrs':None,'ct':0,'pdf':0}]})
    pg.evaluate("crearPlan(planPorDefecto('Psicología plan 2009',9,{n:36}),false).then(function(){return 1})");W(pg,"PL.some(function(p){return p.k==='Psicología plan 2009'})")
    put('catalogo/'+pg.evaluate("slug('Psicología plan 2009')"),{'plan':'Psicología plan 2009','items':NEW['items']})
    base={'carrera':'Psicología','programa':'Psicología','ingreso':2025,'nuevo':False}
    put('students/sa',dict(base,mat='P001',nombre='Ana con historial'))
    put('students/sb',dict(base,mat='P002',nombre='Beto sin calificaciones'))
    put('students/sc',dict(base,mat='P003',nombre='Carla sin calificaciones'))
    put('students/sd',dict(base,mat='P004',nombre='Daniel egresado'))
    put('students/se',{'mat':'D001','nombre':'Elena de Derecho','carrera':'Derecho','programa':'Derecho','ingreso':2025,'nuevo':False})
    put('egresados/sd',{'sid':'sd','nombre':'Daniel egresado','plan':'Psicología','revertido':False,'fecha':'2026-01-10'})
    put('calif/sa',{'items':[{'id':'k1','mid':'m1','mat':'Psicología educativa','plan':'Psicología','per':'Ene–Abr 2026','cuat':2,'doc':'','cal':9,'fecha':'2026-04-20'},{'id':'k2','mid':'m2','mat':'Introducción al estudio de la psicología','plan':'Psicología','per':'Ene–Abr 2026','cuat':1,'doc':'','cal':8,'fecha':'2026-04-20'}]})
    put('grupos/g1',{'num':'1001','plan':'Psicología','per':PER,'cuat':2,'alumnos':['sa','sb','sc']})
    put('grupos/g2',{'num':'2001','plan':'Psicología plan 2009','per':PER,'cuat':1,'alumnos':[]})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&Object.keys(ST).length>=5&&catItems('Psicología plan 2009').length===42")
    pg.evaluate("ir('esc');etab('P')");pg.wait_for_selector('#pMov')
    ok('el_administrador_ve_el_boton',pg.is_visible('#pMov'))
    pg.select_option('#pPlan','Psicología') if pg.evaluate("Array.prototype.some.call(document.getElementById('pPlan').options,function(o){return o.value==='Psicología'})") else None
    pg.click('#pMov');pg.wait_for_selector('#dBm[open]')
    ok('abre_con_origen_psicologia_y_destino_el_plan_2009',pg.input_value('#bmOri')=='Psicología' and pg.input_value('#bmDes')=='Psicología plan 2009')
    nom=pg.inner_text('#bmB')
    ok('lista_los_alumnos_activos_del_plan',('Ana con historial' in nom) and ('Beto sin' in nom) and ('Carla sin' in nom))
    ok('no_incluye_egresados_ni_otros_planes','Daniel' not in nom and 'Elena' not in nom)
    fa=pg.evaluate("Array.prototype.filter.call(document.querySelectorAll('#bmB tr'),function(r){return r.innerText.indexOf('Ana con')>-1})[0].innerText")
    ok('muestra_calificaciones_y_equivalentes_por_nombre','2' in fa and '1 de 42' in fa)
    ok('sin_seleccion_el_boton_esta_deshabilitado',pg.is_disabled('#bmOk'))
    pg.click('#bmSin')
    ok('solo_sin_calificaciones_marca_a_beto_y_carla',pg.evaluate("Array.prototype.map.call(document.querySelectorAll('#bmB input:checked'),function(i){return i.dataset.bm}).sort().join()")=='sb,sc' and pg.is_enabled('#bmOk'))
    pg.fill('#bmMot','ab');ok('exige_un_motivo',pg.is_disabled('#bmOk') and 'motivo' in pg.inner_text('#bmRes'))
    pg.fill('#bmMot','Cambio al plan nuevo')
    pg.select_option('#bmDes','Psicología');ok('origen_y_destino_iguales_se_bloquean',pg.is_disabled('#bmOk') and 'distinto' in pg.inner_text('#bmRes'))
    pg.select_option('#bmDes','Derecho');ok('destino_sin_asignaturas_se_bloquea',pg.is_disabled('#bmOk') and 'asignaturas' in pg.inner_text('#bmRes'))
    pg.select_option('#bmDes','Psicología plan 2009')
    ok('ofrece_los_grupos_del_plan_nuevo','2001' in pg.inner_text('#bmGr') and '1001' not in pg.inner_text('#bmGr'))
    # pasar a Beto y Carla al grupo 2001; Ana se agrega a mano
    pg.check('#bmB input[data-bm="sa"]');pg.select_option('#bmGr',index=1)
    dlg.clear();pg.click('#bmOk');W(pg,"planDe(ST.sa)==='Psicología plan 2009'&&planDe(ST.sb)==='Psicología plan 2009'&&planDe(ST.sc)==='Psicología plan 2009'");time.sleep(1.5)
    ok('pide_confirmacion_y_la_acepta',any('Pasar 3 alumnos' in m for m in dlg))
    for s in ('sa','sb','sc'):
        d=get('students/'+s)['data']
        ok('plan_cambiado_en_la_base_'+s,d['programa']=='Psicología plan 2009' and d['carrera']=='Psicología plan 2009')
    mv=get('students/sa')['data'].get('movimientos',[])
    ok('queda_anotado_el_movimiento',len(mv)==1 and mv[0]['tipo']=='plan' and mv[0]['de']=='Psicología' and mv[0]['a']=='Psicología plan 2009' and 'plan nuevo' in mv[0]['motivo'])
    ok('se_conservan_las_calificaciones',len(get('calif/sa')['data']['items'])==2 and get('calif/sa')['data']['items'][0]['cal']==9)
    g1=get('grupos/g1')['data']['alumnos'];g2=get('grupos/g2')['data']['alumnos']
    ok('salen_del_grupo_anterior_y_entran_al_nuevo',g1==[] and sorted(g2)==['sa','sb','sc'])
    ok('no_toca_a_egresados_ni_otros_planes',get('students/sd')['data']['programa']=='Psicología' and get('students/se')['data']['programa']=='Derecho')
    ok('el_avance_del_plan_nuevo_cuenta_solo_nombres_iguales',pg.evaluate("progEgreso(S.find(function(x){return x.id==='sa'}))")['apr']==1 and pg.evaluate("progEgreso(S.find(function(x){return x.id==='sa'}))")['n']==42)
    ok('el_cuadro_se_cierra_y_avisa',pg.is_hidden('#dBm') and 'Listo: 3 alumnos' in pg.inner_text('#pJMsg'))
    # reabrir: el plan de origen ya no tiene alumnos activos
    pg.click('#pMov');pg.wait_for_selector('#dBm[open]');pg.select_option('#bmOri','Psicología')
    ok('el_origen_queda_sin_alumnos_activos','no tiene alumnos activos' in pg.inner_text('#bmB'));pg.click('#bmCan')
    ok('por_omision_las_calificaciones_conservan_el_plan_anterior',get('calif/sa')['data']['items'][0]['plan']=='Psicología')
    # ---- pasar tambien las calificaciones para poder eliminar el plan de origen ----
    pg.evaluate("crearPlan(planPorDefecto('Plan viejo',3,{n:12}),false).then(function(){return 1})");W(pg,"PL.some(function(p){return p.k==='Plan viejo'})")
    put('catalogo/'+pg.evaluate("slug('Plan viejo')"),{'plan':'Plan viejo','items':[{'id':'pv1','cuat':1,'clave':'V1','nom':'Materia vieja','cred':None,'hrs':None,'ct':0,'pdf':0}]})
    put('students/sf',{'mat':'V001','nombre':'Fer del plan viejo','carrera':'Plan viejo','programa':'Plan viejo','ingreso':2025,'nuevo':False})
    put('calif/sf',{'items':[{'id':'kf','mid':'mv','mat':'Materia vieja','plan':'Plan viejo','per':'Ene–Abr 2026','cuat':1,'doc':'','cal':10,'fecha':'2026-04-20'}]})
    put('constancias/sf',{'items':[{'id':'cf','plan':'Plan viejo','tipo':'simple','fecha':'2026-04-21'}]})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&ST.sf&&CAL.sf")
    pg.evaluate("ir('esc');etab('P')");pg.wait_for_selector('#pMov')
    pg.click('#pDelPlan');pg.wait_for_selector('#dDp[open]');pg.select_option('#dpPlan','Plan viejo')
    ok('el_plan_viejo_esta_bloqueado_por_alumno_y_calificaciones','1 alumnos' in pg.inner_text('#dpRes') and '1 calificaciones' in pg.inner_text('#dpRes') and pg.is_disabled('#dpOk'));pg.click('#dpCan')
    pg.click('#pMov');pg.wait_for_selector('#dBm[open]');pg.select_option('#bmOri','Plan viejo');pg.select_option('#bmDes','Psicología plan 2009');pg.click('#bmTodos')
    ok('la_casilla_de_calificaciones_empieza_sin_marcar',not pg.is_checked('#bmCal'))
    pg.check('#bmCal');dlg.clear();pg.click('#bmOk');W(pg,"planDe(ST.sf)==='Psicología plan 2009'&&CAL.sf.items[0].plan==='Psicología plan 2009'");time.sleep(1.5)
    ok('el_aviso_menciona_que_pasan_las_calificaciones',any('pasan al plan nuevo' in m for m in dlg))
    ci=get('calif/sf')['data']['items'][0]
    ok('la_calificacion_pasa_al_plan_nuevo_sin_perderse',ci['plan']=='Psicología plan 2009' and ci['cal']==10 and ci['mat']=='Materia vieja')
    ok('las_constancias_tambien_pasan',get('constancias/sf')['data']['items'][0]['plan']=='Psicología plan 2009')
    pg.click('#pDelPlan');pg.wait_for_selector('#dDp[open]');pg.select_option('#dpPlan','Plan viejo')
    ok('ahora_el_plan_viejo_se_puede_eliminar',pg.is_visible('#dpConf') and 'se eliminará' in pg.inner_text('#dpRes').lower());pg.fill('#dpConf','Plan viejo');pg.click('#dpOk');W(pg,"!PL.some(function(p){return p.k==='Plan viejo'})");time.sleep(1)
    ok('y_se_elimina_sin_tocar_al_alumno',get('students/sf')['exists'] is True and get('calif/sf')['exists'] is True)
    # ---- un alumno que ya no esta en el origen se omite sin romper ----
    # ---- no administradores ----
    cx=b.new_context(viewport={'width':1100,'height':900});cx.set_default_timeout(15000);pe=pagina(cx);pe.goto(B+'/');W(pe,"typeof sesion==='function'&&document.body.classList.contains('locked')")
    pe.fill('#lgU','esc2');pe.fill('#lgP','clave-esc2-123');pe.click('#lgGo');W(pe,"typeof APP!=='undefined'&&APP!==null&&!document.body.classList.contains('locked')&&PL.length>=5")
    dlg.clear();pe.evaluate("abreBm()");ok('la_funcion_se_niega_a_quien_no_es_administrador',any('Solo el Administrador' in m for m in dlg) and pe.is_hidden('#dBm'))
    ok('sin_identificadores_repetidos',pg.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print('ERRORES JS:',errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
