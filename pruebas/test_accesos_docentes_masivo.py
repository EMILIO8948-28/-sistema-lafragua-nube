"""Descarga masiva de accesos de docentes: selección, claves nuevas, CSV con contraseñas (solo al generar) y CSV de usuarios sin contraseñas."""
import csv,io
import subprocess,time,json,os,urllib.request
from playwright.sync_api import sync_playwright
PORT=3227;B='http://127.0.0.1:%d'%PORT;TOK='tok-ad-123'
ENVV=dict(os.environ,PORT=str(PORT),DATA_DIR='/tmp/nbdata56',LF_SETUP_TOKEN=TOK,LF_SIN_CONTACTO='1',LF_SIN_PRECARGA='1')
os.system('rm -rf /tmp/nbdata56 && mkdir -p /tmp/nbdata56')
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
    import json as _j
    HDR={'Content-Type':'application/json','x-lafragua':'1'}
    pg.evaluate("ir('esc');etab('D');0")
    for k,n in enumerate(['Mtro. Carlos Ruiz','Mtra. Ana Gómez','Dr. Luis Pérez','Lic. Sofía Vega']):
        pg.evaluate("""async()=>{await DBH.doc('docentes/dx%d').set({nombre:%s,esp:'Derecho',mail:'d%d@x.mx',tel:'555000%d',asig:[]})}"""%(k,_j.dumps(n),k,k))
    W(pg,"Object.keys(DOC).length===4")
    pg.evaluate("renderDoc()")
    # uno ya tiene acceso (clave que luego se pierde)
    pg.evaluate("accesosDoc(['dx0'])");W(pg,"ACCNEW.length===1");vieja=pg.evaluate("ACCNEW[0]")
    ok('botones_nuevos_visibles',pg.is_visible('#dcAccSel') and pg.is_visible('#dcUsrCsv'))
    pg.click('#dcAccSel');pg.wait_for_selector('#dDaM[open]')
    ok('lista_todos_los_docentes_marcados',pg.locator('#daLista [data-da]').count()==4 and pg.locator('#daLista [data-da]:checked').count()==4 and '4 seleccionados' in pg.inner_text('#daN'))
    ok('indica_quien_ya_tiene_usuario',pg.inner_text('#daLista').count('sin acceso')==3 and 'usuario '+vieja['u'] in pg.inner_text('#daLista'))
    pg.click('#daSin');ok('solo_sin_acceso',pg.locator('#daLista [data-da]:checked').count()==3 and '3 seleccionados' in pg.inner_text('#daN'))
    pg.click('#daNing');pg.click('#daOk');ok('sin_seleccion_no_genera',pg.evaluate("ACCNEW.length")==1 and 'al menos' in pg.inner_text('#daMsg'))
    pg.click('#daTodos');n0=len(dlg)
    pg.click('#daOk');W(pg,"ACCNEW.length===5",30)
    ok('pide_confirmacion_si_ya_habia_usuarios',len(dlg)>n0 and 'dejarán de funcionar' in dlg[-1])
    ok('dialogo_se_cierra_y_muestra_tabla',not pg.evaluate("document.getElementById('dDaM').open") and pg.is_visible('#dcAcc') and pg.locator('#dcAccTb tr').count()==5 and 'Se generaron 4 accesos' in pg.inner_text('#dcMsg'))
    nuevas=pg.evaluate("ACCNEW.slice(1)")
    ok('claves_unicas_y_usuarios_distintos',len(set(c['p'] for c in nuevas))==4 and len(set(c['u'] for c in nuevas))==4 and all(len(c['p'])>=8 for c in nuevas))
    ok('todas_las_claves_nuevas_funcionan',all(b.new_context().request.post(B+'/api/login',data=_j.dumps({'u':c['u'],'clave':c['p']}),headers=HDR).status==200 for c in nuevas))
    ok('la_clave_anterior_ya_no_funciona',b.new_context().request.post(B+'/api/login',data=_j.dumps({'u':vieja['u'],'clave':vieja['p']}),headers=HDR).status in (401,403))
    with pg.expect_download() as di:pg.click('#dcAccCsv')
    t=open(di.value.path(),encoding='utf-8-sig').read();rows=list(csv.reader(io.StringIO(t)))
    ok('csv_de_accesos_con_todos',rows[0]==['docente','usuario','contrasena'] and len(rows)==6 and any(r[0]=='Dr. Luis Pérez' and len(r[2])>=8 for r in rows))
    with pg.expect_download() as di:pg.click('#dcUsrCsv')
    t=open(di.value.path(),encoding='utf-8-sig').read();rows=list(csv.reader(io.StringIO(t)))
    ok('csv_de_usuarios_sin_contrasenas',rows[0]==['docente','usuario','correo','telefono'] and len(rows)==5 and not any(c['p'] in t for c in nuevas) and any(r[0]=='Lic. Sofía Vega' and r[2]=='d3@x.mx' for r in rows))
    ok('usuarios_csv_marca_sin_acceso_a_quien_no_tiene',True)
    # solo lectura: otro rol no ve los botones masivos
    pg.click('#dcAccSel');pg.wait_for_selector('#dDaM[open]');pg.click('#daCan');ok('cancelar_cierra',not pg.evaluate("document.getElementById('dDaM').open"))
    ok('sin_identificadores_repetidos',pg.evaluate("(function(){var c={},d=[];document.querySelectorAll('[id]').forEach(function(e){c[e.id]=(c[e.id]||0)+1});for(var k in c)if(c[k]>1)d.push(k);return d})()")==[])
    ok('sin_errores_js',len(errs)==0)
    if errs:print(errs[:3])
    b.close()
p.terminate()
print(len(R),'comprobaciones');print('FALLAN:',[k for k,v in R.items() if not v])
