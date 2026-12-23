/* Wordnoid 3D effects engine. Runs inside a WebView that never takes touches.
 * Kotlin calls window.FX.* with screen positions in dp (the WebView's CSS px), and the page tells Kotlin
 * about sounds and finished animations through window.WN (a JavascriptInterface).
 * Two layers: an optional full-screen backdrop scene (town, intro, wheel...) and the overlay scene for
 * effects over the game (1 world unit = 1 board cell, set by FX.unit). */
'use strict';
const $=s=>document.querySelector(s);
const canvas=$('#gl');
let renderer=null;
/* Lite mode (1.5, for slower phones such as the Oppo A48): normal sharpness instead of double, no soft shadows,
 * no smoothing, and at most 30 frames a second, so the 3D layer never slows the game down. */
const LITE=/[?&]lite=1/.test(location.search);self.LITE_ON=LITE;
try{renderer=new THREE.WebGLRenderer({canvas,antialias:!LITE,alpha:true,preserveDrawingBuffer:false,powerPreference:LITE?'low-power':'default'})}catch(e){renderer=null}
if(renderer){renderer.setPixelRatio(LITE?Math.min(window.devicePixelRatio||1,1):Math.min(window.devicePixelRatio||1,2));renderer.shadowMap.enabled=!LITE;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled=true;renderer.autoClear=false;renderer.setClearColor(0x000000,0)}

/* ---------- sounds and events go to Kotlin ---------- */
let gameQuiet=true;
function snd(n){try{if(window.WN)WN.sfx(n)}catch(e){}}
const sfx={coin(){snd('coin')},blast(){snd('burst')},thud(){snd('bang')},pop(){snd('pop')},whoosh(){snd('whoosh')},shine(){snd('sparkle')},
  ding(i){snd('note'+Math.min(9,3+(i||0)*2))},fanfare(){snd('fanfare')},clack(){snd('clack')},cash(){snd('cash')},crack(){snd('crack')},shatter(){snd('shatter')},snap(){snd('snap')}};
function tone(){}function noise(){}
function emit(name,data){try{if(window.WN)WN.event(name,JSON.stringify(data||{}))}catch(e){}}
function bump(){}

/* ---------- worlds ---------- */
function mkWorld(fov){const scene=new THREE.Scene(),cam=new THREE.PerspectiveCamera(fov||40,1,.1,300);return{scene,cam,tweens:[],parts:[]}}
let curW=null;
function use(w){curW=w;tweens=w.tweens;parts=w.parts;cs=w.scene;cc=w.cam}
const ov=mkWorld(40);addLights(ov.scene,{hemi:.9,sun:.8,pos:[3,6,9]});const OV_KEEP=ov.scene.children.length;
let bd=null;            // backdrop: {world, name, api}
let U=56;               // dp per world unit in the overlay
const A={coins:[60,24],moves:[60,60],goal:[60,100],bag:[0,0]}; // anchors (dp)
function fitOv(){const c=ov.cam;c.aspect=W/H;c.fov=40;c.position.set(0,0,(H/U/2)/Math.tan(20*Math.PI/180));c.lookAt(0,0,0);c.updateProjectionMatrix();c.updateMatrixWorld(true)}
/** Screen point (dp) to the overlay world. With z, the point at that depth that shows at the same spot. */
function P(x,y,z){if(!z)return v3((x-W/2)/U,(H/2-y)/U,0);ov.cam.updateMatrixWorld(true);return screenToWorld(ov.cam,x,y,z)}
function anchor(a,z){const p=Array.isArray(a)?a:(A[a]||A.coins);return P(p[0],p[1],z||2.4)}

function resize(){W=Math.max(1,window.innerWidth);H=Math.max(1,window.innerHeight);if(renderer)renderer.setSize(W,H,false);fitOv();
  if(bd&&bd.api.onResize){use(bd.world);bd.world.cam.aspect=W/H;bd.world.cam.updateProjectionMatrix();bd.api.onResize()}}
window.addEventListener('resize',resize);

/* ---------- main loop (stops when nothing is showing) ---------- */
let running=false,last=0;
function kick(){if(!running&&renderer){running=true;last=performance.now();requestAnimationFrame(loop)}}
function ovBusy(){return ov.tweens.length||ov.parts.length||ov.scene.children.length>OV_KEEP||boss||loseTiko||panel}
function loop(now){if(LITE&&now-last<30){requestAnimationFrame(loop);return}
  const dt=Math.min(.05,Math.max(0,(now-last)/1000));last=now;T+=dt;
  try{
    renderer.clear();
    if(bd){use(bd.world);runTweens();updParts(dt);const c=bd.world.cam;bd.api.update&&bd.api.update(dt,T);
      if(shake>0){c.position.x+=rnd(shake);c.position.y+=rnd(shake);shake*=Math.pow(.02,dt);if(shake<.005)shake=0}
      renderer.outputEncoding=bd.api.srgb?THREE.sRGBEncoding:THREE.LinearEncoding;renderer.render(bd.world.scene,c);renderer.outputEncoding=THREE.LinearEncoding;renderer.clearDepth()}
    use(ov);runTweens();updParts(dt);ovUpdate(dt,T);renderer.render(ov.scene,ov.cam);
  }catch(e){console.log('fx loop',e&&e.stack)}
  if(bd||ovBusy())requestAnimationFrame(loop);else{renderer.clear();running=false}}

/* ---------- helpers for the overlay ---------- */
function add(o){ov.scene.add(o);return o}
function rm(o){if(o&&o.parent)o.parent.remove(o)}
function flyTo(obj,to,dur,o={}){let st=null;return tween(dur,(e,k)=>{if(!st)st=obj.position.clone();const t=anchor(to,o.z||2.4);const c=st.clone().lerp(t,.45).add(v3(0,o.up==null?1.4:o.up,1));
  const a=st.clone().lerp(c,e),b=c.clone().lerp(t,e);obj.position.copy(a.lerp(b,e));if(o.shrink!==false)obj.scale.setScalar((o.s0||1)*(1-.6*e));o.each&&o.each(e,k)},
  {delay:o.delay||0,ease:o.ease||E.inCubic,done:()=>{rm(obj);o.done&&o.done()}})}
function coinBurstTo(wp,n,each,to){for(let i=0;i<n;i++){const c=coinMesh();c.position.copy(wp).add(v3(rnd(.6),rnd(.6),.8));c.scale.setScalar(.01);cs.add(c);const sp=c.userData.spin;
  tween(.25,e=>{c.scale.setScalar(Math.max(.01,e));sp.rotation.y+=.3},{delay:i*.07,ease:E.outBack});
  flyTo(c,to||'coins',.6,{delay:.3+i*.07,each:()=>sp.rotation.y+=.4,done:()=>{sfx.coin();each&&each()}})}}
function setCoins(){}
function popupTo(text,from,to,cb,o={}){const m=textMesh(text,o);m.position.copy(from);m.scale.setScalar(.01);cs.add(m);
  tween(.35,e=>m.scale.setScalar(Math.max(.01,e*(o.s||1.2))),{ease:E.outBack});if(!to){wait(o.hold||1.1,()=>tween(.3,e=>m.material.opacity=1-e,{done:()=>rm(m)}));return m}
  wait(o.hold||.7,()=>flyTo(m,to,.55,{s0:o.s||1.2,done:()=>{cb&&cb()}}));return m}
function bigMsg(text,hold=1.1){const m=$('#xMsg');m.textContent=text;m.className='big-msg';void m.offsetWidth;m.classList.add('show');wait(hold,()=>m.classList.add('out'))}
const BRICK_TXT={colors:['#fff1e0','#ff9a6a','#c2401c'],stroke:'#4a1200'};
function hexOf(c){return typeof c==='string'?c:'#'+('000000'+(c>>>0).toString(16)).slice(-6)}
/** A copy of a board tile at a screen spot. */
function tileAt(q,s){const t=makeTile(q.ch||' ',q.c||'#2a8fe0');t.position.copy(P(q.x,q.y));t.scale.setScalar(s||.92);return add(t)}

/* ---------- words ---------- */
function word(o){const n=o.cells.length,s=.92;const tiles=o.cells.map(q=>tileAt(q,s));
  // The word flies to the middle of the screen and shrinks to fit (at most half the screen wide, never bigger than a board tile).
  const fit=Math.min(1,(W/U*.5)/(n*1.04)),gap=1.04*fit,c=P(W/2,H*.46);
  tiles.forEach((t,i)=>{const m=t.userData.mat;tween(.2,e=>{t.position.z=e*.35;m.emissive.setRGB(.3*e,.28*e,.12*e)},{delay:i*.04,ease:E.outBack});
    tween(.4,e=>t.rotation.y=e*Math.PI*2,{delay:.1+i*.04,ease:E.inOut})});
  wait(.42,()=>{tiles.forEach((t,i)=>{const p0=t.position.clone(),tg=v3(c.x+(i-(n-1)/2)*gap,c.y,.5);tween(.34,e=>{t.position.lerpVectors(p0,tg,e);t.position.z+=Math.sin(e*Math.PI)*.4;t.scale.setScalar(s*(1+(fit-1)*e))},{ease:E.outCubic})});
    const tx=textMesh(o.text||'SWEET!',{h:Math.max(.55,.7*fit),...(o.green?GREEN_TXT:{})});tx.position.set(c.x,c.y+gap*.5+.5,.6);tx.scale.setScalar(.01);add(tx);tween(.3,e=>tx.scale.setScalar(Math.max(.01,e)),{delay:.12,ease:E.outBack});
    wait(.9,()=>{rm(tx);tiles.forEach((t,i)=>wait(i*.05,()=>{const wp=wpos(t);rm(t);chunks(wp,t.userData.mat.color,8,.8*fit+.2);flash(wp,1.8*fit+.4);starsAt(wp,4)}))})})}
function popup(o){popupTo(o.text,P(o.x,o.y,2.5),o.to||null,()=>emit('popupDone',{to:o.to}),o.green?{...GREEN_TXT,h:o.h||.8}:o.brick?{...BRICK_TXT,h:o.h||.8}:{h:o.h||.8})}
function coinsFx(o){coinBurstTo(P(o.x,o.y,.8),o.n||3,null,o.to)}
function burst(o){const wp=P(o.x,o.y,.2);chunks(wp,new THREE.Color(o.c||'#2a8fe0'),o.n||10,o.pow||1);flash(wp,2.4);if(o.stars)starsAt(wp,o.stars)}
/** Goal reached: leftover tiles burst one by one, each turning into a coin that flies to the coin box. */
function goalBlast(o){const c0=P(o.cx,o.cy,1);const list=o.cells.slice().sort((a,b)=>Math.hypot(a.x-o.cx,a.y-o.cy)-Math.hypot(b.x-o.cx,b.y-o.cy));
  const step=Math.min(.085,2.4/Math.max(1,list.length));const coinsN=o.coins==null?list.length:o.coins;
  sfx.fanfare();bigMsg('GOAL COMPLETE!',1.05);
  for(let i=0;i<60;i++){const s=sprite(starTex,[0xffe27a,0xff9ec7,0x7fe3ff][i%3],.4);s.position.copy(c0).add(v3(rnd(8),rnd(5),0));addPart(s,ov.scene,{v:v3(rnd(8),Math.random()*7,rnd(3)),g:6,life:1.6,fade:true})}
  const tiles=list.map(q=>tileAt(q));emit('blastTiles');
  list.forEach((q,i)=>wait(1.25+i*step,()=>{const t=tiles[i];const m=t.userData.mat;m.emissive=new THREE.Color(0,0,0);
    tween(.16,(e,k)=>{t.position.z=e*.6;t.scale.setScalar(.92*(1+e*.2));t.rotation.z=rnd(.3)*k;m.emissive.setRGB(e*.55,e*.55,e*.5)},{done:()=>{const wp=t.position.clone();rm(t);
      chunks(wp,m.color,10,1.1);for(let k=0;k<5;k++){const s=sprite(starTex,0xffffff,.28);s.position.copy(wp).setZ(.6);addPart(s,ov.scene,{v:v3(rnd(7),rnd(7),2),drag:2,life:.5,fade:true})}
      const fl=sprite(glowTex,0xffffff,.2);fl.position.copy(wp).setZ(.7);add(fl);tween(.32,e=>{fl.scale.setScalar(.2+e*3);fl.material.opacity=1-e},{done:()=>rm(fl)});
      const ring=new THREE.Mesh(geo.ring||(geo.ring=new THREE.RingGeometry(.42,.56,40)),new THREE.MeshBasicMaterial({color:'#fff6c0',transparent:true,side:THREE.DoubleSide,depthWrite:false}));
      ring.position.copy(wp).setZ(.5);add(ring);tween(.42,e=>{ring.scale.setScalar(.5+e*2.8);ring.material.opacity=1-e},{done:()=>rm(ring)});
      if(i%2===0)sfx.blast();
      if(i<coinsN){const c=coinMesh();c.position.copy(wp).setZ(.7);c.scale.setScalar(.01);add(c);const sp=c.userData.spin;
        tween(.25,e=>{c.scale.setScalar(Math.max(.01,e*1.15));sp.rotation.y+=.35;c.position.y=wp.y+e*.5},{ease:E.outBack});
        flyTo(c,'coins',.62,{delay:.28,s0:1.15,each:()=>sp.rotation.y+=.45,done:()=>{sfx.coin();emit('coin')}})}}})}));
  wait(1.25+list.length*step+1.1,()=>emit('goalBlastDone'))}

/* ---------- blockers ---------- */
const crackTex=ctex(128,128,x=>{x.strokeStyle='#ffffff';x.lineWidth=4;x.lineCap='round';for(let i=0;i<7;i++){x.beginPath();x.moveTo(64,64);let px=64,py=64;const a=i*.9+.3;for(let k=0;k<4;k++){px+=Math.cos(a+rnd(.8))*16;py+=Math.sin(a+rnd(.8))*16;x.lineTo(px,py)}x.stroke()}});
const heartTex=ctex(64,64,x=>{x.fillStyle='#ff5c8a';x.beginPath();x.moveTo(32,56);x.bezierCurveTo(4,36,6,10,22,10);x.bezierCurveTo(30,10,32,18,32,20);x.bezierCurveTo(32,18,34,10,42,10);x.bezierCurveTo(58,10,60,36,32,56);x.fill()});
/* ---------- Update 1.3: break effects that use the real obstacle pictures (Crackers Match art) ---------- */
const obTex={};
function obMat(k){if(!obTex[k]&&typeof OB_ART!=='undefined'&&OB_ART[k]){obTex[k]=new THREE.TextureLoader().load(OB_ART[k])}
  return new THREE.MeshBasicMaterial({map:obTex[k]||null,transparent:true,depthWrite:false,side:THREE.DoubleSide})}
/** The picture on the tile, as one flat card (for a shake before it breaks). */
function obCard(k,wp,s=.98){const m=new THREE.Mesh(new THREE.PlaneGeometry(s,s),obMat(k));m.position.copy(wp);add(m);return m}
/** Breaks the picture into cols x rows pieces that fly apart, spin and fade. */
function obPieces(k,wp,cols,rows,o={}){const s=o.s||.98,pw=s/cols,ph=s/rows,pow=o.pow||1;
  for(let c=0;c<cols;c++)for(let r=0;r<rows;r++){const g=new THREE.PlaneGeometry(pw,ph),uv=g.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,(c+uv.getX(i))/cols,(rows-1-r+uv.getY(i))/rows);
    const m=new THREE.Mesh(g,obMat(k));const dx=(c+.5)/cols-.5,dy=.5-(r+.5)/rows;m.position.copy(wp).add(v3(dx*s,dy*s,.05));
    addPart(m,ov.scene,{v:v3(dx*9*pow+rnd(1.5),(dy*7+3+Math.random()*2)*pow,2+Math.random()*2),av:v3(rnd(7),rnd(7),rnd(10)),g:12,life:1.1,fade:true})}}
function crateBreak(o){const cr=crate();const wp=P(o.x,o.y,.1);cr.position.copy(wp);cr.scale.setScalar(.92);add(cr);
  tween(.3,(e,k)=>{cr.rotation.z=Math.sin(k*40)*.09;cr.scale.setScalar(.92+k*.08)},{ease:E.lin,done:()=>{rm(cr);
    obPieces(o.iron?'iron':'crate',wp.clone().setZ(.5),3,3,{pow:1.1});
    for(let i=0;i<5;i++){const p=new THREE.Mesh(geo.plank||(geo.plank=new THREE.BoxGeometry(.9,.16,.08)),cr.material);p.position.copy(wp).add(v3(rnd(.6),rnd(.6),.3));p.rotation.z=Math.random()*3;
      addPart(p,ov.scene,{v:v3(rnd(8),2+Math.random()*5,2+Math.random()*3),av:v3(rnd(10),rnd(10),rnd(10)),g:12,life:1.3,shrink:true})}
    flash(wp,3.2);if(o.prize===false)return;const c=coinMesh();c.position.copy(wp).setZ(.8);c.scale.setScalar(.01);add(c);const gl=sprite(glowTex,0xffe080,2.4);gl.position.copy(wp).setZ(.6);add(gl);
    tween(.45,e=>{c.scale.setScalar(Math.max(.01,e*1.6));c.position.z=.8+e*1.2;c.userData.spin.rotation.y+=.3;gl.material.opacity=e},{ease:E.outBack});
    if(o.text)popupTo(o.text,wp.clone().add(v3(0,1.1,1.5)),null,null,{h:.7,hold:.8});
    wait(.75,()=>{rm(gl);flyTo(c,o.to||'coins',.6,{s0:1.6,each:()=>c.userData.spin.rotation.y+=.4,done:()=>sfx.coin()})})}})}
function iceCrack(o){const cr=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:crackTex,transparent:true,opacity:0,depthWrite:false}));cr.position.copy(P(o.x,o.y)).setZ(.42);add(cr);
  tween(.15,e=>cr.material.opacity=e);starsAt(cr.position,5,0xffffff,.6);wait(.9,()=>tween(.3,e=>cr.material.opacity=1-e,{done:()=>rm(cr)}))}
function iceBreak(o){const wp=P(o.x,o.y,.1);
  // The ice picture cracks into 9 pieces, plus small sparkling shards.
  const card=obCard('ice',P(o.x,o.y,.45));tween(.18,(e,k)=>{card.rotation.z=Math.sin(k*50)*.05;card.scale.setScalar(1+k*.06)},{ease:E.lin,done:()=>{rm(card);obPieces('ice',P(o.x,o.y,.45),3,3)}});const mat=new THREE.MeshStandardMaterial({color:'#bdf0ff',transparent:true,opacity:.6,roughness:.05,metalness:.2,emissive:'#4aa8d0',emissiveIntensity:.5,depthWrite:false});
  for(let i=0;i<10;i++){const s=new THREE.Mesh(geo.shard||(geo.shard=new THREE.TetrahedronGeometry(.16)),mat.clone());s.position.copy(wp).add(v3(rnd(.9),rnd(.9),.3));
    addPart(s,ov.scene,{v:v3(rnd(9),rnd(8)+2,1.5+Math.random()*3),av:v3(rnd(12),rnd(12),rnd(12)),g:11,life:1.1,fade:true,op:.6})}
  starsAt(wp,8,0xffffff);flash(wp,3,0xbff4ff)}
