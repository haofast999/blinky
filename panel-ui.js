// ================================================================
// panel-ui.js  -  all drawing for the glass UI (eye, camera card, chart)
// Reads the live variables of panel.js. Never writes detection or debt state.
// ================================================================
const BlinkyUI = (() => {
const $=i=>document.getElementById(i),clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t,ease=x=>x*x*(3-2*x);
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
function ctx(id){const c=$(id),r=Math.min(3,devicePixelRatio||1),w=c.offsetWidth,h=c.offsetHeight;if(!w||!h)return null;
 if(c.width!=Math.round(w*r)||c.height!=Math.round(h*r)){c.width=Math.round(w*r);c.height=Math.round(h*r)}
 const x=c.getContext('2d');x.setTransform(r,0,0,r,0,0);x.clearRect(0,0,w,h);return[x,w,h]}
const _g=[0,240,128],_y=[255,204,0],_o=[255,119,0],_r=[255,51,68],S=[[0,_g],[25,_g],[31,_y],[55,_y],[61,_o],[75,_o],[81,_r],[101,_r]];
function col(d,a=1){let i=0;while(d>S[i+1][0])i++;const t=(d-S[i][0])/(S[i+1][0]-S[i][0]);return`rgba(${S[i][1].map((v,k)=>Math.round(mix(v,S[i+1][1][k],t)))},${a})`}
/* ---- the eye: symmetric. Both lids travel to the same centred line, so it closes completely ---- */
function eyePath(x,o){const up=mix(76,-16,o),lo=mix(76,116,o);x.beginPath();x.moveTo(0,50);x.bezierCurveTo(52,up,127,up,179,50);x.bezierCurveTo(127,lo,52,lo,0,50);x.closePath()}
/* four-point sparkle with curved sides */
function spark(x,r){x.beginPath();x.moveTo(0,-r);for(const[a,b]of[[r,0],[0,r],[-r,0],[0,-r]])x.quadraticCurveTo(0,0,a,b);x.fill()}
function star(x,s,rot){const q=[[0,-27.5],[9.5,-8.6],[27.5,0],[9.5,10.2],[0,27.5],[-9,10.2],[-27.5,0],[-9,-8.6]];x.save();x.rotate(rot);x.scale(s,s);x.beginPath();q.forEach(p=>x.lineTo(...p));x.closePath();x.fill();x.restore()}

/* ---- lid position: 1 open, 0 shut ----
   Live part: squeeze -> 0, gentle close -> a slit, normal open -> 1 (from the calibrated values).
   Scripted part: very fast blinks can fall between two state messages, so a new count from
   detector.js plays one blink, unless the live signal already showed the lid closing. */
const SLIT=.16;
let disp=0,flare=-1,bl=null,lowAt=-1e9,tabAt=0,hov=null,prev=null;
function liveLid(){const open=(openEAR||.35)*.92,sq=squeezeEAR||.05;let cl=closedEAR>sq&&closedEAR<open*.92?closedEAR:open*.55;cl=Math.max(cl,sq+.01);
 return springEAR<cl?clamp(((springEAR-sq)/(cl-sq)-.4)/.6)*SLIT:SLIT+(1-SLIT)*(springEAR-cl)/Math.max(.01,open-cl)}
function script(now){if(!bl)return 9;const p=now-bl.t,[a,h,o,low]=bl.hard?[130,300,420,0]:[85,30,240,SLIT];
 if(p<a)return mix(1,low,ease(p/a));if(p<a+h)return low;const q=(p-a-h)/o;if(bl.hard&&flare<bl.t)flare=now;if(q>=1){bl=null;return 9}
 return low+(1-low)*(1-Math.pow(1-q,3)*Math.cos(q*5))}
function lid(now){const live=clamp(liveLid(),0,1.05);if(live<.4)lowAt=now;
 const c=[liveDeepBlinks,liveNormalBlinks];
 if(prev){const d=c[0]>prev[0],s=c[1]>prev[1],seen=now-lowAt<500;
  if(d&&seen)flare=now;else if((d||s)&&!seen&&!bl)bl={t:now,hard:d}}
 prev=c;return clamp(Math.min(live,script(now)),0,1.05)}
function eye(now,o){const g=ctx('brief-cvs');if(!g)return;const[x]=g,d=disp/100,b=still?0:Math.sin(now/900),f=flare<0?1:clamp((now-flare)/900);
 x.translate(70,56);x.save();eyePath(x,o);x.fillStyle='rgba(217,217,217,.2)';x.fill();x.clip();
 const R=mix(1,.7,d);x.filter='blur(5px)';for(const[cx,r,a]of[[76.5,47,.62],[102.5,47,.62],[89.5,46*(1+b*.025),.95]]){x.fillStyle=col(disp,a);x.beginPath();x.arc(89.5+(cx-89.5)*R,50,r*R,0,7);x.fill()}
 x.translate(89.5,50);const s=mix(1.02,.34,d)*(1+b*.06)+(1-f)*.75;x.fillStyle='#fff';x.filter='blur(5px)';x.globalAlpha=mix(1,.5,d);star(x,s*1.1,0);x.filter='blur(1.2px)';x.globalAlpha=mix(1,.75,d);star(x,s,0);x.restore();
 x.save();x.shadowColor=col(disp,.8);x.shadowBlur=mix(18,3,o);eyePath(x,o);x.lineWidth=mix(2.2,1,o);const k=x.createLinearGradient(0,0,179,100);k.addColorStop(0,'rgba(255,255,255,.95)');k.addColorStop(.5,'rgba(255,255,255,.3)');k.addColorStop(1,'rgba(255,255,255,.85)');x.strokeStyle=o<.3?col(disp,1):k;x.stroke();x.restore();
 sparkle(x,now)}

/* after a hard blink: a few sparkles light up around the eye one after another, then vanish */
let seen=-1,bits=[];
function sparkle(x,now){if(flare<0)return;if(seen!==flare){seen=flare;const a0=Math.random()*6.28;
  bits=Array.from({length:8},(_,i)=>{const a=a0+i*.785+Math.random()*.4,k=.9+Math.random()*.35;return{x:89.5+Math.cos(a)*112*k,y:Math.max(-42,Math.min(118,50+Math.sin(a)*66*k)),r:6+Math.random()*9,at:i*75+Math.random()*60,ms:620+Math.random()*320,w:i%3?1:0}})}
 for(const b of bits){const p=(now-flare-b.at)/b.ms;if(p<=0||p>=1)continue;const k=Math.sin(p*Math.PI),tw=still?1:.78+.22*Math.sin(p*18);
  x.save();x.translate(b.x,b.y);x.globalAlpha=k*tw;x.fillStyle=b.w?'#fff':col(disp,1);x.shadowColor=col(disp,.95);x.shadowBlur=9;spark(x,b.r*(still?1:.35+.65*k));x.restore()}}
function miniEye(x,o,c){eyePath(x,o);x.fillStyle='rgba(217,217,217,.18)';x.fill();x.save();x.clip();x.filter='blur(4px)';x.fillStyle=c;x.beginPath();x.arc(89.5,50,40,0,7);x.fill();x.filter='none';x.fillStyle='#fff';x.translate(89.5,50);star(x,.8,0);x.restore();eyePath(x,o);x.strokeStyle='rgba(255,255,255,.8)';x.lineWidth=1.4;x.stroke()}
function cam(o){const g=ctx('cam-cvs');if(!g)return;const[x]=g,ref=(openEAR||.35)*1.05,thr=customThreshold||.25,sq=squeezeEAR||.05,c=springEAR>thr?col(0):springEAR>sq?'#ffcc00':'#ff5a5a';
 x.save();x.translate(30,46);x.scale(.68,.68);miniEye(x,o,c);x.restore();
 x.fillStyle='rgba(255,255,255,.7)';x.font="10px 'Nico Moji'";x.textAlign='center';x.fillText('EAR '+liveEAR.toFixed(3),91,152);
 const H=112,y=134-H*clamp(springEAR/ref);x.fillStyle='rgba(255,255,255,.1)';x.beginPath();x.roundRect(191,22,14,H,7);x.fill();
 x.setLineDash([3,3]);[[thr,'rgba(0,240,128,.7)'],[sq,'rgba(255,90,90,.7)']].forEach(([v,k])=>{const t=134-H*clamp(v/ref);x.strokeStyle=k;x.beginPath();x.moveTo(184,t);x.lineTo(212,t);x.stroke()});x.setLineDash([]);
 const G=x.createLinearGradient(0,y,0,134);G.addColorStop(0,c);G.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=G;x.beginPath();x.roundRect(191,y,14,134-y,7);x.fill();x.shadowColor=c;x.shadowBlur=14;x.fillStyle=c;x.beginPath();x.arc(198,y,6.5,0,7);x.fill();x.shadowBlur=0;
 x.textAlign='left';[['TWB',liveTWB.toFixed(1)+'s'],['Debt',liveDebt.toFixed(0)],['Blinks',liveBlinkCount],['Sat',liveSat.toFixed(0)+'%']].forEach(([k,v],i)=>{x.fillStyle='rgba(255,255,255,.62)';x.fillText(k,220,36+i*20);x.fillStyle=c;x.fillText(v,268,36+i*20)})}
function smooth(x,p){x.moveTo(p[0][0],p[0][1]);const m=p.map((q,i)=>i==0||i==p.length-1?0:(()=>{const a=(q[1]-p[i-1][1])/(q[0]-p[i-1][0]),b=(p[i+1][1]-q[1])/(p[i+1][0]-q[0]);return a*b<=0?0:2*a*b/(a+b)})());for(let i=1;i<p.length;i++){const h=(p[i][0]-p[i-1][0])/3;x.bezierCurveTo(p[i-1][0]+h,p[i-1][1]+m[i-1]*h,p[i][0]-h,p[i][1]-m[i]*h,p[i][0],p[i][1])}}

function chart(now){const g=ctx('chart-cvs');if(!g)return;const[x,w,h]=g,l=30,rt=16,tp=30,bt=20,span=5,cur=liveModeTime/60;
 const latest=Math.max(span,cur+.3),hi=isScrollLocked?latest:Math.max(span,latest+chartScrollOffset),lo=hi-span,base=60/Math.max(avgBlinkInterval,.1);
 // same 3-point smoothing as 2.0; the fixed 12/min starter value is not a measurement, so it is not drawn
 const src=userBlinkRateSamples.filter((s,i)=>!(i===0&&s.rate===12&&s.t<.2)),sm=src.map((s,i)=>({t:s.t,r:((src[i-1]||s).rate+s.rate+(src[i+1]||s).rate)/3}));
 const top=Math.max(20,Math.ceil(Math.max(base,...sm.map(s=>s.r))*1.2/10)*10),X=t=>l+(t-lo)/span*(w-l-rt),Y=r=>tp+(1-clamp(r/top))*(h-tp-bt),e=still?1:1-Math.pow(1-clamp((now-tabAt)/1100),4);
 x.font="10px 'Nico Moji'";x.fillStyle='rgba(255,255,255,.6)';x.textAlign='right';for(const r of[0,top/2,top]){x.fillText(r,l-6,Y(r)+3);x.fillRect(l,Y(r),w-l-rt,.35)}
 x.textAlign='center';for(let m=Math.ceil(lo);m<=hi;m++)x.fillText(m+'m',X(m),h-6);
 x.textAlign='left';x.fillStyle='#00d66e';x.fillRect(l,12,12,3);x.fillStyle='#4d95ff';x.fillRect(l+118,12,12,3);x.fillStyle='rgba(255,255,255,.8)';x.fillText('your baseline',l+17,17);x.fillText('you (trend)',l+135,17);
 x.save();x.beginPath();x.rect(l,0,(w-l-rt)*e+(e==1?12:0),h);x.clip();x.setLineDash([4,4]);x.strokeStyle='#00d66e';x.lineWidth=1.5;x.beginPath();x.moveTo(l,Y(base));x.lineTo(w-rt,Y(base));x.stroke();x.setLineDash([]);
 const p=sm.map(s=>[X(s.t),Y(s.r)]),z=sm[sm.length-1];if(z&&cur>z.t+.01&&cur-z.t<.6)p.push([X(cur),Y(z.r)]);
 if(p.length>1){x.beginPath();smooth(x,p);const G=x.createLinearGradient(0,tp,0,h-bt);G.addColorStop(0,'rgba(77,149,255,.42)');G.addColorStop(1,'rgba(77,149,255,0)');x.lineTo(p[p.length-1][0],Y(0));x.lineTo(p[0][0],Y(0));x.fillStyle=G;x.fill();x.beginPath();smooth(x,p);x.strokeStyle='#4d95ff';x.lineWidth=2.2;x.lineJoin='round';x.shadowColor='#4d95ff';x.shadowBlur=9;x.stroke();x.shadowBlur=0}
 if(p.length&&e>.97){const q=p[p.length-1],k=still?.4:(now%1600)/1600;x.fillStyle=`rgba(77,149,255,${.5*(1-k)})`;x.beginPath();x.arc(q[0],q[1],3+k*10,0,7);x.fill();x.fillStyle='#fff';x.beginPath();x.arc(q[0],q[1],3,0,7);x.fill()}x.restore();
 if(!p.length){x.fillStyle='rgba(255,255,255,.7)';x.textAlign='center';x.fillText('Collecting. First point after 30s',(l+w-rt)/2,h-bt-14)}
 if(hov!=null&&e==1&&sm.length){let q=null;for(const s of sm)if(s.t>=lo&&s.t<=hi&&(!q||Math.abs(X(s.t)-hov)<Math.abs(X(q.t)-hov)))q=s;if(q){const a=X(q.t),b=Y(q.r),s=q.r.toFixed(0)+'/min',tw=x.measureText(s).width+14,tx=clamp(a-tw/2,l,w-tw-4),ty=Math.max(22,b-28);x.fillStyle='rgba(255,255,255,.35)';x.fillRect(a,tp,.8,h-tp-bt);x.fillStyle='#fff';x.beginPath();x.arc(a,b,3.5,0,7);x.fill();x.beginPath();x.roundRect(tx,ty,tw,18,9);x.fill();x.fillStyle='#000';x.textAlign='center';x.fillText(s,tx+tw/2,ty+13)}}
 const tr=$('chart-scroll-track').clientWidth,tot=Math.max(span,cur),tw=Math.max(24,span/tot*tr);$('chart-scroll-thumb').style.width=tw+'px';$('chart-scroll-thumb').style.left=(isScrollLocked?tr-tw:clamp(lo/tot*tr,0,tr-tw))+'px'}
/* keep the selected mode / effect cards in step with the shared state (also after reload or in another tab) */
function syncCards(){const on=(id,v)=>{const c=$(id).classList;c.toggle('on',v);c.toggle('off',!v)};
 if(selectedMode==='accumulation'||selectedMode==='instant'){on('m-acc',selectedMode==='accumulation');on('m-inst',selectedMode==='instant')}
 ['vignette','blur'].forEach(e=>on('e-'+e,selectedStyle===e));['confetti','ring'].forEach(e=>on('e-'+e,selectedReward===e));
 const off=selectedReward==='none';$('reward-off').setAttribute('aria-pressed',off);$('reward-cap').textContent=off?'Turned off':'After you respond'}
document.querySelectorAll('.eff-btn').forEach(b=>{b.onpointerenter=b.onpointermove=e=>{const r=b.getBoundingClientRect();b.style.setProperty('--mx',e.clientX-r.left+'px');b.style.setProperty('--my',e.clientY-r.top+'px')}});
$('chart-cvs').onpointermove=e=>hov=e.offsetX;$('chart-cvs').onpointerleave=()=>hov=null;
return{
 frame(){const now=performance.now();disp+=(liveDebt-disp)*.06;const o=lid(now);eye(now,o);cam(o);chart(now)},
 tabShown(){tabAt=performance.now()},syncCards,
 introEye(x){const t=performance.now()%3600,o=still?1:t<110?1-ease(t/110):t<170?0:t<430?ease((t-170)/260):1;x.save();x.translate(84,22);miniEye(x,o,col(0));x.restore()}
}})();
