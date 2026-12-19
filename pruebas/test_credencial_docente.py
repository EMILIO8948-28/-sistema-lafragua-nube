import subprocess,time,json,os,urllib.request,re
from playwright.sync_api import sync_playwright
PORT=3230;B='http://127.0.0.1:%d'%PORT;TOK='tok-cd-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata_cd',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata_cd && mkdir -p /tmp/nbdata_cd /tmp/cd_out')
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
MOCK=r'''()=>{window.__log=[];window.__sav=[];var cv=document.createElement('canvas').getContext('2d');
 function PDF(o){var fs=10,bold=false,f=o&&o.format;if(f==='letter')f=[215.9,279.4];window.__log.push(['page',f[0],f[1]]);var me=this;
  function L(n){return function(){window.__log.push([n].concat(Array.prototype.slice.call(arguments)));return me}}
  ['setFillColor','setDrawColor','setTextColor','setLineWidth','rect','roundedRect','circle','ellipse','line','text','addImage'].forEach(function(n){me[n]=L(n)});
  me.setFont=function(a,s){bold=/bold/.test(s);window.__log.push(['font',bold]);return me};
  me.setFontSize=function(n){fs=n;window.__log.push(['fs',n]);return me};
  me.getTextWidth=function(s){cv.font=(bold?'bold ':'')+'100px "Liberation Sans"';return cv.measureText(String(s)).width/100*fs*0.352778};
  me.splitTextToSize=function(s,w){var ws=String(s).split(' '),out=[],c='';ws.forEach(function(x){var t=c?c+' '+x:x;if(c&&me.getTextWidth(t)>w){out.push(c);c=x}else c=t});if(c)out.push(c);return out};
  me.addPage=function(fm){window.__log.push(['page'].concat(fm?[fm[0],fm[1]]:[215.9,279.4]));return me};
  me.output=function(){return new ArrayBuffer(8)}}
 window.jspdf={jsPDF:PDF};saveFile=function(n,d){window.__sav.push(n);return Promise.resolve()};return 0}'''
HDR={'Content-Type':'application/json','x-lafragua':'1'}
def npag(path):
    d=open(path,'rb').read();return len(re.findall(rb'/Type\s*/Page[^s]',d))
try:
  with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1200,'height':900},accept_downloads=True);ctx.set_default_timeout(20000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:(dlg.append(d.message),d.accept()))
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1)
    def put(path,obj):assert ctx.request.put(B+'/api/doc/'+path,data=json.dumps(obj),headers=HDR).status==200,path
    put('docentes/d1',{'nombre':'DIANA LAURA CARREÑO BENITEZ','esp':'Enfermería','tel':'2221234567'})
    put('docentes/d2',{'nombre':'ALEIDA JIMENEZ ARCE','esp':'Salud pública'})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&Object.keys(DOC).length>=2")
    foto=pg.evaluate("(function(){var c=document.createElement('canvas');c.width=480;c.height=640;var x=c.getContext('2d');x.fillStyle='#8aa';x.fillRect(0,0,480,640);x.fillStyle='#d9a98a';x.beginPath();x.ellipse(240,260,110,140,0,0,7);x.fill();return c.toDataURL('image/jpeg',0.8)})()")
    put('docentes_docs/d1',{'docs':{},'foto':foto})
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&Object.keys(DOC).length>=2&&DXD&&DXD.d1&&DXD.d1.foto")
    pg.evaluate("ir('esc');etab('D')");pg.wait_for_selector('#dcTb [data-cr]')
    ok('cada_docente_tiene_su_boton_de_credencial',pg.locator('#dcTb [data-cr]').count()==2)
    ok('hay_boton_para_las_credenciales_de_todos',pg.is_visible('#dcCrAll'))
    pg.evaluate(MOCK)
    def corre(sel):
        pg.evaluate("window.__log=[];window.__sav=[];0")
        pg.click(sel);W(pg,"window.__sav.length>0",30);time.sleep(0.3)
        return pg.evaluate("window.__log"),pg.evaluate("window.__sav")
    pag=lambda log:[(e[1],e[2]) for e in log if e[0]=='page']
    txt=lambda log:' '.join(str(e[1]) for e in log if e[0]=='text')
    n0=len(dlg)
    log,sav=corre('#dcTb [data-cr="d1"]')
    ok('el_archivo_se_llama_credencial_docente',len(sav)==1 and sav[0].startswith('credencial-docente-') and sav[0].endswith('.pdf'))
    ok('el_pdf_tiene_frente_y_reverso_54x85_6',len(pag(log))==2 and all(abs(w-54)<.01 and abs(h-85.6)<.01 for w,h in pag(log)))
    ok('con_foto_no_pregunta_nada',len(dlg)==n0)
    ok('la_credencial_dice_docente_y_el_nombre','DOCENTE' in txt(log) and 'DIANA' in txt(log).upper() and 'DOC-' in txt(log))
    ok('con_foto_dibuja_la_imagen',len([e for e in log if e[0]=='addImage'])>=1)
    ok('se_avisa_que_se_genero',pg.evaluate("document.getElementById('dcMsg').textContent").startswith('Credencial de DIANA'))
    log2,sav2=corre('#dcTb [data-cr="d2"]')
    ok('sin_foto_pregunta_si_se_genera_con_el_recuadro_vacio',len(dlg)==n0+1 and 'fotografía' in dlg[-1] and 'ALEIDA' in dlg[-1])
    ok('sin_foto_se_genera_igual_sin_imagen',len(pag(log2))==2 and len([e for e in log2 if e[0]=='addImage'])<len([e for e in log if e[0]=='addImage']))
    pg.click('#dcCrAll');pg.wait_for_selector('#eR:not([hidden])')
    ok('el_boton_masivo_abre_credenciales_con_todos_los_docentes',pg.input_value('#crAlc')=='docentes' and '2 credenciales' in pg.inner_text('#crInfo'))
    log3,sav3=corre('#crPdf')
    ok('el_pdf_masivo_trae_dos_credenciales_con_frente_y_reverso',len(pag(log3))==4)
    ok('la_vista_previa_muestra_la_leyenda_docente','DOCENTE' in pg.inner_text('#crPrev') and 'ALEIDA' in pg.inner_text('#crPrev').upper())
    ok('sin_errores_de_javascript',not errs)
    b.close()
finally:
    p.terminate()
print(json.dumps(R,indent=1,ensure_ascii=False))
print('TOTAL',len(R),'FALLAN',[k for k,v in R.items() if not v],errs[:3],dlg[-2:])
