import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3205;B='http://127.0.0.1:%d'%PORT;TOK='tok-p9-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata45',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata45 && mkdir -p /tmp/nbdata45')
ARCH=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','planes-de-estudio','psicologia_plan2009_9cuatrimestres.json')
p=subprocess.Popen(['node','servidor.js'],cwd='/tmp/nb',env=ENVV,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
for _ in range(60):
    time.sleep(0.25)
    try:urllib.request.urlopen(B+'/salud',timeout=1);break
    except Exception:pass
R={};errs=[]
def ok(n,c):R[n]=bool(c)
def W(pg,js,t=40):
    t0=time.time()
    while time.time()-t0<t:
        try:
            if pg.evaluate(js):return
        except Exception:pass
        time.sleep(0.1)
    raise TimeoutError('espera: '+js[:90])
D=json.load(open(ARCH,encoding='utf-8'));it=D['colecciones']['catalogo']['psicologia2009']['items']
# ---- el archivo en si ----
ok('42_asignaturas',len(it)==42 and len({i['clave'] for i in it})==42 and len({i['nom'] for i in it})==42 and len({i['id'] for i in it})==42)
cu={}
for i in it:cu[i['cuat']]=cu.get(i['cuat'],0)+1
ok('9_cuatrimestres_de_4_o_5',sorted(cu)==list(range(1,10)) and all(4<=v<=5 for v in cu.values()) and sum(cu.values())==42)
cl={i['clave']:i['cuat'] for i in it}
ser={'PSPAE0525':'PSTTE0421','PSPOR0528':'PSPOR0423','PSSEE0636':'PSSEE0530','PSSEE0742':'PSSEE0636'}
ok('la_seriacion_se_respeta',all(cl[k]>cl[v] for k,v in ser.items()))
ok('claves_y_creditos_del_plan',cl['PSTPS0101']==1 and next(i for i in it if i['clave']=='PSTPS0101')['cred']==6.937 and next(i for i in it if i['clave']=='PSTPS0101')['hrs']==111 and next(i for i in it if i['clave']=='PSDEO0102')['cred']==5.312 and next(i for i in it if i['clave']=='PSDEO0102')['hrs']==85)
ok('el_orden_del_plan_original_se_conserva',[i['clave'][-2:] for i in it if i['clave'][:5] in ('PSTPS','PSDEO','PSTLR','PSEST','PSMET','PSBBC')]==['01','02','03','04','05','06'] and [i['clave'] for i in it][:3]==['PSTPS0101','PSDEO0102','PSTLR0103'])
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1100,'height':900});ctx.set_default_timeout(15000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:d.accept())
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=5")
    # el plan anterior de Psicologia con sus materias (como en la plataforma real)
    ant=[{'id':'psi-lp%02d'%i,'cuat':(i-1)//6+1,'clave':'LP%02d'%i,'nom':'Materia anterior %d'%i,'cred':None,'hrs':None,'ct':0,'pdf':0} for i in range(1,8)]
    ctx.request.put(B+'/api/doc/catalogo/psicologia',data=json.dumps({'plan':'Psicología','items':ant}),headers={'Content-Type':'application/json','x-lafragua':'1'})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=5")
    pg.evaluate("ir('esc');etab('P')");pg.wait_for_selector('#pImpJ')
    pg.set_input_files('#pFileJ',ARCH);pg.wait_for_selector('#pJBar:not([hidden])')
    msg=pg.inner_text('#pJMsg') if pg.locator('#pJMsg').count() else ''
    ok('avisa_que_creara_el_plan_nuevo',('42 asignaturas' in msg) and ('Psicología plan 2009' in msg) and ('42 nuevas' in msg))
    pg.click('#pJOk');W(pg,"catItems('Psicología plan 2009').length===42",40)
    time.sleep(1)
    ok('se_crea_el_plan_con_36_colegiaturas',pg.evaluate("PL.some(function(p){return p.k==='Psicología plan 2009'&&p.n===36&&p.col===1300&&p.ins===800&&p.tit===23000})"))
    ok('42_materias_en_9_cuatrimestres',pg.evaluate("(function(){var c={};catItems('Psicología plan 2009').forEach(function(i){c[i.cuat]=(c[i.cuat]||0)+1});return Object.keys(c).length===9&&Object.keys(c).every(function(k){return c[k]>=4&&c[k]<=5})})()"))
    ok('el_plan_anterior_queda_intacto',pg.evaluate("catItems('Psicología').length===7&&catItems('Psicología').every(function(i){return /^Materia anterior/.test(i.nom)})"))
    ok('sin_contenido_aun',pg.evaluate("catItems('Psicología plan 2009').every(function(i){return !i.ct})"))
    g=ctx.request.get(B+'/api/doc/catalogo/psicologia2009').json()['data'] if False else None
    ok('sin_errores_js',len(errs)==0)
    if errs:print('ERRORES JS:',errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
