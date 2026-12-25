// Zeit draußen: Protokoll (CSV), Statistik und Level
(()=>{
const LOG='fiona-log',SEEN='fiona-level',$=id=>document.getElementById(id);
const get=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
const set=(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}};
// eine Zeile pro Ausflug: start,ende (Millisekunden), kommt vom Server
const trips=()=>(window.fionaLog||'').split('\n').filter(Boolean).map(l=>l.split(',').map(Number)).filter(([a,b])=>b>=a);
// inklusive laufendem Ausflug
const all=()=>{const t=trips(),s=window.getState();if(s.out)t.push([s.since,Math.max(s.since,Date.now())]);return t};

// Level n -> n+1 dauert 2^(n-1) Minuten
function level(ms){
  const min=ms/60000,lv=Math.floor(Math.log2(min+1))+1,need=2**(lv-1),have=min-(need-1);
  return {lv,need,have,left:(need-have)*60};
}
function dur(sec){
  sec=Math.max(0,Math.floor(sec));
  const d=Math.floor(sec/86400),h=Math.floor(sec/3600)%24,m=Math.floor(sec/60)%60,s=sec%60;
  return d?d+' T '+h+' Std':h?h+' Std '+m+' Min':m?m+' Min '+s+' s':s+' s';
}
const total=t=>t.reduce((n,[a,b])=>n+b-a,0);
const dayStart=back=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-back);return d};
const within=(t,a,b)=>t.reduce((n,[s,e])=>n+Math.max(0,Math.min(e,b)-Math.max(s,a)),0);
const stamp=ms=>new Date(ms).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}).replace(',','');
const clock=ms=>new Date(ms).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
const day=ms=>new Date(ms).toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit'});
const exportCsv=()=>'Start;Ende;Dauer (Minuten)\n'+trips().map(([a,b])=>stamp(a)+';'+stamp(b)+';'+((b-a)/60000).toFixed(2).replace('.',',')).join('\n')+'\n\nTablette gegeben\n'+(window.fionaPills||[]).map(stamp).join('\n');

let seen=Number(get(SEEN))||0,toastTimer;
function levelUp(lv){
  $('toast').textContent='🎉 Level up! Fiona ist jetzt Level '+lv;$('toast').classList.add('on');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('on'),3500);
  if(navigator.vibrate)navigator.vibrate([40,60,80]);
}
function update(){
  const t=all(),sum=total(t),l=level(sum);
  if(window.fionaLog===undefined)return;
  if(seen&&l.lv>seen)levelUp(l.lv);
  if(l.lv!==seen){seen=l.lv;set(SEEN,seen)}
  const pct=Math.min(100,l.have/l.need*100)+'%';
  $('lv').textContent='⭐ Level '+l.lv;$('lvLeft').textContent='noch '+dur(Math.ceil(l.left));$('lvBar').style.width=pct;
  if($('sheet').hidden)return;
  $('sLevel').textContent='Level '+l.lv;$('sNext').textContent='Noch '+dur(Math.ceil(l.left))+' draußen bis Level '+(l.lv+1);$('sBar').style.width=pct;
  const done=trips(),longest=Math.max(0,...t.map(([a,b])=>b-a));
  $('sTotal').textContent=dur(sum/1000);
  $('sToday').textContent=dur(within(t,+dayStart(0),Date.now())/1000);
  $('sCount').textContent=t.length;
  $('sAvg').textContent=done.length?dur(total(done)/done.length/1000):'–';
  $('sLong').textContent=dur(longest/1000);
  const days=[6,5,4,3,2,1,0].map(i=>({d:dayStart(i),v:within(t,+dayStart(i),+dayStart(i-1))/60000}));
  const max=Math.max(1,...days.map(d=>d.v));
  $('chart').innerHTML=days.map(({d,v})=>{
    const label=v<=0?'':v<1?'<1':v<60?Math.round(v):(v/60).toFixed(1).replace('.',',')+'h';
    return '<div class="col"><b>'+label+'</b><i style="height:'+(v/max*80)+'px"></i><span>'+d.toLocaleDateString('de-DE',{weekday:'short'}).slice(0,2)+'</span></div>'}).join('');
  $('pills').innerHTML=[6,5,4,3,2,1,0].map(i=>{
    const given=(window.fionaPills||[]).find(t=>t>=+dayStart(i)&&t<+dayStart(i-1));
    return '<span>'+dayStart(i).toLocaleDateString('de-DE',{weekday:'short'}).slice(0,2)+'<b>'+(given?'✅':'–')+'</b>'+(given?clock(given):'&nbsp;')+'</span>'}).join('');
  $('pillList').innerHTML=(window.fionaPills||[]).slice(-14).reverse().map(t=>'<li><span>'+day(t)+'</span><b>'+clock(t)+' Uhr</b></li>').join('')||'<li><span>Noch keine Tablette eingetragen</span></li>';
  $('trips').innerHTML=done.slice(-5).reverse().map(([a,b])=>'<li><span>'+day(a)+', '+clock(a)+' – '+clock(b)+' Uhr</span><b>'+dur((b-a)/1000)+'</b></li>').join('')||'<li><span>Noch kein Ausflug beendet</span></li>';
}
$('level').onclick=()=>{$('sheet').hidden=false;$('csvText').hidden=true;$('copy').textContent='📋 CSV kopieren';update()};
$('close').onclick=()=>{$('sheet').hidden=true};
$('sheet').onclick=e=>{if(e.target===$('sheet'))$('sheet').hidden=true};
$('copy').onclick=async()=>{
  const text=exportCsv();
  try{await navigator.clipboard.writeText(text);$('copy').textContent='✅ Kopiert'}
  catch(e){const a=$('csvText');a.hidden=false;a.value=text;a.select();$('copy').textContent='Unten markiert – bitte kopieren'}
};
$('download').onclick=()=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+exportCsv()],{type:'text/csv'}));
  a.download='fiona-ausfluege.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
};
window.addEventListener('fiona',update);
setInterval(update,1000);update();
})();
