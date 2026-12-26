// Gesundheits-Ampel: feste, einfache Regeln. Keine Diagnose.
const CHECKS=[['fressen','Fressen',['Normal','Weniger','Gar nicht']],['trinken','Trinken',['Normal','Mehr','Weniger']],['klo','Klo',['Normal','Auffällig','Gar nicht']],['laune','Laune',['Normal','Ruhiger','Versteckt sich']]];
const SIGNS=[['Erbrechen'],['Durchfall'],['Humpelt'],['Kratzt sich viel'],['Niest / hustet'],['Zecke'],['Wunde'],['Atmet schwer',1],['Presst auf dem Klo',1],['Giftiges gefressen?',1]];
const TERMINE=['Impfung','Wurmkur','Zecken- und Flohschutz','Tierarzt-Check'];
// Datum des Handys als JJJJ-MM-TT
const iso=(back=0)=>{const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-back);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const alsDatum=s=>new Date(s+'T12:00:00');
// Veränderung gegenüber dem Gewicht von vor etwa einem Monat in Prozent, sonst null
function change30(g){
  const w=Object.entries(g.gewicht).sort();if(w.length<2)return null;
  const last=w.at(-1),ref=[...w].reverse().find(x=>alsDatum(last[0])-alsDatum(x[0])>=27*864e5)||w[0];
  return (last[1]-ref[1])/ref[1]*100;
}
function ampel(g){
  const t=g.tage[iso()]||{check:null,zeichen:[]},y=g.tage[iso(1)],red=[],yellow=[];
  SIGNS.forEach(([n,urgent])=>{if(t.zeichen.includes(n))(urgent?red:yellow).push(n)});
  const c=t.check;
  if(c){
    if(c.fressen===2){if(y?.check?.fressen===2)red.push('Zwei Tage nichts gefressen');else yellow.push('Heute nichts gefressen')}
    if(c.klo===2)red.push('Heute nicht auf dem Klo gewesen');
    CHECKS.forEach(([k,label,opts])=>{const v=c[k];if(v&&!(v===2&&(k==='fressen'||k==='klo')))yellow.push(label+': '+opts[v].toLowerCase())});
  }
  const d=change30(g);if(d!==null&&Math.abs(d)>=5)yellow.push('Gewicht '+(d<0?'−':'+')+Math.abs(d).toFixed(1).replace('.',',')+' % in etwa einem Monat');
  TERMINE.forEach(n=>{if(g.termine[n]&&g.termine[n]<iso())yellow.push(n+' ist überfällig')});
  if(red.length)return ['r','Jetzt beim Tierarzt anrufen',[...red,...yellow]];
  if(yellow.length)return ['y','Im Auge behalten',yellow];
  if(!c)return ['','Heute noch nicht geprüft',['Der Tages-Check dauert 5 Sekunden']];
  return ['g','Fiona geht es gut',['Heute ist alles wie immer']];
}
