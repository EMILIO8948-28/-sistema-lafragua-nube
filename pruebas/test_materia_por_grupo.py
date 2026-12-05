import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3211;B='http://127.0.0.1:%d'%PORT;TOK='tok-mg-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata51',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata51 && mkdir -p /tmp/nbdata51')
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
PLAN='Maestría en Educación';MAT_='Didáctica de la intervención educativa'
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1100,'height':900});ctx.set_default_timeout(15000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:(dlg.append(d.message),d.accept()))
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1)
    def put(path,obj):assert ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status==200,path
    def get(path):return ctx.request.get(B+'/api/doc/'+path).json()
    PER=pg.evaluate("perAct()")
    put('docentes/d1',{'nombre':'DOCENTE UNO','grado':'Mtro.'});put('docentes/d2',{'nombre':'DOCENTE DOS','grado':'Mtra.'})
    base={'carrera':PLAN,'programa':PLAN,'ingreso':2026,'nuevo':False}
    for i,n in enumerate(['Ana','Beto','Carla','Dani']):put('students/s%d'%i,dict(base,mat='M00%d'%i,nombre=n+' Maestria'))
    put('grupos/g1',{'num':'6851','plan':PLAN,'per':PER,'cuat':2,'alumnos':['s0','s1']})
    put('grupos/g2',{'num':'7731','plan':PLAN,'per':PER,'cuat':2,'alumnos':['s2','s3']})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&Object.keys(ST).length>=4&&Object.keys(GRP).length>=2&&Object.keys(DOC).length>=2")
    pg.evaluate("ir('esc');etab('K');renderMat()");pg.wait_for_selector('#mAdd')
    def alta(grupo,doc,aula):
        pg.select_option('#mPer',PER);pg.select_option('#mPlan',PLAN);pg.fill('#mCuat','2');pg.dispatch_event('#mCuat','input')
        pg.fill('#mNomI',MAT_);pg.dispatch_event('#mNomI','input')
        if grupo:pg.select_option('#mGr',grupo)
        pg.select_option('#mDocSel',doc);pg.fill('#mIni','09:00');pg.fill('#mFin','13:00');pg.fill('#mAula',aula)
        n0=len(pg.evaluate("Object.keys(MAT)"));pg.click('#mAdd');W(pg,"Object.keys(MAT).length===%d"%(n0+1));time.sleep(0.4)
    pg.select_option('#mPer',PER);pg.select_option('#mPlan',PLAN);pg.fill('#mCuat','2');pg.dispatch_event('#mCuat','input')
    op=pg.inner_text('#mGr')
    ok('el_formulario_ofrece_los_dos_grupos_del_plan_y_cuatrimestre','6851' in op and '7731' in op and 'Todos los grupos' in op)
    pg.fill('#mCuat','5');pg.dispatch_event('#mCuat','input')
    ok('al_cambiar_de_cuatrimestre_se_actualiza_la_lista','6851' not in pg.inner_text('#mGr'))
    pg.fill('#mCuat','2');pg.dispatch_event('#mCuat','input')
    g1=pg.evaluate("Object.keys(GRP).find(function(k){return GRP[k].num==='6851'})");g2=pg.evaluate("Object.keys(GRP).find(function(k){return GRP[k].num==='7731'})")
    alta(g1,'d1','Aula 1');alta(g2,'d2','Aula 2')
    ms=pg.evaluate("Object.keys(MAT).map(function(k){return MAT[k]})")
    ok('se_guardan_dos_materias_iguales_con_su_grupo_y_su_docente',len(ms)==2 and sorted(m['grId'] for m in ms)==sorted([g1,g2]) and sorted(m['docId'] for m in ms)==['d1','d2'])
    ok('dos_grupos_distintos_no_marcan_choque',pg.evaluate("choques().length")==0 and 'choque' not in pg.inner_text('#mChoq').lower())
    tb=pg.inner_text('#mTb')
    ok('la_tabla_muestra_el_grupo_de_cada_materia','Grupo 6851' in tb and 'Grupo 7731' in tb)
    al=pg.evaluate("(function(){var r={};Object.keys(MAT).forEach(function(k){r[MAT[k].grId]=alumnosMat(MAT[k]).map(function(s){return s.nombre.split(' ')[0]}).join()});return r})()")
    ok('cada_materia_solo_tiene_a_los_alumnos_de_su_grupo',al[g1]=='Ana,Beto' and al[g2]=='Carla,Dani')
    of=pg.evaluate("[ofertasGrupo(Object.assign({id:'%s'},GRP['%s'])).length,ofertasGrupo(Object.assign({id:'%s'},GRP['%s'])).length]"%(g1,g1,g2,g2))
    ok('la_reinscripcion_ve_una_oferta_por_grupo',of==[1,1])
    mats=pg.evaluate("(function(){var g=grp('%s'),r=[];Object.keys(MAT).forEach(function(k){var m=MAT[k];if(matGrOk(m,g))r.push(m.docId)});return r})()"%g1)
    ok('la_ficha_del_grupo_solo_incluye_su_materia',mats==['d1'])
    cd=pg.evaluate("calDatos('%s','%s').porGrupo.map(function(x){return x.mats.map(function(y){return y.nom})}).reduce(function(a,b){return a.concat(b)},[])"%(PER,PLAN))
    ok('el_pdf_del_calendario_indica_el_grupo',any('(grupo 6851)' in n for n in cd) and any('(grupo 7731)' in n for n in cd))
    # editar: se conserva el grupo
    pg.evaluate("document.querySelector('#mTb [data-me]').click()");time.sleep(0.4)
    ok('al_editar_se_carga_el_grupo_guardado',pg.input_value('#mGr') in (g1,g2) and pg.input_value('#mGr')==pg.evaluate("MAT[EDM].grId"))
    pg.evaluate("limpiaMat()");ok('limpiar_deja_el_grupo_en_todos',pg.input_value('#mGr')=='')
    # misma clase, mismo grupo, mismo horario: si choca
    alta(g1,'d2','Aula 3')
    ok('mismo_grupo_y_hora_si_marca_choque_de_grupo',any(c['t']=='Grupo' for c in pg.evaluate("choques()")))
    # materia sin grupo (todos) a la misma hora choca con las de grupo
    alta('', 'd1','Aula 9')
    ok('materia_para_todos_los_grupos_choca_con_las_de_grupo',len([c for c in pg.evaluate("choques()") if c['t']=='Grupo'])>=3)
    # si se borra el grupo, la materia vuelve a ser de todos (no se pierde)
    pg.evaluate("DBH.doc('grupos/%s').delete().then(function(){delete GRP['%s']})"%(g2,g2));time.sleep(1)
    mid=pg.evaluate("Object.keys(MAT).find(function(k){return MAT[k].grId==='%s'})"%g2)
    ok('si_se_borra_el_grupo_la_materia_no_se_rompe',pg.evaluate("gruposDeMat(MAT['%s']).length"%mid)==1 and pg.evaluate("grTxt(MAT['%s'])"%mid)=='')
    ok('sin_identificadores_repetidos',pg.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print('ERRORES JS:',errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
