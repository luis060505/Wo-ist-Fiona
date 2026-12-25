import * as THREE from './three.module.js';
THREE.ColorManagement.enabled=false;
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const rnd=(a,b)=>a+Math.random()*(b-a), clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)}, lerp=(a,b,t)=>a+(b-a)*t;

const canvas=document.getElementById('c');
let renderer;
try{renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true})}
catch(e){document.getElementById('err').textContent='3D wird auf diesem Gerät nicht unterstützt.';throw e}
renderer.outputColorSpace=THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(36,1,.1,100);

/* ---------- Farben & Rauschen ---------- */
const hex=h=>[(h>>16&255)/255,(h>>8&255)/255,(h&255)/255];
const BLACK=hex(0x211a18), BROWN=hex(0x4a3324), ORANGE=hex(0xc98a52), WHITE=hex(0xf4ece0), PINK=hex(0xd9958c);
const mix=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
const hash=(x,y,z)=>{const s=Math.sin(x*127.1+y*311.7+z*74.7)*43758.5453;return s-Math.floor(s)};
function noise(x,y,z){
  const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z),u=smooth(x-i),v=smooth(y-j),w=smooth(z-k);
  const h=(a,b,c)=>hash(i+a,j+b,k+c);
  return lerp(lerp(lerp(h(0,0,0),h(1,0,0),u),lerp(h(0,1,0),h(1,1,0),u),v),
              lerp(lerp(h(0,0,1),h(1,0,1),u),lerp(h(0,1,1),h(1,1,1),u),v),w);
}
// Schildpatt-Grundfell
function tortie(x,y,z){
  let c=mix(BLACK,BROWN,smooth((noise(x*7,y*7,z*7)-.55)*4));
  return mix(c,ORANGE,smooth((noise(x*5+9,y*5,z*5)-.73)*9)*.75);
}

/* ---------- Fell (Schalen-Shader) ---------- */
const SHELLS=9;
const vs=`uniform float h,len;attribute vec3 color;varying vec3 vC,vN,vP,vV;
void main(){vC=color;vP=position;vec3 p=position+normal*h*len;p.y-=h*h*len*.35;
vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(p,1.);vV=cameraPosition-w.xyz;
gl_Position=projectionMatrix*viewMatrix*w;}`;
const fs=`precision highp float;uniform float h;uniform vec3 sun;varying vec3 vC,vN,vP,vV;
float hs(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
void main(){
 if(h>0.){vec3 q=vP*88.;vec3 f=fract(q)-.5;float r=hs(floor(q));if(r<h*1.05||length(f)>.95-h*.45)discard;}
 vec3 n=normalize(vN);float d=max(dot(n,sun),0.);float hemi=n.y*.5+.5;
 vec3 c=vC*(.55+.25*hemi+.45*d)*(.82+.3*h);
 float rim=pow(1.-max(dot(n,normalize(vV)),0.),2.5);
 c+=rim*vec3(.22,.17,.13)*(.4+h);
 gl_FragColor=vec4(c,1.);}`;
const sun=V(.5,.8,.45).normalize();
const furMats=len=>Array.from({length:SHELLS},(_,i)=>new THREE.ShaderMaterial({vertexShader:vs,fragmentShader:fs,
  uniforms:{h:{value:i/(SHELLS-1)},len:{value:len},sun:{value:sun}}}));
const MAT={body:furMats(.075),head:furMats(.045),leg:furMats(.045),tail:furMats(.16),ear:furMats(.03)};
function fur(geo,mats){const g=new THREE.Group();for(const m of mats){const s=new THREE.Mesh(geo,m);s.frustumCulled=false;g.add(s)}g.userData.geo=geo;return g}
function setGeo(group,geo){group.userData.geo.dispose();group.userData.geo=geo;for(const m of group.children)m.geometry=geo}
function paint(geo,fn){
  const p=geo.attributes.position,n=geo.attributes.normal,c=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++)c.set(fn(p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i)),i*3);
  geo.setAttribute('color',new THREE.BufferAttribute(c,3));return geo;
}

/* ---------- Weiche Körperformen (SDF + Surface Nets) ---------- */
function roundCone(px,py,pz,[ax,ay,az,ra,bx,by,bz,rb]){
  const dx=bx-ax,dy=by-ay,dz=bz-az,l=dx*dx+dy*dy+dz*dz;
  const t=l?clamp(((px-ax)*dx+(py-ay)*dy+(pz-az)*dz)/l):0;
  return Math.hypot(px-ax-dx*t,py-ay-dy*t,pz-az-dz*t)-lerp(ra,rb,t);
}
const smin=(a,b,k)=>{const h=Math.max(k-Math.abs(a-b),0)/k;return Math.min(a,b)-h*h*k*.25};
function mesh(sdf,min,max,cell){
  const nx=Math.ceil((max[0]-min[0])/cell)+1,ny=Math.ceil((max[1]-min[1])/cell)+1,nz=Math.ceil((max[2]-min[2])/cell)+1;
  const val=new Float32Array(nx*ny*nz),id=(i,j,k)=>i+nx*(j+ny*k);
  for(let k=0;k<nz;k++)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++)val[id(i,j,k)]=sdf(min[0]+i*cell,min[1]+j*cell,min[2]+k*cell);
  const vi=new Int32Array(nx*ny*nz).fill(-1),pos=[],nor=[],ind=[];
  const E=[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]],c=new Float64Array(8),e=cell*.5;
  for(let k=0;k<nz-1;k++)for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){
    let m=0;for(let q=0;q<8;q++){c[q]=val[id(i+(q&1),j+(q>>1&1),k+(q>>2&1))];if(c[q]<0)m|=1<<q}
    if(m===0||m===255)continue;
    let x=0,y=0,z=0,n=0;
    for(const[a,b]of E){if((c[a]<0)===(c[b]<0))continue;const t=c[a]/(c[a]-c[b]);
      x+=(a&1)+((b&1)-(a&1))*t;y+=(a>>1&1)+((b>>1&1)-(a>>1&1))*t;z+=(a>>2&1)+((b>>2&1)-(a>>2&1))*t;n++}
    x=min[0]+(i+x/n)*cell;y=min[1]+(j+y/n)*cell;z=min[2]+(k+z/n)*cell;
    const gx=sdf(x+e,y,z)-sdf(x-e,y,z),gy=sdf(x,y+e,z)-sdf(x,y-e,z),gz=sdf(x,y,z+e)-sdf(x,y,z-e),l=Math.hypot(gx,gy,gz)||1;
    vi[id(i,j,k)]=pos.length/3;pos.push(x,y,z);nor.push(gx/l,gy/l,gz/l);
  }
  const quad=(a,b,c2,d,flip)=>{if(a<0||b<0||c2<0||d<0)return;flip?ind.push(a,c2,b,a,d,c2):ind.push(a,b,c2,a,c2,d)};
  for(let k=1;k<nz-1;k++)for(let j=1;j<ny-1;j++)for(let i=1;i<nx-1;i++){
    const s=val[id(i,j,k)]<0;
    if(s!==(val[id(i+1,j,k)]<0))quad(vi[id(i,j-1,k-1)],vi[id(i,j,k-1)],vi[id(i,j,k)],vi[id(i,j-1,k)],!s);
    if(s!==(val[id(i,j+1,k)]<0))quad(vi[id(i-1,j,k-1)],vi[id(i-1,j,k)],vi[id(i,j,k)],vi[id(i,j,k-1)],!s);
    if(s!==(val[id(i,j,k+1)]<0))quad(vi[id(i-1,j-1,k)],vi[id(i,j-1,k)],vi[id(i,j,k)],vi[id(i-1,j,k)],!s);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setIndex(ind);return g;
}

