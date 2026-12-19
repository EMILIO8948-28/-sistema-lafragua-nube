import subprocess,time,json,os,urllib.request,io,zipfile
from playwright.sync_api import sync_playwright
import openpyxl
PORT=3228;B='http://127.0.0.1:%d'%PORT;TOK='tok-hx-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata_hx',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata_hx && mkdir -p /tmp/nbdata_hx /tmp/hx_out')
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
PLAN='Maestría en Educación';SL='maestria-en-educacion'
try:
  with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1200,'height':900},accept_downloads=True);ctx.set_default_timeout(15000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:(dlg.append(d.message),d.accept()))
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1)
    def put(path,obj):assert ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status==200,path
    PER=pg.evaluate("perAct()")
    SLUG=pg.evaluate("(function(){return slug('%s')})()"%PLAN)
    put('docentes/d1',{'nombre':'DOCENTE UNO','grado':'Mtro.'});put('docentes/d2',{'nombre':'DOCENTE DOS','grado':'Mtra.'})
    put('catalogo/'+SLUG,{'items':[{'id':'k1','nom':'Materia uno','cuat':1},{'id':'k2','nom':'Materia dos','cuat':1},{'id':'k3','nom':'Materia tres','cuat':1},{'id':'k4','nom':'Materia cuatro','cuat':2}]})
    put('grupos/g1',{'num':'6851','plan':PLAN,'per':PER,'cuat':1,'alumnos':[]})
    put('materias/m_exist',{'per':PER,'plan':PLAN,'cuat':1,'nom':'Materia tres','docId':'d1','dias':['Sáb'],'ini':'09:00','fin':'11:00','aula':'A1','ev':''})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&Object.keys(GRP).length>=1&&Object.keys(DOC).length>=2&&Object.keys(MAT).length>=1")
    pg.evaluate("ir('esc');etab('K');renderMat()");pg.wait_for_selector('#mXls')
    ok('los_botones_de_excel_son_visibles_para_el_admin',pg.is_visible('#mXls') and pg.is_visible('#mXin'))
    # --- descargar plantilla
    pg.click('#mXls');pg.wait_for_selector('#dHp[open]')
    pg.select_option('#hpPer',PER);pg.select_option('#hpPlan',PLAN)
    ok('con_grupos_en_el_periodo_ofrece_solo_cuatrimestres_con_grupo',pg.input_value('#hpModo')=='g')
    with pg.expect_download() as dl:pg.click('#hpOk')
    d=dl.value;path='/tmp/hx_out/plantilla.xlsx';d.save_as(path)
    ok('el_archivo_se_llama_plantilla_horarios',d.suggested_filename.startswith('plantilla-horarios-') and d.suggested_filename.endswith('.xlsx'))
    wb=openpyxl.load_workbook(path)
    ok('trae_las_hojas_Horarios_Docentes_Plan_Instrucciones',wb.sheetnames==['Horarios','Docentes','Plan de estudios','Instrucciones'])
    ws=wb['Horarios'];cab=[c.value for c in ws[1]]
    ok('las_columnas_son_las_esperadas',cab[:11]==['Periodo','Plan de estudios','Cuatrimestre','Asignatura','Grupo (opcional)','Docente','Bloque (1 o 2)','Hora de inicio','Hora de fin','Aula','Fecha de evaluación'])
    filas=[[c.value for c in r] for r in ws.iter_rows(min_row=2)]
    nom=[f[3] for f in filas if f[3]]
    ok('solo_incluye_el_cuatrimestre_con_grupo',sorted(nom)==['Materia dos','Materia tres','Materia uno'])
    ex=[f for f in filas if f[3]=='Materia tres'][0]
    ok('lo_ya_capturado_viene_precargado_con_su_id',ex[5]=='DOCENTE UNO' and ex[13]=='m_exist' and ex[7] is not None)
    ok('trae_periodo_plan_y_cuatrimestre_precargados',all(f[0]==PER and f[1]==PLAN and f[2]==1 for f in filas if f[3]))
    dv=ws.data_validations.dataValidation
    tipos=sorted(v.type for v in dv)
    ok('tiene_listas_desplegables_de_docente_y_bloque',tipos.count('list')>=2)
    ok('valida_horas_y_fechas',('time' in tipos) and ('date' in tipos))
    ok('hay_formato_condicional_rojo',len(ws.conditional_formatting)>=1)
    ws_d=wb['Docentes'];nd=[r[0].value for r in ws_d.iter_rows(min_row=2) if r[0].value]
    ok('la_hoja_docentes_lista_a_los_docentes',nd==['DOCENTE DOS','DOCENTE UNO'] or sorted(nd)==['DOCENTE DOS','DOCENTE UNO'])
    ok('la_hoja_de_instrucciones_tiene_texto',sum(1 for r in wb['Instrucciones'].iter_rows() if r[0].value)>=8)
    avisos=[c.value for c in ws['L'] if isinstance(c.value,str) and c.value.startswith('=')]
    ok('la_columna_aviso_tiene_formula_de_choques',len(avisos)>=3 and 'SUMPRODUCT' in avisos[0].upper())
    # modo todos los cuatrimestres
    pg.select_option('#hpModo','t')
    with pg.expect_download() as dl2:pg.click('#hpOk')
    dl2.value.save_as('/tmp/hx_out/todos.xlsx')
    w2=openpyxl.load_workbook('/tmp/hx_out/todos.xlsx')['Horarios']
    ok('modo_todos_incluye_el_cuatrimestre_2',any(r[3].value=='Materia cuatro' for r in w2.iter_rows(min_row=2)))
    pg.click('#hpCan')
    # --- LibreOffice: el aviso calcula y detecta choque
    wbm=openpyxl.load_workbook(path);w=wbm['Horarios']
    rows={w.cell(r,4).value:r for r in range(2,w.max_row+1) if w.cell(r,4).value}
    import datetime
    for nm,(ini,fin) in {'Materia uno':('10:00','12:00'),'Materia dos':('13:00','14:00')}.items():
        r=rows[nm];w.cell(r,6).value='DOCENTE UNO'
        h,m=map(int,ini.split(':'));w.cell(r,8).value=datetime.time(h,m);h,m=map(int,fin.split(':'));w.cell(r,9).value=datetime.time(h,m)
    wbm.save('/tmp/hx_out/choque.xlsx')
    os.system('cd /tmp/hx_out && rm -rf lo && timeout 120 soffice --headless --convert-to csv:"Text - txt - csv (StarCalc)":44,34,76,1,,0,false,true,false,false,false,1 --outdir lo choque.xlsx >/dev/null 2>&1')
    try:
        import csv,glob
        f=sorted(glob.glob('/tmp/hx_out/lo/*.csv'))[0];rr=list(csv.reader(open(f,encoding='utf-8')))
        av={r[3]:r[11] for r in rr[1:] if len(r)>11 and r[3]}
        ok('el_aviso_de_excel_marca_el_choque_de_docente',('hoque' in av.get('Materia uno','')) and 'hoque' not in av.get('Materia dos','x') and av.get('Materia dos','')=='' )
    except Exception as e:
        print('LO',e);ok('el_aviso_de_excel_marca_el_choque_de_docente',False)
    # --- importar archivo válido
    wb3=openpyxl.load_workbook(path);w=wb3['Horarios']
    rows={w.cell(r,4).value:r for r in range(2,w.max_row+1) if w.cell(r,4).value}
    def fila(nm,doc,ini,fin,aula,ev,bl=None):
        r=rows[nm];w.cell(r,6).value=doc;w.cell(r,7).value=bl
        h,m=map(int,ini.split(':'));w.cell(r,8).value=datetime.time(h,m);h,m=map(int,fin.split(':'));w.cell(r,9).value=datetime.time(h,m)
        w.cell(r,10).value=aula;w.cell(r,11).value=datetime.date(2026,12,12)
    fila('Materia uno','DOCENTE UNO','13:00','15:00','A2',None,1)
    fila('Materia dos','DOCENTE DOS','13:00','15:00','A3',None,2)
    r=rows['Materia tres'];w.cell(r,11).value=datetime.date(2026,12,12)
    wb3.save('/tmp/hx_out/bueno.xlsx')
    pg.set_input_files('#mXf','/tmp/hx_out/bueno.xlsx');pg.wait_for_selector('#dHx[open]')
    res=pg.evaluate("HXPLAN.res.resumen")
    ok('vista_previa_cuenta_2_nuevas_1_actualizada',res['nuevas']==2 and res['actualizadas']==1 and res['errores']==0)
    ok('el_boton_indica_cuantos_renglones_importa','3' in pg.inner_text('#hxOk'))
    pg.click('#hxOk');W(pg,"!document.getElementById('dHx').open&&Object.keys(MAT).length===3")
    ms=pg.evaluate("MAT");mu=[m for m in ms.values() if m['nom']=='Materia uno'][0]
    ok('se_guardan_docente_hora_aula_y_bloque',mu['docId']=='d1' and mu['ini']=='13:00' and mu['fin']=='15:00' and mu['aula']=='A2' and mu['bl']==1 and mu['dias']==['Sáb'])
    ok('se_guarda_la_fecha_de_evaluacion',all(m['ev']=='2026-12-12' for m in ms.values() if m['nom'] in('Materia tres','Materia uno')) or mu['ev']=='2026-12-12')
    me=ms['m_exist']
    ok('la_materia_existente_se_actualiza_no_se_duplica',me['ev']=='2026-12-12' and me['ini']=='09:00' and me['docId']=='d1' and len([1 for m in ms.values() if m['nom']=='Materia tres'])==1)
    sv=ctx.request.get(B+'/api/doc/materias/m_exist').json()
    ok('queda_guardado_en_el_servidor',sv.get('data',{}).get('ev')=='2026-12-12')
    # --- reimportar: no cambia nada
    pg.set_input_files('#mXf','/tmp/hx_out/bueno.xlsx');pg.wait_for_selector('#dHx[open]')
    # el archivo ya no tiene IDs de las nuevas; se empatan por periodo/plan/cuat/nombre
    res=pg.evaluate("HXPLAN.res.resumen")
    ok('reimportar_el_mismo_archivo_no_duplica',res['nuevas']==0 and res['errores']==0 and Object.keys(ms).__len__()==3 if False else (res['nuevas']==0 and res['errores']==0 and pg.evaluate("Object.keys(MAT).length")==3))
    ok('reimportar_no_trae_cambios',res['actualizadas']==0 and res['sinCambios']>=3)
    pg.click('#hxCan')
    # --- choque de docente bloquea
    wb4=openpyxl.load_workbook(path);w=wb4['Horarios']
    rows={w.cell(r,4).value:r for r in range(2,w.max_row+1) if w.cell(r,4).value}
    # Materia uno y Materia dos con DOCENTE DOS mismo horario y bloque compatible; Materia tres (d1) sin cambios
    for nm,bl in (('Materia uno',1),('Materia dos',1)):
        r=rows[nm];w.cell(r,6).value='DOCENTE DOS';w.cell(r,7).value=bl;w.cell(r,8).value=datetime.time(16,0);w.cell(r,9).value=datetime.time(18,0)
    wb4.save('/tmp/hx_out/choque_import.xlsx')
    pg.set_input_files('#mXf','/tmp/hx_out/choque_import.xlsx');pg.wait_for_selector('#dHx[open]')
    res=pg.evaluate("HXPLAN.res.resumen");er=pg.evaluate("HXPLAN.res.filas.filter(function(o){return o.errores.length}).map(function(o){return o.errores.join(' ')})")
    ok('dos_materias_del_mismo_docente_a_la_misma_hora_se_bloquean',res['choques']>=2 and all('Choque de docente' in e for e in er))
    tx=pg.inner_text('#hxTb')
    ok('la_vista_previa_explica_el_choque',"Choque de docente" in tx and 'DOCENTE DOS' in tx)
    n0=pg.evaluate("Object.keys(MAT).length");mu0=pg.evaluate("JSON.stringify(Object.values(MAT).map(function(m){return m.docId+m.ini}).sort())")
    btn=pg.is_disabled('#hxOk')
    pg.click('#hxCan')
    ok('con_choque_no_se_importa_nada_de_esos_renglones',pg.evaluate("JSON.stringify(Object.values(MAT).map(function(m){return m.docId+m.ini}).sort())")==mu0 and pg.evaluate("Object.keys(MAT).length")==n0)
    # mismo docente y hora pero en bloques distintos: no choca
    wbb=openpyxl.load_workbook(path);w=wbb['Horarios']
    rows={w.cell(r,4).value:r for r in range(2,w.max_row+1) if w.cell(r,4).value}
    for nm,bl in (('Materia uno',1),('Materia dos',2)):
        r=rows[nm];w.cell(r,6).value='DOCENTE DOS';w.cell(r,7).value=bl;w.cell(r,8).value=datetime.time(16,0);w.cell(r,9).value=datetime.time(18,0)
    wbb.save('/tmp/hx_out/bloques.xlsx')
    pg.set_input_files('#mXf','/tmp/hx_out/bloques.xlsx');pg.wait_for_selector('#dHx[open]')
    ok('mismo_docente_y_hora_en_bloques_distintos_no_choca',pg.evaluate("HXPLAN.res.resumen.choques")==0 and pg.evaluate("HXPLAN.res.resumen.errores")==0)
    pg.click('#hxCan')
    # choque contra materia ya guardada (Materia tres d1 09-11): Materia dos pasa a d1 10:00-12:00
    wb5=openpyxl.load_workbook(path);w=wb5['Horarios']
    rows={w.cell(r,4).value:r for r in range(2,w.max_row+1) if w.cell(r,4).value}
    r=rows['Materia dos'];w.cell(r,6).value='DOCENTE UNO';w.cell(r,8).value=datetime.time(10,0);w.cell(r,9).value=datetime.time(12,0)
    wb5.save('/tmp/hx_out/choque_guardada.xlsx')
    pg.set_input_files('#mXf','/tmp/hx_out/choque_guardada.xlsx');pg.wait_for_selector('#dHx[open]')
    er=pg.evaluate("HXPLAN.res.filas.filter(function(o){return o.errores.length&&o.nom==='Materia dos'}).length")
    ok('choque_con_una_materia_ya_guardada_bloquea_el_renglon_nuevo',er==1)
    pg.click('#hxCan')
    # --- errores de captura
    wb6=openpyxl.load_workbook(path);w=wb6['Horarios']
    rows={w.cell(r,4).value:r for r in range(2,w.max_row+1) if w.cell(r,4).value}
    w.cell(rows['Materia uno'],6).value='NO EXISTE'
    r=rows['Materia dos'];w.cell(r,8).value=datetime.time(12,0);w.cell(r,9).value=datetime.time(10,0)
    r=rows['Materia tres'];w.cell(r,7).value=3
    wb6.save('/tmp/hx_out/errores.xlsx')
    pg.set_input_files('#mXf','/tmp/hx_out/errores.xlsx');pg.wait_for_selector('#dHx[open]')
    er=pg.evaluate("HXPLAN.res.filas.map(function(o){return o.nom+'|'+o.errores.join(' ')})")
    ok('docente_inexistente_es_error',any(e.startswith('Materia uno|') and 'no está registrado' in e for e in er))
    ok('hora_fin_anterior_es_error',any(e.startswith('Materia dos|') and 'posterior' in e for e in er))
    ok('bloque_invalido_es_error',any(e.startswith('Materia tres|') and 'bloque' in e for e in er))
    pg.click('#hxCan')
    # archivo ajeno
    wb7=openpyxl.Workbook();wb7.active.append(['a','b']);wb7.active.append(['c','d']);wb7.save('/tmp/hx_out/ajeno.xlsx')
    pg.set_input_files('#mXf','/tmp/hx_out/ajeno.xlsx');W(pg,"document.getElementById('mPreMsg').textContent.length>5")
    ok('un_archivo_ajeno_se_rechaza_con_mensaje',not pg.evaluate("document.getElementById('dHx').open") and 'plantilla' in pg.inner_text('#mPreMsg'))
    # renglon de otro periodo/plan inexistente
    wb8=openpyxl.load_workbook(path);w=wb8['Horarios'];rows={w.cell(r,4).value:r for r in range(2,w.max_row+1) if w.cell(r,4).value}
    w.cell(rows['Materia uno'],1).value='Sep–Dic 1999';w.cell(rows['Materia dos'],2).value='Plan fantasma'
    wb8.save('/tmp/hx_out/malperiodo.xlsx')
    pg.set_input_files('#mXf','/tmp/hx_out/malperiodo.xlsx');pg.wait_for_selector('#dHx[open]')
    er=pg.evaluate("HXPLAN.res.filas.map(function(o){return o.nom+'|'+o.errores.join(' ')})")
    ok('periodo_o_plan_invalidos_son_error',any('no es válido' in e for e in er if e.startswith('Materia uno')) and any('no existe' in e for e in er if e.startswith('Materia dos')))
    pg.click('#hxCan')
    # --- docente en vacio: se omite renglon nuevo sin datos
    wb9=openpyxl.load_workbook(path);w=wb9['Horarios'];wb9.save('/tmp/hx_out/vacio.xlsx')
    pg.evaluate("Object.keys(MAT).filter(function(k){return k!=='m_exist'}).forEach(function(k){delete MAT[k]})")
    pg.set_input_files('#mXf','/tmp/hx_out/vacio.xlsx');pg.wait_for_selector('#dHx[open]')
    res=pg.evaluate("HXPLAN.res.resumen")
    ok('renglones_sin_datos_se_omiten',res['omitidas']>=2 and res['nuevas']==0)
    ok('el_boton_solo_cuenta_lo_que_cambia','1 renglón' in pg.inner_text('#hxOk'))
    pg.click('#hxCan')
    # --- permisos: el usuario sin permiso no ve los botones
    pg.evaluate("ROL='lector'");pg.evaluate("renderMat()")
    ok('sin_permiso_de_edicion_no_hay_botones',pg.evaluate("document.getElementById('mXls').hidden&&document.getElementById('mXin').hidden"))
    ok('sin_errores_de_javascript',not errs)
    b.close()
finally:
    p.terminate()
print(json.dumps(R,indent=1,ensure_ascii=False))
bad=[k for k,v in R.items() if not v]
print('TOTAL',len(R),'FALLAN',bad,errs[:3])
