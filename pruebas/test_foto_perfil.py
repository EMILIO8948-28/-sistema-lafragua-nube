import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3224;B='http://127.0.0.1:%d'%PORT;TOK='tok-fp-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata54',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata54 && mkdir -p /tmp/nbdata54')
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
    # alumno sin foto (como el de la captura)
    pg.evaluate("ir('esc');abrirAlumno(null);0");pg.wait_for_selector('#dAl[open]')
    pg.fill('#alMat','MOHAEN2025-05');pg.fill('#alNom','ABRIL MONDRAGON HERNANDEZ');pg.select_option('#alPlan','Derecho')
    pg.click('#alOk');time.sleep(1.2)
    sid=pg.evaluate("(S.find(function(s){return s.mat==='MOHAEN2025-05'})||{}).id")
    ok('alumno_creado_sin_foto',bool(sid) and pg.evaluate("!FOT['%s']"%sid))
    pg.evaluate("openPf('%s');0"%sid);pg.wait_for_selector('#dPf[open]')
    ok('perfil_sin_foto_no_trae_imagen',pg.evaluate("document.querySelectorAll('#pfBody img').length")==0)
    # genera una foto grande tipo celular (3000x4000)
    import base64
    data=pg.evaluate("(async function(){var f=await genFoto({w:3000,h:4000});var b=new Uint8Array(await f.arrayBuffer());var s='';for(var i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return btoa(s)})()")
    os.makedirs('/tmp/fi',exist_ok=True);open('/tmp/fi/celular.png','wb').write(base64.b64decode(data))
    # 1) Editar > Fotografia en un alumno existente
    pg.click('#pfEd');pg.wait_for_selector('#dAl[open]')
    pg.set_input_files('#alFoto','/tmp/fi/celular.png');W(pg,"ALFOTO&&document.getElementById('alFMsg').textContent.length>3")
    ok('editar_existente_genera_vista_previa',pg.evaluate("document.getElementById('alImg').src.indexOf('data:image/jpeg')===0"))
    pg.click('#alOk');time.sleep(1.5)
    ok('editar_existente_guarda_en_fotos',pg.evaluate("!!(FOT['%s']&&FOT['%s'].d)"%(sid,sid)))
    pg.evaluate("openPf('%s');0"%sid);pg.wait_for_selector('#dPf[open]')
    ok('perfil_muestra_la_imagen',pg.evaluate("(function(){var i=document.querySelector('#pfBody img');return !!i&&i.src.indexOf('data:image/jpeg')===0&&i.naturalWidth>0})()"))
    # la foto sobrevive a recargar (viene del servidor)
    pg.reload();W(pg,"typeof APP!=='undefined'&&APP!==null&&ROL==='admin'&&S.length>0&&!!FOT['%s']"%sid)
    pg.evaluate("openPf('%s');0"%sid)
    ok('tras_recargar_el_perfil_sigue_con_foto',pg.evaluate("(function(){var i=document.querySelector('#pfBody img');return !!i&&i.naturalWidth>0})()"))
    pg.evaluate(GEN)
    # 2) Documentos entregados > Fotografias (imagen): tambien queda como foto del perfil
    pg.evaluate("FOT['%s']=undefined;delete FOT['%s'];0"%(sid,sid))
    pg.evaluate("""(async function(){await DBH.doc('fotos/%s').delete();window.ASSETS={upload:async function(f){return {id:'blob-'+Date.now(),sizeBytes:f.size}},delete:async function(){}};window.assetsLib=async function(){return window.ASSETS};0})()"""%sid)
    pg.evaluate("openPf('%s');0"%sid);time.sleep(0.3)
    ok('sin_foto_antes_de_subir_documento',pg.evaluate("document.querySelectorAll('#pfBody img').length")==0)
    pg.set_input_files('input[data-pu="fotos"]','/tmp/fi/celular.png');W(pg,"!!FOT['%s']"%sid,20)
    ok('subir_imagen_en_documentos_crea_foto_de_perfil',pg.evaluate("(function(){var i=document.querySelector('#pfBody img');return !!i&&i.naturalWidth>0})()"))
    ok('avisa_que_quedo_como_foto',pg.evaluate("document.getElementById('pfDMsg').textContent.indexOf('fotografía del perfil')>-1"))
    ok('foto_de_documentos_se_ajusta_a_credencial',pg.evaluate("medidas(FOT['%s'].d).then(function(m){return m.w===300&&m.h===396})"%sid))
    # 3) boton "Usar como foto del perfil" pregunta antes de reemplazar
    n=len(dlg);ok('boton_usar_como_foto_visible',pg.locator('button[data-pp]').count()==1)
    ok('sin_identificadores_repetidos',pg.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print(errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