/* ---------- Posen ---------- */
const STAND={rear:[0,1.02,-.6,.42],front:[0,1.04,.38,.41],haunch:[.21,1.0,-.56,.33],neck:[0,1.14,.46],head:[0,1.66,.99],
  sh:[.22,.98,.46],ff:[.2,.09,.57],hip:[.27,.98,-.62],hf:[.26,.09,-.66]};
const SIT={rear:[0,.5,-.34,.48],front:[0,1.16,.13,.36],haunch:[.28,.45,-.32,.36],neck:[0,1.35,.2],head:[0,1.95,.4],
  sh:[.21,1.08,.27],ff:[.15,.09,.55],hip:[.34,.48,-.34],hf:[.4,.09,.14]};

/* ---------- Katze ---------- */
const cat=new THREE.Group();scene.add(cat);
const body=fur(new THREE.BufferGeometry(),MAT.body);cat.add(body);
let lastKey='';
function buildBody(P,head){
  const key=[...P.rear,...P.front,...P.haunch,head.x,head.y,head.z].map(v=>Math.round(v*45)).join();
  if(key===lastKey)return;lastKey=key;
  const torso=[...P.rear,...P.front];
  const neck=[...P.neck,.3,head.x*.95,head.y-.14,head.z-.08,.27];
  const h=P.haunch,hl=[h[0],h[1],h[2],h[3],h[0],h[1]-.02,h[2]+.08,h[3]*.85],hr=[-hl[0],...hl.slice(1,4),-hl[4],...hl.slice(5)];
  const sdf=(x,y,z)=>smin(smin(smin(roundCone(x,y,z,torso),roundCone(x,y,z,neck),.22),roundCone(x,y,z,hl),.2),roundCone(x,y,z,hr),.2);
  const min=[-1,Math.min(0,head.y-.7),Math.min(-1.3,head.z-.5)],max=[1,Math.max(2.1,head.y+.2),Math.max(1.25,head.z+.3)];
  setGeo(body,paint(mesh(sdf,min,max,.07),(x,y,z,nx,ny,nz)=>{
    const under=nz*.85-ny*.65-Math.abs(nx)*.45+(noise(x*5,y*5,z*5)-.5)*.7+(z>0?.15:-.2);
    return mix(tortie(x,y,z),WHITE,smooth((under-.28)*6));
  }));
}