function chainBreak(o){
  // The chain (or yarn) picture pulls tight, glows, then snaps into pieces; the letter tile underneath is free.
  const k=o.thread?'thread':'chain',wp=P(o.x,o.y,.4),card=obCard(k,wp);const gl=sprite(glowTex,o.thread?0xffe070:0xffd8a0,1.6);gl.position.copy(wp).setZ(wp.z-.05);gl.material.opacity=0;add(gl);
  tween(.32,(e,k2)=>{card.scale.setScalar(1-.08*Math.sin(k2*Math.PI));card.rotation.z=Math.sin(k2*45)*.05;gl.material.opacity=e*.9},{ease:E.lin,done:()=>{
    rm(card);rm(gl);
    if(o.thread){
      // Snip! The yarn splits in two halves that slide off, with little fluffs.
      obPieces(k,wp,2,1,{pow:.8});
      for(let i=0;i<8;i++){const f=sprite(glowTex,0xffd040,.25,false);f.position.copy(wp).add(v3(rnd(.4),rnd(.4),.2));addPart(f,ov.scene,{v:v3(rnd(4),2+Math.random()*3,1),g:6,life:.9,fade:true})}
    } else {
      obPieces(k,wp,3,3,{pow:1});starsAt(wp,6,0xffe0a0,.8)}
    flash(wp,2.6,o.thread?0xfff0a0:0xffd8a0)}})}
/** Iron Crate, first hit: the two iron bands snap off and fly away, a crack shows, the crate shakes (Update 1). */
function ironSnap(o){const wp=P(o.x,o.y,.35),m=new THREE.MeshStandardMaterial({color:'#5b6475',metalness:.75,roughness:.3,emissive:'#331a00'});
  for(const d of[-1,1]){const b=new THREE.Mesh(geo.band||(geo.band=new THREE.BoxGeometry(.95,.14,.08)),m);b.position.copy(wp).add(v3(0,d*.24,0));add(b);
    tween(.12,(e,k)=>{b.rotation.z=Math.sin(k*30)*.06},{ease:E.lin,done:()=>{rm(b);b.rotation.z=0;
      addPart(b,ov.scene,{v:v3(d*(3+Math.random()*3),2+Math.random()*3,2+Math.random()*2),av:v3(rnd(10),rnd(10),rnd(14)),g:11,life:1.1,shrink:true})}})}
  for(let i=0;i<6;i++){const bo=new THREE.Mesh(geo.bolt||(geo.bolt=new THREE.SphereGeometry(.06,8,6)),m);bo.position.copy(wp).add(v3(rnd(.8),rnd(.6),.1));addPart(bo,ov.scene,{v:v3(rnd(6),2+Math.random()*4,2),g:12,life:.9,shrink:true})}
  iceCrack(o);flash(wp,2.6,0xffc070);starsAt(wp,6,0xffe0a0,.7)}
/** A power tile fires: a bright beam sweeps its row (and its column for a 6+ letter power tile). */
function powerBlast(o){const wp=P(o.x,o.y,.6),cell=(o.cell||U)/U,bw=(o.bw||U*8)/U,bh=(o.bh||U*5)/U;
  const beam=(w,h,horiz)=>{const g=new THREE.Mesh(new THREE.PlaneGeometry(horiz?w:cell*.9,horiz?cell*.9:h),new THREE.MeshBasicMaterial({color:'#fff4b0',transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false}));
    if(horiz)g.position.set(P(o.bx+o.bw/2,0).x,wp.y,.6);else g.position.set(wp.x,P(0,o.by+o.bh/2).y,.6);g.scale.set(horiz?.05:1,horiz?1:.05,1);add(g);
    tween(.28,e=>{g.material.opacity=e;g.scale.set(horiz?Math.max(.05,e):1,horiz?1:Math.max(.05,e),1)},{ease:E.outCubic,done:()=>tween(.45,e=>g.material.opacity=1-e,{done:()=>rm(g)})})};
  beam(bw,bh,true);if(o.cross)beam(bw,bh,false);
  const rb=['#ff4d6d','#ffb020','#ffe14a','#4cd964','#3fa9ff','#b66bff'];for(let i=0;i<24;i++){const s2=sprite(starTex,new THREE.Color(rb[i%6]).getHex(),.35);s2.position.copy(wp);addPart(s2,ov.scene,{v:v3(rnd(10),rnd(7),2+Math.random()*2),drag:1.5,life:.9,fade:true})}
  flash(wp,5,0xffffff)}
/** A mystery tile shows its letter: a puff of sparkles. */
function reveal(o){const wp=P(o.x,o.y,.5);starsAt(wp,10,0x9fe8ff,.9);flash(wp,2.8,0xbff4ff)}
function goldBurst(o){const wp=P(o.x,o.y,.3);const sh=new THREE.Mesh(new THREE.PlaneGeometry(.25,1.4),new THREE.MeshBasicMaterial({color:'#ffffff',transparent:true,opacity:.8,blending:THREE.AdditiveBlending,depthWrite:false}));
  sh.rotation.z=.6;sh.position.copy(wp);add(sh);tween(.35,e=>sh.position.x=wp.x-.6+1.2*e,{ease:E.inOut,done:()=>rm(sh)});
  wait(.4,()=>{chunks(wp,'#ffcf3a',16,1.2,{metal:.6,rough:.2,emissive:'#5a3d00'});starsAt(wp,12,0xffd84a,1.2);flash(wp,3.5,0xffe080);coinBurstTo(wp,o.n||2)})}
function balloonPop(o){const wp=P(o.x,o.y-(o.cell||U)*.5,.75),g=new THREE.Group();const bm=new THREE.Mesh(new THREE.SphereGeometry(.42,24,18),new THREE.MeshStandardMaterial({color:'#ff4d6d',roughness:.18,metalness:.05}));bm.scale.y=1.18;g.add(bm);
  g.position.copy(wp);add(g);tween(.2,(e,k)=>{g.scale.setScalar(1+.35*e);g.rotation.z=Math.sin(k*40)*.08},{done:()=>{rm(g);
    for(let i=0;i<8;i++){const p=new THREE.Mesh(new THREE.PlaneGeometry(.22,.1),new THREE.MeshBasicMaterial({color:'#ff4d6d',side:THREE.DoubleSide,transparent:true}));p.position.copy(wp);
      addPart(p,ov.scene,{v:v3(rnd(10),rnd(10),rnd(4)+2),av:v3(rnd(20),rnd(20),rnd(20)),g:8,life:1,fade:true})}
    confettiAt(wp,40,1);const tx=textMesh('POP!',{h:.9,colors:['#ffe0ea','#ff6fa8','#c2185b'],stroke:'#5a0a2a'});tx.position.copy(wp).setZ(1.6);add(tx);
    tween(.6,e=>{tx.scale.setScalar(.4+e*1.1);tx.material.opacity=1-e*e},{done:()=>rm(tx)})}})}
function chestOpen(o){openChest(P(o.x,o.y,.4),o.n||3);popupTo('TREASURE!',P(o.x,o.y,1.6).add(v3(0,1.6,0)),null,null,{h:.8})}
function friendHop(o){const f=makeTiko();recolor(f,0x3fa9ff,o.c||'#ff7eb6');f.scale.setScalar(.48);f.position.copy(P(o.x,o.y,.25)).add(v3(0,-.48,0));add(f);
  const p0=f.position.clone();tween(.25,(e,k)=>f.rotation.z=Math.sin(k*Math.PI*4)*.3,{ease:E.lin});
  // Update 1.3: a slower, happy exit (about 1.6 s): a hop up, a gentle fall with a little bounce, a wave, then away.
  const bounce=k=>{const n=7.5625,d=2.75;if(k<1/d)return n*k*k;if(k<2/d)return n*(k-=1.5/d)*k+.75;if(k<2.5/d)return n*(k-=2.25/d)*k+.9375;return n*(k-=2.625/d)*k+.984375};
  wait(.3,()=>{tween(.45,(e,k)=>{f.position.set(p0.x+k*.4,p0.y+Math.sin(k*Math.PI*.5)*1.1,p0.z+k*.6);f.rotation.y=k*Math.PI},{ease:E.outCubic,done:()=>{
      const p1=f.position.clone();tween(.75,(e,k)=>{f.position.set(p1.x+k*.4,p1.y-bounce(k)*1.9,p1.z+k*.6);f.rotation.y=Math.PI+k*Math.PI},{ease:E.lin,done:()=>{
        const p2=f.position.clone();tween(.45,(e,k)=>{f.rotation.z=Math.sin(k*Math.PI*4)*.35*(1-k);f.position.set(p2.x+k*1.2,p2.y,p2.z+k*1.5);f.scale.setScalar(.48*(1-k*.6))},{ease:E.inCubic,done:()=>rm(f)})}})}});
    for(let i=0;i<10;i++){const h=sprite(heartTex,0xffffff,.4,false);h.position.copy(p0);addPart(h,ov.scene,{v:v3(rnd(4),2+Math.random()*3,1.5),life:1.4,fade:true})}
    popupTo('FRIEND SAVED!',p0.clone().add(v3(0,1.4,2)),null,null,{...GREEN_TXT,h:.7})})}

/* ---------- 3D tools (boosters), also drawn as icons for the booster buttons ---------- */
function mkWand(){const w=new THREE.Group();const st=new THREE.Mesh(new THREE.CylinderGeometry(.04,.05,1.3,10),std('#222233',.4));w.add(st);const tip=new THREE.Mesh(new THREE.CylinderGeometry(.045,.045,.18,10),std('#ffffff'));tip.position.y=.6;w.add(tip);
  const s=starMesh(.32,.14);s.position.y=.85;w.add(s);w.userData.star=s;return rich(w)}
function mkBulb(){const g=new THREE.Group();const bm=new THREE.MeshStandardMaterial({color:'#fff6c0',emissive:'#ffd84a',emissiveIntensity:.25,roughness:.1,transparent:true,opacity:.95});
  const bulb=new THREE.Mesh(new THREE.SphereGeometry(.45,24,18),bm);g.add(bulb);const bs=new THREE.Mesh(new THREE.CylinderGeometry(.22,.24,.4,16),std('#9aa3b5',.3,.5));bs.position.y=-.5;g.add(bs);g.userData.bm=bm;return rich(g)}
function mkUndo(){const g=new THREE.Group();const arc=new THREE.Mesh(new THREE.TorusGeometry(.5,.13,12,32,Math.PI*1.5),std('#ffb020',.3));g.add(arc);const cone=new THREE.Mesh(new THREE.ConeGeometry(.26,.42,16),arc.material);cone.position.set(0,-.5,0);cone.rotation.z=Math.PI/2;g.add(cone);return rich(g)}
function mkShuffle(){const g=new THREE.Group();for(const s of[0,1]){const a=new THREE.Mesh(new THREE.TorusGeometry(.42,.1,10,28,Math.PI*.8),std(s?'#7fe3ff':'#ff6fa8',.3));a.rotation.z=s*Math.PI;g.add(a);
  const c=new THREE.Mesh(new THREE.ConeGeometry(.2,.34,14),a.material);const ang=s*Math.PI+Math.PI*.8;c.position.set(Math.cos(ang)*.42,Math.sin(ang)*.42,0);c.rotation.z=ang;g.add(c)}return rich(g)}
function mkPlus3(){return textMesh('+3',{h:1,...GREEN_TXT})}
function mkBrush(){const g=new THREE.Group();const h=new THREE.Mesh(new THREE.CylinderGeometry(.06,.07,1.1,12),std('#a0622d',.6));h.position.y=.75;g.add(h);const fe=new THREE.Mesh(new THREE.CylinderGeometry(.11,.11,.22,12),std('#c9d2e0',.25,.6));fe.position.y=.15;g.add(fe);
  const br=new THREE.Mesh(new THREE.ConeGeometry(.16,.42,12),std('#ff6fa8',.6));br.rotation.x=Math.PI;br.position.y=-.15;g.add(br);g.userData.tip=br;return rich(g)}
function mkHourglass(){const g=new THREE.Group(),glass=new THREE.MeshStandardMaterial({color:'#cfefff',transparent:true,opacity:.5,roughness:.05});
  for(const s of[1,-1]){const c=new THREE.Mesh(new THREE.ConeGeometry(.4,.6,24,1,true),glass);c.position.y=s*.3;if(s>0)c.rotation.x=Math.PI;g.add(c);const cap=new THREE.Mesh(new THREE.CylinderGeometry(.5,.5,.1,24),std('#a0622d',.6));cap.position.y=s*.65;g.add(cap)}
  const sand=new THREE.Mesh(new THREE.ConeGeometry(.3,.3,20),std('#ffd84a',.6));sand.position.y=-.45;g.add(sand);return rich(g)}
function mkArrows(vert){const g=new THREE.Group();const m=std('#ff9a3c',.4);const bar=new THREE.Mesh(new THREE.CylinderGeometry(.09,.09,1.1,12),m);bar.rotation.z=Math.PI/2;g.add(bar);
  for(const s of[-1,1]){const a=new THREE.Mesh(new THREE.ConeGeometry(.25,.4,16),m);a.rotation.z=-s*Math.PI/2;a.position.x=s*.7;g.add(a)}if(vert)g.rotation.z=Math.PI/2;return rich(g)}
function mkSpinRing(){const g=new THREE.Group();const r=new THREE.Mesh(new THREE.TorusGeometry(.5,.1,12,36,Math.PI*1.6),std('#9be7ff',.3));g.add(r);const c=new THREE.Mesh(new THREE.ConeGeometry(.22,.36,14),r.material);c.position.set(.5,0,0);g.add(c);return rich(g)}
let mapT=null;function mapTex(){return mapT||(mapT=ctex(256,170,(x,w,h)=>{x.fillStyle='#f3dfb0';x.fillRect(0,0,w,h);x.strokeStyle='#b88a4a';x.lineWidth=8;x.strokeRect(4,4,w-8,h-8);x.setLineDash([10,9]);x.strokeStyle='#7a4a1e';x.lineWidth=5;
  x.beginPath();x.moveTo(30,140);x.bezierCurveTo(80,40,140,150,200,60);x.stroke();x.setLineDash([]);x.strokeStyle='#e5333d';x.lineWidth=10;x.beginPath();x.moveTo(186,46);x.lineTo(214,74);x.moveTo(214,46);x.lineTo(186,74);x.stroke()}))}
function mkMap(){const m=new THREE.Mesh(new THREE.BoxGeometry(1.5,1,.04),[std('#f3dfb0'),std('#f3dfb0'),std('#f3dfb0'),std('#f3dfb0'),new THREE.MeshStandardMaterial({map:mapTex(),roughness:.6}),std('#d8c08a')]);m.rotation.x=-.25;return m}
function mkVowel(){const t=makeTile('A','#e8457a');return t}
function mkScanner(){const g=new THREE.Group();const ring=new THREE.Mesh(new THREE.TorusGeometry(.42,.08,12,32),std('#ffc93c',.25,.5));g.add(ring);const gl=new THREE.Mesh(new THREE.CircleGeometry(.4,32),new THREE.MeshStandardMaterial({color:'#cfefff',transparent:true,opacity:.45,roughness:.05}));g.add(gl);
  const hd=new THREE.Mesh(new THREE.CylinderGeometry(.08,.09,.7,12),std('#7a4a2a',.5));hd.position.set(.5,-.5,0);hd.rotation.z=Math.PI/4;g.add(hd);return rich(g)}
function mkLock(){const g=new THREE.Group();const body=new THREE.Mesh(tileGeo(.62,.5,.2,.1,.04),std('#ffc93c',.25,.5));g.add(body);const sh=new THREE.Mesh(new THREE.TorusGeometry(.2,.06,10,20,Math.PI),std('#d9e0ea',.25,.6));sh.position.y=.25;g.add(sh);
  const kh=new THREE.Mesh(new THREE.CylinderGeometry(.06,.06,.05,12),std('#3a2a00'));kh.rotation.x=Math.PI/2;kh.position.z=.13;g.add(kh);g.userData.shackle=sh;return rich(g)}
function mkDouble(){const g=new THREE.Group();const s=starMesh(.6,.27);g.add(s);const t=textMesh('x2',{h:.5});t.position.z=.2;g.add(t);return g}
function mkCloud(){const cl=new THREE.Group();for(let i=0;i<5;i++){const m=new THREE.Mesh(new THREE.SphereGeometry(.32+((i*37)%10)/40,16,12),std(i%2?'#ffffff':'#e8eefc',.9));m.position.set(i*.32-.64,((i*53)%7)/40,0);cl.add(m)}
  for(let i=0;i<3;i++){const d=new THREE.Mesh(new THREE.SphereGeometry(.07,8,8),std('#3fa9ff',.3));d.position.set(i*.35-.35,-.45-(i%2)*.15,0);d.scale.y=1.5;cl.add(d)}return cl}
function mkJoker(){return mkCard(cardTex('🃏','JOKER',true))}
function mkTreasure(){const c=chest();return c}
function mkTiko(pink){const t=makeTiko();if(pink)recolor(t,0x3fa9ff,'#ff7eb6');return t}
const TOOLS={HAMMER:mkHammer,AXE:mkAxe,MAGNET:mkMagnet,DICE:mkDice,JOKER:mkJoker,MAGIC_SWAP:mkWand,HINT:mkBulb,UNDO:mkUndo,SHUFFLE:mkShuffle,PLUS_MOVES:mkPlus3,PAINT:mkBrush,
  FREE_MOVE:mkHourglass,ROW_SLIDE:()=>mkArrows(false),COLUMN_SLIDE:()=>mkArrows(true),SPIN:mkSpinRing,TREASURE_FINDER:mkMap,VOWEL_FLIP:mkVowel,SCANNER:mkScanner,LOCK:mkLock,DOUBLE:mkDouble,
  LETTER_RAIN:mkCloud,TIKO:()=>mkTiko(false),FRIEND:()=>mkTiko(true),CHEST:mkTreasure,COIN:()=>coinMesh(),BRICK:()=>{const m=new THREE.Mesh(tileGeo(1.2,.6,.45,.1,.05),std('#e0603c',.5));return m}};
/** How each tool sits in its icon. */
const ICON_POSE={HAMMER:{rz:-.6,s:.62,y:-.45},AXE:{rz:-.5,s:.75},MAGNET:{s:.95},DICE:{rx:.5,ry:.7,s:1.05},JOKER:{ry:-.3,s:.62},MAGIC_SWAP:{rz:-.5,s:.75,y:-.15},HINT:{s:.95,y:.1},UNDO:{s:1.0},
  SHUFFLE:{s:1.0},PLUS_MOVES:{s:.9},PAINT:{rz:-.6,s:.7,y:-.2},FREE_MOVE:{rz:.3,s:.9},ROW_SLIDE:{s:.85},COLUMN_SLIDE:{s:.85},SPIN:{s:1.0},TREASURE_FINDER:{s:.9},VOWEL_FLIP:{s:.8,ry:-.3},
  SCANNER:{s:.95},LOCK:{s:1.3},DOUBLE:{s:1.0},LETTER_RAIN:{s:.9},TIKO:{s:.6,y:-.55,ry:-.3},FRIEND:{s:.6,y:-.55,ry:-.3},CHEST:{s:1.1,rx:.3,ry:-.4},COIN:{s:1.4,rx:.2,ry:-.4},BRICK:{s:.8,rx:.3,ry:-.4}};
function toolMesh(k){const f=TOOLS[k]||mkHammer;return f()}


/** A tool in its icon pose, centred and scaled so its bigger side is [size] units (all tools look the same size). */
function fitTool(k,size){const m=toolMesh(k);const p=ICON_POSE[k]||{};m.rotation.set(p.rx||0,p.ry||0,p.rz||0);m.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(m);const sz=box.getSize(v3());const cen=box.getCenter(v3());m.position.sub(cen);
  const g=new THREE.Group();g.add(m);g.scale.setScalar(size/Math.max(sz.x,sz.y,.001));return g}

