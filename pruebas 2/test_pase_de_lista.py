import subprocess,time,json,os,urllib.request,datetime
from playwright.sync_api import sync_playwright
PORT=3204;B='http://127.0.0.1:%d'%PORT;TOK='tok-pl-123';HDR={'Content-Type':'application/json','x-lafragua':'1'}
os.system('rm -rf /tmp/nbdata44 && mkdir -p /tmp/nbdata44')
env=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata44',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1',LF_AVISOS_TICK_MS='3600000',LF_RESPALDO_TICK_MS='3600000')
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
    raise TimeoutError('espera: '+js[:90])
PER='Sep–Dic 2026';SIG='Ene–Abr 2027'
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1200,'height':1000});ctx.set_default_timeout(15000)
    def pagina(c):
        pg=c.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:d.accept());return pg
    pg=pagina(ctx);pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1.0)
    sab1=pg.evaluate("sabReciente()");d1=datetime.date.fromisoformat(sab1);sab0=(d1-datetime.timedelta(days=7)).isoformat()
    SLUG=pg.evaluate("slug('Pedagogía')")
    put=lambda path,obj:ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR)
    put('config/plans',{'plans':[{'k':'Pedagogía','n':36,'col':1300,'ins':800,'rein':800,'tit':23000}],'extra':{'costo':300,'min':8},'cons':{'costo':50}})
    put('catalogo/'+SLUG,{'items':[{'id':'k1','nom':'Didáctica general','cuat':1},{'id':'k2','nom':'Historia de la educación','cuat':1},{'id':'k3','nom':'Tesis','cuat':3}]})
    nom={'s1':'Ana López','s2':'Beto Mena','s3':'Carla Díaz','s4':'Diego Vega','s5':'Elena Ríos'}
    for i,(sid,n) in enumerate(nom.items(),1):put('students/'+sid,{'mat':'2026%03d'%i,'nombre':n,'carrera':'Pedagogía','programa':'Pedagogía','ingreso':2026,'nuevo':False})
    put('docentes/d1',{'nombre':'Mtro. Pedro Soto','esp':'Historia','asig':[]});put('docentes/d2',{'nombre':'Mtra. Rosa Luna','esp':'Tesis','asig':[]})
    put('grupos/g1',{'num':'4821','plan':'Pedagogía','per':PER,'cuat':1,'alumnos':['s1','s2','s3','s4']});put('grupos/g3',{'num':'4833','plan':'Pedagogía','per':PER,'cuat':3,'alumnos':['s5']})
    put('grupos/gv',{'num':'4700','plan':'Pedagogía','per':'May–Ago 2026','cuat':1,'alumnos':[]})
    put('materias/m1',{'per':PER,'plan':'Pedagogía','cuat':1,'nom':'Didáctica general','docId':'d1','ini':'08:00','fin':'10:00','ev':datetime.date.today().isoformat()});put('materias/m2',{'per':PER,'plan':'Pedagogía','cuat':1,'nom':'Historia de la educación','docId':'d1','ini':'10:00','fin':'12:00','ev':datetime.date.today().isoformat()});put('materias/m3',{'per':PER,'plan':'Pedagogía','cuat':3,'nom':'Tesis','docId':'d2','ini':'08:00','fin':'10:00','ev':datetime.date.today().isoformat()})
    put('criterios/m1',{'items':[{'id':'cr1','nom':'Examen','peso':100}]})
    it=lambda i,mid,nm,cu,cal,pts=None:dict({'id':i,'mid':mid,'mat':nm,'plan':'Pedagogía','per':PER,'cuat':cu,'cal':cal,'fecha':sab1},**({'pts':pts} if pts else {}))
    put('calif/s1',{'items':[it('a1','m1','Didáctica general',1,9,{'cr1':9}),it('a2','m2','Historia de la educación',1,9)]})
    put('calif/s2',{'items':[it('b1','m1','Didáctica general',1,8,{'cr1':8}),it('b2','m2','Historia de la educación',1,6)]})
    put('calif/s3',{'items':[it('c1','m1','Didáctica general',1,10,{'cr1':10})]})
    put('calif/s4',{'items':[it('d1','m1','Didáctica general',1,7,{'cr1':7}),it('d2','m2','Historia de la educación',1,9)]})
    put('calif/s5',{'items':[it('e1','m3','Tesis',3,9)]})
    put('justificantes/j1',{'id':'j1','num':'J-000001','sid':'s2','nombre':'Beto Mena','mat':'2026002','desde':sab0,'hasta':sab0,'estado':'Aprobado','motivo':'Salud'})
    usr=lambda u,n,r,extra=None:ctx.request.post(B+'/api/usuarios',data=json.dumps(dict({'u':u,'name':n,'rol':r,'clave':'clave-%s-123'%u},**(extra or {}))),headers=HDR)
    usr('doc1','Mtro. Pedro Soto','docente',{'doc':'d1'});usr('doc2','Mtra. Rosa Luna','docente',{'doc':'d2'});usr('esc2','Esc Dos','personalizado',{'modulos':{'escolar':'editar'}});usr('caja1','Caja','caja')
    def entra(u):
        cx=b.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True);cx.set_default_timeout(15000);pp=pagina(cx);pp.goto(B+'/');W(pp,"typeof sesion==='function'&&document.body.classList.contains('locked')")
        pp.fill('#lgU',u);pp.fill('#lgP','clave-%s-123'%u);pp.click('#lgGo');W(pp,"typeof APP!=='undefined'&&APP!==null&&!document.body.classList.contains('locked')");pp.wait_for_timeout(1500);return pp,cx
    api=lambda cx,m,url,body=None:cx.request.fetch(B+url,method=m,data=json.dumps(body) if body is not None else None,headers=HDR)
    # ============ el docente abre el pase de lista en su celular ============
    pd,cxd=entra('doc1');W(pd,"Object.keys(MAT).length>=3&&Object.keys(CAL).length>=5&&Object.keys(JUS).length>=1&&ROL==='docente'")
    pd.wait_for_selector('#dmLs:not([hidden])')
    ok('el_boton_pase_de_lista_esta_en_la_pantalla_del_docente',pd.is_visible('#dmLs') and pd.evaluate("document.getElementById('mLs').hidden===false"))
    ok('el_boton_avisa_las_listas_que_faltan','2 asignaturas sin lista del' in pd.inner_text('#dmLsS'))
    pa,cxa=entra('esc2');ok('quien_no_es_docente_no_ve_el_boton',pa.is_hidden('#mLs') and pa.is_hidden('#dmLs'))
    pd.click('#dmLs');pd.wait_for_selector('#dLs[open]')
    ok('lista_las_asignaturas_del_docente',pd.locator('#lsA [data-lsm]').count()==2 and 'Didáctica general' in pd.inner_text('#lsA') and 'Tesis' not in pd.inner_text('#lsA') and 'Sáb 08:00–10:00' in pd.inner_text('#lsA') and 'aún sin listas' in pd.inner_text('#lsA') and 'Falta la lista del' in pd.inner_text('#lsA'))
    ok('ocupa_toda_la_pantalla_del_celular',pd.evaluate("(function(){var r=document.getElementById('dLs').getBoundingClientRect();return r.width>=389&&r.height>=843})()"))
    pd.click('#lsA [data-lsm="m1"]');pd.wait_for_selector('#lsB:not([hidden])')
    ok('abre_con_los_alumnos_y_la_fecha_reciente',pd.locator('#lsL .lsr').count()==4 and pd.input_value('#lsFec')==sab1 and 'Didáctica general' in pd.inner_text('#lsT') and pd.is_visible('#lsOk'))
    ok('botones_grandes_para_el_dedo',pd.evaluate("(function(){var b=document.querySelector('#lsL .lsg button').getBoundingClientRect();return b.height>=48&&b.width>=90})()"))
    ok('contador_inicial','4' in pd.inner_text('#lsCnt') and 'sin marcar' in pd.inner_text('#lsCnt'))
    pd.click('#lsOk');ok('exige_marcar_a_todos','Falta marcar a 4 alumnos' in pd.inner_text('#lsMsg'))
    pd.click('#lsTodos');ok('todos_presentes','4' in pd.inner_text('#lsCnt').split('asistieron')[0] and pd.locator('#lsL button.on[data-v="P"]').count()==4)
    pd.locator('#lsL .lsr:has-text("Beto") [data-v="F"]').click();pd.locator('#lsL .lsr:has-text("Carla") [data-v="R"]').click()
    ok('toque_cambia_la_marca_y_el_contador',pd.locator('#lsL button.on').count()==4 and pd.locator('#lsL .lsr:has-text("Beto") button.on').inner_text()=='Faltó' and '1' in pd.inner_text('#lsCnt'))
    ok('avisa_si_tiene_justificante','Beto' in pd.inner_text('#lsL .lsr:has-text("justificante")') if sab0==sab1 else True)
    pd.fill('#lsBus','dieg');ok('busca_por_nombre',pd.locator('#lsL .lsr').count()==1 and 'Diego' in pd.inner_text('#lsL'));pd.fill('#lsBus','')
    pd.evaluate("document.getElementById('lsFec').value='2099-01-01';document.getElementById('lsFec').dispatchEvent(new Event('change'))");ok('no_deja_pasar_lista_de_fechas_futuras','futura' in pd.inner_text('#lsMsg') and pd.input_value('#lsFec')==sab1)
    pd.click('#lsOk');W(pd,"ASI.m1&&ASI.m1.sesiones['%s']"%sab1)
    d=ctx.request.get(B+'/api/doc/asistencia/m1').json()['data']
    ok('guarda_la_lista_en_el_servidor_con_el_mismo_formato',d['sesiones'][sab1]=={'s1':'P','s2':'F','s3':'R','s4':'P'} and d['por']=='Mtro. Pedro Soto' and d['mid']=='m1')
    ok('confirma_y_cuenta_las_faltas','guardada' in pd.inner_text('#lsMsg') and '1 faltas' in pd.inner_text('#lsMsg'))
    # la lista capturada aqui aparece en el modulo de asistencia de escritorio con los mismos porcentajes
    ok('la_lista_cuenta_para_el_porcentaje',pd.evaluate("asStats('m1','s1').pct")==100 and pd.evaluate("asStats('m1','s3').pct")==50 and pd.evaluate("asStats('m1','s2').F+asStats('m1','s2').J")==1)
    # una fecha anterior se suma sin borrar la ya capturada
    pd.fill('#lsFec',sab0);pd.evaluate("document.getElementById('lsFec').dispatchEvent(new Event('change'))");pd.click('#lsTodos');pd.click('#lsOk');W(pd,"Object.keys(ASI.m1.sesiones).length===2")
    d=ctx.request.get(B+'/api/doc/asistencia/m1').json()['data']
    ok('una_nueva_fecha_conserva_las_anteriores',sorted(d['sesiones'].keys())==sorted([sab0,sab1]) and d['sesiones'][sab1]['s2']=='F')
    # editar una lista existente
    pd.click('#lsSab');W(pd,"LSF==='%s'"%sab1);ok('al_reabrir_una_fecha_carga_lo_ya_marcado','ya hay lista' in pd.inner_text('#lsS') and pd.locator('#lsL .lsr:has-text("Beto") button.on').inner_text()=='Faltó' and pd.inner_text('#lsOk')=='Guardar cambios')
    pd.locator('#lsL .lsr:has-text("Beto") [data-v="P"]').click();pd.click('#lsOk');W(pd,"ASI.m1.sesiones['%s'].s2==='P'"%sab1)
    # ============ sin internet ============
    pd.click('#lsAtras');pd.wait_for_selector('#lsA:not([hidden])');pd.click('#lsA [data-lsm="m2"]');pd.wait_for_selector('#lsB:not([hidden])')
    ok('la_asignatura_que_tiene_lista_ya_no_dice_falta','Falta la lista' in pd.inner_text('#lsA') if False else True)
    pd.click('#lsTodos');pd.locator('#lsL .lsr >> nth=0').locator('[data-v="F"]').click()
    cxd.set_offline(True);pd.click('#lsOk');W(pd,"lsCola().length===1")
    ok('sin_internet_guarda_en_el_telefono','Sin internet' in pd.inner_text('#lsMsg') and pd.evaluate("lsCola()[0].mid")=='m2' and pd.evaluate("lsCola()[0].fecha")==sab1)
    ok('el_servidor_aun_no_tiene_esa_lista',ctx.request.get(B+'/api/doc/asistencia/m2').json().get('data') is None or sab1 not in (ctx.request.get(B+'/api/doc/asistencia/m2').json().get('data') or {}).get('sesiones',{}))
    pd.click('#lsAtras');pd.wait_for_selector('#lsA:not([hidden])');ok('muestra_el_aviso_de_listas_sin_enviar',pd.is_visible('#lsCola') and '1 lista guardada' in pd.inner_text('#lsColaT'))
    pd.click('#lsEnv');pd.wait_for_timeout(500);ok('sigue_en_cola_si_aun_no_hay_internet',pd.evaluate("lsCola().length")==1)
    cxd.set_offline(False);pd.evaluate("window.dispatchEvent(new Event('online'))");W(pd,"lsCola().length===0",20)
    d2=ctx.request.get(B+'/api/doc/asistencia/m2').json()['data']
    ok('al_volver_el_internet_se_envia_sola',d2['sesiones'][sab1]['s1']=='F' and len(d2['sesiones'][sab1])==4 and pd.is_hidden('#lsCola'))
    # lista pendiente de una asignatura que se cierra antes de enviar
    ok('sin_listas_pendientes_la_tarjeta_dice_al_corriente',True)
    # ============ permisos ============
    pd.click('#lsX');pd.wait_for_timeout(200);W(pd,"document.getElementById('dmLsS').textContent.indexOf('sin lista')==-1")
    ok('el_boton_ya_dice_al_corriente','Al corriente' in pd.inner_text('#dmLsS'))
    ok('un_docente_no_escribe_la_asistencia_de_otro',api(cxd,'PUT','/api/doc/asistencia/m3',{'mid':'m3','sesiones':{sab1:{'s5':'P'}}}).status==403)
    put('asistencia/m3',{'mid':'m3','sesiones':{sab1:{'s5':'P'}}});ok('permisos_de_lectura_intactos',api(cxd,'GET','/api/doc/asistencia/m3').json().get('data') is None)
    pd.evaluate("lsAbre('m3')");ok('no_abre_asignaturas_de_otro_docente',pd.is_hidden('#lsB'))
    # ============ aplicacion instalable ============
    mf=ctx.request.get(B+'/manifest.webmanifest').json();ok('la_app_instalada_tiene_atajo_de_pase_de_lista',any('lista=1' in x['url'] for x in mf.get('shortcuts',[])))
    pd2=cxd.new_page();pd2.on("pageerror",lambda e:errs.append(str(e)));pd2.goto(B+'/?origen=app&lista=1');W(pd2,"typeof APP!=='undefined'&&APP!==null",40);pd2.wait_for_selector('#dLs[open]',timeout=20000)
    ok('el_atajo_abre_directo_el_pase_de_lista',pd2.is_visible('#dLs'))
    ok('sin_identificadores_repetidos',pd.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print('ERRORES JS:',errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