/* Kopf */
const head=new THREE.Group();cat.add(head);
{
  const parts=[[0,.02,-.02,.43,0,.02,-.02,.43],[.18,-.11,.07,.3,.18,-.11,.07,.3],[-.18,-.11,.07,.3,-.18,-.11,.07,.3],
    [.075,-.17,.31,.135,.02,-.17,.32,.135],[-.075,-.17,.31,.135,-.02,-.17,.32,.135],[0,.05,.28,.13,0,-.09,.39,.095],[0,-.24,.23,.13,0,-.24,.23,.13]];
  const sdf=(x,y,z)=>parts.reduce((d,p)=>smin(d,roundCone(x,y,z,p),.13),9);
  const g=paint(mesh(sdf,[-.6,-.56,-.56],[.6,.56,.56],.03),(x,y,z)=>{
    let c=tortie(x*1.4,y*1.4,z*1.4);const w=(noise(x*14,y*14,z*14)-.5)*.07;
    const seg=(ax,ay,bx,by)=>{const dx=bx-ax,dy=by-ay,t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy));return [Math.hypot(x-ax-dx*t,y-ay-dy*t),t]};
    if(z>.05){
      const[d,t]=seg(-.12,.38,.005,-.1);          // ihre helle Blesse
      c=mix(c,ORANGE,smooth((lerp(.085,.052,t)-d+w)*30));
      c=mix(c,ORANGE,smooth((.1-Math.hypot(x+.23,y-.27)+w*2)*14));
      c=mix(c,ORANGE,smooth((.09-Math.hypot(x+.33,y+.08)+w*2)*14)*.8);
    }
    // weiße Schnauze, Kinn und Brust
    const white=-.11-y+Math.max(0,.11-Math.abs(x-.02))*.55-Math.abs(x)*.12+w;
    if(z>-.05)c=mix(c,WHITE,smooth(white*24));
    c=mix(c,BLACK,smooth((.05-Math.hypot(x-.11,y+.225,(z-.42)*.6)+w)*40)); // Fleck am Mäulchen
    for(const s of[-1,1])c=mix(c,PINK,smooth((.11-Math.hypot(x-s*.27,y+.13))*14)*.45);
    return c;
  });
  head.add(fur(g,MAT.head));
  head.scale.setScalar(1.1);
}
const flat=c=>new THREE.MeshBasicMaterial({color:c,side:THREE.DoubleSide});
const eyes=[];
for(const s of[-1,1]){
  const e=new THREE.Group();e.position.set(s*.172,.02,.372);e.rotation.y=s*.34;
  const disc=(r,c,x,y,z,sz=.42,sy=1)=>{const m=new THREE.Mesh(new THREE.SphereGeometry(r,28,20),flat(c));m.scale.set(1,sy,sz);m.position.set(x,y,z);e.add(m)};
  disc(.128,0x140e0c,0,0,0);disc(.114,0x9fbd62,0,0,.014);disc(.098,0xc9cf6e,0,-.014,.024,.4,.94);
  disc(.082,0x0b0807,0,.004,.043,.35,1.06);
  disc(.034,0xffffff,.032,.038,.072,.4);disc(.016,0xffffff,-.032,-.036,.073,.4);
  head.add(e);eyes.push(e);
  // Ohren mit Puschel
  const ear=new THREE.Group();ear.position.set(s*.25,.3,-.02);ear.rotation.set(-.08,s*.3,-s*.34);
  const earShape=[0,-.04,0,.2, 0,.31,0,.042];
  const cone=mesh((x,y,z)=>roundCone(x,y,z*1.9,earShape),[-.25,-.26,-.14],[.25,.38,.14],.025);
  paint(cone,(x,y,z)=>mix(tortie(x*2+s,y*2,z*2),ORANGE,s<0&&y<.15?.5:0));ear.add(fur(cone,MAT.ear));
  const inner=new THREE.Mesh(new THREE.SphereGeometry(.1,20,14),flat(0xd8948f));inner.scale.set(.85,1.7,.25);inner.position.set(0,.12,.108);inner.rotation.x=-.12;ear.add(inner);
  const tuft=[];for(let i=0;i<14;i++){const x=rnd(-.08,.08);tuft.push(x*.8,rnd(.02,.1),.145,x*.4+rnd(-.02,.02),rnd(.13,.22),.15)}
  const tg=new THREE.BufferGeometry();tg.setAttribute('position',new THREE.Float32BufferAttribute(tuft,3));
  ear.add(new THREE.LineSegments(tg,new THREE.LineBasicMaterial({color:0xe8d9c4,transparent:true,opacity:.7})));
  head.add(ear);eyes[eyes.length-1].userData.ear=ear;
  // Schnurrhaare
  const wm=new THREE.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.6});
  for(let i=0;i<4;i++){
    const y=-.15-i*.022,c=new THREE.QuadraticBezierCurve3(V(s*.1,y,.43),V(s*.4,y+.07-i*.025,.46),V(s*(.64+rnd(0,.07)),y+.05-i*.05,.3));
    head.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(14)),wm));
  }
}
{
  const nose=new THREE.Mesh(new THREE.SphereGeometry(.042,20,14),flat(0xe08a8c));nose.scale.set(1.15,.75,.7);nose.position.set(0,-.112,.505);head.add(nose);
  const mouth=new THREE.LineBasicMaterial({color:0x6d4440});
  for(const s of[-1,1]){const c=new THREE.QuadraticBezierCurve3(V(0,-.19,.475),V(s*.035,-.235,.472),V(s*.09,-.21,.45));
    head.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(10)),mouth))}
  head.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0,-.13,.515),V(0,-.19,.478)]),mouth));
}
const tongue=new THREE.Mesh(new THREE.SphereGeometry(.05,16,10),flat(0xe68a93));tongue.scale.set(.9,.35,1.5);head.add(tongue);

/* Beine: Zwei-Gelenk-IK */
function segment(r1,r2,len,colorFn){
  const pts=[];for(let i=0;i<=6;i++){const a=-Math.PI/2+i/6*Math.PI/2;pts.push(new THREE.Vector2(Math.cos(a)*r1,Math.sin(a)*r1))}
  for(let i=1;i<6;i++)pts.push(new THREE.Vector2(lerp(r1,r2,i/6),len*i/6));
  for(let i=0;i<=6;i++){const a=i/6*Math.PI/2;pts.push(new THREE.Vector2(Math.max(Math.cos(a)*r2,.001),len+Math.sin(a)*r2))}
  const g=new THREE.LatheGeometry(pts,18);return fur(paint(g,colorFn),MAT.leg);
}
function makeLeg(front,s){
  const L1=front?.51:.53,L2=front?.49:.53;
  const up=segment(front?.17:.21,.115,L1,(x,y,z)=>mix(tortie(x+s,y,z),ORANGE,front?smooth((noise(x*6+s,y*6,z*6)-.45)*5):0));
  const low=segment(.115,.098,L2,(x,y,z)=>{
    const line=(front?.2:.3)+(noise(x*9+s*4,y*9,z*9)-.5)*.22;
    const top=front&&s<0?mix(tortie(x,y,z),ORANGE,.85):tortie(x+s,y+2,z);
    return mix(top,WHITE,smooth((y-line)*12));});
  const pg=new THREE.SphereGeometry(.132,24,18);pg.scale(1,.75,1.25);pg.computeVertexNormals();
  const paw=fur(paint(pg,()=>WHITE),MAT.leg);
  for(let i=-1;i<=1;i++){const b=new THREE.Mesh(new THREE.SphereGeometry(.032,10,8),flat(0xdf9c92));b.position.set(i*.062,-.087,.11);b.scale.y=.6;paw.add(b)}
  cat.add(up,low,paw);
  return {up,low,paw,L1,L2,front,s};
}
const legs=[makeLeg(false,1),makeLeg(true,1),makeLeg(false,-1),makeLeg(true,-1)]; // Gangfolge
const Y=V(0,1,0),_q=new THREE.Quaternion();
function orient(m,a,b,len){const d=b.clone().sub(a),l=d.length();m.position.copy(a);m.quaternion.setFromUnitVectors(Y,d.divideScalar(l||1));m.scale.y=l/len}
function solve(leg,root,foot,pole,pawTilt){
  const d=foot.clone().sub(root);let L=d.length();const dir=d.divideScalar(L);
  const {L1,L2}=leg;L=clamp(L,.12,L1+L2-.001);
  const a=(L1*L1-L2*L2+L*L)/(2*L),h=Math.sqrt(Math.max(L1*L1-a*a,0));
  const side=pole.clone().addScaledVector(dir,-pole.dot(dir)).normalize();
  const knee=root.clone().addScaledVector(dir,a).addScaledVector(side,h),end=root.clone().addScaledVector(dir,L);
  orient(leg.up,root,knee,L1);orient(leg.low,knee,end,L2);
  leg.paw.position.copy(end).add(V(0,-.005,.045*(1-pawTilt)));leg.paw.rotation.x=-1.5*pawTilt;
}

