import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3225;B='http://127.0.0.1:%d'%PORT;TOK='tok-fr-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata55',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata55 && mkdir -p /tmp/nbdata55')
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
GEN="""
window.genFoto=async function(o){
  var c=document.createElement('canvas');c.width=o.w||800;c.height=o.h||1000;var g=c.getContext('2d'),W=c.width,H=c.height;
  if(o.sucio){for(var y=0;y<H;y+=20)for(var x=0;x<W;x+=20){g.fillStyle='rgb('+((x*7+y*3)%255)+','+((x*3+y*11)%255)+','+((x*13+y*5)%255)+')';g.fillRect(x,y,20,20)}}
  else{var gr=g.createLinearGradient(0,0,W,0);gr.addColorStop(0,'rgb(140,165,185)');gr.addColorStop(1,'rgb(170,190,205)');g.fillStyle=gr;g.fillRect(0,0,W,H)}
  var cx=W*(o.cx||0.5),esc=o.esc||1,hy=H*0.38;
  g.fillStyle='rgb(40,60,110)';g.beginPath();g.moveTo(cx-W*0.5*esc*1.2,H);g.lineTo(cx-W*0.18*esc,hy+H*0.24*esc);g.lineTo(cx+W*0.18*esc,hy+H*0.24*esc);g.lineTo(cx+W*0.5*esc*1.2,H);g.closePath();g.fill();
  g.fillStyle='rgb(225,175,135)';g.fillRect(cx-W*0.06*esc,hy+H*0.12*esc,W*0.12*esc,H*0.2*esc);
  g.beginPath();g.ellipse(cx,hy,W*0.14*esc,H*0.14*esc,0,0,7);g.fill();
  g.fillStyle='rgb(50,40,35)';g.beginPath();g.ellipse(cx,hy-H*0.07*esc,W*0.145*esc,H*0.085*esc,0,Math.PI,2*Math.PI);g.fill();
  return await new Promise(function(r){c.toBlob(function(b){r(new File([b],'foto.png',{type:'image/png'}))},'image/png')});
};
window.medidas=async function(d){
  var im=await new Promise(function(r){var i=new Image();i.onload=function(){r(i)};i.src=d});
  var c=document.createElement('canvas');c.width=im.width;c.height=im.height;var g=c.getContext('2d');g.drawImage(im,0,0);
  var D=g.getImageData(0,0,c.width,c.height).data,W=c.width,H=c.height;
  function px(x,y){var i=(y*W+x)*4;return [D[i],D[i+1],D[i+2]]}
  var esq=[px(3,3),px(W-4,3),px(3,Math.round(H*0.5)),px(W-4,Math.round(H*0.5))];
  var minx=W,maxx=-1,miny=H,maxy=-1,n=0;
  for(var y=0;y<H;y++)for(var x=0;x<W;x++){var p=px(x,y);if(p[0]>170&&p[0]-p[2]>55&&p[1]>110){n++;if(x<minx)minx=x;if(x>maxx)maxx=x;if(y<miny)miny=y;if(y>maxy)maxy=y}}
  return {w:W,h:H,esq:esq,piel:{minx:minx,maxx:maxx,miny:miny,maxy:maxy,n:n}};
};0"""
def claro(c):return all(v>=228 for v in c)
with sync_playwright() as pw:
    b=pw.chromium.launch();ctx=b.new_context(viewport={'width':1100,'height':900});ctx.set_default_timeout(20000)
    pg=ctx.new_page();pg.on("pageerror",lambda e:errs.append(str(e)));pg.on("dialog",lambda d:(dlg.append(d.message),d.accept()))
    pg.goto(B+'/');pg.wait_for_url('**/configurar.html');pg.fill('#tk',TOK);pg.fill('#nm','Administrador');pg.fill('#us','admin');pg.fill('#pw','clave-segura-1');pg.fill('#p2','clave-segura-1');pg.click('#go');pg.wait_for_url(B+'/')
    W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&PL.length>=10");time.sleep(1)
    pg.evaluate(GEN)
    pg.evaluate("""window.genRayas=async function(o){
      var c=document.createElement('canvas');c.width=o.w||900;c.height=o.h||1200;var g=c.getContext('2d'),W=c.width,H=c.height;
      for(var x=0;x<W;x+=18){var k=(x/18)%3;g.fillStyle=k==0?'rgb(60,40,30)':k==1?'rgb(205,190,170)':'rgb(110,70,45)';g.fillRect(x,0,18,H)}
      var cx=W*(o.cx||0.5),fw=W*0.15,top=H*0.30;
      g.fillStyle='rgb(30,25,25)';g.beginPath();g.ellipse(cx,top+fw*0.6,fw*0.62,fw*0.85,0,0,7);g.fill();             /* cabello */
      g.fillRect(cx-fw*0.7,top+fw*0.6,fw*1.4,H*0.45);                                                          /* cabello largo */
      g.fillStyle='rgb(220,170,135)';g.beginPath();g.ellipse(cx,top+fw*0.65,fw*0.5,fw*0.65,0,0,7);g.fill();             /* rostro */
      g.fillRect(cx-fw*0.18,top+fw*1.1,fw*0.36,fw*0.5);
      for(var yy=top+fw*1.5;yy<H;yy+=14)for(var xx=cx-fw*1.3;xx<cx+fw*1.3;xx+=14){g.fillStyle=((xx+yy)/14)%2?'rgb(235,235,235)':'rgb(30,30,40)';g.fillRect(xx,yy,14,14)}
      return await new Promise(function(r){c.toBlob(function(b){r(new File([b],'rayas.png',{type:'image/png'}))},'image/png')});
    };0""")
    def piel(m):return m['piel']
    # 1) persona centrada, fondo de rayas
    r=pg.evaluate("(async function(){var f=await genRayas({});var o=await fotoCred(f,true);return {nota:o.nota,auto:o.auto,fondo:o.fondo,m:await medidas(o.d)}})()")
    m=r['m'];pl=m['piel']
    ok('rayas_se_detecta_el_rostro_y_se_ajusta',r['auto'] is True)
    ok('rayas_el_fondo_no_se_modifica',not r.get('fondo') and 'no se modifica' in r['nota'])
    ok('rayas_sale_300x396',m['w']==300 and m['h']==396)
    ok('rayas_las_esquinas_conservan_las_rayas',not any(claro(c) for c in m['esq'][:2]))
    cx=(pl['minx']+pl['maxx'])/2/300
    ok('rayas_el_rostro_queda_centrado',0.44<=cx<=0.56)
    ok('rayas_el_rostro_ocupa_un_tercio_del_ancho',0.26<=(pl['maxx']-pl['minx'])/300<=0.5)
    ok('rayas_hay_margen_arriba_de_la_cabeza',pl['miny']>=40)
    # 2) persona desplazada a la izquierda: se centra
    r2=pg.evaluate("(async function(){var f=await genRayas({cx:0.36});var o=await fotoCred(f,true);return {auto:o.auto,m:await medidas(o.d)}})()")
    p2=r2['m']['piel'];c2=(p2['minx']+p2['maxx'])/2/300
    ok('rayas_persona_desplazada_se_centra',r2['auto'] is True and 0.42<=c2<=0.58)
    # 3) sin casilla de ajuste: solo reduce
    r3=pg.evaluate("(async function(){var f=await genRayas({});var o=await fotoCred(f,false);return {auto:o.auto,nota:o.nota}})()")
    ok('sin_ajuste_automatico_no_toca_la_foto',r3['auto'] is False and 'Sin ajustes' in r3['nota'])
    # 4) imagen sin rostro (ruido): no truena y avisa
    r4=pg.evaluate("(async function(){var f=await genFoto({sucio:true,w:600,h:800});var o=await fotoCred(f,true);return {d:o.d.slice(0,22),nota:o.nota}})()")
    ok('sin_rostro_no_truena_y_explica',r4['d'].startswith('data:image/jpeg') and len(r4['nota'])>10)
    # 5) desde el formulario del alumno
    pg.evaluate("ir('esc');abrirAlumno(null);0");pg.wait_for_selector('#dAl[open]')
    import base64
    data=pg.evaluate("(async function(){var f=await genRayas({});var b=new Uint8Array(await f.arrayBuffer());var s='';for(var i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return btoa(s)})()")
    os.makedirs('/tmp/fi',exist_ok=True);open('/tmp/fi/rayas.png','wb').write(base64.b64decode(data))
    pg.set_input_files('#alFoto','/tmp/fi/rayas.png');W(pg,"ALFOTO&&document.getElementById('alFMsg').textContent.indexOf('recortó')>-1")
    ok('formulario_dice_que_el_fondo_no_se_modifica','no se modifica' in pg.inner_text('#alFMsg'))
    ok('sin_errores_js',len(errs)==0)
    if errs:print(errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