/* ---------- live 3D booster buttons on the right panel ---------- */
let panel=null;
function panelShow(o){const old=panel&&panel.items||[];panel={items:[],hold:panel?panel.hold:false,armed:panel?panel.armed:''};
  for(const s of (o.slots||[])){const prev=old.find(q=>q.k===s.k);let g;if(prev){g=prev.g;old.splice(old.indexOf(prev),1)}else{g=fitTool(s.k,1);add(g)}
    const base=P(s.x,s.y);const sc=(s.s/U)*.7;g.scale.setScalar(sc);g.position.copy(base);
    panel.items.push({k:s.k,g,base,ph:prev?prev.ph:Math.random()*6,jump:prev?prev.jump:-9,sc,u:s.s/U})}
  old.forEach(q=>rm(q.g))}
function panelHide(){if(panel)panel.items.forEach(q=>rm(q.g));panel=null}
function panelUpdate(dt,t){if(!panel)return;for(const q of panel.items){const g=q.g;g.visible=!panel.hold;if(!g.parent)add(g);
    const armed=panel.armed===q.k;const j=t-q.jump;let y=Math.sin(t*2.2+q.ph)*.05*q.u,ry=Math.sin(t*1.1+q.ph)*.55,s=q.sc;
    if(armed){y+=.12*q.u;ry=t*2.5;s*=1.12}
    if(j>=0&&j<.75){const e=j/.75;y+=Math.sin(e*Math.PI)*.75*q.u;ry+=E.outCubic(e)*Math.PI*2;s*=1+.25*Math.sin(e*Math.PI)}
    g.position.set(q.base.x,q.base.y+y,q.base.z+.3);g.rotation.y=ry;g.rotation.z=Math.sin(t*1.7+q.ph)*.08;g.scale.setScalar(s)}}
function panelTap(o){if(!panel)return;const q=panel.items.find(q=>q.k===o.k);if(q){q.jump=T;const p=q.g.position.clone();starsAt&&starsAt(p,5)}}

/** Renders every tool to a small picture and sends it to Kotlin (the booster buttons use them). */
function icons(o){if(!renderer)return;const keys=(o&&o.keys)||Object.keys(TOOLS);const size=(o&&o.size)||128;
  const rt=new THREE.WebGLRenderTarget(size,size,{format:THREE.RGBAFormat});const sc=new THREE.Scene();addLights(sc,{hemi:1,sun:.9,pos:[3,5,8]});
  const cam=new THREE.PerspectiveCamera(30,1,.1,50);cam.position.set(0,0,4.6);cam.lookAt(0,0,0);const buf=new Uint8Array(size*size*4);
  const c2=document.createElement('canvas');c2.width=size;c2.height=size;const x2=c2.getContext('2d');const img=x2.createImageData(size,size);
  for(const k of keys){const m=fitTool(k,1.9);
    const piv=m;sc.add(piv);
    renderer.setRenderTarget(rt);renderer.setClearColor(0x000000,0);renderer.clear();renderer.render(sc,cam);renderer.readRenderTargetPixels(rt,0,0,size,size,buf);renderer.setRenderTarget(null);
    for(let y=0;y<size;y++){const src=(size-1-y)*size*4;img.data.set(buf.subarray(src,src+size*4),y*size*4)}
    x2.putImageData(img,0,0);sc.remove(piv);try{WN.icon(k,c2.toDataURL('image/png'))}catch(e){}}
  rt.dispose();renderer.setClearColor(0x000000,0)}

function popIn(o,p,s=1.5){o.position.copy(p).add(v3(1.5,1.5,1.5));o.scale.setScalar(.01);add(o);return tween(.4,e=>{o.position.lerpVectors(p.clone().add(v3(1.5,1.5,1.5)),p,e);o.scale.setScalar(Math.max(.01,e*s))},{ease:E.outBack})}
function popOut(o,d=0){wait(d,()=>tween(.3,e=>{o.scale.multiplyScalar(.85);o.position.y+=.08},{done:()=>rm(o)}))}
/** Booster animations. The board itself (Compose) changes the tiles; this draws the tool and the sparkle. */
function booster(o){const k=o.k,tp=o.x!=null?P(o.x,o.y,.6):P(o.bx+o.bw/2,o.by+o.bh/2,.6);const top=P(o.bx+o.bw/2,o.by,1.2).add(v3(0,.3,0));const mid=P(o.bx+o.bw/2,o.by+o.bh/2,2.2);
  const cellsW=(o.cells||[]).map(q=>P(q.x,q.y,.5));
  switch(k){
  case'HAMMER':{const h=mkHammer();const piv=tp.clone().add(v3(1.3,-.2,0));popIn(h,piv,1.1);h.rotation.z=-.5;wait(.32,()=>tween(.22,e=>h.rotation.z=-.5+(Math.PI/2+.5)*e,{ease:E.inCubic,done:()=>{starsAt(tp,8);flash(tp,2.6);
    tween(.2,e=>h.rotation.z=Math.PI/2-.4*e,{ease:E.outBack});popOut(h,.35)}}));break}
  case'AXE':{const a=mkAxe();a.position.copy(tp).add(v3(-1.6,.6,0));a.scale.setScalar(1.3);add(a);tween(.38,(e,k2)=>{a.position.lerpVectors(tp.clone().add(v3(-1.6,.6,0)),tp.clone().add(v3(.2,0,0)),e);a.rotation.z=-k2*Math.PI*3},{ease:E.inCubic,done:()=>{flash(tp,3);starsAt(tp,8);popOut(a,.2)}});break}
  case'MAGNET':{const m=mkMagnet();const p=tp.clone().add(v3(0,1.8,.8));popIn(m,p,1.3);const l=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:'#7fe3ff'}));add(l);
    tween(.5,(e,k2)=>{m.rotation.z=Math.sin(k2*60)*.05;const a=m.position.clone().add(v3(0,-.4,0));const pts=[];for(let s=0;s<=8;s++){const q=a.clone().lerp(tp,s/8);if(s&&s<8)q.add(v3(rnd(.35),rnd(.35),rnd(.2)));pts.push(q)}l.geometry.setFromPoints(pts)},{delay:.3,ease:E.lin,done:()=>{rm(l);coinBurstTo(tp,3);starsAt(tp,10,0xffd84a);popOut(m,.4)}});break}
  case'DICE':{const d=mkDice();const s=tp.clone().add(v3(3,-2.5,2));d.position.copy(s);d.scale.setScalar(1.1);add(d);tween(.75,(e,k2)=>{d.position.lerpVectors(s,tp.clone().setZ(1),e);d.position.z+=Math.abs(Math.sin(k2*Math.PI*3))*(1-k2)*1.5;d.rotation.set(k2*12,k2*9,k2*4)},{ease:E.outCubic,done:()=>{d.rotation.set(0,0,0);starsAt(tp,6);tween(.3,e=>d.scale.setScalar(Math.max(.01,1.1*(1-e))),{delay:.35,done:()=>rm(d)})}});break}
  case'JOKER':{const c=mkJoker();const st=mid.clone().setZ(4);c.position.copy(st);add(c);tween(.6,(e,k2)=>{c.position.lerpVectors(st,tp.clone().setZ(.8),e);c.rotation.y=(1-e)*Math.PI*4;c.scale.setScalar(1.2-.5*e)},{ease:E.outCubic,done:()=>{flash(tp,3);
    tween(.25,e=>c.scale.setScalar(Math.max(.01,.7*(1-e))),{delay:.15,done:()=>rm(c)});starsAt(tp,14,0xff9ec7);starsAt(tp,8,0x7fe3ff)}});break}
  case'MAGIC_SWAP':{const w=mkWand();popIn(w,top.clone().add(v3(0,-.5,.4)),1.2);tween(.6,(e,k2)=>{w.rotation.z=Math.sin(k2*Math.PI*3)*.5;const sp=sprite(starTex,0x9be7ff,.25);sp.position.copy(wpos(w.userData.star));addPart(sp,ov.scene,{v:v3(rnd(1),-1,0),life:.6,fade:true})},{delay:.3,ease:E.lin});
    wait(.9,()=>{cellsW.forEach(p=>{starsAt(p,8,0x9be7ff);flash(p,2.2,0x9be7ff)});popOut(w,.2)});break}
  case'HINT':{const g=mkBulb();popIn(g,top.clone().add(v3(0,-.4,.4)),1.1);const gl=sprite(glowTex,0xffe27a,.01);g.add(gl);
    wait(.4,()=>{tween(.6,(e,k2)=>{const f=k2<.6?(Math.sin(k2*60)>0?1:.2):1;g.userData.bm.emissiveIntensity=1.3*e*f;gl.scale.setScalar(3*e*f)},{ease:E.lin});wait(.7,()=>{cellsW.forEach(p=>flash(p,2.2,0xffe27a));popOut(g,.9)})});break}
  case'UNDO':{const g=mkUndo();popIn(g,mid,1.7);tween(.8,e=>g.rotation.z=e*Math.PI*2,{delay:.25,ease:E.inOut,done:()=>popOut(g,.1)});break}
  case'SHUFFLE':{const r=new THREE.Mesh(new THREE.TorusGeometry(Math.min(o.bw,o.bh)/U*.42,.08,10,64),new THREE.MeshBasicMaterial({color:'#9be7ff',transparent:true,depthWrite:false}));r.position.copy(P(o.bx+o.bw/2,o.by+o.bh/2,.6));add(r);
    const s=mkShuffle();popIn(s,mid,1.5);tween(1.1,(e,k2)=>{r.rotation.z=-k2*8;r.material.opacity=Math.sin(k2*Math.PI);s.rotation.z=-k2*10;r.scale.setScalar(.6+.4*Math.sin(k2*Math.PI))},{ease:E.inOut,done:()=>{rm(r);popOut(s)}});break}
  case'PLUS_MOVES':{const m=mkPlus3();m.position.copy(mid);m.scale.setScalar(.01);add(m);tween(.5,(e,k2)=>{m.scale.setScalar(Math.max(.01,e*1.6));m.rotation.y=(1-k2)*Math.PI*2},{ease:E.outBack});confettiAt(mid,30,2);wait(.8,()=>flyTo(m,'moves',.55,{s0:1.6}));break}
  case'PAINT':{const g=mkBrush();popIn(g,tp.clone().add(v3(-.5,.3,.5)),1.1);g.rotation.z=-.5;wait(.35,()=>tween(.7,(e,k2)=>{g.position.x=tp.x+Math.sin(k2*Math.PI*3)*.5;if(Math.random()<.4){const sp=new THREE.Mesh(new THREE.CircleGeometry(.07,10),new THREE.MeshBasicMaterial({color:'#ff6fa8'}));sp.position.copy(wpos(g.userData.tip));addPart(sp,ov.scene,{v:v3(rnd(4),rnd(3),2),g:6,life:.7})}},
    {ease:E.lin,done:()=>{starsAt(tp,8,0xff9ec7);popOut(g)}}));break}
  case'FREE_MOVE':{const g=mkHourglass();popIn(g,mid,1.6);wait(.45,()=>tween(.6,e=>g.rotation.z=e*Math.PI,{ease:E.outBack,done:()=>{popupTo('FREE MOVE!',mid.clone().add(v3(0,-1.2,.2)),'moves',null,GREEN_TXT);popOut(g,.5)}}));break}
  case'ROW_SLIDE':case'COLUMN_SLIDE':{const v=k==='COLUMN_SLIDE';const g=mkArrows(v);popIn(g,tp.clone().setZ(1.2),1.3);tween(.8,(e,k2)=>{const s=1+Math.sin(k2*Math.PI*4)*.2;g.scale.setScalar(1.3*s)},{delay:.3,ease:E.lin,done:()=>popOut(g)});
    cellsW.forEach((p,i)=>wait(.3+i*.05,()=>starsAt(p,3,0xffb060,.6)));break}
  case'SPIN':{const c=cellsW.length?cellsW.reduce((a,b)=>a.add(b),v3()).multiplyScalar(1/cellsW.length):tp;const ring=new THREE.Mesh(new THREE.TorusGeometry(1.15,.06,10,48),new THREE.MeshBasicMaterial({color:'#9be7ff',transparent:true}));ring.position.copy(c).setZ(.7);add(ring);
    tween(.8,(e,k2)=>{ring.rotation.z=-k2*4;ring.material.opacity=Math.sin(k2*Math.PI)},{ease:E.inOut,done:()=>rm(ring)});break}
  case'TREASURE_FINDER':{const m=new THREE.Mesh(new THREE.PlaneGeometry(2.6,1.7),new THREE.MeshBasicMaterial({map:mapTex(),side:THREE.DoubleSide,transparent:true}));m.position.copy(mid);m.scale.set(.02,1,1);add(m);
    tween(.45,e=>m.scale.x=Math.max(.02,e),{ease:E.outBack});wait(1.0,()=>tween(.3,e=>{m.scale.setScalar(Math.max(.01,1-e));m.position.lerp(tp,e)},{done:()=>rm(m)}));break}

  case'SCANNER':{const g=mkScanner();const a=P(o.bx,o.by+o.bh*.3,1),b=P(o.bx+o.bw,o.by+o.bh*.7,1);popIn(g,a,1.2);tween(1.4,(e,k2)=>{g.position.lerpVectors(a,b,e);g.position.y+=Math.sin(k2*Math.PI*2)*.8},{delay:.3,ease:E.inOut,done:()=>popOut(g)});break}
  case'LOCK':{const g=mkLock();g.position.copy(tp).add(v3(0,3,.2));add(g);tween(.55,e=>g.position.y=tp.y+3*(1-e),{ease:E.outBounce,done:()=>{flash(tp,2.2,0xffe080);starsAt(tp,8,0xffd84a);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.6,.05,8,40),new THREE.MeshBasicMaterial({color:'#ffd84a',transparent:true}));ring.position.copy(tp);add(ring);tween(.5,e=>{ring.scale.setScalar(1+e*.6);ring.material.opacity=1-e},{done:()=>rm(ring)});
    tween(.35,e=>{g.scale.setScalar(1-.6*e);g.position.set(tp.x+.38*e,tp.y+.38*e,tp.z)},{delay:.25,done:()=>rm(g)})}});break}
  case'UNLOCK':{const g=mkLock();g.position.copy(tp).add(v3(.38,.38,.2));g.scale.setScalar(.5);add(g);const sh=g.userData.shackle;tween(.3,e=>{g.scale.setScalar(.5+.6*e);g.position.copy(tp).add(v3(.38*(1-e),.38*(1-e)+e*.6,.4))},{ease:E.outBack,done:()=>{
    tween(.25,e=>{sh.position.y=.25+.18*e;sh.rotation.y=e*1.2},{done:()=>{starsAt(tp,10,0xffd84a);flash(tp,2.4,0xffe080);tween(.4,e=>{g.position.y+=.05;g.scale.setScalar(1.1*(1-e)+.01)},{delay:.2,done:()=>rm(g)})}})}});break}
  case'DOUBLE':{const s=mkDouble();s.position.copy(mid);s.scale.setScalar(.01);add(s);tween(.55,(e,k2)=>{s.scale.setScalar(Math.max(.01,e*1.6));s.rotation.y=(1-k2)*Math.PI*2},{ease:E.outBack});wait(1.1,()=>popOut(s));break}
  case'VOWEL_FLIP':case'LETTER_RAIN':{const vr=k==='VOWEL_FLIP',dc=vr?'#ff6fa8':'#3fa9ff',fc=vr?0xffb3d9:0x9be7ff;const cl=mkCloud();cl.scale.setScalar(1.6);const y=top.y+.3;cl.position.set(top.x-o.bw/U,y,1);add(cl);tween(.5,e=>cl.position.x=top.x-o.bw/U*(1-e),{ease:E.outCubic});
    cellsW.forEach((p,i)=>wait(.5+i*.15,()=>{const d=new THREE.Mesh(new THREE.SphereGeometry(.1,10,8),std(dc,.3));d.scale.y=1.6;d.position.set(p.x,y,1);add(d);tween(.35,e=>d.position.y=y+(p.y-y)*e,{ease:E.inQuad,done:()=>{rm(d);flash(p,2,fc);starsAt(p,5,fc)}})}));
    wait(1.6,()=>tween(.45,e=>cl.position.x=top.x+o.bw/U*1.2*e,{ease:E.inCubic,done:()=>rm(cl)}));break}
  }}

/* ---------- Levels 1-3: big 3D WORDNOID! instead of the win window ---------- */
let bigObjs=[];
function bigWin(o){bigClear();const txt=(o.text||'WORDNOID!').replace(/[^A-Z!]/g,'');const letters=[...txt.replace('!','')];const n=letters.length;
  const fit=Math.min(1.5,(W/U*.8)/(n*1.08)),gap=1.08*fit,c=P(W/2,H*.34);
  const cols=['#e8457a','#f2861e','#ffc93c','#39b86a','#2a8fe0','#7b4dff','#ff6fa8','#2bb5c9'];
  const tiles=letters.map((ch,i)=>{const t=makeTile(ch,cols[i%cols.length]);const end=v3(c.x+(i-(n-1)/2)*gap,c.y,.6),st=end.clone().add(v3(rnd(3),7,3));t.position.copy(st);t.scale.setScalar(.92*fit);t.visible=false;add(t);bigObjs.push(t);
    wait(.1+i*.12,()=>{t.visible=true;snd('note'+Math.min(9,2+i));tween(.45,(e,k)=>{t.position.lerpVectors(st,end,e);t.rotation.set((1-k)*6,(1-k)*4,0)},{ease:E.outBack,done:()=>{flash(end,2*fit);starsAt(end,5)}})});
    t.userData.end=end;return t});
  const go=.1+n*.12+.5;
  wait(go,()=>{snd('fanfare');tiles.forEach((t,i)=>tween(1.8,(e,k)=>{t.position.y=t.userData.end.y+Math.abs(Math.sin(k*Math.PI*3-i*.45))*.35*fit;t.rotation.y=Math.sin(k*Math.PI*2+i*.6)*.35},{ease:E.lin}));
    confettiAt(c.clone().setZ(1),140,5);const r=rays(7,0xffd84a);r.position.copy(c).setZ(-.5);r.scale.setScalar(.01);add(r);bigObjs.push(r);tween(.5,e=>r.scale.setScalar(Math.max(.01,e*fit*1.4)),{ease:E.outBack});
    // Tiko jumps up under the word and cheers.
    const tk=makeTiko();tk.scale.setScalar(.9*Math.max(.7,fit));const tp=c.clone().add(v3(0,-gap*1.2-1.5*Math.max(.7,fit),.8));tk.position.copy(tp).add(v3(0,-3,0));add(tk);bigObjs.push(tk);
    tween(.5,e=>tk.position.y=tp.y-3*(1-e),{ease:E.outBack,done:()=>tween(1.4,(e,k)=>{tk.position.y=tp.y+Math.abs(Math.sin(k*Math.PI*4))*.5;tk.rotation.y=Math.sin(k*Math.PI*2)*.5},{ease:E.lin})})});
  wait(go+.3,()=>fireworks({n:4}));
  wait(go+2.4,()=>{tiles.forEach((t,i)=>wait(i*.04,()=>{const wp=wpos(t);rm(t);chunks(wp,t.userData.mat.color,8,1);starsAt(wp,4)}));bigObjs.slice(n).forEach(x=>tween(.3,e=>x.scale.multiplyScalar(.8),{done:()=>rm(x)}));
    wait(.5,()=>{bigObjs=[];emit('bigWinDone')})})}