/* Schwanz */
const tail=fur(new THREE.BufferGeometry(),MAT.tail);cat.add(tail);
const STRIPE=hex(0x8d8076),DARK=hex(0x2b2422);
function buildTail(k,t){
  const w=Math.sin(t*1.7)*.12;
  const stand=[V(0,1.15,-.93),V(w*.5,1.45,-1.3),V(w,1.95,-1.34),V(w*2,2.3,-1.12)];
  const sit=[V(0,.34,-.78),V(.82,.17,-.6),V(.95,.16,.14),V(.5,.16+Math.max(0,Math.sin(t*.8))*.06,.62+w*.8)];
  const curve=new THREE.CatmullRomCurve3(stand.map((p,i)=>p.lerp(sit[i],k)));
  const N=26,R=12,fr=curve.computeFrenetFrames(N,false),pos=[],nor=[],col=[],ind=[];
  for(let i=0;i<=N;i++){
    const u=i/N,p=curve.getPointAt(u),r=(lerp(.095,.13,Math.sin(u*Math.PI))+.01*u)*(u>.86?Math.sqrt(Math.max(.02,1-((u-.86)/.14)**2)):1);
    const c=mix(DARK,STRIPE,smooth((Math.sin(u*30)-.1)*1.5)*.85);
    for(let j=0;j<=R;j++){const a=j/R*Math.PI*2,n=fr.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i],Math.sin(a));
      pos.push(p.x+n.x*r,p.y+n.y*r,p.z+n.z*r);nor.push(n.x,n.y,n.z);col.push(...c)}
  }
  for(let i=0;i<N;i++)for(let j=0;j<R;j++){const a=i*(R+1)+j,b=a+R+1;ind.push(a,a+1,b,b,a+1,b+1)}
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(ind);setGeo(tail,g);
}

/* ---------- Schatten & Szenen ---------- */
function radial(inner,outer){const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d'),g=x.createRadialGradient(64,64,0,64,64,64);
  g.addColorStop(0,inner);g.addColorStop(1,outer);x.fillStyle=g;x.fillRect(0,0,128,128);return new THREE.CanvasTexture(c)}
const shadow=new THREE.Mesh(new THREE.PlaneGeometry(2.2,2.8),new THREE.MeshBasicMaterial({map:radial('rgba(0,0,0,.55)','rgba(0,0,0,0)'),transparent:true,depthWrite:false}));
shadow.rotation.x=-Math.PI/2;shadow.position.y=.012;cat.add(shadow);
scene.add(new THREE.HemisphereLight(0xffffff,0x665544,2.2));
const dl=new THREE.DirectionalLight(0xfff1dd,1.4);dl.position.copy(sun);scene.add(dl);
const lam=c=>new THREE.MeshLambertMaterial({color:c});
function disc(g,r,c,y,inner=0){const m=new THREE.Mesh(inner?new THREE.RingGeometry(inner,r,72):new THREE.CircleGeometry(r,72),lam(c));m.rotation.x=-Math.PI/2;m.position.y=y;g.add(m);return m}
function ball(g,r,c,x,y,z){const m=new THREE.Mesh(new THREE.IcosahedronGeometry(r,2),lam(c));m.position.set(x,y,z);g.add(m);return m}

const home=new THREE.Group();scene.add(home);
disc(home,2.6,0xb96f5c,-.03);disc(home,2.15,0xead9c3,-.02);disc(home,1.7,0x8f5767,-.01);disc(home,1.55,0xe4cdb4,0);
ball(home,.2,0xe05a6d,-1.6,.2,.8);
for(let i=0;i<4;i++){const r=new THREE.Mesh(new THREE.TorusGeometry(.2,.012,6,40),lam(0xc23f55));r.position.set(-1.6,.2,.8);r.rotation.set(i*.8,i*.5,0);home.add(r)}
{const bowl=new THREE.Mesh(new THREE.CylinderGeometry(.33,.25,.16,32),lam(0x5f8f96));bowl.position.set(1.65,.08,-.8);home.add(bowl);
 disc(home,.27,0x8a5a36,.165).position.set(1.65,.165,-.8)}

