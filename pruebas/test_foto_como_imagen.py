import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3212;B='http://127.0.0.1:%d'%PORT;TOK='tok-fi-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata52',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata52 && mkdir -p /tmp/nbdata52')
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
# archivos de prueba
os.makedirs('/tmp/fi',exist_ok=True)
import struct,zlib
def png(path,w=40,h=50):
    raw=b''.join(b'\x00'+bytes([200,150,120])*w for _ in range(h))
    def ch(t,d):return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    open(path,'wb').write(b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(raw))+ch(b'IEND',b''))
png('/tmp/fi/foto.png');open('/tmp/fi/doc.pdf','wb').write(b'%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')
open('/tmp/fi/malo.exe','wb').write(b'MZ');open('/tmp/fi/grande.png','wb').write(b'\x89PNG'+b'0'*(21*1024*1024))
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1100,'height':900});ctx.set_default_timeout(15000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:(dlg.append(d.message),d.accept()))
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1)
    assert ctx.request.put(B+'/api/doc/students/s1',data=json.dumps({'mat':'F001','nombre':'Fer Foto','carrera':'Derecho','programa':'Derecho','ingreso':2026,'nuevo':False}),headers=HDR).status==200
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ST.s1")
    # ficha del alumno
    pg.evaluate("ir('esc');openPf('s1');0");pg.wait_for_selector('#dPf[open]')
    ok('la_ficha_acepta_imagenes_y_pdf_en_cada_documento',pg.evaluate("Array.prototype.every.call(document.querySelectorAll('#pfDocs input[type=file]'),function(i){return /jpe?g/.test(i.accept)&&/png/.test(i.accept)&&/pdf/.test(i.accept)})") and pg.locator('#pfDocs input[type=file]').count()==5)
    fila=pg.locator('#pfDocs input[data-pu="fotos"]')
    fila.set_input_files('/tmp/fi/foto.png');W(pg,"ST.s1.dpdf&&ST.s1.dpdf.fotos&&ST.s1.dpdf.fotos.name==='foto.png'")
    ok('la_fotografia_se_guarda_como_imagen',True)
    d=ctx.request.get(B+'/api/doc/students/s1').json()['data']
    ok('queda_registrada_y_marcada_como_entregada',d['dpdf']['fotos']['name']=='foto.png' and 'Fotografías tamaño infantil' in d['docs'])
    ok('el_enlace_dice_ver_archivo',pg.inner_text('#pfDocs').count('Ver archivo')==1 and 'Ver PDF' not in pg.inner_text('#pfDocs'))
    r=ctx.request.get(B+'/_blob/'+d['dpdf']['fotos']['id']);ok('la_imagen_se_puede_abrir',r.status==200 and r.body()[:4]==b'\x89PNG')
    pg.locator('#pfDocs input[data-pu="acta"]').set_input_files('/tmp/fi/doc.pdf');W(pg,"ST.s1.dpdf.acta&&ST.s1.dpdf.acta.name==='doc.pdf'");ok('los_pdf_siguen_funcionando',True)
    dlg.clear();pg.locator('#pfDocs input[data-pu="curp"]').set_input_files('/tmp/fi/malo.exe');time.sleep(0.6)
    ok('un_tipo_no_permitido_se_rechaza',any('PDF o una imagen' in m for m in dlg) and not (pg.evaluate("ST.s1.dpdf.curp")))
    dlg.clear();pg.locator('#pfDocs input[data-pu="curp"]').set_input_files('/tmp/fi/grande.png');time.sleep(0.8)
    ok('mas_de_20_mb_se_rechaza',any('20 MB' in m for m in dlg))
    pg.evaluate("document.getElementById('dPf').close()")
    # inscripcion: el selector de la lista de documentos
    pg.evaluate("ir('ins')") if pg.evaluate("typeof ir==='function'") else None
    try:
        pg.evaluate("renderInDocs()")
        ok('inscripcion_acepta_imagenes_en_la_lista_de_documentos',pg.evaluate("Array.prototype.every.call(document.querySelectorAll('#inDocs input[type=file]'),function(i){return /jpe?g/.test(i.accept)&&/png/.test(i.accept)})") and pg.locator('#inDocs input[type=file]').count()==5)
        pg.locator('#inDocs input[data-kf="fotos"]').set_input_files('/tmp/fi/foto.png');time.sleep(0.8)
        ok('inscripcion_toma_la_foto_como_imagen',pg.evaluate("INDOCS.fotos&&INDOCS.fotos.name")=='foto.png' and pg.locator('#inDocs input[data-k="fotos"]').is_checked())
    except Exception as e:
        print('INS',e);ok('inscripcion',False)
    ok('sin_errores_js',len(errs)==0)
    if errs:print(errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
