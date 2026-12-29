// Calculs purs : aucun accès à l'écran ni au réseau. Les montants sont en centimes.
export const CATS = [
  ['courses','🛒','Courses'],['gasoil','⛽','Gasoil'],['loyer','🏠','Loyer',1],['ecole','🎒','École',1],
  ['credit','🏦','Crédit',1],['eau','💡','Eau & élec.'],['tel','📱','Tél. & internet'],['sante','💊','Santé'],
  ['resto','🍽️','Restos & sorties'],['transport','🚕','Transport'],['enfants','🧸','Enfants'],['vetements','👕','Vêtements'],
  ['maison','🛋️','Maison'],['famille','🎁','Famille & cadeaux'],['assurance','🛡️','Assurances',1],['autre','📌','Autre'],
].map(([id,icon,name,fixed])=>({id,icon,name,fixed:!!fixed}));

export function parseAmount(s){
  s=String(s).replace(/[^\d.,]/g,'');
  if(!/\d/.test(s)) return null;
  const i=Math.max(s.lastIndexOf(','),s.lastIndexOf('.'));
  let ent=s, dec='';
  if(i>=0){
    const after=s.slice(i+1), seps=s.replace(/\d/g,'');
    const mixed=seps.includes(',')&&seps.includes('.');
    // « 1.250 » ou « 1,250 » : séparateur de milliers, une devise n'ayant pas 3 décimales
    if(mixed||(seps.length===1&&after.length!==3)){ent=s.slice(0,i);dec=after;}
  }
  const n=Number(ent.replace(/\D/g,'')||0)*100+Number((dec+'00').slice(0,2));
  return n>0&&n<1e12?n:null;
}
export function fmt(c,sign){
  const a=Math.abs(c), v=(a/100).toLocaleString('fr-FR',{minimumFractionDigits:a%100?2:0,maximumFractionDigits:2}).replace(/[\u202f\u00a0]/g,'\u00a0');
  return (c<0?'−':sign&&c>0?'+':'')+v+'\u00a0DH';
}
const p2=n=>String(n).padStart(2,'0');
export const iso=d=>`${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`;
export const toDate=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d);};
export function addMonth(M,n){const[y,m]=M.split('-').map(Number);const d=new Date(y,m-1+n,1);return `${d.getFullYear()}-${p2(d.getMonth()+1)}`;}
// Si le mois commence le 25, le 25 janvier compte déjà pour février.
export const monthOf=(date,start=1)=>start>1&&Number(date.slice(8))>=start?addMonth(date.slice(0,7),1):date.slice(0,7);
export const monthStart=(M,start=1)=>start>1?`${addMonth(M,-1)}-${p2(start)}`:`${M}-01`;
export const daysBetween=(a,b)=>Math.round((toDate(b)-toDate(a))/864e5);
export function dueDate(day,M,start=1){
  const m=start>1&&day>=start?addMonth(M,-1):M;
  const[y,mo]=m.split('-').map(Number);
  return `${m}-${p2(Math.min(day,new Date(y,mo,0).getDate()))}`;
}
export const monthName=(M,short)=>{const[y,m]=M.split('-').map(Number);const s=new Date(y,m-1,1).toLocaleDateString('fr-FR',short?{month:'short'}:{month:'long',year:'numeric'});return s[0].toUpperCase()+s.slice(1);};
export const recId=(id,M)=>`r_${id}_${M}`;