function bigClear(){bigObjs.forEach(rm);bigObjs=[]}
/** Coins or Letter Bricks fly from a spot into a counter, one by one; each landing tells Kotlin (to count up). */
function flyTo2(o){const from=P(o.x,o.y,1.2),to=o.to;const n=o.n||3;for(let i=0;i<n;i++){const m=o.brick?brickMesh('',true):coinMesh();if(o.brick)m.scale.setScalar(.55);
    m.position.copy(from).add(v3(rnd(1.2),rnd(.8),0));const s0=m.scale.x;const s=m.scale.x;m.scale.setScalar(.01);add(m);
    tween(.3,e=>m.scale.setScalar(Math.max(.01,s*e)),{delay:i*.12,ease:E.outBack});
    flyTo(m,to,.7,{delay:.35+i*.12,s0,up:2,each:()=>{m.rotation.y+=.2},done:()=>{snd(o.brick?'clack':'coin');emit('flyIn',{brick:!!o.brick,i})}})}
  wait(.35+n*.12+.8,()=>emit('flyDone',{brick:!!o.brick}))}

/* ---------- booster help card: a looping 3D demo in the card ---------- */
let demoTok=0,demoObjs=[];
function demoClear(){demoTok++;demoObjs.forEach(rm);demoObjs=[]}
function demo(o){demoClear();const tok=demoTok;const k=o.k;const cx=o.x+o.w/2,cy=o.y+o.h/2;const sz=Math.min(o.w/4.2,o.h/1.6);const u=sz/U;
  const word=k==='MAGIC_SWAP'?['C','T','A']:k==='JOKER'?['C','Q','T']:['C','A','Z','T'];const n=word.length;
  const pos=i=>P(cx+(i-(n-1)/2)*sz*1.08,cy+sz*.15,.2);
  const live=()=>tok===demoTok;
  function lay(){demoObjs.forEach(rm);demoObjs=[];return word.map((ch,i)=>{const t=makeTile(ch,'#2a8fe0');t.scale.setScalar(.92*u);t.position.copy(pos(i));add(t);demoObjs.push(t);return t})}
  function cheer(tiles,label){tiles.forEach((t,i)=>{const m=t.userData.mat;wait(i*.08,()=>{if(!live())return;snd('note'+(3+i*2));tween(.3,(e,kk)=>{t.position.z=.2+Math.sin(kk*Math.PI)*.6*u;m.emissive.setRGB(.3*e,.28*e,.1*e)},{ease:E.lin})})});
    const tx=textMesh(label,{h:.55*u*1.6,...GREEN_TXT});tx.position.copy(P(cx,o.y+sz*.35,.8));add(tx);demoObjs.push(tx)}
  function run(){if(!live())return;const tiles=lay();
    if(k==='HAMMER'){const target=tiles[2];const tp=target.position.clone();const h=mkHammer();h.scale.setScalar(u*1.1);h.position.copy(tp).add(v3(1.3*u,-.2*u,.6));h.rotation.z=-.5;h.visible=false;add(h);demoObjs.push(h);
      wait(.8,()=>{if(!live())return;h.visible=true;tween(.25,e=>h.rotation.z=-.5+(Math.PI/2+.5)*e,{delay:.2,ease:E.inCubic,done:()=>{if(!live())return;snd('bang');flash(tp,2*u);starsAt(tp,8);chunks(tp,target.userData.mat.color,10,u);rm(target);h.visible=false;
        // The tiles on the right slide over: CAT!
        tween(.3,e=>tiles[3].position.x=tp.x+(pos(3).x-tp.x)*(1-e),{ease:E.outCubic,done:()=>{if(live())cheer([tiles[0],tiles[1],tiles[3]],'CAT!')}})}})})}
    if(k==='JOKER'){const target=tiles[1];const tp=target.position.clone();const c=mkJoker();c.scale.setScalar(u*.9);c.position.copy(tp).add(v3(0,2*u,1.5));c.visible=false;add(c);demoObjs.push(c);
      wait(.8,()=>{if(!live())return;c.visible=true;snd('sparkle');tween(.6,(e,kk)=>{c.position.lerpVectors(tp.clone().add(v3(0,2*u,1.5)),tp.clone().setZ(.6),e);c.rotation.y=(1-e)*Math.PI*4},{ease:E.outCubic,done:()=>{if(!live())return;
        flash(tp,2.4*u);starsAt(tp,12,0xff9ec7);rm(c);rm(target);const st=makeTile('★','#e8457a');st.scale.setScalar(.92*u);st.position.copy(tp);add(st);demoObjs.push(st);
        wait(.5,()=>{if(live())cheer([tiles[0],st,tiles[2]],'CAT! ★ = A')})}})})}
    if(k==='MAGIC_SWAP'){const a=tiles[1],b=tiles[2];const pa=a.position.clone(),pb=b.position.clone();const w=mkWand();w.scale.setScalar(u*1.1);w.position.copy(pa.clone().lerp(pb,.5)).add(v3(0,1.4*u,1));w.visible=false;add(w);demoObjs.push(w);
      wait(.8,()=>{if(!live())return;w.visible=true;snd('sparkle');tween(.5,(e,kk)=>w.rotation.z=Math.sin(kk*Math.PI*3)*.5,{ease:E.lin,done:()=>{if(!live())return;w.visible=false;starsAt(pa,6,0x9be7ff);starsAt(pb,6,0x9be7ff);snd('whoosh');
        tween(.5,(e,kk)=>{a.position.lerpVectors(pa,pb,e);b.position.lerpVectors(pb,pa,e);a.position.z=pa.z+Math.sin(kk*Math.PI)*1.2*u;b.position.z=pb.z-Math.sin(kk*Math.PI)*.2},{ease:E.inOut,done:()=>{if(live())cheer([tiles[0],b,a],'CAT!')}})}})})}
    wait(4.2,run)}
  run()}

/* ---------- win, lose, confetti ---------- */
function brickMesh(ch,lit){const g=new THREE.Group();const m=new THREE.Mesh(geo.brick||(geo.brick=tileGeo(1.36,.66,.5,.12,.06)),std(lit?'#e0603c':'#8a8f9c',.5));g.add(m);
  const tex=ctex(256,128,(x,w,h)=>{for(let i=0;i<70;i++){x.fillStyle=Math.random()<.5?'rgba(255,255,255,.13)':'rgba(90,20,0,.15)';x.fillRect(Math.random()*w,Math.random()*h,4,4)}
    x.font='100px "Lilita One",sans-serif';x.textAlign='center';x.textBaseline='middle';x.lineJoin='round';x.lineWidth=12;x.strokeStyle=lit?'#7a2410':'#4a4f5c';x.strokeText(ch,w/2,h/2+7);
    const gr=x.createLinearGradient(0,22,0,108);gr.addColorStop(0,lit?'#fff6b0':'#e6e8ee');gr.addColorStop(1,lit?'#ffb300':'#a3a7b3');x.fillStyle=gr;x.fillText(ch,w/2,h/2+7)});
  const p=new THREE.Mesh(new THREE.PlaneGeometry(1.3,.64),new THREE.MeshBasicMaterial({map:tex,transparent:true}));p.position.z=.314;g.add(p);return g}
let winObjs=[];
/** Big W-I-N bricks drop into a box in the given rect. [n] bricks are earned (the others stay grey). */
function win(o){winClear();const c=P(o.x+o.w/2,o.y+o.h/2);const unitsW=o.w/U,sc=Math.min(unitsW/6.2,(o.h/U)/2.4);const g=new THREE.Group();g.position.copy(c);g.scale.setScalar(sc);g.rotation.x=.38;add(g);winObjs.push(g);
  const addm=(m,x,y,z)=>{m.position.set(x,y,z);g.add(m);return m};
  addm(new THREE.Mesh(new THREE.BoxGeometry(5.9,.14,2.3),std('#ffc93c',.3,.35)),0,-.62,0);addm(new THREE.Mesh(new THREE.BoxGeometry(5.6,.55,2.0),std('#2453d6',.5)),0,-.275,0);addm(new THREE.Mesh(new THREE.BoxGeometry(5.8,.14,2.2),std('#ffc93c',.3,.35)),0,.07,0);
  const TOP=.14,SX=[-1.8,0,1.8];const slots=SX.map(x=>addm(new THREE.Mesh(new THREE.BoxGeometry(1.5,.05,.85),new THREE.MeshStandardMaterial({color:'#14308f',emissive:'#ffc93c',emissiveIntensity:0,roughness:.4})),x,TOP+.02,0));
  [...'WIN'].forEach((ch,i)=>{const lit=i<(o.n==null?3:o.n);const b=brickMesh(ch,lit);b.visible=false;g.add(b);
    wait(.35+i*.5,()=>{const x=SX[i],s=v3(x+rnd(2),7.5,2.5),e=v3(x,TOP+.33,0),r0=[rnd(6),rnd(6),rnd(3)];b.visible=true;snd('whoosh');
      tween(.5,(k,lin)=>{b.position.lerpVectors(s,e,k);const r=1-E.outCubic(lin);b.rotation.set(r0[0]*r,r0[1]*r,r0[2]*r)},{ease:E.inQuad,done:()=>{snd(lit?'star':'clack');emit('brick',{i,lit});
        tween(.4,(q,k)=>{const sq=1-Math.sin(k*Math.PI*2)*(1-k)*.28;b.scale.set(1/Math.sqrt(sq),sq,1/Math.sqrt(sq));b.position.y=TOP+.33*sq},{ease:E.lin});
        if(lit){tween(.5,(q,k)=>slots[i].material.emissiveIntensity=k<.3?k/.3:Math.max(.35,1-(k-.3)),{ease:E.lin});
          for(let n=0;n<10;n++){const st=sprite(starTex,0xffd84a,.45);st.position.copy(wpos(b)).add(v3(0,.5,.5));addPart(st,ov.scene,{v:v3(rnd(6),3+Math.random()*4,rnd(2)+1),g:7,life:1.1,fade:true})}}}})})});
  if(o.voice)wait(.35+2*.5+.5,()=>emit('winLanded'))}
function winClear(){winObjs.forEach(rm);winObjs=[]}
function confetti(o){confettiAt(P(o.x,o.y,1),o.n||80,o.spread||4)}
function fireworks(o){const n=o.n||4;for(let i=0;i<n;i++)wait(i*.35,()=>{const p=P(W*(.2+.6*Math.random()),H*(.2+.3*Math.random()),1.5);snd('bang');flash(p,5,[0xffe27a,0xff9ec7,0x7fe3ff,0xb8f27a][i%4]);
  for(let k=0;k<26;k++){const s=sprite(starTex,[0xffe27a,0xff9ec7,0x7fe3ff,0xb8f27a][(i+k)%4],.35);s.position.copy(p);const a=k/26*Math.PI*2;addPart(s,ov.scene,{v:v3(Math.cos(a)*6,Math.sin(a)*6,rnd(2)),g:3,drag:1.2,life:1.3,fade:true})}})}
/** Out of moves: the tiles turn grey and fall. */
let loseTiko=null,tearT=0;
function lose(o){const grey=new THREE.Color('#7d8291');const tiles=o.cells.map(q=>tileAt(q));
  tiles.forEach((t,i)=>{const q=o.cells[i];const a=t.userData.mat.color.clone();tween(.6,e=>t.userData.mat.color.copy(a).lerp(grey,e),{delay:((q.x-o.cells[0].x)+(q.y-o.cells[0].y))/U*.05})});
  wait(.3,()=>bigMsg('OUT OF MOVES!',1.6));
  // Tiko stands by the board and gets sad (head down, tears).
  if(o.tx!=null){const tk=makeTiko();tk.scale.setScalar(Math.max(.9,(o.ts||110)/U/1.9));tk.position.copy(P(o.tx,o.ty,.6));tk.rotation.y=.35;tk.scale.y*=.01;add(tk);loseTiko=tk;tk.userData.sad=T;
    const s1=tk.scale.x;tween(.4,e=>tk.scale.y=Math.max(.01,s1*e),{ease:E.outBack})}
  wait(1.1,()=>tiles.map((t,i)=>[t,o.cells[i]]).sort((a,b)=>a[1].y-b[1].y||a[1].x-b[1].x).forEach(([t],i)=>wait(i*.035,()=>{addPart(t,ov.scene,{v:v3(rnd(1.5),Math.random()*1.5,1+Math.random()),av:v3(rnd(3)-2,rnd(2),rnd(3)),g:9,life:2.2});if(i%5===0)sfx.clack()})));
  wait(2.6,()=>{snd('bang');emit('loseDone')})}
function loseHide(){if(loseTiko)rm(loseTiko);loseTiko=null}
function loseUpdate(dt,t){const tk=loseTiko;if(!tk||!tk.parent)return;tk.rotation.x=Math.min(.35,(T-tk.userData.sad)*.5);tk.rotation.y=.35+Math.sin(t*2)*.15;
  if((tearT-=dt)<0){tearT=.7;const d=sprite(glowTex,0x7fd0ff,.18*tk.scale.x/1.3,false);d.position.copy(wpos(tk)).add(v3(.15,.9,.6).multiplyScalar(tk.scale.x/1.3));addPart(d,ov.scene,{v:v3(0,-.5,.3),g:4,life:.9,fade:true})}}

/* ---------- mystery cards (Compose handles the taps on the same rects) ---------- */
let cardSet=null;
function cards(o){cardsClear();const from=P(o.fx,o.fy,0);const list=o.items.map((it,i)=>{const r=o.rects[i];const c=mkCard(cardTex(it.emoji,it.name,it.rare));c.userData.it=it;c.rotation.y=Math.PI;c.position.copy(from);c.scale.setScalar(.2);add(c);
    const home=P(r.x+r.w/2,r.y+r.h/2);const s=(r.h/U)/1.55;c.userData.home=home;c.userData.s=s;
    tween(.6,e=>{c.position.lerpVectors(from,home,e);c.scale.setScalar(.2+(s-.2)*e);c.rotation.z=(1-e)*3},{delay:i*.15,ease:E.outBack,done:()=>sfx.clack()});return c});
  cardSet={list,picked:false,rays:null};snd('sparkle')}
function cardPick(o){const S=cardSet;if(!S||S.picked)return;const i=o.i,c=S.list[i];if(!c)return;S.picked=true;const it=c.userData.it;
  const r=rays(it.rare?7:5,it.rare?0xffd84a:0xffffff);r.position.copy(c.userData.home).setZ(1.2);r.scale.setScalar(.01);add(r);S.rays=r;const to=c.userData.home.clone().setZ(1.6);to.y+=.3;
  tween(.55,(e,k)=>{c.position.lerpVectors(c.userData.home,to,e);c.rotation.y=Math.PI+e*Math.PI;c.scale.setScalar(c.userData.s*(1+.25*e));r.scale.setScalar(Math.max(.01,e*c.userData.s))},{ease:E.outBack,done:()=>{
    snd('fanfare');starsAt(c.position,it.rare?20:10,it.rare?0xffd84a:0xffffff);if(it.rare)confettiAt(c.position,60,2);
    S.list.forEach((x,j)=>{if(j!==i)tween(.5,e=>{x.rotation.y=Math.PI+e*Math.PI;x.material[4].color.setScalar(1-.45*e)},{delay:.3+j*.1,ease:E.inOut})});
    wait(1.8,()=>{rm(r);flyTo(c,'bag',.6,{s0:c.userData.s*1.25,done:()=>emit('cardDone',{i})});S.list.forEach((x,j)=>{if(j!==i)tween(.3,e=>x.scale.setScalar(Math.max(.01,x.userData.s*(1-e))),{done:()=>rm(x)})})})}})}
function cardsClear(){if(cardSet){cardSet.list.forEach(rm);rm(cardSet.rays)}cardSet=null}

/* ---------- boss: Scramble sits behind the board's top edge ---------- */
let boss=null;
function bossShow(o){bossHide();const BS=makeBoss(o.kind|0);const sc=(o.w/U)/8.2;const topY=P(0,o.y).y,cx=P(o.x+o.w/2,0).x;
  // Clip the body at the board's top edge as seen from the camera, so he is always behind the board.
  const cp=ov.cam.position;const n=v3(0,cp.z,topY-cp.y).normalize();const plane=new THREE.Plane(n,-n.y*topY);
  BS.g.traverse(m=>{if(m.isMesh){m.material=m.material.clone();m.material.clippingPlanes=[plane]}});BS.skin=null;BS.g.traverse(m=>{if(m.isMesh&&m.material.color&&m.material.color.getHexString()===BS.skinHex&&!BS.skin)BS.skin=m.material});
  const root=v3(cx,topY-1.15*sc,-2.7*sc);BS.g.scale.setScalar(sc);BS.g.position.copy(root);add(BS.g);
  const skin=new THREE.MeshStandardMaterial({color:'#'+BS.skinHex,roughness:.45});BS.arms.forEach(a=>Object.values(a).forEach(m=>{m.material=skin;add(m)}));
  BS.hands.forEach((h,i)=>{const s=i?1:-1;h.scale.setScalar(sc);h.userData.grip=v3(cx+s*(o.w/U)*.36,topY+.18*sc,-.05);h.position.copy(h.userData.grip);h.rotation.set(0,0,-s*.15);add(h)});
  const bar=new THREE.Group();const bg=new THREE.Mesh(new THREE.PlaneGeometry(2.6,.34),new THREE.MeshBasicMaterial({color:'#1b1440'}));bar.add(bg);
  const fill=new THREE.Mesh(new THREE.PlaneGeometry(2.46,.22),new THREE.MeshBasicMaterial({color:'#ff4d6d'}));fill.position.z=.01;bar.add(fill);
  const nm=textMesh(o.name||'SCRAMBLE',{h:.48,colors:['#ffe0f0','#ff8fd0','#c2187a'],stroke:'#3a0030'});nm.position.set(0,.45,.02);bar.add(nm);
  bar.position.set(cx+(o.w/U)*.5+1.4*sc*1.2,topY+1.25*sc,-.5);bar.scale.setScalar(Math.max(.6,sc*1.3));add(bar);
  boss={BS,sc,topY,cx,root,bar,fill,hp:o.hp==null?1:o.hp,state:'idle',stT:T,armT:null,rel:0,grin:0,dizzy:[]};setHp(boss.hp,true)}
function setHp(v,now){const b=boss;if(!b)return;const a=b.hp;b.hp=v;const f=b.fill;if(now){f.scale.x=Math.max(.001,v);f.position.x=-(1-v)*1.23;return}
  tween(.5,e=>{const x=a+(v-a)*e;f.scale.x=Math.max(.001,x);f.position.x=-(1-x)*1.23},{ease:E.outCubic})}
function eyesX(on){boss.BS.xs.forEach(x=>x.visible=on);boss.BS.pupils.forEach(p=>p.visible=!on)}
function headW(){return boss.BS.bod.localToWorld(v3(0,2.4,1.3))}
/** A word hits the boss: a star flies from the word to his head. */
function bossHit(o){const b=boss;if(!b)return;const from=P(o.x,o.y,1);const pr=starMesh(.35,.15);pr.position.copy(from);add(pr);
  tween(.45,(e,k)=>{const t=headW();pr.position.lerpVectors(from,t,e);pr.position.y+=Math.sin(k*Math.PI)*1.2;pr.rotation.z=k*10},{ease:E.inCubic,done:()=>{rm(pr);const t=headW();flash(t,3.5,0xffe080);starsAt(t,12);
    if(o.hp!=null&&o.hp<=0){bossDefeat();return}
    b.state='hit';b.stT=T;eyesX(true);setHp(o.hp==null?Math.max(0,b.hp-.25):o.hp);for(let i=0;i<3;i++){const s=sprite(starTex,0xffe27a,.5*b.sc*2);add(s);b.dizzy.push(s)}
    wait(1.6,()=>{if(boss!==b)return;b.dizzy.forEach(rm);b.dizzy=[];eyesX(false);b.state='idle'})}})}
