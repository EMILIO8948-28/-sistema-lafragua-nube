import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3206;B='http://127.0.0.1:%d'%PORT;TOK='tok-dp-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata46',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata46 && mkdir -p /tmp/nbdata46')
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
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1100,'height':900});ctx.set_default_timeout(15000)
    def pagina(c):
        pg=c.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:(dlg.append(d.message),d.accept()));return pg
    pg=pagina(ctx);pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1.5)
    def put(path,obj):assert ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status==200,path
    def get(path):return ctx.request.get(B+'/api/doc/'+path).json()
    ctx.request.post(B+'/api/usuarios',data=json.dumps({'u':'esc2','name':'Esc Dos','rol':'personalizado','modulos':{'escolar':'editar'},'clave':'clave-esc2-123'}),headers=HDR)
    # plan en uso (alumnos y registros)
    put('students/s1',{'mat':'20250001','nombre':'Ana López','carrera':'Pedagogía','programa':'Pedagogía','ingreso':2025,'nuevo':False})
    put('grupos/g1',{'num':'4821','plan':'Pedagogía','per':'Sep–Dic 2026','cuat':2,'alumnos':['s1']})
    put('catalogo/pedagogia',{'plan':'Pedagogía','items':[{'id':'ped-lp01','cuat':1,'clave':'LP01','nom':'Introducción a la pedagogía','cred':None,'hrs':None,'ct':1,'pdf':0}]})
    put('contenidos/ped-lp01',{'txt':'Contenido de introducción','pdf':None})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10&&Object.keys(ST).length>=1")
    pg.evaluate("ir('esc');etab('P')");pg.wait_for_selector('#pDelPlan')
    ok('el_administrador_ve_el_boton',pg.is_visible('#pDelPlan'))
    # ---- un plan en uso no se puede eliminar ----
    pg.click('#pDelPlan');pg.wait_for_selector('#dDp[open]');pg.select_option('#dpPlan','Pedagogía')
    t=pg.inner_text('#dpRes')
    ok('plan_en_uso_se_bloquea','No se puede eliminar' in t and '1 alumnos' in t and '1 grupos' in t and pg.is_hidden('#dpConfW') and pg.is_disabled('#dpOk'))
    ok('el_bloqueo_sugiere_el_cambio_de_nombre','Cambiar nombre del plan' in t)
    pg.click('#dpCan')
    # ---- plan nuevo sin registros, con asignaturas y contenidos ----
    pg.evaluate("crearPlan(planPorDefecto('Plan de prueba',3,{n:12,col:1000}),false).then(function(){return 1})");W(pg,"PL.some(function(p){return p.k==='Plan de prueba'})")
    k=pg.evaluate("slug('Plan de prueba')")
    put('catalogo/'+k,{'plan':'Plan de prueba','items':[{'id':'pp-1','cuat':1,'clave':'PP1','nom':'Materia uno','cred':None,'hrs':None,'ct':1,'pdf':0},{'id':'pp-2','cuat':1,'clave':'PP2','nom':'Materia dos','cred':None,'hrs':None,'ct':1,'pdf':0},{'id':'pp-3','cuat':2,'clave':'PP3','nom':'Materia tres','cred':None,'hrs':None,'ct':0,'pdf':0}]})
    put('contenidos/pp-1',{'txt':'Uno','pdf':None});put('contenidos/pp-2',{'txt':'Dos','pdf':None})
    put('config/nomina',{'base':100,'esp':{},'planes':{'Plan de prueba':5000,'Derecho':200},'docentes':{}})
    time.sleep(1);W(pg,"catItems('Plan de prueba').length===3")
    pg.click('#pDelPlan');pg.wait_for_selector('#dDp[open]');pg.select_option('#dpPlan','Plan de prueba')
    ok('plan_vacio_se_puede_eliminar_y_dice_que_se_borra','3 asignaturas' in pg.inner_text('#dpRes') and '2 contenidos' in pg.inner_text('#dpRes') and pg.is_visible('#dpConf') and pg.is_disabled('#dpOk'))
    pg.fill('#dpConf','plan de prueba');ok('exige_el_nombre_exacto',pg.is_disabled('#dpOk'))
    pg.fill('#dpConf','Plan de prueba');ok('con_el_nombre_exacto_se_habilita',pg.is_enabled('#dpOk'))
    dlg.clear();pg.click('#dpOk');W(pg,"!PL.some(function(p){return p.k==='Plan de prueba'})");time.sleep(1)
    ok('pide_ultima_confirmacion',any('No se puede deshacer' in m for m in dlg))
    pl=get('config/plans')['data']
    ok('el_plan_ya_no_esta_en_la_base',not any(x['k']=='Plan de prueba' for x in pl['plans']) and any(x['k']=='Pedagogía' for x in pl['plans']))
    ok('se_borran_catalogo_y_contenidos',get('catalogo/'+k).get('exists') is False and get('contenidos/pp-1').get('exists') is False and get('contenidos/pp-2').get('exists') is False)
    ok('no_toca_otros_planes',get('catalogo/pedagogia')['exists'] is True and get('contenidos/ped-lp01')['exists'] is True and get('students/s1')['exists'] is True)
    ok('quita_la_tarifa_propia_del_plan',get('config/nomina')['data']['planes']=={'Derecho':200})
    ok('el_cuadro_queda_cerrado_y_avisa','dDp' and pg.is_hidden('#dDp') and 'se eliminó' in pg.inner_text('#pJMsg'))
    ok('ya_no_aparece_en_las_listas',pg.evaluate("Array.prototype.every.call(document.getElementById('pPlan').options,function(o){return o.value!=='Plan de prueba'})"))
    # ---- un plan de fabrica eliminado no reaparece ----
    pg.click('#pDelPlan');pg.wait_for_selector('#dDp[open]');pg.select_option('#dpPlan','Ingeniería Industrial');pg.fill('#dpConf','Ingeniería Industrial');pg.click('#dpOk');W(pg,"!PL.some(function(p){return p.k==='Ingeniería Industrial'})");time.sleep(1)
    pl=get('config/plans')['data'];ok('queda_registrado_como_eliminado','Ingeniería Industrial' in pl.get('elim',[]) and not any(x['k']=='Ingeniería Industrial' for x in pl['plans']))
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=5");time.sleep(1.5)
    ok('no_reaparece_al_recargar',not pg.evaluate("PL.some(function(p){return p.k==='Ingeniería Industrial'})") and 'Ingeniería Industrial' not in [x['k'] for x in get('config/plans')['data']['plans']])
    # otros guardados no pierden la lista de eliminados
    pg.evaluate("ir('esc');etab('P')");pg.evaluate("PL.find(function(p){return p.k==='Derecho'}).col=1301;guardaPlanes()");time.sleep(1)
    ok('otros_guardados_conservan_la_lista_de_eliminados','Ingeniería Industrial' in get('config/plans')['data'].get('elim',[]))
    pg.evaluate("PL.find(function(p){return p.k==='Derecho'}).col=1300;guardaPlanes()");time.sleep(0.5)
    # volver a crearlo lo quita de la lista
    pg.evaluate("crearPlan(planPorDefecto('Ingeniería Industrial',9),false).then(function(){return 1})");W(pg,"PL.some(function(p){return p.k==='Ingeniería Industrial'})");time.sleep(1)
    ok('crear_de_nuevo_el_plan_lo_quita_de_eliminados','Ingeniería Industrial' not in get('config/plans')['data'].get('elim',[]) and any(x['k']=='Ingeniería Industrial' for x in get('config/plans')['data']['plans']))
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=5");ok('y_sigue_al_recargar',pg.evaluate("PL.some(function(p){return p.k==='Ingeniería Industrial'})"))
    # ---- no administradores ----
    cx=b.new_context(viewport={'width':1100,'height':900});cx.set_default_timeout(15000);pe=pagina(cx);pe.goto(B+'/');W(pe,"typeof sesion==='function'&&document.body.classList.contains('locked')")
    pe.fill('#lgU','esc2');pe.fill('#lgP','clave-esc2-123');pe.click('#lgGo');W(pe,"typeof APP!=='undefined'&&APP!==null&&!document.body.classList.contains('locked')&&PL.length>=5")
    dlg.clear();pe.evaluate("abreDp()");ok('y_la_funcion_se_niega_aunque_se_invoque',any('Solo el Administrador' in m for m in dlg) and pe.is_hidden('#dDp'))
    ok('sin_identificadores_repetidos',pg.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print('ERRORES JS:',errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
