import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3213;B='http://127.0.0.1:%d'%PORT;TOK='tok-fc-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata53',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata53 && mkdir -p /tmp/nbdata53')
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
    # 1) foto centrada con pared lisa
    r=pg.evaluate("(async function(){var f=await genFoto({});var o=await fotoCred(f,true);return {nota:o.nota,auto:o.auto,m:await medidas(o.d),jpeg:o.d.indexOf('data:image/jpeg')===0}})()")
    m=r['m'];pl=m['piel']
    ok('centrada_se_ajusta_en_automatico',r['auto'] is True and r['jpeg'])
    ok('sale_en_proporcion_de_credencial_300x396',m['w']==300 and m['h']==396)
    ok('el_fondo_no_se_modifica_ni_se_aclara',not any(claro(c) for c in m['esq']) and abs(m['esq'][0][0]-140)<=22 and abs(m['esq'][1][2]-205)<=22 and 'no se modifica' in r['nota'])
    ok('el_rostro_se_conserva',pl['n']>3000)
    cx=(pl['minx']+pl['maxx'])/2/300
    ok('el_rostro_queda_centrado',0.44<=cx<=0.56)
    ok('la_cabeza_ocupa_cerca_de_la_mitad_del_ancho',0.30<=(pl['maxx']-pl['minx'])/300<=0.62)
    ok('hay_margen_superior_y_la_cabeza_no_se_corta',pl['miny']>=15 and pl['miny']<=130)
    # 2) persona descentrada y pequena
    r=pg.evaluate("(async function(){var f=await genFoto({cx:0.72,esc:0.7});var o=await fotoCred(f,true);return {auto:o.auto,m:await medidas(o.d)}})()")
    pl=r['m']['piel'];cx=(pl['minx']+pl['maxx'])/2/300
    ok('descentrada_tambien_se_centra',r['auto'] is True and 0.42<=cx<=0.58)
    ok('pequena_se_acerca_hasta_llenar_el_encuadre',0.28<=(pl['maxx']-pl['minx'])/300<=0.62)
    # 3) foto horizontal (celular de lado)
    r=pg.evaluate("(async function(){var f=await genFoto({w:1200,h:800,esc:0.8});var o=await fotoCred(f,true);return {auto:o.auto,m:await medidas(o.d)}})()")
    ok('foto_horizontal_tambien_sale_vertical_300x396',r['m']['w']==300 and r['m']['h']==396)
    # 4) fondo con objetos: se avisa; si se encuentra el rostro se recorta, y el fondo solo se cambia cuando es confiable
    r=pg.evaluate("(async function(){var f=await genFoto({sucio:true});var o=await fotoCred(f,true);return {auto:o.auto,nota:o.nota,m:await medidas(o.d)}})()")
    print('nota sucio:',r['nota'][:120]);ok('fondo_con_objetos_avisa_y_sale_300x396',('fondo' in r['nota'].lower() and 'no se modifica' in r['nota']) and r['m']['w']==300 and r['m']['h']==396)
    # 5) sin ajuste: solo reduce
    r=pg.evaluate("(async function(){var f=await genFoto({w:1000,h:1300});var o=await fotoCred(f,false);return {auto:o.auto,nota:o.nota,m:await medidas(o.d)}})()")
    ok('sin_ajuste_solo_reduce_conservando_proporcion',r['auto'] is False and max(r['m']['w'],r['m']['h'])<=260 and abs(r['m']['w']/r['m']['h']-1000/1300)<0.02)
    # 6) desde el formulario del alumno (subir, ver vista previa, desmarcar, guardar)
    os.makedirs('/tmp/fi',exist_ok=True)
    pg.evaluate("(async function(){var f=await genFoto({});var b=new Uint8Array(await f.arrayBuffer());window.__b64=btoa(String.fromCharCode.apply(null,b.slice(0,0)));window.__f=f;return 1})()")
    import base64
    data=pg.evaluate("(async function(){var f=window.__f;var b=new Uint8Array(await f.arrayBuffer());var s='';for(var i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return btoa(s)})()")
    open('/tmp/fi/retrato.png','wb').write(base64.b64decode(data))
    pg.evaluate("ir('esc');abrirAlumno(null);0");pg.wait_for_selector('#dAl[open]')
    ok('la_casilla_de_ajuste_viene_marcada',pg.is_checked('#alAuto'))
    pg.set_input_files('#alFoto','/tmp/fi/retrato.png');W(pg,"document.getElementById('alFMsg').textContent.indexOf('recortó')>-1")
    ok('muestra_vista_previa_y_mensaje',pg.evaluate("document.getElementById('alImg').src.indexOf('data:image/jpeg')===0")and pg.is_visible('#alImg'))
    d1=pg.evaluate("ALFOTO.length");pg.uncheck('#alAuto');W(pg,"document.getElementById('alFMsg').textContent.indexOf('Sin ajustes')>-1")
    ok('desmarcar_la_casilla_vuelve_a_la_foto_original',pg.evaluate("ALFOTO.length")!=d1)
    pg.check('#alAuto');W(pg,"document.getElementById('alFMsg').textContent.indexOf('recortó')>-1")
    pg.fill('#alMat','F900') if pg.locator('#alMat').count() else None
    pg.fill('#alNom','Fer Retrato');pg.select_option('#alPlan','Derecho')
    pg.click('#alOk');time.sleep(1.5)
    sid=pg.evaluate("(S.find(function(s){return s.nombre==='Fer Retrato'})||{}).id")
    f=pg.evaluate("(function(){return FOT['%s']&&FOT['%s'].d})()"%(sid,sid)) if sid else None
    ok('el_alumno_se_guarda_con_su_foto_ajustada',bool(f) and f.startswith('data:image/jpeg'))
    m=pg.evaluate("medidas(FOT['%s'].d)"%sid) if sid else {'w':0,'h':0}
    ok('la_foto_guardada_es_300x396',m['w']==300 and m['h']==396)
    # 7) inscripcion
    pg.evaluate("ir('ins');inShow();0")
    pg.set_input_files('#inFoto','/tmp/fi/retrato.png');W(pg,"INFOTO&&document.getElementById('inFMsg').textContent.indexOf('recortó')>-1")
    ok('inscripcion_tambien_ajusta_la_foto',pg.evaluate("INFOTO.indexOf('data:image/jpeg')===0"))
    ok('sin_identificadores_repetidos',pg.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print(errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