/** The boss leans in and throws a box (or freezes a tile) at a cell. */
function bossAttack(o){const b=boss;if(!b)return;b.state='attack';b.stT=T;b.grin=1;const h=b.BS.hands[1],gp=h.userData.grip.clone(),up=gp.clone().add(v3(-.8*b.sc,2.8*b.sc,-1.2*b.sc));
  b.armT=gp.clone();tween(.4,(e,k)=>{b.armT.copy(gp).lerp(up,e);b.armT.y+=Math.sin(k*Math.PI)*.4*b.sc},{ease:E.outBack});
  const obj=o.snow?new THREE.Mesh(geo.snowball||(geo.snowball=new THREE.SphereGeometry(.55,20,14)),std('#ffffff',.9)):o.freeze?new THREE.Mesh(geo.ice||(geo.ice=tileGeo(1.1,1.1,.5,.2,.06)),new THREE.MeshStandardMaterial({color:'#bdf0ff',transparent:true,opacity:.6,roughness:.05,emissive:'#4aa8d0',emissiveIntensity:.5})):crate();obj.scale.setScalar(.01);add(obj);
  tween(.6,e=>{obj.scale.setScalar(Math.max(.01,e*.9));obj.position.copy(h.position).add(v3(0,.75*b.sc,.1))},{delay:.2});
  wait(.8,()=>{const s=h.position.clone().add(v3(0,.75*b.sc,.1)),tp=P(o.x,o.y,.1);const a0=b.armT.clone();tween(.2,e=>b.armT.copy(a0).lerp(gp.clone().add(v3(-.6*b.sc,1.4*b.sc,.4)),e));
    tween(.55,(e,k)=>{obj.position.lerpVectors(s,tp,e);obj.position.y+=Math.sin(k*Math.PI)*2.0;obj.position.z+=Math.sin(k*Math.PI)*1.6;obj.rotation.set(k*6,k*4,0)},{ease:E.lin,done:()=>{
      rm(obj);for(let i=0;i<12;i++){const d=new THREE.Mesh(geo.puff||(geo.puff=new THREE.SphereGeometry(.14,10,8)),new THREE.MeshBasicMaterial({color:o.freeze||o.snow?'#d8f6ff':'#e9e2ff',transparent:true}));d.position.copy(tp);addPart(d,ov.scene,{v:v3(rnd(4),rnd(4),1),drag:2,life:.7,fade:true,grow:1.4})}
      emit('bossAttackLanded');const a1=b.armT.clone();tween(.45,e=>b.armT.copy(a1).lerp(gp,e),{done:()=>{b.armT=null;b.state='idle';b.grin=0}})}})})}
/** The final hit: he lets go and falls backwards behind the board with smoke. */
function bossDefeat(){const b=boss;if(!b)return;setHp(0);b.state='dead';b.stT=T;eyesX(true);b.grin=-1;tween(.35,e=>b.rel=e,{ease:E.outCubic});
  const g=b.BS.g,p0=g.position.clone();
  tween(1.4,(e,k)=>{g.rotation.x=-1.35*e;g.position.set(p0.x,p0.y+Math.sin(k*Math.PI)*.9*b.sc-e*3.2*b.sc,p0.z-e*3.5*b.sc);g.rotation.z=Math.sin(k*18)*.12*(1-k)},{delay:.4,ease:E.inCubic,done:()=>{
    snd('bang');const pp=v3(b.cx,b.topY+.4*b.sc,-1.6*b.sc);for(let i=0;i<24;i++){const d=new THREE.Mesh(geo.puff||(geo.puff=new THREE.SphereGeometry(.14,10,8)),new THREE.MeshBasicMaterial({color:'#e2d6ff',transparent:true}));d.position.copy(pp).add(v3(rnd(6*b.sc),rnd(.4),rnd(1)));d.scale.setScalar(b.sc*1.5);addPart(d,ov.scene,{v:v3(rnd(2),1.5+Math.random()*2.5,.6),drag:1.2,life:1.4,fade:true,grow:2.4*b.sc})}
    starsAt(v3(b.cx,b.topY+b.sc,-.5),18,0xffe27a,1.3);rm(b.bar);b.BS.hands.forEach(h=>h.visible=false);b.BS.arms.forEach(a=>Object.values(a).forEach(m=>m.visible=false));
    wait(.4,()=>{confettiAt(v3(b.cx,b.topY+1,2),100,6);emit('bossGone')});wait(1.6,()=>{if(boss===b)bossHide()})}})}
function bossHide(){if(!boss)return;const b=boss;rm(b.BS.g);rm(b.bar);b.BS.hands.forEach(rm);b.BS.arms.forEach(a=>Object.values(a).forEach(rm));b.dizzy.forEach(rm);boss=null}
function bossArm(i,t){const b=boss,s=i?1:-1,h=b.BS.hands[i],a=b.BS.arms[i];const S=b.BS.g.localToWorld(b.BS.sh[i].clone());
  if(b.state==='dead'){const fl=S.clone().add(v3(s*1.3*b.sc,(1.4+Math.sin(T*16+i*2)*.35)*b.sc,.5*b.sc));h.position.copy(h.userData.grip).lerp(fl,b.rel);h.rotation.z=-s*(.15+b.rel*.8)+Math.sin(T*16+i)*.3*b.rel}
  else if(i===1&&b.armT)h.position.copy(b.armT);
  else{h.position.copy(h.userData.grip);h.position.y+=Math.abs(Math.sin(t*2.6+i*1.7))*.08*b.sc}
  const M=S.clone().add(h.position).multiplyScalar(.5).add(v3(s*.55*b.sc,.55*b.sc,-.15*b.sc));
  placeSeg(a.up,S,M);placeSeg(a.lo,M,h.position);a.up.scale.x=a.up.scale.z=a.lo.scale.x=a.lo.scale.z=b.sc;a.j1.position.copy(S);a.j2.position.copy(M);a.j1.scale.setScalar(b.sc);a.j2.scale.setScalar(b.sc)}
let bossHeld=false;
function bossUpdate(dt,t){const b=boss;if(!b)return;const g=b.BS.g,bod=b.BS.bod;const vis=!bossHeld;g.visible=vis;b.bar.visible=vis;
  if(b.state!=='dead'){b.BS.hands.forEach(h=>h.visible=vis);b.BS.arms.forEach(a=>Object.values(a).forEach(m=>m.visible=vis))}
  if(b.state!=='dead'){const k=T-b.stT;const lean=b.state==='attack'?Math.min(1,k*3)*(k<1.4?1:Math.max(0,1-(k-1.4)*3)):0;const fl=b.state==='hit'?Math.max(0,1-k*.8):0;
    g.position.copy(b.root);g.position.y+=(Math.sin(t*1.8)*.08+lean*.3)*b.sc;g.rotation.set(lean*.28-fl*.3+Math.sin(T*22)*.03*fl,Math.sin(t*.7)*.1,Math.sin(t*.9)*.04);
    bod.scale.set(1+Math.sin(t*2.2)*.015,1-Math.sin(t*2.2)*.015,1);
    const blink=(t%3.2)<.12?.15:1;b.BS.eyes.forEach(e=>e.scale.y=blink);b.BS.pupils.forEach(p=>{p.position.x=p.userData.bx+Math.sin(t*.8)*.12;p.scale.y=blink})}
  const ms=b.state==='hit'||b.state==='dead'?1.7:b.grin>0?1.3:1;b.BS.mouth.scale.set(b.grin>0?1.25:1,b.BS.mouth.scale.y+(ms-b.BS.mouth.scale.y)*Math.min(1,dt*10),1);
  bossArm(0,t);bossArm(1,t);
  b.dizzy.forEach((d,i)=>{const a=T*5+i*2.09;const hp2=b.BS.bod.localToWorld(v3(0,3.6,0));d.position.set(hp2.x+Math.cos(a)*1.4*b.sc,hp2.y+.2*b.sc,hp2.z+Math.sin(a)*1.4*b.sc)})}

/* ---------- shop: coins fly to the item, the item flies into the bag ---------- */
let shopBag=null;
function shopShow(o){shopHide();const bag=new THREE.Group();const pts=[[0,0],[.8,.05],[1.05,.55],[1,1.15],[.55,1.55],[.45,1.7],[.65,1.95]].map(([a,b])=>new THREE.Vector2(a,b));
  bag.add(new THREE.Mesh(new THREE.LatheGeometry(pts,32),std('#b07a45',.8)));const rope=new THREE.Mesh(new THREE.TorusGeometry(.48,.07,8,24),std('#ffd84a',.5));rope.rotation.x=Math.PI/2;rope.position.y=1.62;bag.add(rope);
  const s=(o.s||90)/U/2.2;bag.scale.setScalar(s);bag.position.copy(P(o.x,o.y+(o.s||90)/2));add(bag);bag.userData.s=s;shopBag=bag;A.bag=[o.x,o.y]}
function shopHide(){rm(shopBag);shopBag=null}
function shopBuy(o){const from=anchor('coins',2),to=P(o.x,o.y,1);for(let i=0;i<10;i++){const c=coinMesh();c.position.copy(from);add(c);const st=from.clone();
    tween(.5,(e)=>{const cp=st.clone().lerp(to,.5).add(v3(0,1.5,1));const a=st.clone().lerp(cp,e),b=cp.clone().lerp(to,e);c.position.copy(a.lerp(b,e));c.userData.spin.rotation.y+=.4},{delay:i*.05,ease:E.inOut,done:()=>{rm(c);if(i%3===0)sfx.coin()}})}
  wait(.9,()=>{const t=toolMesh(o.k);const p=ICON_POSE[o.k]||{};t.rotation.set(p.rx||0,p.ry||0,p.rz||0);t.position.copy(to);t.scale.setScalar(.01);add(t);snd('whoosh');
    tween(.3,e=>{t.position.z=1+e*1.2;t.scale.setScalar(Math.max(.01,(p.s||1)*1.2*e));t.rotation.y+=.2},{ease:E.outBack});
    const bp=shopBag?shopBag.position.clone().add(v3(0,1.9*shopBag.userData.s,.3)):anchor('bag',1);
    tween(.65,(e,k)=>{t.position.lerpVectors(to.clone().setZ(2.2),bp,e);t.position.y+=Math.sin(k*Math.PI)*2.2;t.scale.setScalar((p.s||1)*1.2*(1-.75*e));t.rotation.z=k*6},{delay:.35,ease:E.inOut,done:()=>{rm(t);snd('bang');
      if(shopBag){const b=shopBag,s=b.userData.s;tween(.4,(q,k2)=>{const z=1+Math.sin(k2*Math.PI*2)*(1-k2)*.25;b.scale.set(s/z,s*z,s/z)},{ease:E.lin})}
      starsAt(bp,8);popupTo('+1 '+(o.name||'').toUpperCase(),bp.clone().add(v3(-.5,1,.5)),null,null,{...GREEN_TXT,h:.6})}})})}

/* ---------- overlay per-frame ---------- */
function ovUpdate(dt,t){panelUpdate(dt,t);bossUpdate(dt,t);loseUpdate(dt,t);if(cardSet&&!cardSet.picked)cardSet.list.forEach((c,i)=>{c.position.y=c.userData.home.y+Math.sin(t*2+i)*.06});if(cardSet&&cardSet.rays)cardSet.rays.rotation.z=t*.8;
  winObjs.forEach(g=>{g.rotation.y=Math.sin(t*.6)*.08})}

/* ====================================================================== backdrops (full-screen scenes) */
const SCENES={};
function setBackdrop(name,data){document.body.style.background="";if(bd&&bd.api.dispose){use(bd.world);try{bd.api.dispose()}catch(e){}}$('#introName').classList.remove('show');$('#introSub').classList.remove('show');document.body.className='';
  bd=null;shake=0;if(!name||!SCENES[name]){use(ov);return}const world=mkWorld(40);world.cam.aspect=W/H;world.cam.updateProjectionMatrix();use(world);
  const api=SCENES[name](world,data||{});bd={world,name,api};api.start&&api.start();use(ov)}
function act(name,data){if(!bd||!bd.api.act)return;use(bd.world);bd.api.act(name,data||{});use(ov)}

/* ---------- studio intro ---------- */
SCENES.intro=function(w){const scene=w.scene,cam=w.cam;cam.fov=38;cam.far=300;cam.updateProjectionMatrix();document.body.className='bg-intro';
  addLights(scene,{hemi:.95,sun:.7,pos:[3,6,10],ground:0x1a2a7a});
  const sweep=new THREE.PointLight(0xffffff,0,26);sweep.position.set(-14,1,4);scene.add(sweep);
  const N=600,arr=new Float32Array(N*3);for(let i=0;i<N;i++){arr[i*3]=rnd(140);arr[i*3+1]=rnd(80);arr[i*3+2]=-15-Math.random()*70}
  const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.BufferAttribute(arr,3));
  const stars=new THREE.Points(sg,new THREE.PointsMaterial({color:0xcfe0ff,size:.35,transparent:true,opacity:.85}));scene.add(stars);
  const logo=new THREE.Group();scene.add(logo);const S=.22,vox=[];
  const c=document.createElement('canvas');c.width=48;c.height=20;const x=c.getContext('2d');x.fillStyle='#fff';x.font='8px "Press Start 2P",monospace';x.textBaseline='top';
  x.fillText('RETRO',2,1);x.fillText('RAJA',6,11);const data=x.getImageData(0,0,48,20).data;
  const isL=(i,j)=>i>=0&&j>=0&&i<48&&j<20&&data[(j*48+i)*4+3]>110;const bx0=-1,bx1=44,by0=-2,by1=20;
  const tail=(i,j)=>(j===by1+1&&i>=4&&i<=9)||(j===by1+2&&i>=4&&i<=7)||(j===by1+3&&i>=4&&i<=5);
  const inB=(i,j)=>{if(i<bx0||i>bx1||j<by0||j>by1)return tail(i,j);const cx=Math.min(i-bx0,bx1-i),cy=Math.min(j-by0,by1-j);return !(cx<3&&cy<3&&cx+cy<3)};
  for(let j=by0;j<=by1+3;j++)for(let i=bx0;i<=bx1;i++){if(!inB(i,j))continue;const edge=!inB(i-1,j)||!inB(i+1,j)||!inB(i,j-1)||!inB(i,j+1);
    const X=(i-21.5)*S,Y=-(j-9)*S+1.7;vox.push({X,Y,z:0,col:edge?'#9a1c1c':'#e33b3b'});vox.push({X,Y,z:-1,col:'#9a1c1c'});if(isL(i,j))vox.push({X,Y,z:1,col:'#ffffff'})}
  const ctrl=["...BBBBBBBBBBBBBBBB...",".BBBBBBBBBBBBBBBBBBBB.","BBBBDBBBBBBBBBBBBYBBBB","BBBDDDBBBBLLBBBBRBYBBB","BBBBDBBBBBBBBBBBBRBBBB","BBBBBBBBBBBBBBBBBBBBBB","BBBBBBB........BBBBBBB",".BBBBB..........BBBBB."];
  const CC={B:'#2f6fe0',D:'#16295e',Y:'#ffc93c',R:'#e5533d',L:'#9cc8ff'};
  ctrl.forEach((row,j)=>[...row].forEach((ch,i)=>{if(ch==='.')return;const X=(i-10.5)*S+1.4,Y=-2.15-j*S;vox.push({X,Y,z:0,col:CC[ch]});vox.push({X,Y,z:-1,col:ch==='B'?'#1d4fb0':CC[ch]});if('DYRL'.includes(ch))vox.push({X,Y,z:1,col:CC[ch]})}));
  const mat=new THREE.MeshStandardMaterial({roughness:.35,metalness:.08,transparent:true,opacity:1});
  const im=new THREE.InstancedMesh(new THREE.BoxGeometry(S*.93,S*.93,S*.93),mat,vox.length);const col=new THREE.Color();
  vox.forEach((v,k)=>{col.set(v.col);im.setColorAt(k,col);v.t=new THREE.Vector3(v.X,v.Y,v.z*S);v.s=new THREE.Vector3(rnd(1),rnd(1),Math.random()*.8-.2).normalize().multiplyScalar(14+Math.random()*16);
    v.r=[Math.random()*7,Math.random()*7,Math.random()*7];v.d=.15+((v.X+5.5)/11)*.9+Math.random()*.25});
  im.instanceColor.needsUpdate=true;logo.add(im);const dummy=new THREE.Object3D();let settled=false,t0=T;
  function place(t){if(settled)return;let all=true;vox.forEach((v,k)=>{const k1=clamp((t-v.d)/1.05,0,1);if(k1<1)all=false;const e=E.outCubic(k1);
    dummy.position.lerpVectors(v.s,v.t,e);const r=1-e;dummy.rotation.set(v.r[0]*r,v.r[1]*r,v.r[2]*r);dummy.scale.setScalar(.25+.75*e);dummy.updateMatrix();im.setMatrixAt(k,dummy.matrix)});
    im.instanceMatrix.needsUpdate=true;if(all)settled=true}
  const sparkMat=new THREE.MeshStandardMaterial({color:'#ffd84a',emissive:'#8a6200',roughness:.3,transparent:true});
  const sparks=[[-6.2,3.4],[6.0,4.3],[6.6,-1.6],[-5.6,-2.4],[-2.0,5.0]].map(([sx,sy],i)=>{const g=new THREE.Group();
    [[0,0],[1,0],[-1,0],[0,1],[0,-1],[2,0],[-2,0],[0,2],[0,-2]].forEach(([a,b],n)=>{if(n>4&&i%2)return;const m=new THREE.Mesh(new THREE.BoxGeometry(S*.93,S*.93,S*.93),sparkMat);m.position.set(a*S,b*S,0);g.add(m)});
    g.position.set(sx,sy,.5);g.scale.setScalar(.001);logo.add(g);return g});
  const word=new THREE.Group();scene.add(word);const wt=[];
  [...'WORDNOID'].forEach((ch,i)=>{const t=makeTile(ch,TILE_COLORS[[1,4,0,2,5,3,8,6][i]]);t.scale.setScalar(1.15);t.position.set((i-3.5)*1.3,30,0);word.add(t);wt.push(t)});
  const camP={x:5,y:-2.5,z:9};let fitLogo=18,fitWord=12,phase=0;
  function fit(){fitLogo=fitDist(cam,14,9.5,W*.94,H*.74);fitWord=fitDist(cam,11.2,2.2,W*.9,H*.5)}
  return{onResize:fit,
    start(){fit();t0=T;camP.x=6;camP.y=-3;camP.z=fitLogo*.5;sfx.whoosh();
      tween(3.0,e=>{camP.x=6*(1-e);camP.y=-3*(1-e)+.2*e;camP.z=fitLogo*(.5+.5*e)},{ease:E.inOut});
      wait(2.2,()=>{sfx.shine();tween(1.1,(e,k)=>{sweep.position.x=-14+28*e;sweep.intensity=Math.sin(k*Math.PI)*3.2},{ease:E.lin})});
      sparks.forEach((g,i)=>wait(2.35+i*.13,()=>{sfx.pop();tween(.45,e=>g.scale.setScalar(Math.max(.001,e)),{ease:E.outBack})}));
      wait(2.6,()=>$('#introName').classList.add('show'));
      wait(4.4,()=>{$('#introName').classList.remove('show');sfx.whoosh();phase=1;
        tween(.75,e=>{logo.position.z=e*12;logo.rotation.y=e*1.1;mat.opacity=1-e;sparkMat.opacity=1-e},{ease:E.inCubic,done:()=>logo.visible=false});
        tween(1.0,e=>{camP.z=fitLogo+(fitWord-fitLogo)*e;camP.y=.2+.4*e},{ease:E.inOut})});
      wt.forEach((t,i)=>{const fr=(i%2?-1:1)*.07,r0=rnd(2);wait(4.75+i*.1,()=>{t.position.y=9;tween(.85,(e,k)=>{t.position.y=9*(1-e);t.rotation.z=r0*(1-k)+fr*k},{ease:E.outBounce,done:()=>sfx.thud()})})});
      wait(6.05,()=>{$('#introSub').classList.add('show');sfx.fanfare();emit('introName');sweep.position.set(-12,1.5,4);
        tween(1.0,(e,k)=>{sweep.position.x=-12+24*e;sweep.intensity=Math.sin(k*Math.PI)*3},{ease:E.lin});
        for(let i=0;i<40;i++){const s=sprite(starTex,0xffe27a,.35+Math.random()*.3);s.position.set(rnd(11),rnd(2),.8);
          addPart(s,scene,{v:new THREE.Vector3(rnd(6),3+Math.random()*5,rnd(3)),g:6,life:1.4+Math.random()*.6,fade:true})}});
      wait(6.9,()=>{phase=2;emit('introDone')})},
    update(dt,t){place(t-t0);stars.rotation.z+=dt*.01;
      cam.position.set(camP.x+Math.sin(t*.5)*.25,camP.y+Math.cos(t*.4)*.15,camP.z);cam.lookAt(0,phase?0:.4,0);
      if(settled&&phase===0){logo.rotation.y=Math.sin(t*1.1)*.12;logo.position.y=Math.sin(t*1.6)*.08}
      sparks.forEach((g,i)=>g.rotation.z=t*(i%2?1.5:-1.5));
      if(phase===2)wt.forEach((w2,i)=>{w2.position.y=Math.sin(t*2.6-i*.55)*.16;w2.rotation.y=Math.sin(t*1.3-i*.4)*.12})}}};