const out=new THREE.Group();scene.add(out);
const R=2.6;
disc(out,30,0x78a954,-.02);disc(out,R+.55,0xcdb48a,-.008,R-.55);
{
  const tg=new THREE.ConeGeometry(.035,.28,4);tg.translate(0,.13,0);
  const tufts=new THREE.InstancedMesh(tg,lam(0xffffff),900),o=new THREE.Object3D(),col=new THREE.Color();
  for(let i=0;i<900;){const a=rnd(0,6.283),r=Math.sqrt(Math.random())*14,cx=Math.cos(a)*r,cz=Math.sin(a)*r;
    if(Math.abs(r-R)<.65)continue;
    for(let j=0;j<5&&i<900;j++,i++){o.position.set(cx+rnd(-.12,.12),0,cz+rnd(-.12,.12));o.rotation.set(rnd(-.35,.35),rnd(0,6),rnd(-.35,.35));o.scale.setScalar(rnd(.5,1.2));o.updateMatrix();
      tufts.setMatrixAt(i,o.matrix);tufts.setColorAt(i,col.setHSL(rnd(.24,.29),.45,rnd(.34,.46)))}}
  out.add(tufts);
  const flowers=[0xffffff,0xffd84a,0xff8fb1,0xb79cff];
  for(let i=0;i<70;i++){const a=rnd(0,6.283),r=i<20?rnd(.3,R-.75):rnd(R+.8,11),x=Math.cos(a)*r,z=Math.sin(a)*r;ball(out,.06,flowers[i%4],x,.17,z);ball(out,.025,0xe8a020,x,.22,z)}
  for(let i=0;i<22;i++){const a=i/22*6.283+rnd(-.1,.1),r=rnd(16.5,21),x=Math.cos(a)*r,z=Math.sin(a)*r;
    if(i%2){const tr=new THREE.Mesh(new THREE.CylinderGeometry(.18,.26,2.2,8),lam(0x7a563a));tr.position.set(x,1.1,z);out.add(tr);
      for(let j=0;j<4;j++)ball(out,rnd(.8,1.2),j%2?0x4f8a45:0x5d9c4d,x+rnd(-.6,.6),2.6+rnd(-.3,.8),z+rnd(-.6,.6))}
    else for(let j=0;j<3;j++)ball(out,rnd(.5,.8),0x4f8a45,x+j*.6-.6,.35,z+rnd(-.3,.3))}
}
const butterfly=new THREE.Group();out.add(butterfly);
for(const s of[-1,1]){const w=new THREE.Mesh(new THREE.CircleGeometry(.13,16),flat(0xffa53d));w.geometry.translate(s*.12,0,0);w.rotation.x=-Math.PI/2;const p=new THREE.Group();p.add(w);butterfly.add(p)}

/* ---------- Verhalten ---------- */
let outside=window.getState().out;
let mode='sit',modeLeft=0,k=1,groom=null,nextGroom=rnd(5,20),pathA=1.2,gait=0,walkAmt=0,t=0,blink=0,nextBlink=2;
const GROOMS={paw:4.2,face:4.6,flank:4.4};
function startGroom(type){const names=Object.keys(GROOMS);type=type||names[Math.random()*names.length|0];groom={type,t:0,dur:GROOMS[type],side:Math.random()<.5?-1:1}}
function reset(){
  outside=window.getState().out;groom=null;
  if(hunt)endHunt();huntIn=4;crouch=runAmt=0;shadow.position.y=.012;cat.position.y=0;say('');
  home.visible=!outside;out.visible=outside;
  if(outside){mode='walk';modeLeft=rnd(7,12);k=0;scene.fog=new THREE.Fog(0xcfe8d8,15,34)}
  else{mode='sit';k=1;nextGroom=rnd(5,20);scene.fog=null;cat.position.set(0,0,0);cat.rotation.y=0}
  camSnap=true;
}
window.addEventListener('fiona',reset);
let crouch=0,runAmt=0,lead=0,camSnap=true,orbit=.45,userYaw=0,pitch=.23,zoom=1.2,idle=99;
const touches=new Map();let pinch=0;
canvas.addEventListener('pointerdown',e=>{touches.set(e.pointerId,[e.clientX,e.clientY]);canvas.setPointerCapture(e.pointerId);pinch=0;idle=0});
canvas.addEventListener('pointermove',e=>{
  const p=touches.get(e.pointerId);if(!p)return;
  const dx=e.clientX-p[0],dy=e.clientY-p[1];p[0]=e.clientX;p[1]=e.clientY;idle=0;
  if(touches.size===1){const d=-dx*.011;if(outside)userYaw+=d;else orbit+=d;pitch=clamp(pitch+dy*.006,.03,1.25)}
  else{const[a,b]=[...touches.values()],l=Math.hypot(a[0]-b[0],a[1]-b[1]);if(pinch)zoom=clamp(zoom*pinch/l,.65,1.4);pinch=l}
});
for(const n of['pointerup','pointercancel'])canvas.addEventListener(n,e=>{touches.delete(e.pointerId);pinch=0});
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=clamp(zoom*(1+e.deltaY*.001),.65,1.4)},{passive:false});const camPos=V(),camLook=V();

/* ---------- Jagd: Mäuse und Hühner (nur draußen) ---------- */
const part=(g,geo,c,x,y,z,sx=1,sy=1,sz=1)=>{const m=new THREE.Mesh(geo,lam(c));m.position.set(x,y,z);m.scale.set(sx,sy,sz);g.add(m);return m};
const sph=r=>new THREE.SphereGeometry(r,18,14);
function makeMouse(){const g=new THREE.Group();
  part(g,sph(.17),0x9b93a0,0,.15,0,.9,.85,1.35);part(g,sph(.11),0x9b93a0,0,.18,.22);part(g,sph(.035),0xf08fa0,0,.17,.33);
  for(const s of[-1,1]){part(g,sph(.075),0xe9a7b4,s*.09,.29,.18,1,1,.35);part(g,sph(.022),0x111111,s*.06,.21,.31)}
  const c=new THREE.CatmullRomCurve3([V(0,.12,-.2),V(.1,.05,-.38),V(-.08,.06,-.55),V(.03,.12,-.7)]);
  const tl=part(g,new THREE.TubeGeometry(c,20,.022,6),0xe39aa6,0,0,0);g.userData.tail=tl;return g}
