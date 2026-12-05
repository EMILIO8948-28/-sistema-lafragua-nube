import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3210;B='http://127.0.0.1:%d'%PORT;TOK='tok-ma-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata50',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata50 && mkdir -p /tmp/nbdata50')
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
MOCK="""(function(){
 window.__docs=[];
 function PDF(o,f,g){
   var fmt=(o&&o.format)||f,orient=(o&&o.orientation)||'portrait',w=210,h=297;
   if(fmt==='letter'){w=215.9;h=279.4}else if(Array.isArray(fmt)){w=fmt[0];h=fmt[1]}
   if(orient==='landscape'&&w<h){var t=w;w=h;h=t}
   var doc={imgs:[],pages:1,gs:[],w:w,h:h,cur:1};window.__docs.push(doc);
   var t0={};
   t0.internal={pageSize:{getWidth:function(){return doc.w},getHeight:function(){return doc.h}}};
   t0.GState=function(x){this.o=x.opacity};
   t0.setGState=function(g){doc.gs.push(g.o)};
   t0.addImage=function(d,t,x,y,ww,hh){doc.imgs.push({p:doc.cur,x:x,y:y,w:ww,h:hh,big:String(d).length>5000})};
   t0.addPage=function(){doc.pages++;doc.cur=doc.pages;return px};
   t0.output=function(){return new ArrayBuffer(8)};
   var px=new Proxy(t0,{get:function(t,k){if(k in t)return t[k];return function(){return px}},set:function(t,k,v){t[k]=v;return true}});
   return px;
 }
 window.jspdf={jsPDF:PDF};window.__sav=[];saveFile=function(n,b){window.__sav.push(n);return Promise.resolve()};0})()"""
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1100,'height':900});ctx.set_default_timeout(15000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:d.accept())
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1)
    pg.evaluate(MOCK)
    def mk(js):
        pg.evaluate("window.__docs=[];"+js+";0");return pg.evaluate("window.__docs")
    d=mk("var J=pdfLib();var d=new J.jsPDF({unit:'mm',format:'a4'});d.addPage();d.addPage()")[0]
    big=[i for i in d['imgs'] if i['big']]
    ok('a4_marca_en_las_3_paginas',sorted(i['p'] for i in big)==[1,2,3])
    i=big[0]
    ok('a4_centrada',abs(i['x']+i['w']/2-105)<0.5 and abs(i['y']+i['h']/2-148.5)<0.5)
    ok('a4_tenue_10_por_ciento',d['gs'][0]==0.1 and d['gs'][1]==1)
    d=mk("var J=pdfLib();new J.jsPDF({unit:'mm',format:'letter'})")[0]
    ok('carta_centrada',len(d['imgs'])==1 and abs(d['imgs'][0]['x']+d['imgs'][0]['w']/2-107.95)<0.5 and abs(d['imgs'][0]['y']+d['imgs'][0]['h']/2-139.7)<0.5)
    d=mk("var J=pdfLib();new J.jsPDF({orientation:'landscape',unit:'mm',format:'letter'})")[0]
    ok('horizontal_centrada_y_dentro_de_la_hoja',len(d['imgs'])==1 and abs(d['imgs'][0]['x']+d['imgs'][0]['w']/2-139.7)<0.5 and d['imgs'][0]['y']>=0 and d['imgs'][0]['y']+d['imgs'][0]['h']<=215.9)
    d=mk("var J=pdfLib();new J.jsPDF({unit:'mm',format:[80,200]})")[0]
    ok('ticket_de_80mm_sin_marca',len(d['imgs'])==0)
    d=mk("var J=pdfLib(true);var d=new J.jsPDF({unit:'mm',format:'letter'});d.addPage()")[0]
    ok('pdfLib_true_no_pone_marca_ni_en_hojas_nuevas',len(d['imgs'])==0)
    d=mk("constanciaPDF({num:'C-1',nombre:'Ana Prueba',mat:'A1',plan:'Psicología',cuat:2,sexo:'Femenino',fecha:today(),tipo:'simple'})")
    ok('la_constancia_lleva_una_sola_marca_grande',len(d)==1 and len([i for i in d[0]['imgs'] if i['big'] and i['w']>100])==1)
    ok('la_constancia_se_guardo',any('constancia' in n for n in pg.evaluate("window.__sav")))
    d=mk("hojasAccesoPDF([{nombre:'Ana',mat:'A1',u:'ana',p:'x1'}],'a.pdf')")
    ok('las_hojas_de_acceso_no_llevan_marca',len(d)==1 and len([i for i in d[0]['imgs'] if i['w']>100])==0)
    d=mk("recPDF")  # solo comprueba que la funcion existe
    ok('sin_errores_js',len(errs)==0)
    if errs:print(errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