/* ---------- title: the Wordnoid tiles bobbing (after the intro, behind the welcome screen) ---------- */
SCENES.title=function(w){const scene=w.scene,cam=w.cam;document.body.className='bg-intro';addLights(scene,{hemi:.95,sun:.7,pos:[3,6,10],ground:0x1a2a7a});
  const wt=[...'WORDNOID'].map((ch,i)=>{const t=makeTile(ch,TILE_COLORS[[1,4,0,2,5,3,8,6][i]]);t.scale.setScalar(1.15);t.position.set((i-3.5)*1.3,0,0);scene.add(t);return t});
  let fd=12;const fit=()=>{fd=fitDist(cam,11.2,2.2,W*.8,H*.3)};
  return{onResize:fit,start(){fit()},update(dt,t){cam.position.set(Math.sin(t*.5)*.3,-1.2*(H/W>.6?1:1),fd);cam.lookAt(0,-1.3,0);wt.forEach((w2,i)=>{w2.position.y=Math.sin(t*2.6-i*.55)*.16;w2.rotation.y=Math.sin(t*1.3-i*.4)*.12})}}};

/* ---------- level start: letter tiles float behind the goal card ---------- */
SCENES.start=function(w,o){const scene=w.scene,cam=w.cam;cam.fov=42;cam.updateProjectionMatrix();addLights(scene,{hemi:.95,sun:.7,pos:[2,5,8],ground:0x2f7a4a});
  document.body.style.background='radial-gradient(circle at 50% 30%,#4fcf7d,#1e8f5a 55%,#0f4f33)';
  const L=(o.letters||'WORDNOIDLETTERSFUN').toUpperCase(),tiles=[];
  for(let i=0;i<35;i++){const t=makeTile(L[i%L.length],TILE_COLORS[(i*3)%TILE_COLORS.length]);t.userData.f={x:rnd(24),y:rnd(14),z:-5-Math.random()*10,rx:Math.random()*6,ry:Math.random()*6,sp:.25+Math.random()*.4,ph:Math.random()*6};scene.add(t);tiles.push(t)}
  let mode='float',camZ=14,fitD=10,readyT=0;
  const slot=i=>({x:((i%7)-3)*1.12,y:(2-Math.floor(i/7))*1.12});
  function fit(){fitD=fitDist(cam,8.4,6.2,W*.9,H*.82)}
  function go(){if(mode!=='float')return;sfx.whoosh();mode='board';
    tiles.forEach((tile,i)=>{const s=slot(i),p0=tile.position.clone(),r0=[tile.rotation.x%6.283,tile.rotation.y%6.283,tile.rotation.z%6.283];tile.rotation.set(...r0);
      tween(.85,e=>{tile.position.set(p0.x+(s.x-p0.x)*e,p0.y+(s.y-p0.y)*e,p0.z*(1-e));tile.rotation.set(r0[0]*(1-e),r0[1]*(1-e),r0[2]*(1-e))},{delay:.3+i*.03,ease:E.outBack,done:()=>{if(i%4===0)sfx.clack()}})});
    const z0=camZ;tween(1.4,e=>camZ=z0+(fitD-z0)*e,{delay:.2,ease:E.inOut});
    wait(2.0,()=>{snd('pop');readyT=T;emit('startGo')})}
  return{onResize:fit,start(){fit();sfx.whoosh();wait(.35,()=>sfx.thud());wait(.6,()=>snd('pop'))},act(name){if(name==='go')go()},
    update(dt,t){cam.position.set(Math.sin(t*.3)*.4,mode==='float'?0:-.6*(1-Math.min(1,(14-camZ)/4)),camZ);cam.lookAt(0,0,0);
      if(mode==='float')tiles.forEach(tl=>{const f=tl.userData.f;f.y+=dt*f.sp;if(f.y>8)f.y=-8;tl.position.set(f.x+Math.sin(t*.5+f.ph)*.4,f.y,f.z);tl.rotation.x=f.rx+t*.35;tl.rotation.y=f.ry+t*.25});
      else if(readyT)tiles.forEach((tl,i)=>tl.position.z=Math.max(0,Math.sin(t*4-(i%7)*.6-Math.floor(i/7)*.4))*.18)}}};

/* ---------- Tiko's Town: one street, built from Kotlin's data ---------- */
/* Old code-drawn town (kept as a fallback if the 3D models cannot load). */
SCENES.townOld=function(w,o){const scene=w.scene,cam=w.cam;cam.fov=42;cam.far=200;cam.updateProjectionMatrix();const sky=o.sky||'#ffd6ea';
  scene.fog=new THREE.Fog(new THREE.Color(sky),40,90);document.body.style.background='linear-gradient('+(o.skyTop||'#8fd3ff')+','+sky+')';
  addLights(scene,{hemi:.72,sun:.9,pos:[-10,16,12],shadow:22,ground:0xc08ad8,target:[0,0,-3]});
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(160,90),std(o.grass||'#9be27a',.9));ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);
  const box=(w2,h,d,c,x,y,z,r=.8)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w2,h,d),typeof c==='string'?std(c,r):c);m.position.set(x,y,z);m.receiveShadow=true;scene.add(m);return m};
  const walk=o.walk||'#ffd0e4';box(90,.2,3.2,walk,0,.1,-2.9);box(90,.06,5,'#5b6178',0,.03,1.3);box(90,.2,2.2,walk,0,.1,4.9);for(let x=-44;x<=44;x+=3)box(1.4,.07,.18,'#ffffff',x,.07,1.3);
  // 4 shops and the big building in the middle. o.shops: [{name,bad,fixed,col,roof}], o.big: {name,fixed,locked,label}
  const xs=[-11.8,-6.2,6.2,11.8],ws=[3.6,3.8,3.6,3.6],hs=[4.0,3.5,4.7,3.7];
  const defs=(o.shops||[]).map((s,i)=>({name:s.name,bad:s.bad,x:xs[i],w:ws[i],h:hs[i],col:s.col,roof:s.roof,fixed:s.fixed}));
  if(o.big)defs.splice(2,0,{name:o.big.name,x:0,w:5.2,h:6.2,col:o.big.col||'#c3a6ff',roof:o.big.roof||'#7b4dff',fixed:o.big.fixed,label:o.big.label,big:1});
  const GREY=new THREE.Color('#a3a7b3'),GREY2=new THREE.Color('#7d8291'),D=3.2,BZ=-6.4;
  const bld=defs.map((d,idx)=>{const g=new THREE.Group();g.position.set(d.x,0,BZ);scene.add(g);const inner=new THREE.Group();g.add(inner);
    const cB=new THREE.Color(d.col),cR=new THREE.Color(d.roof);const bodyMat=std('#a3a7b3',.75),roofMat=std('#7d8291',.6);
    const addm=(m,x,y,z)=>{m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;inner.add(m);return m};
    addm(new THREE.Mesh(new THREE.BoxGeometry(d.w,d.h,D),bodyMat),0,d.h/2,0);
    const tri=new THREE.Shape();tri.moveTo(-d.w/2-.3,0);tri.lineTo(d.w/2+.3,0);tri.lineTo(0,1.5);tri.closePath();
    const rg=new THREE.ExtrudeGeometry(tri,{depth:D+.5,bevelEnabled:false});rg.translate(0,0,-(D+.5)/2);addm(new THREE.Mesh(rg,roofMat),0,d.h,0);
    const chim=addm(new THREE.Mesh(new THREE.BoxGeometry(.45,1.2,.45),roofMat),d.w*.28,d.h+.95,-.5);
    addm(new THREE.Mesh(new THREE.BoxGeometry(d.w+.2,.35,D+.2),std('#fff4fa',.6)),0,.17,0);
    addm(new THREE.Mesh(new THREE.BoxGeometry(.9,1.4,.12),std('#7a4a2a',.6)),0,.85,D/2+.04);
    const awnMat=new THREE.MeshStandardMaterial({map:ctex(128,32,x=>{for(let i=0;i<8;i++){x.fillStyle=i%2?'#ffffff':d.roof;x.fillRect(i*16,0,16,32)}}),roughness:.6,color:'#999999'});
    const awn=addm(new THREE.Mesh(new THREE.BoxGeometry(d.w*.86,.1,.85),awnMat),0,1.85,D/2+.42);awn.rotation.x=.28;
    const glass=[];const fm=std('#ffffff',.5);
    for(let y=2.75;y<d.h-.35;y+=1.15)for(const xx of[-d.w*.26,d.w*.26]){addm(new THREE.Mesh(new THREE.BoxGeometry(.8,.8,.08),fm),xx,y,D/2+.04);
      const gm=new THREE.MeshStandardMaterial({color:'#2f3b5c',emissive:'#ffc55a',emissiveIntensity:0,roughness:.2});addm(new THREE.Mesh(new THREE.BoxGeometry(.62,.62,.1),gm),xx,y,D/2+.07);glass.push(gm)}
    const sw=Math.min(d.w*.72,3.6);const signText=d.label||(d.fixed?d.name:(d.bad||d.name));
    const signMat=new THREE.MeshBasicMaterial({map:signTex(signText,d,!d.fixed),transparent:true});
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(sw,sw*.22),signMat);sign.position.set(0,d.h+.45,D/2+.27);inner.add(sign);if(!d.fixed&&!d.label)sign.rotation.z=-.12;
    // Broken shops have boards nailed across the door.
    const planks=[];if(!d.fixed){for(const r of[-.5,.5]){const p=new THREE.Mesh(new THREE.BoxGeometry(1.2,.16,.06),std('#c98b4a',.7));p.position.set(0,.9,D/2+.14);p.rotation.z=r;inner.add(p);planks.push(p)}}
    const api={d,g,inner,chim,sign,signMat,planks,set(k){bodyMat.color.copy(GREY).lerp(cB,k);roofMat.color.copy(GREY2).lerp(cR,k);awnMat.color.set('#999999').lerp(new THREE.Color('#ffffff'),k);
      glass.forEach((m,i)=>m.emissiveIntensity=k>=(i+1)/(glass.length+1)?.9:0)}};api.set(d.fixed?1:0);return api});
  const white=std('#ffffff',.4),sway=[];const deco=o.deco||{};
  function lolli(x,z,c,s,on){const g=new THREE.Group();const st=new THREE.Mesh(new THREE.CylinderGeometry(.06,.06,2.2,8),white);st.position.y=1.1;st.castShadow=true;g.add(st);
    const cc2=on?c:'#a3a7b3';const t=swirlTex(cc2);const disc=new THREE.Mesh(new THREE.CylinderGeometry(.75,.75,.22,32),[std(cc2,.3),new THREE.MeshStandardMaterial({map:t,roughness:.3}),new THREE.MeshStandardMaterial({map:t,roughness:.3})]);
    disc.rotation.x=Math.PI/2;disc.position.y=2.6;disc.castShadow=true;g.add(disc);g.position.set(x,0,z);g.scale.setScalar(s);g.userData.ph=Math.random()*6;scene.add(g);sway.push(g);return g}
  // Decorations keep their parts so a task can build them in 3D: trees (5), fountain (4), lamps (6), extra (7).
  const trees=[[-14.6,-4.6,'#e8457a',1],[-9.0,-4.4,'#7b4dff',.8],[-3.5,-4.4,'#f2861e',.85],[3.4,-4.4,'#2a8fe0',.85],[9.0,-4.4,'#e8457a',.8],[14.6,-4.6,'#39b86a',1],
   [-13,5.3,'#2a8fe0',1.15],[-2.5,5.4,'#e8457a',1.2],[8.5,5.3,'#f2861e',1.15],[17,5.3,'#7b4dff',1.2]].map(a=>({a,g:lolli(...a,!!deco.trees)}));
  const balls=[[-8.6,-4.3,'#ff6fa8'],[-3.9,-4.3,'#ffd166'],[3.9,-4.3,'#7fe3ff'],[8.6,-4.3,'#b8f27a'],[-16,-4.2,'#c3a6ff'],[16,-4.2,'#ff9ec7']].map(([x,z,c])=>{
    const m=new THREE.Mesh(new THREE.SphereGeometry(.45,20,14),std(deco.fountain?c:'#a3a7b3',.25));m.scale.y=.75;m.position.set(x,.33,z);m.castShadow=true;scene.add(m);return{m,c}});
  let spray=!!deco.fountain,sprayT=0;
  const lamps=[-9,3,13].map(x=>{const post=box(.12,2.6,.12,'#3d3a5c',x,1.3,4.3);const l=new THREE.Mesh(new THREE.SphereGeometry(.25,16,12),new THREE.MeshStandardMaterial({color:deco.lamps?'#fff3c4':'#8a8f9c',emissive:'#ffd36b',emissiveIntensity:deco.lamps?.8:0}));l.position.set(x,2.7,4.3);scene.add(l);return{post,l,x}});
  const clouds=[];for(let i=0;i<6;i++){const g=new THREE.Group();for(let k=0;k<5;k++){const m=new THREE.Mesh(new THREE.SphereGeometry(.9+Math.random()*.6,16,12),std('#ffffff',.9));m.position.set(k*1.1-2.2,Math.random()*.5,rnd(.8));g.add(m)}
    g.position.set(-30+i*11,10+Math.random()*3,-22-Math.random()*8);g.userData.sp=.3+Math.random()*.4;scene.add(g);clouds.push(g)}
  const car=new THREE.Group();const cb=new THREE.Mesh(new THREE.BoxGeometry(1.7,.5,.9),std('#ff6fa8',.35));cb.position.y=.45;cb.castShadow=true;car.add(cb);
  const cab=new THREE.Mesh(new THREE.BoxGeometry(.95,.45,.8),std('#ffffff',.3));cab.position.set(-.1,.9,0);car.add(cab);const wheels=[];
  for(const[wx,wz]of[[-.55,.45],[.55,.45],[-.55,-.45],[.55,-.45]]){const wh=new THREE.Mesh(new THREE.CylinderGeometry(.22,.22,.15,16),std('#2b2b3a',.6));wh.rotation.x=Math.PI/2;wh.position.set(wx,.22,wz);car.add(wh);wheels.push(wh)}
  car.position.set(-30,0,2.4);car.visible=!!deco.extra;scene.add(car);
  const tiko=makeTiko();tiko.scale.setScalar(1.25);tiko.position.set(-3.6,.2,-1.9);tiko.rotation.y=-.35;scene.add(tiko);let tikoHop=false;
  const smokes=bld.filter(b=>b.d.fixed);let smokeT=0;
  const camP={tx:0,ty:2.6,tz:-3.5,yaw:0,pitch:.3,R:20};let userYaw=0,wide={},busy=false;
  function fit(){wide={tx:0,ty:2.6,tz:-3.5,yaw:0,pitch:.3,R:clamp(fitDist(cam,31,12,W,H*.9),15,70)};if(!busy)Object.assign(camP,wide)}
  function camTo(p,dur){const a={...camP};tween(dur,e=>{for(const k in p)camP[k]=a[k]+(p[k]-a[k])*e},{ease:E.inOut})}
  function puff(p){for(let i=0;i<7;i++){const m=new THREE.Mesh(geo.puff||(geo.puff=new THREE.SphereGeometry(.14,10,8)),new THREE.MeshBasicMaterial({color:'#fff7fb',transparent:true,opacity:.9}));
    m.position.copy(p);addPart(m,scene,{v:new THREE.Vector3(rnd(2.5),Math.random()*1.5,Math.random()*1.5),drag:2,life:.6,fade:true,grow:1.6})}}
  function confetti(p,n){const cols=['#ff6fa8','#ffd166','#7fe3ff','#b8f27a','#c3a6ff','#ff9a3c','#ffffff'];for(let i=0;i<n;i++){
    const m=new THREE.Mesh(geo.conf||(geo.conf=new THREE.PlaneGeometry(.16,.26)),new THREE.MeshBasicMaterial({color:cols[i%cols.length],side:THREE.DoubleSide,transparent:true}));
    m.position.copy(p).add(new THREE.Vector3(rnd(2),rnd(.5),rnd(1)));addPart(m,scene,{v:new THREE.Vector3(rnd(9),5+Math.random()*6,rnd(5)+1.5),av:new THREE.Vector3(rnd(14),rnd(14),rnd(14)),g:7,drag:.7,life:2.6+Math.random(),fade:true})}}
  /** Rebuild a shop (or the big building) in 3D: Tiko hops over, scaffolding, bricks fly in, the colours come back, the sign flips. */
  function fixIt(spot,o2){const b=bld.find(x=>x.d.big?spot==='big':defs.indexOf(x.d)===(spot>=2?spot+1:spot)&&!x.d.big);if(!b||busy){emit('townFixDone');return}busy=true;sfx.whoosh();
    const bx=b.d.x,front=BZ+D/2+.15;
    camTo({tx:bx+.9,ty:2.2,tz:-5.2,yaw:.1,pitch:.26,R:clamp(fitDist(cam,12,8.5,W*.9,H*.85),12,45)},1.1);
    const t0={x:tiko.position.x};tikoHop=true;tween(.9,(e,k)=>{tiko.position.x=t0.x+(bx+2.4-t0.x)*e;tiko.position.z=-1.9-.6*e;tiko.position.y=.2+Math.abs(Math.sin(k*Math.PI*3))*.55;tiko.rotation.y=-.35-.4*e},{ease:E.lin,done:()=>{tikoHop=false;tiko.position.y=.2}});
    const sc=new THREE.Group();const wd=std('#c98b4a',.7);const hw=b.d.w/2+.25,hh=b.d.h+.5;
    for(const sx of[-hw,0,hw]){const p=new THREE.Mesh(new THREE.BoxGeometry(.1,hh,.1),wd);p.position.set(sx,hh/2,0);sc.add(p)}
    for(const py of[1.3,2.5,hh-.2]){const p=new THREE.Mesh(new THREE.BoxGeometry(hw*2+.3,.09,.45),wd);p.position.set(0,py,0);sc.add(p)}
    sc.position.set(bx,0,front+.25);sc.scale.y=.001;scene.add(sc);
    wait(1.0,()=>{sfx.clack();tween(.5,e=>sc.scale.y=Math.max(.001,e),{ease:E.outBack})});
    const NB=14;let got=0;b.planks.forEach(p=>wait(1.3,()=>{addPart(p,scene,{v:v3(rnd(3),3,2),av:v3(rnd(6),rnd(6),rnd(6)),g:9,life:1.2,shrink:true})}));
    for(let i=0;i<NB;i++)wait(1.45+i*.12,()=>{const br=new THREE.Mesh(geo.brick2||(geo.brick2=new THREE.BoxGeometry(.44,.22,.22)),std('#d0563b',.6));br.castShadow=true;
      const s=tiko.position.clone().add(new THREE.Vector3(0,1.4,0)),en=new THREE.Vector3(bx+rnd(b.d.w*.8),.6+Math.random()*(b.d.h-.6),front);scene.add(br);const sp=rnd(14);
      tween(.5,(e,k)=>{br.position.lerpVectors(s,en,k);br.position.y+=Math.sin(k*Math.PI)*2.6;br.rotation.set(sp*k,sp*.6*k,0)},{ease:E.lin,done:()=>{scene.remove(br);puff(en);if(i%2===0)sfx.clack();got++;b.set(got/NB)}})});
    wait(3.4,()=>{sfx.shine();let sw=false;tween(.8,(e,k)=>{b.sign.rotation.y=k*Math.PI*2;b.sign.rotation.z=-.12*(1-k);if(!sw&&k>.5){sw=true;b.signMat.map=signTex(b.d.name,b.d,false);b.signMat.needsUpdate=true}},{ease:E.inOut})});
    wait(4.0,()=>{tween(.45,(e)=>{sc.position.y=-e*1;sc.scale.y=Math.max(.001,1-e)},{ease:E.inCubic,done:()=>scene.remove(sc)})});
    wait(4.3,()=>{sfx.fanfare();shake=.12;tween(.8,(e,k)=>{const s=1+Math.sin(k*Math.PI*3)*(1-k)*.14;b.inner.scale.set(1/Math.sqrt(s),s,1/Math.sqrt(s))},{ease:E.lin});
      confetti(new THREE.Vector3(bx,b.d.h+1.2,BZ+1.5),160);for(let i=0;i<14;i++){const s=sprite(starTex,0xffe27a,.5);s.position.set(bx+rnd(3),b.d.h*.6+rnd(2),front+.6);
        addPart(s,scene,{v:new THREE.Vector3(rnd(6),2+Math.random()*4,2),g:4,life:1.3,fade:true})}
      tiko.userData.cheer=T;b.d.fixed=1;smokes.push(b);emit('townFixed')});
    wait(6.4,()=>{camTo(wide,1.4)});wait(7.9,()=>{busy=false;emit('townFixDone')})}
  /** Build a decoration in 3D: Tiko hops to the middle, bricks fly in, each piece pops up in colour. 4 fountain, 5 trees, 6 lamps, 7 extra. */
  function buildDeco(spot){if(busy){emit('townFixDone');return}busy=true;sfx.whoosh();
    camTo({tx:0,ty:1.8,tz:-1.5,yaw:0,pitch:.34,R:clamp(fitDist(cam,24,9,W*.95,H*.85),14,55)},1.1);
    const t0={x:tiko.position.x};tikoHop=true;tween(.9,(e,k)=>{tiko.position.x=t0.x+(0-t0.x)*e;tiko.position.z=-1.9+1.6*e;tiko.position.y=.2+Math.abs(Math.sin(k*Math.PI*3))*.55;tiko.rotation.y=-.35+.35*e},{ease:E.lin,done:()=>{tikoHop=false;tiko.position.y=.2}});
    // The pieces to build, each with the spot it pops up at and how it gets its colour.
    let items=[];
    if(spot===5)items=trees.map(tr=>({p:tr.g.position.clone().setY(2.4),go(){const old=tr.g;sway.splice(sway.indexOf(old),1);scene.remove(old);const n=lolli(...tr.a,true);tr.g=n;const s0=tr.a[3];
      tween(.55,e=>n.scale.setScalar(Math.max(.01,s0*e)),{ease:E.outBack})}}));
    if(spot===4)items=balls.map(b=>({p:b.m.position.clone().setY(.8),go(){b.m.material.color.set(b.c);tween(.5,(e,k)=>{const q=1+Math.sin(k*Math.PI*2)*(1-k)*.5;b.m.scale.set(q,.75/q,q)},{ease:E.lin})}}));
    if(spot===6)items=lamps.map(L=>({p:L.l.position.clone(),go(){L.l.material.color.set('#fff3c4');tween(.6,(e,k)=>L.l.material.emissiveIntensity=k<.5?(Math.sin(k*60)>0?1.4:.2):.8,{ease:E.lin});
      const g=sprite(glowTex,0xffe27a,.01);g.position.copy(L.l.position);scene.add(g);tween(.6,e=>g.scale.setScalar(Math.max(.01,3*Math.sin(e*Math.PI))),{done:()=>scene.remove(g)})}}));
    if(spot===7)items=[{p:new THREE.Vector3(0,.8,2.4),go(){car.visible=true;car.position.x=-26;car.userData.drive=T}}];
    if(spot===4)wait(1.0+items.length*.45,()=>{spray=true});
    items.forEach((it,i)=>wait(1.0+i*.45,()=>{const br=new THREE.Mesh(geo.brick2||(geo.brick2=new THREE.BoxGeometry(.44,.22,.22)),std('#d0563b',.6));br.castShadow=true;
      const s=tiko.position.clone().add(new THREE.Vector3(0,1.4,0)),en=it.p.clone();scene.add(br);const sp=rnd(14);sfx.whoosh();
      tween(.42,(e,k)=>{br.position.lerpVectors(s,en,k);br.position.y+=Math.sin(k*Math.PI)*2.4;br.rotation.set(sp*k,sp*.6*k,0)},{ease:E.lin,done:()=>{scene.remove(br);puff(en);sfx.clack();it.go();
        for(let n=0;n<6;n++){const st=sprite(starTex,0xffe27a,.4);st.position.copy(en);addPart(st,scene,{v:new THREE.Vector3(rnd(4),2+Math.random()*3,rnd(2)+1),g:4,life:1,fade:true})}}})}));
    const end=1.0+items.length*.45+.6;
    wait(end,()=>{sfx.fanfare();shake=.08;confetti(new THREE.Vector3(0,4,0),160);tiko.userData.cheer=T;emit('townFixed')});
    wait(end+1.6,()=>camTo(wide,1.3));wait(end+3.0,()=>{busy=false;emit('townFixDone')})}
  /** Brighten decorations: fountain, trees, lamps, extra. */
  return{onResize:fit,start(){fit()},
    act(name,d){if(name==='fix'){if(d.spot>=4)buildDeco(d.spot);else fixIt(d.spot,d)}if(name==='drag')userYaw=clamp(userYaw-(d.dx||0)*.006,-.75,.75);if(name==='cheer')tiko.userData.cheer=T},
    update(dt,t){const yaw=camP.yaw+userYaw+Math.sin(t*.18)*.1,R=camP.R,p=camP.pitch;
      cam.position.set(camP.tx+Math.sin(yaw)*Math.cos(p)*R,camP.ty+Math.sin(p)*R,camP.tz+Math.cos(yaw)*Math.cos(p)*R);cam.lookAt(camP.tx,camP.ty,camP.tz);
      sway.forEach(g=>g.rotation.z=Math.sin(t*1.3+g.userData.ph)*.05);
      clouds.forEach(c=>{c.position.x+=dt*c.userData.sp;if(c.position.x>40)c.position.x=-40});
      if(spray&&(sprayT-=dt)<0){sprayT=.06;const b=balls[(Math.random()*balls.length)|0];const d=new THREE.Mesh(geo.drop||(geo.drop=new THREE.SphereGeometry(.07,8,6)),new THREE.MeshBasicMaterial({color:'#9be7ff',transparent:true,opacity:.85}));
        d.position.copy(b.m.position).add(new THREE.Vector3(0,.35,0));addPart(d,scene,{v:new THREE.Vector3(rnd(.8),2.6+Math.random()*1.2,rnd(.8)),g:6,life:.9,fade:true,op:.85})}
      if(car.visible){car.position.x+=dt*4.5;if(car.position.x>40)car.position.x=-40;wheels.forEach(wh=>wh.rotation.y-=dt*12)}
      if(!tikoHop){const ch=tiko.userData.cheer&&T-tiko.userData.cheer<2.2;tiko.position.y=.2+(ch?Math.abs(Math.sin(t*9))*.45:Math.abs(Math.sin(t*2.2))*.06);tiko.scale.y=1.25*(1+Math.sin(t*4.4)*.03)}
      if(smokes.length&&(smokeT-=dt)<0){smokeT=.5;const b=smokes[(Math.random()*smokes.length)|0];const wp=new THREE.Vector3();b.chim.getWorldPosition(wp);wp.y+=.75;
        const m=new THREE.Mesh(geo.puff2||(geo.puff2=new THREE.SphereGeometry(.22,12,10)),new THREE.MeshBasicMaterial({color:'#ffffff',transparent:true,opacity:.7}));m.position.copy(wp);
        addPart(m,scene,{v:new THREE.Vector3(.35+rnd(.2),.9,rnd(.2)),life:2.6,fade:true,op:.7,grow:2.2})}}}};