function makeChicken(){const g=new THREE.Group();
  part(g,sph(.27),0xfaf6ec,0,.42,0,1,.95,1.15);part(g,sph(.16),0xfaf6ec,0,.72,.22);
  part(g,new THREE.ConeGeometry(.06,.14,10),0xf5a623,0,.71,.42).rotation.x=Math.PI/2;
  for(let i=0;i<3;i++)part(g,sph(.05),0xe0453a,0,.89-Math.abs(i-1)*.02,.27-i*.07);
  part(g,sph(.035),0xe0453a,0,.63,.36,.8,1.4,.8);
  const wings=[];
  for(const s of[-1,1]){part(g,sph(.027),0x111111,s*.12,.76,.32);
    const w=new THREE.Group();w.position.set(s*.25,.48,0);part(w,sph(.17),0xece5d6,s*.05,-.04,-.02,.35,.8,1.15);g.add(w);wings.push(w);
    part(g,new THREE.CylinderGeometry(.022,.022,.22,6),0xf5a623,s*.1,.11,0);part(g,sph(.05),0xf5a623,s*.1,.02,.05,1,.4,1.6)}
  for(let i=-1;i<=1;i++)part(g,sph(.1),0xe9e2d2,i*.07,.6,-.3,.45,1.5,.6).rotation.x=-.6;
  g.userData.wings=wings;return g}
const PREY={mouse:makeMouse(),chicken:makeChicken()};for(const m of Object.values(PREY)){m.visible=false;out.add(m)}
const quill=()=>{const g=new THREE.Group();part(g,sph(.1),0xfffaf0,0,0,0,.35,1.8,.12);part(g,new THREE.CylinderGeometry(.006,.006,.44,5),0xc9bda8,0,-.02,.015);return g};
const mouthStuff=new THREE.Group();head.add(mouthStuff);
const mTail=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0,0,0),V(.09,-.1,.05),V(.05,-.24,.06),V(.12,-.36,.05)]),24,.028,6),flat(0xef8fa3));
mTail.position.set(.03,-.2,.52);mouthStuff.add(mTail);
const mFeather=quill();mFeather.position.set(.13,-.24,.48);mFeather.rotation.z=1.9;mouthStuff.add(mFeather);
const feathers=Array.from({length:28},()=>{const f=quill();f.visible=false;out.add(f);f.userData={v:V(),life:0};return f});
function puff(at,n){let c=0;for(const f of feathers){if(f.userData.life>0)continue;f.position.copy(at);f.userData.v.set(rnd(-1.4,1.4),rnd(.6,2.4),rnd(-1.4,1.4));f.userData.life=rnd(1.2,2.2);f.visible=true;f.scale.setScalar(rnd(.5,.9));if(++c>=n)break}}
const bubble=document.getElementById('bubble');
function say(text){if(bubble.textContent!==text)bubble.textContent=text;bubble.style.opacity=text?1:0}
const EVERY=10,PHASES=[['stalk',.8],['chase',2],['pounce',.55],['play',1.3],['eat',1.2],['yum',2]];
let hunt=null,huntIn=4,huntCount=Math.random()<.5?0:1;
const onPath=a=>V(Math.cos(a)*R,0,Math.sin(a)*R);
function startHunt(){
  const type=huntCount++%2?'chicken':'mouse';
  hunt={type,i:0,t:0,preyA:pathA+2.3/R};groom=null;mode='walk';modeLeft=99;
  for(const m of Object.values(PREY)){m.visible=false;m.scale.setScalar(1);m.rotation.set(0,0,0)}
  PREY[type].visible=true;
}
function endHunt(){hunt=null;for(const m of Object.values(PREY))m.visible=false;say('');mode='walk';modeLeft=rnd(3,6)}
// liefert, was die Katze gerade tun soll
function stepHunt(dt){
  const h=hunt,prey=PREY[h.type],mouse=h.type==='mouse';h.t+=dt;
  if(h.t>=PHASES[h.i][1]){h.t-=PHASES[h.i][1];h.i++;
    if(h.i>=PHASES.length){endHunt();return null}
    if(PHASES[h.i][0]==='eat'){if(!mouse){puff(prey.position.clone().add(V(0,.4,0)),18)}prey.visible=false}
    if(PHASES[h.i][0]==='yum'){mode='sit';groom={type:'paw',t:0,dur:2,side:1};if(!mouse)puff(onPath(pathA+.6/R).add(V(0,1.6,0)),4)}
  }
  const ph=PHASES[h.i][0],u=h.t/PHASES[h.i][1];
  return {ph,u,mouse,prey};
}