const sum=(l,f)=>l.reduce((a,x)=>a+f(x),0);
const net=t=>t.amount-(t.covered||0);
// Une charge pour un mois donné, ou null si elle n'a pas commencé ou est terminée. Paiement en n fois : le dernier versement absorbe l'arrondi.
export function chargeAt(c,M){
  if(c.from>M) return null;
  if(!c.n) return c;
  const no=monthsBetween(c.from,M)+1, per=Math.round(c.total/c.n);
  return no>c.n?null:{...c,no,amount:no===c.n?c.total-per*(c.n-1):per};
}
export function monthData(st,M,today){
  const start=st.settings.start||1;
  const txs=[...st.tx.values()].filter(t=>!t.skipped&&monthOf(t.date,start)===M);
  const of=k=>txs.filter(t=>t.type===k);
  const spent=sum(of('expense'),t=>t.amount);
  const sv=of('saving'), deposits=sum(sv,t=>Math.max(t.amount,0)), withdrawn=sum(sv.filter(t=>!t.plan),t=>Math.max(-t.amount,0));
  // net : dépenses moins la part payée avec l'argent mis de côté exprès (dépenses prévues). C'est elle qui compte pour le budget et les plafonds.
  const byCat={}, netCat={}; for(const t of of('expense')){byCat[t.cat]=(byCat[t.cat]||0)+t.amount;netCat[t.cat]=(netCat[t.cat]||0)+net(t);}
  const netSpent=sum(of('expense'),net);
  const pending=[...st.charges.values()].filter(c=>!st.tx.has(recId(c.id,M))).map(c=>chargeAt(c,M)).filter(Boolean)
    .map(c=>({...c,due:dueDate(c.day,M,start)})).sort((a,b)=>a.due<b.due?-1:1);
  const pendOut=sum(pending.filter(c=>c.type==='expense'),c=>c.amount), goal=st.settings.goal||0, budget=st.settings.budget||0;
  const left=budget-netSpent-pendOut; // les charges fixes pas encore payées sont déjà réservées
  const byWho={}; for(const t of of('expense')) byWho[t.who]=(byWho[t.who]||0)+t.amount;
  const cur=monthOf(today,start)===M;
  const days=cur?daysBetween(today,monthStart(addMonth(M,1),start)):0;
  return {txs,spent,netSpent,netCat,saved:deposits-withdrawn,byCat,byWho,pending,pendOut,goal,budget,left,cur,days};
}
export function capStatus(st,data){
  return [...st.caps.values()].map(c=>({cat:c.id,cap:c.amount,spent:data.netCat[c.id]||0}))
    .map(c=>({...c,pct:c.spent/c.cap,level:c.spent>c.cap?'over':c.spent>=c.cap*.8?'near':'ok'}));
}
// Propositions après 2 mois complets, puis moyenne sur les 3 derniers mois terminés. Un premier mois commencé après le 10e jour est ignoré : il fausserait la moyenne.
export function suggestCaps(st,today){
  const start=st.settings.start||1, cur=monthOf(today,start);
  const ex=[...st.tx.values()].filter(t=>t.type==='expense'&&!t.skipped);
  if(!ex.length) return {months:0,caps:{},budget:0};
  const first=ex.reduce((a,t)=>t.date<a?t.date:a,ex[0].date), fm=monthOf(first,start);
  let ok=daysBetween(monthStart(fm,start),first)<10?fm:addMonth(fm,1);
  const months=[]; for(let m=addMonth(cur,-1);m>=ok&&months.length<3;m=addMonth(m,-1)) months.push(m);
  if(months.length<2) return {months:months.length,caps:{},budget:0};
  const caps={}; let total=0;
  for(const t of ex) if(months.includes(monthOf(t.date,start))){caps[t.cat]=(caps[t.cat]||0)+net(t);total+=net(t);}
  for(const k in caps) if(!caps[k]) delete caps[k]; else caps[k]=Math.ceil(caps[k]/months.length/1000)*1000;
  return {months:months.length,caps,budget:Math.ceil(total/months.length/10000)*10000};
}
export function savings(st){
  const g={}; let general=st.settings.savedStart||0;
  for(const x of st.goals.values()) if(x.done) general+=x.start||0; else g[x.id]=x.start||0; // projet terminé ou supprimé : le solde rejoint l'épargne générale
  for(const t of st.tx.values()) if(t.type==='saving'){ if(t.goalId in g) g[t.goalId]+=t.amount; else general+=t.amount; }
  return {general,goals:g,total:general+Object.values(g).reduce((a,b)=>a+b,0)};
}
// Rythme moyen des 3 derniers mois (mois en cours compris) pour estimer la date d'arrivée.
export function goalEta(st,goal,balance,today){
  if(balance>=goal.target) return null;
  const start=st.settings.start||1, cur=monthOf(today,start), l=[...st.tx.values()].filter(t=>t.type==='saving'&&t.goalId===goal.id);
  if(!l.length) return null;
  const from=l.reduce((a,t)=>{const m=monthOf(t.date,start);return m<a?m:a;},cur);
  const win=[0,-1,-2].map(n=>addMonth(cur,n)).filter(m=>m>=from);
  const rate=sum(l.filter(t=>win.includes(monthOf(t.date,start))),t=>t.amount)/win.length;
  if(rate<=0) return null;
  const n=Math.ceil((goal.target-balance)/rate);
  return n>240?null:addMonth(cur,n);
}
export const monthsBetween=(a,b)=>{const[x,y]=a.split('-').map(Number),[u,v]=b.split('-').map(Number);return (u-x)*12+v-y;};
// Montant conseillé par mois, arrondi aux 10 DH supérieurs.
export const advice=(rest,n)=>Math.ceil(rest/n/1000)*1000;
// Dépenses prévues : combien mettre de côté ce mois-ci pour être prêt à l'échéance.
export function plans(st,today){
  const start=st.settings.start||1, cur=monthOf(today,start), sv=savings(st);
  return [...st.goals.values()].filter(g=>g.due&&!g.done).map(g=>{
    const balance=sv.goals[g.id], put=sum([...st.tx.values()].filter(t=>t.goalId===g.id&&t.type==='saving'&&monthOf(t.date,start)===cur),t=>t.amount);
    const auto=sum([...st.charges.values()].filter(c=>c.type==='saving'&&c.goalId===g.id&&c.from<=cur&&!st.tx.has(recId(c.id,cur))),c=>c.amount); // virement mensuel déjà prévu : ne pas le demander deux fois
    const n=Math.max(1,monthsBetween(cur,g.due)), rest=Math.max(0,g.target-balance), before=Math.max(0,g.target-(balance-put));
    const perMonth=g.paidIn===cur?0:Math.min(before,Math.ceil(before/n/1000)*1000);
    const left=monthsBetween(cur,g.due);
    return {...g,balance,rest,perMonth,put,next:left>1?advice(rest,left-1):0,todo:Math.min(rest,Math.max(0,perMonth-put-auto)),inMonths:monthsBetween(cur,g.due)};
  }).sort((a,b)=>a.due<b.due?-1:1);
}
// Le même montant, dans la même catégorie, à un jour près : probablement noté deux fois.
export const findDuplicate=(st,o)=>[...st.tx.values()].find(t=>!t.skipped&&t.type==='expense'&&o.type==='expense'&&t.amount===o.amount&&t.cat===o.cat&&Math.abs(daysBetween(t.date,o.date))<=1);
// Ne garde de la lecture d'un ticket que des valeurs plausibles.
export function cleanTicket(r,ids,today){
  const o={}, n=r?.total;
  if(typeof n==='number'&&n>0&&n<1e7) o.amount=Math.round(n*100);
  if(typeof r?.date==='string'&&/^\d{4}-\d\d-\d\d$/.test(r.date)&&iso(toDate(r.date))===r.date&&r.date<=today&&daysBetween(r.date,today)<=366) o.date=r.date;
  if(typeof r?.magasin==='string') o.note=r.magasin.replace(/\s+/g,' ').trim().slice(0,40);
  if(ids.includes(r?.categorie)) o.cat=r.categorie;
  return o;
}
const okId=x=>typeof x==='string'&&/^[\w-]{1,100}$/.test(x), int=x=>Number.isSafeInteger(x), day=x=>/^\d{4}-\d\d-\d\d$/.test(x), mon=x=>/^\d{4}-\d\d$/.test(x);
// Contrôle de chaque élément d'une sauvegarde avant de l'accepter.
export function validDoc(c,d){
  if(!d||typeof d!=='object'||!okId(d.id)) return false;
  if(c==='tx') return ['expense','saving'].includes(d.type)&&int(d.amount)&&day(d.date)&&(d.photos||[]).every(okId);
  if(c==='charges') return ['expense','saving'].includes(d.type)&&int(d.amount)&&(!d.n||int(d.n)&&d.n>1&&d.n<=60&&int(d.total)&&d.total>0)&&int(d.day)&&d.day>0&&d.day<32&&mon(d.from);
  if(c==='goals') return int(d.target)&&int(d.start||0)&&typeof d.name==='string'&&(!d.due||mon(d.due));
  if(c==='caps') return int(d.amount)&&d.amount>0;
  if(c==='cats') return typeof d.name==='string';
  return false;
}
// Pour un mois en cours, le mois précédent est arrêté au même jour afin de comparer ce qui est comparable.
export function compareCats(st,M,today){
  const start=st.settings.start||1, prev=addMonth(M,-1), cur=monthOf(today,start)===M;
  const lim=cur?daysBetween(monthStart(M,start),today):99, a={}, b={}; let va=0, vb=0; // va, vb : hors charges fixes, dont la date de paiement varie
  for(const t of st.tx.values()){ if(t.type!=='expense'||t.skipped) continue;
    const m=monthOf(t.date,start);
    if(m===M&&(!cur||t.date<=today)) {a[t.cat]=(a[t.cat]||0)+t.amount;if(!t.id.startsWith('r_'))va+=net(t);}
    else if(m===prev&&daysBetween(monthStart(prev,start),t.date)<=lim){b[t.cat]=(b[t.cat]||0)+t.amount;if(!t.id.startsWith('r_'))vb+=net(t);} }
  const rows=[...new Set([...Object.keys(a),...Object.keys(b)])].map(cat=>({cat,now:a[cat]||0,before:b[cat]||0,diff:(a[cat]||0)-(b[cat]||0)}));
  return {partial:cur,trend:vb?va-vb:0,hasPrev:Object.keys(b).length>0,rows:rows.sort((x,y)=>y.diff-x.diff)};
}
export function toCSV(st,catName,who){
  const q=s=>{s=String(s??'');if(/^[=+\-@]/.test(s))s="'"+s;return /[;"\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
  const T={expense:'Dépense',saving:'Épargne'};
  return '\ufeffDate;Type;Catégorie;Montant (DH);Payé par;Note;Justificatifs\r\n'+[...st.tx.values()].filter(t=>!t.skipped).sort((a,b)=>a.date<b.date?-1:1)
    .map(t=>[q(t.date),T[t.type],q(catName(t)),(t.amount/100).toFixed(2).replace('.',','),q(who(t.who)),q(t.note),(t.photos||[]).length].join(';')).join('\r\n');
}