/* ---------- town (Update 1.2): the 3D street of each area, built from Kenney models by town3d.js ---------- */
SCENES.town=function(w,o){const scene=w.scene,cam=w.cam;cam.fov=38;cam.near=.1;cam.far=260;cam.aspect=W/H;cam.updateProjectionMatrix();document.body.style.background='#1d1433';
  let town=null,dead=false;const queue=[];const sayEl=$('#sSay'),title=$('#sTitle');let sayT=null,titleT=null;
  const SND={thunk:'bang',clack:'clack',whoosh:'whoosh',pop:'pop',fanfare:'fanfare',grand:'fanfare',coin:'coin'};
  function tSay(t){sayEl.innerHTML=`<b style="color:#2a8fe0">Tiko</b>“${t}”`;sayEl.classList.remove('show');void sayEl.offsetWidth;sayEl.classList.add('show');clearTimeout(sayT);sayT=setTimeout(()=>sayEl.classList.remove('show'),3200)}
  function tTitle(k,b,s2){title.innerHTML=`<i>${k}</i><b>${b}</b><span>${s2||''}</span>`;title.classList.remove('show');void title.offsetWidth;title.classList.add('show');snd('sparkle');clearTimeout(titleT);titleT=setTimeout(()=>title.classList.remove('show'),3000)}
  const d4=o.deco||{};
  function handle(name,d){if(name==='drag'){town.drag(d.dx||0);return}if(name==='cheer'){town.tiko.userData.cheer=T;return}
    if(name==='fix'){if(town.isBusy()){emit('townFixDone');return}const k=d.spot|0;
      town.build(k,d.cost||3,d.line||'').then(()=>d.last?town.finale({street:o.street||'',small:o.big&&o.big.name?o.big.name+' is open!':''}):null)
        .then(()=>{emit('townFixed');emit('townFixDone');use(ov)},e=>{console.log('town build',e&&e.stack);emit('townFixDone');use(ov)})}}
  const api={srgb:true,onResize(){},start(){},
    act(name,d){if(!town){queue.push([name,d]);return}handle(name,d||{})},
    update(dt,t){if(town)town.update(dt,t)},
    dispose(){dead=true;clearTimeout(sayT);clearTimeout(titleT);sayEl.classList.remove('show');title.classList.remove('show');if(town)town.dispose();document.body.style.background=''}};
  T3.load().then(()=>{if(dead)return;use(w);
    town=T3.town(scene,cam,{world:o.world|0,shops:o.shops||[],deco:[d4.fountain,d4.trees,d4.lamps,d4.extra],big:o.big||{},locked:!!o.locked,lotHost:$('#ov'),use:()=>use(w),shadow:1024,
      hooks:{sfx:n=>{if(SND[n])snd(SND[n])},say:tSay,banner:tTitle}});
    town.hello();queue.splice(0).forEach(([n,d])=>handle(n,d||{}));use(ov);kick()}).catch(e=>{console.log('town3d failed',e&&e.stack);if(dead)return;use(w);
    const old=SCENES.townOld(w,o);api.srgb=false;api.update=old.update;api.act=old.act;api.onResize=old.onResize||(()=>{});old.start&&old.start();queue.splice(0).forEach(([n,d])=>old.act(n,d||{}));use(ov)});
  return api};

