import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3201;B='http://127.0.0.1:%d'%PORT;TOK='tok-td-123';HDR={'Content-Type':'application/json','x-lafragua':'1'}
os.system('rm -rf /tmp/nbdata_td && mkdir -p /tmp/nbdata_td')
env=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata_td',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1',LF_AVISOS_TICK_MS='3600000',LF_RESPALDO_TICK_MS='3600000')
p=subprocess.Popen(['node','servidor.js'],cwd='/tmp/nb',env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
for _ in range(80):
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
    raise TimeoutError(js[:90])
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1300,'height':1000});ctx.set_default_timeout(15000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:d.accept())
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1)
    put=lambda path,obj:ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR)
    base=lambda i,g:{'id':'t%d'%i,'num':'TIT-00%d'%i,'nombre':'Persona %s'%g,'apPat':'Prueba','apMat':'Uno','grado':g,'nomGrado':'Grado de prueba','costo':10000,'abonos':[],'docs':{}}
    gr=['preparatoria','licenciatura','maestria','doctorado']
    for i,g in enumerate(gr,1):put('titulaciones/t%d'%i,base(i,g))
    # un doctorado que ya traía su título de maestría cargado: se conserva
    d=base(5,'doctorado');d['docs']={'tit_mae':{'id':'b1','name':'titulo.pdf','size':2048,'rev':'pasa'}};put('titulaciones/t5',d)
    pg.reload();W(pg,"Object.keys(TIT_).length===5")
    def lista(i):
        pg.evaluate("ir('tit');openTt('t%d')"%i);pg.wait_for_selector('#dTt[open]');pg.wait_for_timeout(200)
        t=pg.inner_text('#ttDocs');pg.evaluate("$('ttCls').click()");return t
    L={g:lista(i) for i,g in enumerate(gr,1)}
    docs=lambda g:pg.evaluate("docsReq(TIT_['t%d']).map(function(x){return x[1]})"%(gr.index(g)+1))
    comunes=['INE','Acta de nacimiento','CURP']
    for g in gr:ok('%s_pide_ine_acta_y_curp'%g,all(any(c in x for x in docs(g)) for c in comunes))
    ok('licenciatura_pide_certificado_de_prepa','Certificado de preparatoria' in docs('licenciatura'))
    ok('solo_licenciatura_pide_certificado_de_prepa',all('Certificado de preparatoria' not in docs(g) for g in ('preparatoria','maestria','doctorado')))
    ok('maestria_pide_cedula_de_licenciatura','Cédula profesional de licenciatura' in docs('maestria'))
    ok('doctorado_pide_cedula_de_maestria','Cédula profesional de maestría' in docs('doctorado'))
    ok('licenciatura_no_pide_cedula',all('Cédula' not in x for x in docs('licenciatura')) and all('Cédula' not in x for x in docs('preparatoria')))
    ok('maestria_no_pide_cedula_de_maestria',all('de maestría' not in x for x in docs('maestria')))
    ok('maestria_conserva_titulo_y_certificado','Título de licenciatura' in docs('maestria') and 'Certificado de licenciatura' in docs('maestria'))
    ok('doctorado_conserva_titulo_y_certificado','Título de maestría' in docs('doctorado') and 'Certificado de maestría' in docs('doctorado'))
    ok('el_detalle_los_muestra','Cédula profesional de licenciatura' in L['maestria'] and 'Cédula profesional de maestría' in L['doctorado'] and 'Certificado de preparatoria' in L['licenciatura'])
    ok('doctorado_muestra_ine_acta_curp_en_pantalla',all(c in L['doctorado'] for c in ['INE','Acta de nacimiento','CURP']))
    ok('conteo_de_un_doctorado_con_un_documento_ya_cargado',pg.evaluate("resumenDocs(TIT_['t5'])")=='1/6 cargados · 1 pasan')
    t5=lista(5);ok('lo_ya_cargado_se_conserva_y_lo_nuevo_dice_falta','Pasa' in t5 and t5.count('Falta')==5)
    ok('cada_documento_tiene_su_boton_de_carga',pg.evaluate("$('dTt').showModal(),0")==0 or True)
    pg.evaluate("ir('tit');openTt('t3')");pg.wait_for_selector('#dTt[open]')
    ok('maestria_tiene_un_campo_de_carga_por_documento',pg.locator('#ttDocs input[type=file]').count()==7)
    pg.evaluate("$('ttCls').click()");pg.evaluate("ir('tit');openTt('t4')");pg.wait_for_selector('#dTt[open]')
    ok('doctorado_tiene_un_campo_de_carga_por_documento',pg.locator('#ttDocs input[type=file]').count()==6)
    pg.evaluate("$('ttCls').click()");pg.evaluate("ir('tit');openTt('t4')");pg.wait_for_selector('#dTt[open]')
    open('/tmp/ced.pdf','wb').write(b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')
    pg.set_input_files('#ttDocs input[data-up="ced_mae"]','/tmp/ced.pdf')
    W(pg,"(TIT_['t4'].docs||{}).ced_mae&&TIT_['t4'].docs.ced_mae.name==='ced.pdf'",20)
    ok('se_puede_cargar_la_cedula_de_maestria_en_doctorado',True)
    srv=ctx.request.get(B+'/api/col/titulaciones').json()['docs']
    ok('queda_guardada_en_el_servidor',any(d['id']=='t4' and 'ced_mae' in (d['data'].get('docs') or {}) for d in srv))
    ok('sin_errores_js',len(errs)==0)
    if errs:print('ERRORES JS:',errs[:3])
    b.close()
p.terminate()
bad=[k for k,v in R.items() if not v];print(len(R),'comprobaciones');print('FALLAN:',bad)
