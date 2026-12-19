import subprocess,time,json,os,urllib.request,datetime
from playwright.sync_api import sync_playwright
import openpyxl
PORT=3229;B='http://127.0.0.1:%d'%PORT;TOK='tok-oc-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata_oc',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata_oc && mkdir -p /tmp/nbdata_oc /tmp/oc_out')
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
PLAN='Maestría en Educación'
try:
  with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1200,'height':900},accept_downloads=True);ctx.set_default_timeout(15000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:(dlg.append(d.message),d.accept()))
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1)
    def put(path,obj):assert ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status==200,path
    PER=pg.evaluate("perAct()");SLUG=pg.evaluate("slug('%s')"%PLAN)
    CAT={'items':[{'id':'k1','nom':'Materia uno','cuat':1},{'id':'k2','nom':'Materia dos','cuat':1},{'id':'k5','nom':'Materia cinco','cuat':3},{'id':'k6','nom':'Materia seis','cuat':3}]}
    put('catalogo/'+SLUG,CAT)
    put('docentes/d1',{'nombre':'DOCENTE UNO'})
    put('grupos/g1',{'num':'6851','plan':PLAN,'per':PER,'cuat':1,'alumnos':[]})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&Object.keys(GRP).length>=1&&Object.keys(DOC).length>=1")
    pg.evaluate("ir('esc');etab('K');renderMat()");pg.wait_for_selector('#mOtro')
    pg.select_option('#mPer',PER);pg.select_option('#mPlan',PLAN);pg.fill('#mCuat','1');pg.dispatch_event('#mCuat','input')
    op=pg.inner_text('#mOtro')
    ok('el_selector_ofrece_asignaturas_de_otros_cuatrimestres',('Materia cinco' in op) and ('Materia seis' in op))
    ok('no_ofrece_las_del_mismo_cuatrimestre',('Materia uno' not in op) and ('Materia dos' not in op))
    pg.select_option('#mOtro',label=[o for o in pg.eval_on_selector_all('#mOtro option','e=>e.map(x=>x.textContent)') if 'Materia cinco' in o][0])
    ok('al_elegirla_se_llena_el_nombre',pg.input_value('#mNomI')=='Materia cinco')
    ok('el_cuatrimestre_destino_no_cambia',pg.input_value('#mCuat')=='1')
    ok('se_explica_que_el_plan_no_cambia','no se modifica' in pg.inner_text('#mOtroNota') and 'cuatrimestre 3' in pg.inner_text('#mOtroNota'))
    pg.select_option('#mDocSel','d1');pg.fill('#mIni','09:00');pg.fill('#mFin','11:00');pg.fill('#mAula','A1')
    pg.click('#mAdd');W(pg,"Object.keys(MAT).length===1");time.sleep(0.4)
    m=pg.evaluate("Object.values(MAT)[0]")
    ok('se_guarda_en_el_cuatrimestre_destino_con_marca_de_origen',m['cuat']==1 and m['deCuat']==3 and m['nom']=='Materia cinco')
    ok('el_plan_de_estudios_no_se_modifica',pg.evaluate("catItems('%s')"%PLAN)==CAT['items'])
    sv=ctx.request.get(B+'/api/doc/catalogo/'+SLUG).json()['data']
    ok('el_catalogo_en_el_servidor_sigue_igual',len(sv['items'])==4 and [i['cuat'] for i in sv['items'] if i['nom']=='Materia cinco']==[3])
    ok('la_tabla_indica_de_que_cuatrimestre_viene','del cuat. 3' in pg.inner_text('#mTb'))
    ok('la_oferta_del_grupo_del_cuatrimestre_1_la_incluye',pg.evaluate("ofertasGrupo(Object.assign({id:'g1'},GRP['g1'])).some(function(k){return MAT[k].nom==='Materia cinco'})"))
    # el calendario del periodo: la materia de cuat 3 sigue proponiendose a un grupo de cuat 3
    put('grupos/g3',{'num':'7000','plan':PLAN,'per':PER,'cuat':3,'alumnos':[]})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&Object.keys(GRP).length>=2&&Object.keys(MAT).length>=1")
    pr=pg.evaluate("calPlanPrecarga(perAct()).nuevas.filter(function(x){return x.d.cuat===3}).map(function(x){return x.d.nom}).sort()")
    ok('el_grupo_de_su_cuatrimestre_original_sigue_viendo_la_asignatura_en_su_plan',pr==['Materia cinco','Materia seis'])
    # editar conserva la marca
    pg.evaluate("ir('esc');etab('K');renderMat()");pg.wait_for_selector('#mTb [data-me]')
    pg.evaluate("document.querySelector('#mTb [data-me]').click()");time.sleep(0.4)
    ok('al_editar_se_muestra_la_asignatura_tomada',pg.input_value('#mNomI')=='Materia cinco' and pg.is_visible('#mOtroNota'))
    pg.fill('#mAula','A9');pg.click('#mAdd');time.sleep(0.6)
    m=pg.evaluate("Object.values(MAT)[0]")
    ok('al_guardar_cambios_se_conserva_la_marca',m['aula']=='A9' and m['deCuat']==3)
    # escribir otro nombre quita la marca
    pg.evaluate("limpiaMat()");pg.fill('#mCuat','1');pg.dispatch_event('#mCuat','input')
    pg.select_option('#mOtro',label=[o for o in pg.eval_on_selector_all('#mOtro option','e=>e.map(x=>x.textContent)') if 'Materia seis' in o][0])
    pg.fill('#mNomI','Materia uno');pg.dispatch_event('#mNomI','input')
    ok('escribir_otro_nombre_quita_la_seleccion',pg.input_value('#mOtro')=='' and pg.is_hidden('#mOtroNota'))
    ok('y_vuelve_a_tomar_su_propio_cuatrimestre',pg.input_value('#mCuat')=='1')
    pg.select_option('#mDocSel','');pg.fill('#mIni','12:00');pg.fill('#mFin','13:00')
    pg.click('#mAdd');W(pg,"Object.keys(MAT).length===2");time.sleep(0.3)
    ok('una_asignatura_propia_no_lleva_marca',[m for m in pg.evaluate("Object.values(MAT)") if m['nom']=='Materia uno'][0].get('deCuat') is None)
    # limpiar
    pg.evaluate("limpiaMat()")
    ok('limpiar_quita_la_seleccion',pg.input_value('#mOtro')=='' and pg.is_hidden('#mOtroNota'))
    # --- panel del docente: el grupo sale por el cuatrimestre del calendario, no por el del plan
    put('docentes/d1',{'nombre':'DOCENTE UNO','asig':[{'plan':PLAN,'per':PER,'cuat':3,'nom':'Materia cinco','ses':7},{'plan':PLAN,'per':PER,'cuat':1,'nom':'Materia uno','ses':7}]})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&DOC.d1&&(DOC.d1.asig||[]).length===2&&Object.keys(MAT).length>=2")
    pg.evaluate("EVDD={materias:[],minimo:3};try{ir('doc')}catch(e){};ROL='docente';miDoc=function(){return 'd1'};renderDm()")
    time.sleep(0.5)
    fl=pg.evaluate("Array.from(document.querySelectorAll('#dmL tbody tr')).map(function(r){return r.innerText.replace(/\\s+/g,' ')})")
    fc=[f for f in fl if f.startswith('Materia cinco')]
    ok('el_panel_del_docente_muestra_la_asignatura_tomada_con_su_grupo',len(fc)==1 and 'Grupo 6851' in fc[0] and 'Sin grupo' not in fc[0])
    ok('y_con_el_cuatrimestre_del_calendario',len(fc)==1 and 'cuatrimestre 1' in fc[0])
    ok('el_docente_ve_el_boton_de_calificaciones_y_la_lista',len(fc)==1 and 'Calificaciones' in fc[0] and 'Lista (PDF)' in fc[0])
    pg.evaluate("ROL='admin';ir('esc');etab('K');renderMat()");pg.wait_for_selector('#mXls')
    # --- Excel: plantilla con hoja del plan
    pg.click('#mXls');pg.wait_for_selector('#dHp[open]');pg.select_option('#hpPer',PER);pg.select_option('#hpPlan',PLAN);pg.select_option('#hpModo','t')
    with pg.expect_download() as dl:pg.click('#hpOk')
    path='/tmp/oc_out/pl.xlsx';dl.value.save_as(path);pg.click('#hpCan')
    wb=openpyxl.load_workbook(path)
    hp=[[c.value for c in r] for r in wb['Plan de estudios'].iter_rows(min_row=2)]
    ok('la_plantilla_trae_una_hoja_con_el_plan_completo',any(r[2]=='Materia seis' and r[1]==3 for r in hp) and any(r[2]=='Materia uno' and r[1]==1 for r in hp))
    ok('la_asignatura_tomada_se_marca_en_la_plantilla',any(r[3]=='Materia cinco' and r[1] and r[2]==1 and r[12] and 'Tomada del cuatrimestre 3' in r[12] for r in [[c.value for c in x] for x in wb['Horarios'].iter_rows(min_row=2)]))
    # --- Excel: nuevo renglon con asignatura de otro cuatrimestre
    w=wb['Horarios']
    r=[i for i in range(2,w.max_row+1) if w.cell(i,4).value is None][0]
    for c,v in enumerate([PER,PLAN,1,'Materia seis',None,'DOCENTE UNO',2,datetime.time(15,0),datetime.time(17,0),'B2',None],1):w.cell(r,c).value=v
    wb.save('/tmp/oc_out/imp.xlsx')
    pg.set_input_files('#mXf','/tmp/oc_out/imp.xlsx');pg.wait_for_selector('#dHx[open]')
    av=pg.evaluate("HXPLAN.res.filas.filter(function(o){return o.nom==='Materia seis'&&o.cuat===1})[0]")
    ok('el_importador_detecta_que_viene_de_otro_cuatrimestre',av and av['nuevo'] and av['d'].get('deCuat')==3 and any('solo para este periodo' in a for a in av['avisos']))
    pg.click('#hxOk');W(pg,"!document.getElementById('dHx').open&&Object.values(MAT).some(function(m){return m.nom==='Materia seis'})")
    m6=pg.evaluate("Object.values(MAT).filter(function(m){return m.nom==='Materia seis'})[0]")
    ok('se_importa_en_el_cuatrimestre_destino_con_marca',m6['cuat']==1 and m6['deCuat']==3 and m6['docId']=='d1' and m6['bl']==2)
    ok('el_plan_sigue_intacto_tras_importar',pg.evaluate("catItems('%s').length"%PLAN)==4)
    # una asignatura inexistente en el plan solo avisa
    wb2=openpyxl.load_workbook(path);w=wb2['Horarios'];r=[i for i in range(2,w.max_row+1) if w.cell(i,4).value is None][0]
    for c,v in enumerate([PER,PLAN,1,'Materia inventada',None,'DOCENTE UNO',1,datetime.time(18,0),datetime.time(19,0),'B3',None],1):w.cell(r,c).value=v
    wb2.save('/tmp/oc_out/imp2.xlsx')
    pg.set_input_files('#mXf','/tmp/oc_out/imp2.xlsx');pg.wait_for_selector('#dHx[open]')
    av=pg.evaluate("HXPLAN.res.filas.filter(function(o){return o.nom==='Materia inventada'})[0]")
    ok('una_asignatura_fuera_del_plan_no_lleva_marca_y_avisa',av and av['d'].get('deCuat') is None and any('no está en el plan' in a for a in av['avisos']))
    pg.click('#hxCan')
    ok('sin_errores_de_javascript',not errs)
    b.close()
finally:
    p.terminate()
print(json.dumps(R,indent=1,ensure_ascii=False))
print('TOTAL',len(R),'FALLAN',[k for k,v in R.items() if not v],errs[:3])