/* ---------- spin wheel ---------- */
SCENES.spin=function(w,o){const scene=w.scene,cam=w.cam;document.body.style.background='radial-gradient(circle at 50% 35%,#ffd36b,#ff8a3c 55%,#c2410c)';cam.fov=38;cam.updateProjectionMatrix();addLights(scene,{hemi:.9,sun:.8,pos:[2,5,9]});
  const SL=o.slices||['🪙25','🔨','🪙50','🎲','🪙100','🧱 1','🪙300','✨'],COL=['#ff7eb6','#6fc3ff','#ffd84a','#7ed957'];const n=SL.length,seg=Math.PI*2/n;
  const face=ctex(1024,1024,(x)=>{x.translate(512,512);for(let i=0;i<n;i++){x.beginPath();x.moveTo(0,0);x.arc(0,0,510,-Math.PI/2+i*seg-seg/2,-Math.PI/2+i*seg+seg/2);x.closePath();x.fillStyle=COL[i%4];x.fill();x.strokeStyle='#ffffff';x.lineWidth=8;x.stroke()}
    for(let i=0;i<n;i++){x.save();x.rotate(i*seg);x.font='84px "Lilita One",sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillStyle='#1b2140';x.fillText(SL[i],0,-330);x.restore()}});
  const wheel=new THREE.Group();scene.add(wheel);const disc=new THREE.Mesh(new THREE.CylinderGeometry(2.45,2.45,.3,64),std('#ffffff',.4));disc.rotation.x=Math.PI/2;wheel.add(disc);
  const fm=new THREE.Mesh(new THREE.CircleGeometry(2.4,64),new THREE.MeshStandardMaterial({map:face,roughness:.4}));fm.position.z=.16;wheel.add(fm);
  const hub=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.3,32),std('#ffc93c',.25,.5));hub.rotation.x=Math.PI/2;hub.position.z=.25;wheel.add(hub);const hs=starMesh(.3,.13,'#ff6fa8');hs.position.z=.45;wheel.add(hs);
  const rim=new THREE.Mesh(new THREE.TorusGeometry(2.55,.16,14,80),std('#ffc93c',.25,.5));rim.position.z=.1;scene.add(rim);const bulbs=[];
  for(let i=0;i<20;i++){const a=i/20*Math.PI*2;const b=new THREE.Mesh(new THREE.SphereGeometry(.1,10,8),new THREE.MeshStandardMaterial({color:'#fff8d0',emissive:'#ffd84a',emissiveIntensity:1}));b.position.set(Math.cos(a)*2.55,Math.sin(a)*2.55,.24);scene.add(b);bulbs.push(b)}
  const stand=new THREE.Mesh(new THREE.BoxGeometry(1,2.4,.5),std('#2453d6',.5));stand.position.set(0,-2.9,-.4);scene.add(stand);const base2=new THREE.Mesh(new THREE.BoxGeometry(3.2,.4,1.2),std('#ffc93c',.3,.4));base2.position.set(0,-4.1,-.3);scene.add(base2);
  const ptr=new THREE.Group();const pc=new THREE.Mesh(new THREE.ConeGeometry(.3,.7,20),std('#e5333d',.35));pc.rotation.z=Math.PI;pc.position.y=-.3;ptr.add(pc);ptr.position.set(0,2.95,.45);scene.add(rich(ptr));
  const tiko=makeTiko();tiko.scale.setScalar(1.3);tiko.position.set(-4.3,-3.6,.5);tiko.rotation.y=.4;scene.add(tiko);
  let ang=0,kick2=0,lastIdx=0,spinning=false,cheer=0,shown=[];const ox=o.offsetX||0;
  function spin(i){if(spinning)return;spinning=true;shown.forEach(x=>scene.remove(x));shown=[];const a0=ang;const target=a0-(a0%(Math.PI*2))+Math.PI*2*5+i*seg;sfx.whoosh();
    tween(4.2,e=>{ang=a0+(target-a0)*e},{ease:E.outCubic,done:()=>{spinning=false;won(i)}})}
  function won(i){sfx.fanfare();cheer=T;const t=textMesh('YOU WON '+SL[i]+'!',{h:.9});t.position.set(0,0,2.2);t.scale.setScalar(.01);scene.add(t);tween(.45,e=>t.scale.setScalar(Math.max(.01,e)),{ease:E.outBack});
    const r=rays(6,0xffe27a);r.position.set(0,2.2,.6);scene.add(r);shown=[t,r];confettiAt(v3(0,2,1.5),80,4);starsAt(v3(0,2.2,.5),16);emit('spinDone',{i});wait(2.6,()=>{scene.remove(t);scene.remove(r)})}
  return{act(name,d){if(name==='spin')spin(d.i|0)},
    update(dt,t){wheel.rotation.z=ang;const idx=Math.floor((ang+seg/2)/seg);if(idx!==lastIdx){lastIdx=idx;kick2=.55;if(spinning)snd('tick')}kick2*=Math.pow(.002,dt);ptr.rotation.z=-kick2;
      bulbs.forEach((b,i)=>b.material.emissiveIntensity=((i+Math.floor(t*(spinning?14:4)))%2)?1.2:.15);
      const fd=fitDist(cam,9.4,8.2,W*.55,Math.max(120,H-90));cam.position.set(-ox,-.2,fd);cam.lookAt(-ox,-.6,0);
      tiko.position.y=-3.6+(cheer&&T-cheer<2?Math.abs(Math.sin(T*9))*.5:Math.abs(Math.sin(t*2.2))*.06)}}};

/* ---------- daily gift ---------- */
SCENES.gift=function(w,o){const scene=w.scene,cam=w.cam;document.body.style.background='radial-gradient(circle at 50% 35%,#ffd36b,#ff8a3c 55%,#c2410c)';cam.fov=38;cam.updateProjectionMatrix();addLights(scene,{hemi:.9,sun:.8,pos:[-3,8,7],shadow:6});
  const fl=new THREE.Mesh(new THREE.CircleGeometry(5,48),std('#5a3fd0',.8));fl.rotation.x=-Math.PI/2;fl.receiveShadow=true;scene.add(fl);
  let box,lid,tiko,opened=o.opened||false,cheer=0,beam=null,extras=[];const ox=o.offsetX||0;
  box=new THREE.Group();const pink=std('#ff6fa8',.4),gold=std('#ffd84a',.3,.3);
  const b=new THREE.Mesh(new THREE.BoxGeometry(1.8,1.4,1.8),pink);b.position.y=.7;box.add(b);for(const r of[0,1]){const s=new THREE.Mesh(new THREE.BoxGeometry(r?.3:1.84,1.42,r?1.84:.3),gold);s.position.y=.7;box.add(s)}scene.add(rich(box));
  lid=new THREE.Group();const l=new THREE.Mesh(new THREE.BoxGeometry(1.98,.4,1.98),pink);lid.add(l);for(const r of[0,1]){const s=new THREE.Mesh(new THREE.BoxGeometry(r?.32:2.0,.42,r?2.0:.32),gold);lid.add(s)}
  for(const s of[-1,1]){const bw=new THREE.Mesh(new THREE.TorusGeometry(.3,.1,10,20),gold);bw.position.set(s*.3,.45,0);bw.rotation.y=Math.PI/2;bw.rotation.x=s*.5;lid.add(bw)}const k=new THREE.Mesh(new THREE.SphereGeometry(.14,12,10),gold);k.position.y=.35;lid.add(k);
  lid.position.y=1.6;scene.add(rich(lid));if(opened)lid.visible=false;tiko=makeTiko();tiko.scale.setScalar(1.2);tiko.position.set(2.4,0,.6);tiko.rotation.y=-.5;scene.add(tiko);
  function open(d){if(opened)return;opened=true;const Bx=box,L=lid;[0,1].forEach(i=>wait(i*.25,()=>{snd('clack');tween(.3,(e,k2)=>{const a=Math.sin(k2*Math.PI*6)*(.05+i*.04);Bx.rotation.z=a;L.rotation.z=a;const s=1+Math.sin(k2*Math.PI)*.06*(i+1);Bx.scale.set(s,1/s,s)},{ease:E.lin})}));
    wait(.6,()=>{sfx.blast();sfx.fanfare();addPart(lid,scene,{v:v3(1.5,7,1.5),av:v3(3,5,6),g:9,life:2.5});lid=null;
      // Live release: no bright light beam, glow or shake (they washed the screen out); a little confetti only.
      confettiAt(v3(0,1.6,.5),30,1.2);cheer=T;
      const stack=new THREE.Group();for(let i=0;i<5;i++){const c=coinMesh();c.children[0].rotation.x=Math.PI/2;c.position.y=i*.08;stack.add(c)}stack.position.set(-.45,1.3,0);scene.add(stack);extras.push(stack);
      const card=mkCard(cardTex(d.emoji||'🎁',d.name||'Gift',false));card.position.set(.5,1.3,0);card.scale.setScalar(.6);scene.add(card);extras.push(card);
      tween(.7,(e,k2)=>{stack.position.y=1.3+e*1.6;card.position.y=1.3+e*2.0;card.rotation.y=k2*Math.PI*2;stack.rotation.y=k2*4},{ease:E.outBack});
      // Update 1.2: no 3D text here; the game shows a big clear "You got" card instead.
      wait(.7,()=>emit('giftOpened'))})}
  return{act(name,d){if(name==='open')open(d)},
    update(dt,t){const fd=fitDist(cam,5.6,5.2,W*.6,Math.max(120,H-100));cam.position.set(Math.sin(t*.3)*1.2-ox,3.2,fd);cam.lookAt(-ox,1.9,0);if(beam)beam.rotation.y=t;
      tiko.position.y=cheer&&T-cheer<3?Math.abs(Math.sin(T*9))*.5:Math.abs(Math.sin(t*2.2))*.06;if(!opened){box.rotation.y=Math.sin(t*.8)*.15;const hop=Math.max(0,Math.sin(t*4))*.12*((t%2.4)<1.2?1:0);box.position.y=hop;if(lid)lid.position.y=1.6+hop}}}};

/* ---------- quiz: floating question marks and Tiko ---------- */
SCENES.quiz=function(w){const scene=w.scene,cam=w.cam;document.body.style.background='linear-gradient(#7b4dff,#ff9ec7)';addLights(scene,{hemi:.9,sun:.8,pos:[3,6,9]});const tiko=makeTiko();tiko.scale.setScalar(1.5);tiko.rotation.y=.45;scene.add(tiko);const qs=[];let mood=null,moodT=0;
  for(let i=0;i<10;i++){const q=textMesh('?',{h:.9+Math.random()*.8,colors:['#ffffff','#d9c8ff','#9b74ff'],stroke:'#2a1470'});q.position.set(rnd(14),rnd(8),-3-Math.random()*4);q.userData.p=Math.random()*6;scene.add(q);qs.push(q)}
  return{act(name,d){mood=name==='right'?'yes':'no';moodT=T;if(name==='right'){const wp=screenToWorld(cam,d.x,d.y,1);starsAt(wp,18,0xffd84a,1.3);confettiAt(wp,60,1);flash(wp,4,0xfff0a0);popupTo('RIGHT!',wp.clone().add(v3(0,1.2,.5)),null,null,{...GREEN_TXT,h:1})}},
    update(dt,t){cam.position.set(Math.sin(t*.3)*.4,0,10);cam.lookAt(0,0,0);const xL=-(Math.tan(20*Math.PI/180)*10*W/H)+1.6;tiko.position.x=xL;
      qs.forEach(q=>{q.position.y+=dt*.3;if(q.position.y>5)q.position.y=-5;q.rotation.z=Math.sin(t+q.userData.p)*.2});
      const k=T-moodT;tiko.position.y=-2.6+(mood==='yes'&&k<2?Math.abs(Math.sin(T*9))*.6:Math.abs(Math.sin(t*2.2))*.06);tiko.rotation.y=.45+(mood==='no'&&k<1.2?Math.sin(T*25)*.35:0)}}};

/* ---------- map: floating world islands, Tiko on the current one ---------- */
SCENES.map=function(w,o){const scene=w.scene,cam=w.cam;document.body.style.background='linear-gradient(#7fd3ff,#bfeaff 55%,#e8f8ff)';cam.fov=42;cam.updateProjectionMatrix();addLights(scene,{hemi:.9,sun:.8,pos:[-6,12,10],shadow:30,target:[10,0,0]});
  const names=o.names||['1 Candy Land','2 Under the Sea','3 Fruit Jungle','4 Cloud Kingdom','5 Sunny Galaxy','6 Frozen Peaks','7 Frozen Peaks'];const tops=['#ffb3d9','#7fe3ff','#9be27a','#ffffff','#c9a8ff','#f4faff','#e6f4ff'];const NI=Math.max(5,Math.min(7,names.length)),LAST=NI-1;const isl=[];const open=o.open==null?1:o.open;
  function deco(i,g){if(i===0){for(const[x,z,c]of[[-1.3,-.9,'#e8457a'],[1.4,-.6,'#2a8fe0']]){const st=new THREE.Mesh(new THREE.CylinderGeometry(.05,.05,1.4,6),std('#fff'));st.position.set(x,.95,z);g.add(st);const d=new THREE.Mesh(new THREE.CylinderGeometry(.45,.45,.14,24),std(c,.3));d.rotation.x=Math.PI/2;d.position.set(x,1.7,z);g.add(d)}}
    if(i===1){const wv=new THREE.Mesh(new THREE.TorusGeometry(2.7,.25,10,48),std('#3fa9ff',.2));wv.rotation.x=Math.PI/2;wv.position.y=.1;g.add(wv);for(const[x,z]of[[-1.2,-1],[1,-1.2]]){const c=new THREE.Mesh(new THREE.ConeGeometry(.2,1,8),std('#ff7e8a',.5));c.position.set(x,.75,z);g.add(c)}}
    if(i===2){const tr=new THREE.Group();for(let k=0;k<5;k++){const s=new THREE.Mesh(new THREE.CylinderGeometry(.11,.13,.42,8),std('#9a6a3a',.7));s.position.set(k*.05,.45+k*.4,0);s.rotation.z=-.08;tr.add(s)}
      for(let k=0;k<6;k++){const l=new THREE.Mesh(new THREE.SphereGeometry(.6,12,8),std('#2fa84f',.5));l.scale.set(1.3,.12,.45);l.position.set(Math.cos(k)*.6+.2,2.4,Math.sin(k)*.6);l.rotation.y=-k;l.rotation.z=-.3;tr.add(l)}tr.position.set(-1,0,-.8);g.add(tr)}
    if(i===3){for(const[x,z]of[[-1,-.8],[1.1,-.5]]){const c=new THREE.Group();for(let k=0;k<4;k++){const m=new THREE.Mesh(new THREE.SphereGeometry(.45,12,10),std('#ffffff',.9));m.position.set(k*.45-.7,.6+Math.random()*.2,0);c.add(m)}c.position.set(x,0,z);g.add(c)}}
    if(i===4){const pl=new THREE.Mesh(new THREE.SphereGeometry(.6,24,18),std('#ffb020',.4));pl.position.set(-.8,2,-.8);g.add(pl);const rg=new THREE.Mesh(new THREE.TorusGeometry(.95,.06,8,40),std('#ff6fa8',.4));rg.position.copy(pl.position);rg.rotation.x=1.2;g.add(rg)}
    if(i>=5){// Frozen Peaks: snowy mountain peaks and pine trees
      for(const[x,z,h]of[[-1.2,-1.1,2.2],[.2,-1.5,2.8],[1.4,-1,1.9]]){const m=new THREE.Mesh(new THREE.ConeGeometry(h*.45,h,7),std('#8fa6c4',.8));m.position.set(x,h/2+.2,z);g.add(m);const cap=new THREE.Mesh(new THREE.ConeGeometry(h*.2,h*.45,7),std('#ffffff',.6));cap.position.set(x,h*.78+.2,z);g.add(cap)}
      for(const[x,z]of[[-2,-.2],[2,.2]]){const p=new THREE.Mesh(new THREE.ConeGeometry(.35,1,8),std('#2e7d4f',.7));p.position.set(x,.75,z);g.add(p)}
      if(i===6){const cr=new THREE.Mesh(new THREE.CylinderGeometry(.3,.3,.18,10),std('#ffc93c',.3,.5));cr.position.set(.2,3.1,-1.5);g.add(cr)}}}
  for(let i=0;i<NI;i++){const g=new THREE.Group();g.position.set(i*7.5,i%2?.6:0,0);const lockd=i>=open;const t=new THREE.Mesh(new THREE.CylinderGeometry(2.8,2.6,.5,40),std(lockd?'#b8bcc8':tops[i],.7));t.receiveShadow=true;t.castShadow=true;g.add(t);
    const rk=new THREE.Mesh(new THREE.ConeGeometry(2.6,2.8,40),std('#8a6a4a',.9));rk.rotation.x=Math.PI;rk.position.y=-1.65;g.add(rk);const n0=g.children.length;deco(i,g);const dec=g.children.slice(n0);const nm=textMesh((lockd?'🔒 ':'')+names[i],{h:.6});nm.position.set(0,3.2,0);g.add(nm);g.userData.hide=dec.concat([nm]);scene.add(rich(g));g.userData.ph=i;isl.push(g)}
  /* Each island's levels: 10 stepping stones on a winding path, 2 quiz chests, the boss castle; Tiko on the next level. */
  // Update 1: about 1.5x more space between stones, on a gentle S path; the quiz chests sit beside the path
  // (at the turns, after the 4th and 8th stones), never in front of or behind a stone.
  const PATH=[[-1.95,1.55],[-.85,1.85],[.35,1.85],[1.5,1.45],[2.15,.45],[1.2,-.2],[0,.15],[-1.2,-.2],[-1.75,-1.25],[-.45,-1.75]];
  const QPOS=[[2.3,-1.1],[-2.5,.45]]; // Update 1.1: well away from every stone (chest 1 used to sit over the next level stone)
  function castle(col){const g=new THREE.Group();const wall=std('#d9d4e6',.7),roof=std(col,.4);
    const keep=new THREE.Mesh(new THREE.BoxGeometry(.9,.9,.7),wall);keep.position.y=.45;g.add(keep);
    for(const[x,z]of[[-.5,-.3],[.5,-.3],[-.5,.3],[.5,.3]]){const t=new THREE.Mesh(new THREE.CylinderGeometry(.17,.19,1.2,12),wall);t.position.set(x,.6,z);g.add(t);const c=new THREE.Mesh(new THREE.ConeGeometry(.24,.42,12),roof);c.position.set(x,1.4,z);g.add(c)}
    const d=new THREE.Mesh(new THREE.BoxGeometry(.3,.42,.05),std('#5a3a22',.8));d.position.set(0,.21,.36);g.add(d);
    const fl=new THREE.Mesh(new THREE.PlaneGeometry(.35,.22),new THREE.MeshStandardMaterial({color:'#e5333d',side:THREE.DoubleSide}));fl.position.set(.68,1.85,.3);g.add(fl);
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.015,.015,.5,6),std('#444'));pole.position.set(.5,1.75,.3);g.add(pole);return rich(g)}
  const lv=isl.map(()=>({g:null}));
  function buildLevels(i,d){if(lv[i].g)isl[i].remove(lv[i].g);const g=new THREE.Group();g.position.y=.26;isl[i].add(g);lv[i].g=g;const st=d.levels||[];const qs=d.quiz||[];
    const stones=[];PATH.forEach(([x,z],k)=>{const s0=st[k]|0;const boss=k===9;
      if(boss){const c=castle(s0?'#ff6fa8':'#9aa3b5');c.position.set(x,0,z);c.scale.setScalar(.85);g.add(c);stones.push(c);return}
      const m=new THREE.Mesh(new THREE.CylinderGeometry(.27,.3,.16,24),std(s0===1?'#ffc93c':s0===2?'#36d878':'#b8bcc8',.45,s0===1?.35:0));m.position.set(x,.08,z);m.castShadow=true;m.receiveShadow=true;g.add(m);stones.push(m)});
    // little path dots between stones
    for(let k=0;k<9;k++){const[a1,b1]=PATH[k],[a2,b2]=PATH[k+1];for(const f of[.33,.66]){const dot=new THREE.Mesh(new THREE.CylinderGeometry(.05,.05,.04,8),std('#ffffff',.6));dot.position.set(a1+(a2-a1)*f,.03,b1+(b2-b1)*f);g.add(dot)}}
    const chests=QPOS.map(([x,z],q)=>{const c=fitTool('CHEST',.45);c.position.set(x,.3,z);c.rotation.y=-.3;g.add(c);c.userData.q=qs[q]|0;if(!(qs[q]|0))c.traverse(o=>{if(o.isMesh){o.material=o.material.clone();o.material.color.multiplyScalar(.55)}});return c});
    lv[i].stones=stones;lv[i].chests=chests;lv[i].next=st.indexOf(2);return lv[i]}
  let cw=clamp(o.world||0,0,LAST);const home=cw;buildLevels(home,o.home||{levels:Array.from({length:10},(_,k)=>k<(o.level|0)?1:k===(o.level|0)?2:0)});
  const tiko=makeTiko();tiko.scale.setScalar(.42);scene.add(tiko);let camX=cw*7.5,hop=0,zoom=-1,zk=0,sentAt=-1;
  function tikoSpot(){const L=lv[zoom>=0?zoom:home];if(!L||!L.stones)return null;const k=L.next>=0?L.next:Math.min(9,L.stones.length-1);return L.stones[k]}
  function proj(o){const v=wpos(o).project(cam);return[(v.x+1)/2*W,(1-v.y)/2*H]}
  return{act(name,d){if(name==='hop')hop=T;if(name==='world')cw=clamp(d.w|0,0,LAST);
      if(name==='zoom'){zoom=clamp(d.w|0,0,LAST);cw=zoom;buildLevels(zoom,d);sentAt=T+1.3;sfx.whoosh()}
      if(name==='unzoom'){zoom=-1;sentAt=-1;sfx.whoosh()}},
    update(dt,t){isl.forEach((g,i)=>{g.position.y=(g.userData.ph%2?.6:0)+(i===zoom?0:Math.sin(t*.8+g.userData.ph)*.12);(g.userData.hide||[]).forEach(o=>o.visible=!(i===zoom&&zk>.3))});
      const sp=tikoSpot();if(sp){tiko.visible=true;const p=wpos(sp);tiko.position.copy(p).add(v3(0,(sp.isMesh?.09:1.2)+Math.abs(Math.sin(t*2.4))*.12,0))}else tiko.visible=false;
      zk+=((zoom>=0?1:0)-zk)*Math.min(1,dt*2.2);camX+=(cw*7.5-camX)*Math.min(1,dt*2.2);
      const far=clamp(fitDist(cam,13,7,W,H*.8),9,20),near=clamp(fitDist(cam,7.4,6,W,H*.8),5,13);const iy=zoom>=0?isl[zoom].position.y:0;
      cam.position.set(camX+.5*(1-zk),5.2+(near*.8+iy-5.2)*zk,far+(near*.52-far)*zk);cam.lookAt(camX+.5*(1-zk),.2+(iy+.2)*zk,zk*.35);tiko.rotation.y=Math.sin(t*.8)*.3;
      if(sentAt>0&&T>sentAt&&zoom>=0){sentAt=-1;const L=lv[zoom];emit('mapSpots',{stones:L.stones.map(proj),chests:L.chests.map(proj)})}}}};

/* ====================================================================== API for Kotlin */
let ready=false;
function wrap(f){return function(o){try{use(ov);const r=f(typeof o==='string'?JSON.parse(o):o);kick();return r}catch(e){console.log('FX error',e&&e.stack)}}}
window.FX={
  unit:wrap(o=>{U=Math.max(8,o.u||56);fitOv()}),
  anchors:wrap(o=>{Object.assign(A,o)}),
  backdrop:wrap(o=>setBackdrop(o.name,o.data)),
  act:wrap(o=>act(o.name,o.data)),
  clear:wrap(()=>{panelHide();loseTiko=null;demoTok++;demoObjs=[];bigObjs=[];ov.tweens.length=0;ov.parts.forEach(p=>rm(p.obj));ov.parts.length=0;bossHide();cardsClear();winClear();shopHide();ov.scene.children.slice(OV_KEEP).forEach(rm)}),
  word:wrap(word),popup:wrap(popup),coins:wrap(coinsFx),burst:wrap(burst),goalBlast:wrap(goalBlast),
  crate:wrap(crateBreak),ironSnap:wrap(ironSnap),power:wrap(powerBlast),reveal:wrap(reveal),iceCrack:wrap(iceCrack),ice:wrap(iceBreak),chain:wrap(chainBreak),gold:wrap(goldBurst),balloon:wrap(balloonPop),chest:wrap(chestOpen),friend:wrap(friendHop),
  booster:wrap(booster),win:wrap(win),winClear:wrap(winClear),lose:wrap(lose),loseHide:wrap(loseHide),confetti:wrap(confetti),fireworks:wrap(fireworks),
  cards:wrap(cards),cardPick:wrap(cardPick),cardsClear:wrap(cardsClear),
  bossShow:wrap(bossShow),bossHold:wrap(o=>{bossHeld=!!o.on}),bossHit:wrap(bossHit),bossAttack:wrap(bossAttack),bossDefeat:wrap(bossDefeat),bossHide:wrap(bossHide),
  shopShow:wrap(shopShow),shopHide:wrap(shopHide),shopBuy:wrap(shopBuy),
  icons:wrap(icons),
  panelShow:wrap(panelShow),panelHide:wrap(panelHide),panelHold:wrap(o=>{if(panel)panel.hold=!!o.on}),panelTap:wrap(panelTap),panelArm:wrap(o=>{if(panel)panel.armed=o.k||''}),
  bigWin:wrap(bigWin),bigClear:wrap(bigClear),fly:wrap(flyTo2),demo:wrap(demo),demoClear:wrap(demoClear),
};
resize();
Promise.all([document.fonts.load('96px "Lilita One"'),document.fonts.load('8px "Press Start 2P"')]).catch(()=>{}).then(()=>{ready=true;try{if(window.WN)WN.ready(!!renderer)}catch(e){}});