function update(dt){
  t+=dt;
  let H=null;
  if(outside){
    huntIn-=dt;if(huntIn<=0){huntIn=EVERY;if(!hunt)startHunt()}
    if(hunt)H=stepHunt(dt);
  }
  if(outside&&!hunt){
    modeLeft-=dt;
    if(mode==='walk'&&modeLeft<=0){mode='sit';modeLeft=rnd(8,15);nextGroom=rnd(1.5,5)}
    else if(mode==='sit'&&modeLeft<=0&&!groom){mode='walk';modeLeft=rnd(7,13)}
  }
  k=clamp(k+(mode==='sit'?dt:-dt)/(hunt?.5:outside&&mode==='walk'?.6:1.1));
  const kk=smooth(k);
  if(groom){groom.t+=dt;if(groom.t>=groom.dur){groom=null;nextGroom=rnd(5,20)}}
  else if(mode==='sit'&&k===1&&!hunt){nextGroom-=dt;if(nextGroom<=0)startGroom()}

  const ph=H?H.ph:'';
  const running=ph==='chase',still=ph&&!running;
  walkAmt=clamp(walkAmt+(mode==='walk'&&k===0&&!still?dt*4:-dt*5));
  crouch+=((ph==='stalk'?1:ph==='pounce'&&H.u>.85?.6:0)-crouch)*Math.min(1,dt*10);
  runAmt+=((running?1:0)-runAmt)*Math.min(1,dt*7);
  const speed=lerp(.85,2.7,runAmt)*walkAmt;
  let jump=0;
  if(outside){
    pathA+=speed*dt/R;if(ph==='pounce'){pathA+=1.1/.55*dt/R;jump=Math.sin(H.u*Math.PI)*.7}
    gait=(gait+dt*walkAmt/lerp(.99,.6,runAmt))%1;
    cat.position.set(Math.cos(pathA)*R,jump,Math.sin(pathA)*R);cat.rotation.y=-pathA;
    shadow.position.y=.012-jump;
  }
  const P={};for(const key in STAND)P[key]=STAND[key].map((v,i)=>lerp(v,SIT[key][i],kk));
  const wiggle=ph==='stalk'?Math.sin(t*22)*.07*smooth(H.u*2):0;
  for(const n of['rear','front','haunch','neck','head','sh','hip'])P[n][1]-=.28*crouch;
  P.rear[0]=wiggle;P.rear[1]+=.12*crouch;P.haunch[1]+=.12*crouch;P.hip[1]+=.12*crouch;
  const bound=Math.sin(gait*6.283)*.09*runAmt*walkAmt;for(const n of['rear','haunch','hip'])P[n][1]+=bound;for(const n of['front','sh','neck','head'])P[n][1]-=bound*.5;
  const full=ph==='yum'?smooth(H.u*3)*smooth((1-H.u)*4):0;P.rear[3]+=.09*full;P.front[3]+=.05*full;
  const breathe=Math.sin(t*2.2)*.008*kk;P.front[3]+=breathe;P.rear[3]+=breathe;

  // Kopfhaltung
  const hp=V(...P.head);hp.y+=Math.sin(gait*12.566)*.02*walkAmt+breathe;
  let rx=.04+Math.sin(t*.5)*.03,ry=Math.sin(t*.33)*Math.sin(t*.13)*.5*(1-walkAmt*.6),rz=Math.sin(t*.21)*.05+Math.pow(Math.max(0,Math.sin(t*.47)),6)*.22*(1-walkAmt);
  let w=0,lick=0;
  if(groom){
    w=smooth(Math.min(groom.t/.7,(groom.dur-groom.t)/.7));
    const s=groom.side,p=groom.t*9;
    if(groom.type==='paw'){hp.y-=(.22+Math.sin(p)*.035)*w;hp.z+=.04*w;rx=lerp(rx,.52+Math.sin(p)*.08,w);ry=lerp(ry,s*.2,w);lick=w*Math.max(0,Math.sin(p))}
    if(groom.type==='face'){hp.y-=.12*w;rx=lerp(rx,.3,w);ry=lerp(ry,s*.12,w);rz=lerp(rz,-s*(.25+Math.sin(p*.6)*.12),w)}
    if(groom.type==='flank'){hp.x+=s*.42*w;hp.y-=(.58+Math.sin(p)*.05)*w;hp.z-=.2*w;rx=lerp(rx,.85+Math.sin(p)*.12,w);ry=lerp(ry,s*1.7,w);rz=lerp(rz,s*.2,w);lick=w*Math.max(0,Math.sin(p))}
  }
  // Kopf beim Jagen und Fressen
  let chew=0;
  if(ph==='chase'){rx=-.08;ry=0;rz=0}
  if(ph==='play'){const a=Math.sin(H.u*Math.PI);rx=-.55*a+(H.mouse?0:.12);ry=H.mouse?0:Math.sin(t*9)*.18;rz=0}
  if(ph==='eat'){chew=Math.abs(Math.sin(t*14));rx=.12+chew*.1;hp.y-=chew*.03;rz=Math.sin(t*7)*.08;ry=0}
  if(ph==='yum')lick=Math.max(lick,Math.max(0,Math.sin(t*11)));
  head.position.copy(hp);head.rotation.set(rx,ry,rz,'YXZ');head.updateMatrix();
  buildBody(P,hp);
  buildTail(kk,t);

  tongue.visible=lick>.15;tongue.position.set(0,-.225-lick*.04,.43+lick*.08);tongue.rotation.x=.5;
  nextBlink-=dt;if(nextBlink<0){blink=.18;nextBlink=rnd(2,6)}blink=Math.max(0,blink-dt);
  const lid=ph==='eat'||ph==='yum'?.1:ph==='stalk'||ph==='chase'?1.08:Math.min(1-Math.sin(blink/.18*Math.PI)*.92,1-w*.88);
  for(const e of eyes){e.scale.y=Math.max(.08,lid);const ear=e.userData.ear;ear.rotation.x=-.08-w*.15+(Math.sin(t*3.1+e.position.x*9)>.985?-.18:0)}

  legs.forEach((leg,i)=>{
    const s=leg.s,src=leg.front?P.sh:P.hip,ft=leg.front?P.ff:P.hf;
    const root=V(s*src[0],src[1],src[2]),foot=V(s*ft[0],ft[1],ft[2]);
    const pole=leg.front?V(s*.15,0,-1):V(s*.25,.3,1);
    let tilt=0;
    if(walkAmt>0){
      const run=runAmt>.5,ph=(gait+(run?[0,.5,.1,.6][i]:i*.25))%1,D=run?.42:.65,S=run?.85:.55;
      if(ph<D)foot.z+=(S/2-S*ph/D)*walkAmt;
      else{const u=(ph-D)/(1-D),lift=Math.sin(u*Math.PI)*walkAmt;foot.z+=(-S/2+S*smooth(u))*walkAmt;foot.y+=lift*(run?.34:.18);tilt=lift*(run?.6:.35)}
    }
    if(groom&&leg.front&&s===groom.side&&groom.type!=='flank'){
      const p=groom.t*9;
      const local=groom.type==='paw'?V(s*.04,-.33+Math.sin(p)*.015,.55):V(s*(.3-Math.sin(p*.6)*.08),-.08+Math.cos(p*.6)*.17,.42+Math.sin(p*.6)*.06);
      foot.lerp(local.applyMatrix4(head.matrix),w);
      root.x+=s*.04*w;pole.lerp(V(s*.9,-.6,-.2),w);tilt=w*(groom.type==='paw'?.75:.9);
    }
    if(jump>0){foot.y+=jump*.35;foot.z+=(leg.front?.35:-.3)*(jump/.7);tilt=leg.front?0:.5}
    if(ph==='play'&&H.mouse&&leg.front&&s===1){const a=Math.sin(H.u*Math.PI);foot.y+=a*1.1;foot.z+=a*.3;tilt=a*.6}
    solve(leg,root,foot,pole,tilt);
  });

  // Beute
  if(H&&hunt){
    const {prey,mouse,u}=H,h=hunt;
    head.updateMatrix();cat.updateMatrixWorld();
    const mouth=cat.localToWorld(V(0,-.2,.55).applyMatrix4(head.matrix));
    if(ph==='stalk'||ph==='chase'||ph==='pounce'){
      if(ph!=='stalk')h.preyA+=(ph==='chase'?1.95:.5)*dt/R;
      prey.position.copy(onPath(h.preyA));prey.rotation.set(0,-h.preyA+(ph==='stalk'&&!mouse?Math.sin(t*2)*.6:0),0);
      const hop=ph==='stalk'?0:Math.abs(Math.sin(t*(mouse?26:15)));prey.position.y=hop*(mouse?.07:.22);
      if(!mouse)prey.rotation.x=ph==='stalk'?Math.max(0,Math.sin(t*9))*.5:0;
      say(ph==='stalk'?(mouse?'👀 Eine Maus …':'👀 Ein Huhn …'):ph==='chase'?(mouse?'Piep piep!':'Booook!'):'Hopp!');
    }else if(ph==='play'){
      if(mouse){ // hochwerfen und mit dem Maul auffangen
        prey.position.copy(mouth);prey.position.y+=Math.sin(u*Math.PI)*1.25-.15;prey.rotation.set(u*12,-h.preyA,u*7);say('Wuiii!')
      }else{ // Huhn landet erst mal auf Fionas Kopf
        const top=cat.localToWorld(V(0,.42,0).applyMatrix4(head.matrix));
        const on=smooth(u*4)*(1-smooth((u-.75)*4));
        prey.position.lerpVectors(mouth.clone().add(V(0,-.25,0)),top,on);prey.position.y+=Math.sin(Math.min(1,u*4)*Math.PI)*.4;
        prey.rotation.set(0,-pathA+Math.sin(t*5)*.7,Math.sin(t*12)*.12);say('Äh … Booook?')
      }
    }else say(ph==='eat'?(mouse?'*schlürf* 😋':'Haps! 🪶'):u<.55?'Mmmh … 💕':'*rülps*'+(mouse?' 🐭':' 🪶'));
    if(prey.userData.wings)prey.userData.wings.forEach((g,i)=>g.rotation.z=(i?-1:1)*(ph==='stalk'?0:.5+Math.sin(t*38)*.8));
  }
  mTail.visible=ph==='eat'&&H.mouse;if(mTail.visible)mTail.scale.setScalar(Math.max(.05,1-smooth((H.u-.55)*2.2)));
  mFeather.visible=!!H&&!H.mouse&&(ph==='eat'||ph==='yum'&&H.u<.55);mFeather.rotation.z=1.9+Math.sin(t*14)*.2*(ph==='eat'?1:.3);
  for(const f of feathers){const d=f.userData;if(d.life<=0)continue;d.life-=dt;d.v.y-=2.6*dt;d.v.multiplyScalar(1-dt*1.8);
    f.position.addScaledVector(d.v,dt);f.position.y=Math.max(.05,f.position.y);f.rotation.x+=d.v.x*dt*3;f.rotation.z=Math.sin(t*5+d.v.z)*1.2;if(d.life<=0)f.visible=false}
  if(bubble.style.opacity==='1'){
    cat.updateMatrixWorld();const p=cat.localToWorld(V(0,.95,0).add(head.position)).project(camera);
    bubble.style.left=clamp((p.x+1)/2,.2,.8)*100+'%';bubble.style.top=clamp((1-p.y)/2,.2,.72)*100+'%';
  }

  // Kamera
  const fit=Math.max(1,.62/camera.aspect)*zoom;
  idle+=dt;if(touches.size)idle=0;
  let dir,dist,look;
  if(outside){
    dir=cat.rotation.y+.55+Math.sin(t*.08)*.35+userYaw;dist=8.3*fit;
    lead+=((hunt&&(ph==='stalk'||ph==='chase')?1:0)-lead)*Math.min(1,dt*4);
    const fwd=.2+lead*.95;dist*=1+lead*.22;
    look=V(cat.position.x+Math.sin(cat.rotation.y)*fwd,1.05,cat.position.z+Math.cos(cat.rotation.y)*fwd);
    butterfly.position.set(cat.position.x*.7+Math.sin(t*.9)*.8,1.6+Math.sin(t*2.3)*.3,cat.position.z*.7+Math.cos(t*.7)*.8);
    butterfly.children.forEach((p,i)=>p.rotation.z=(i?1:-1)*Math.sin(t*18)*1.1);
  }else{
    if(idle>3)orbit+=dt*.14;
    dir=orbit;dist=6.8*fit;look=V(0,1.1,0);
  }
  const pos=look.clone().add(V(Math.sin(dir)*Math.cos(pitch),Math.sin(pitch),Math.cos(dir)*Math.cos(pitch)).multiplyScalar(dist));
  if(camSnap){camPos.copy(pos);camLook.copy(look);camSnap=false}
  else{const a=touches.size?1:1-Math.exp(-dt*9);camPos.lerp(pos,outside?a:1);camLook.lerp(look,outside?Math.min(1,a*1.5):1)}
  camera.position.copy(camPos);camera.lookAt(camLook);
}
function resize(){const w=canvas.clientWidth,h=canvas.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
window.addEventListener('resize',resize);resize();reset();
const clock=new THREE.Clock();
renderer.setAnimationLoop(()=>{update(Math.min(clock.getDelta(),.05));renderer.render(scene,camera)});
window.fionaDebug={hunt:()=>{huntIn=0},step(sec){for(let i=0;i<sec*30;i++)update(1/30);renderer.render(scene,camera)},groom:startGroom,orbit:v=>{orbit=v;userYaw=0;camSnap=true}};
