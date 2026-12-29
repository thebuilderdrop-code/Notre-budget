import {firebaseConfig} from './config.js';
import {localStore} from './store.js';
import * as L from './logic.js';
const {fmt}=L, $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(16).padStart(2,'0')).join('');
const view=$('#view'), nav=$('#nav'), sheet=$('#sheet'), viewer=$('#viewer');
const DEMO=!!window.BUDGET_DEMO;
let store=null, api=null, user=null, me=localGet('pid')||'p1', M=null, filter={q:'',type:'all'};

function localGet(k){try{return localStorage.getItem(k);}catch{return null;}}
function localSet(k,v){try{localStorage.setItem(k,v);}catch{}}
const today=()=>L.iso(new Date());
const S=()=>store.state;
const start=()=>S().settings.start||1;
const curMonth=()=>L.monthOf(today(),start());
// Une catégorie d'origine modifiée est enregistrée sous le même identifiant ; « hidden » la retire des choix sans toucher à l'historique.
const allCats=()=>[...L.CATS.map(c=>({...c,...S().cats.get(c.id)})),...[...S().cats.values()].filter(c=>!L.CATS.some(x=>x.id===c.id))];
const cats=keep=>allCats().filter(c=>!c.hidden||c.id===keep);
const cat=id=>allCats().find(c=>c.id===id)||{id,icon:'📌',name:'Autre'};
const who=p=>p==='c'?'Compte commun':S().settings[p]||(p==='p2'?'Conjoint':'Moi');
const catOf=t=>t.type==='expense'?cat(t.cat):{icon:S().goals.get(t.goalId)?.icon||'🌱',name:S().goals.get(t.goalId)?.name||'Épargne générale'};
// Chacun ne modifie que ce qui est à son nom. « c » : anciennes opérations communes, encore modifiables par les deux.
const mine=x=>!x.who||x.who==='c'||x.who===me;
const dayLabel=d=>{const n=L.daysBetween(d,today());return n===0?"Aujourd'hui":n===1?'Hier':L.toDate(d).toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',month:'long'});};
const pl=(n,w)=>`${n} ${w}${n>1?'s':''}`;
const amt=c=>esc(fmt(c));

let toastT;
function toast(m,kind=''){const t=$('#toast');(sheet.open?sheet:document.body).append(t);t.textContent=m;t.className='on '+kind;clearTimeout(toastT);toastT=setTimeout(()=>t.className='',kind?6000:3000);}
const MSG={photo:'La photo ne peut pas être enregistrée avec cet accès.',quota_exceeded:'L’espace de stockage est plein.',quota_or_state:'L’espace de photos est plein.',declined:'Enregistrement annulé.',nosave:'Impossible d’enregistrer un fichier ici. Essayez depuis un ordinateur.',host_unavailable:'Impossible d’enregistrer un fichier ici. Ouvrez l’appli dans un navigateur.'};
const fail=e=>{console.error(e?.code||e);toast(MSG[e?.code]||(e?.name==='QuotaExceededError'?'Mémoire du téléphone pleine : rien n’a été enregistré.':'Enregistrement impossible. Vérifiez la connexion puis réessayez.'),'bad');};

/* ---------- Pages ---------- */
const PAGES={categories,corbeille,sauvegarde,accueil,historique,epargne,bilan,reglages,plafonds,charges};
const page=()=>{const h=location.hash.slice(1);return PAGES[h]?h:'accueil';};
const go=p=>{if(page()===p)render();else location.hash=p;};
let queued=false;
const changed=()=>{if(!queued){queued=true;queueMicrotask(()=>{queued=false;render();});}};
function render(){
  if(!store) return;
  M??=curMonth();
  const p=page(), f=document.activeElement, keep=f?.id&&view.contains(f)?[f.id,f.selectionStart]:null;
  view.innerHTML=PAGES[p]();
  view.className='page-'+p;
  if(keep){const n=document.getElementById(keep[0]);n?.focus();try{n?.setSelectionRange(keep[1],keep[1]);}catch{}}
  nav.hidden=false;
  nav.innerHTML=[['accueil','Accueil','M4 11l8-7 8 7v9h-5v-6H9v6H4z'],['historique','Historique','M5 6h14M5 12h14M5 18h9'],['+'],['epargne','Épargne','M12 21v-9M12 12c0-4 3-7 8-7 0 5-3 8-8 7zM12 15c0-3-2-6-7-6 0 4 2 6 7 6z'],['bilan','Bilan','M5 20v-7M12 20V5M19 20v-10']]
    .map(([id,n,d])=>id==='+'?`<button class="plus" data-a="add" aria-label="Ajouter une opération"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>`
    :`<button data-go="${id}" ${p===id?'aria-current="page"':''}><svg viewBox="0 0 24 24"><path d="${d}"/></svg>${n}</button>`).join('');
}
const monthBar=()=>`<div class="months"><button data-a="month" data-n="-1" aria-label="Mois précédent">‹</button><strong>${L.monthName(M)}</strong><button data-a="month" data-n="1" aria-label="Mois suivant" ${M>=L.addMonth(curMonth(),1)?'disabled':''}>›</button></div>`;
const top=(t,back)=>`<header class="top">${back?`<button class="ico" data-go="${back}" aria-label="Retour">‹</button>`:''}<h1>${t}</h1></header>`;
const bar=(pct,lvl='')=>`<span class="bar ${lvl}"><i style="width:${Math.max(0,Math.min(100,pct*100)).toFixed(1)}%"></i></span>`;

const badge=p=>`<span class="who ${p==='p2'||p==='c'?p:'p1'}">${esc(who(p))}</span>`;
function txRow(t){
  const c=catOf(t), out=t.type==='expense', neg=t.type==='saving'&&t.amount<0;
  return `<button class="row" data-a="edit" data-id="${esc(t.id)}"><span class="em">${esc(c.icon)}</span><span class="grow"><b>${esc(t.note||c.name)}</b><small>${badge(t.who)}${t.note?' '+esc(c.name):''}${t.photos?.length?` · 📎 ${t.photos.length}`:''}</small></span><span class="num">${out?'−':neg?'retrait ':''}${amt(Math.abs(t.amount))}</span></button>`;
}
// Total payé par chacun : ses charges fixes d'un côté, ses dépenses courantes de l'autre. Aucun calcul de dette.
function parPersonne(d){
  if(!d.spent&&!d.pendOut) return '';
  const due={}, fix={};
  for(const c of d.pending) if(c.type==='expense') due[c.who]=(due[c.who]||0)+c.amount;
  for(const t of d.txs) if(t.type==='expense'&&t.id.startsWith('r_')) fix[t.who]=(fix[t.who]||0)+t.amount;
  const l=['p1','p2','c'].filter(p=>p!=='c'||d.byWho.c||due.c), max=Math.max(1,...l.map(p=>d.byWho[p]||0));
  return `<section><h2>Payé par chacun</h2><div class="card list">${l.map(p=>{const v=d.byWho[p]||0,x=fix[p]||0;return `<button class="row" data-a="whopaid" data-id="${p}"><span class="grow"><span class="lr">${badge(p)}<span class="num">${amt(v)}</span></span>${bar(v/max)}<small>Charges ${amt(x)} · Courses et autres ${amt(v-x)}</small>${due[p]?`<small>Encore ${amt(due[p])} de charges fixes à payer</small>`:''}</span><span class="chev">›</span></button>`;}).join('')}</div></section>`;
}
// Dépenses courantes notées au moins deux fois en 90 jours, les plus fréquentes d'abord. Le montant n'est repris que s'il est toujours le même.
function habits(){
  const m=new Map(), ok=new Set(cats().map(c=>c.id));
  for(const t of S().tx.values()){
    if(t.type!=='expense'||t.who!==me||t.skipped||t.planId||t.id.startsWith('r_')||!ok.has(t.cat)||L.daysBetween(t.date,today())>90) continue;
    const k=t.cat+'|'+(t.note||'').trim().toLowerCase(), h=m.get(k)||{cat:t.cat,note:t.note||'',n:0,amount:t.amount};
    h.n++; if(h.amount!==t.amount) h.amount=0; m.set(k,h);
  }
  return [...m.values()].filter(h=>h.n>1).sort((a,b)=>b.n-a.n).slice(0,5);
}
// Ce que la personne qui tient le téléphone doit encore payer ou épargner ce mois-ci.
let showDone=false;
function aFaire(d){
  const pend=d.pending.filter(mine), pls=d.cur?L.plans(S(),today()):[], due=pls.filter(p=>p.todo>0&&!p.put);
  const paid=[...S().charges.values()].filter(mine).map(c=>S().tx.get(L.recId(c.id,M))).filter(t=>t&&!t.skipped), saved=pls.filter(p=>p.put>0), nd=paid.length+saved.length;
  if(!pend.length&&!due.length&&!nd) return '';
  return `<section><h2>À faire ${d.cur?'ce mois-ci':'en '+L.monthName(M).toLowerCase()}</h2><div class="card list todo">
  ${pend.map(c=>{const s=c.type==='saving';return `<div class="row"><span class="em">${esc(catOf(c).icon)}</span><button class="grow plain" data-a="rec" data-id="${esc(c.id)}"><b>${esc(c.note||catOf(c).name)}</b><small class="${c.due<today()&&d.cur?'late':''}">${amt(c.amount)}${c.n?` · ${c.no} sur ${c.n}`:''} · prévu le ${L.toDate(c.due).toLocaleDateString('fr-FR',{day:'numeric',month:'short'})}</small></button><button class="mini ${s?'sv':''}" data-a="confirm" data-id="${esc(c.id)}">${s?'Épargné':'Payé'}</button></div>`;}).join('')}
  ${due.map(p=>`<div class="row"><span class="em">${esc(p.icon)}</span><button class="grow plain" data-a="goal-view" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${amt(p.todo)} conseillés</small></button><button class="mini sv" data-a="save-in" data-id="${esc(p.id)}">Épargné</button></div>`).join('')}
  ${!pend.length&&!due.length?'<p class="note padded">Tout est fait. Bravo !</p>':''}
  ${nd?`<button class="row done" data-a="done" aria-expanded="${showDone}"><span class="grow"><b>✓ ${nd} fait${nd>1?'s':''}</b></span><small>${showDone?'Masquer':'Voir'}</small></button>`:''}
  ${showDone?paid.map(t=>`<button class="row paid" data-a="edit" data-id="${esc(t.id)}"><span class="check on">✓</span><span class="grow"><b>${esc(t.note||catOf(t).name)}</b>${t.photos?.length?`<small>📎 ${t.photos.length}</small>`:''}</span><span class="num">${amt(t.amount)}</span></button>`).join('')+saved.map(p=>`<button class="row paid" data-a="goal-view" data-id="${esc(p.id)}"><span class="check on">✓</span><span class="grow"><b>${esc(p.name)}</b></span><span class="num">${amt(p.put)}</span></button>`).join(''):''}
  </div></section>`;
}
function accueil(){
  const d=L.monthData(S(),M,today()), caps=L.capStatus(S(),d), alerts=caps.filter(c=>c.level!=='ok').sort((a,b)=>b.pct-a.pct), cmp=L.compareCats(S(),M,today());
  const sg=L.suggestCaps(S(),today());
  const steps=[['Ajoutez vos charges fixes','Loyer, école, crédit… une seule fois.','new-out',[...S().charges.values()].some(c=>c.type==='expense'&&mine(c))],
    ['Créez vos épargnes','Pour le petit, un voyage… autant que vous voulez.','new-goal',S().goals.size>0]];
  const catRows=Object.entries(d.byCat).sort((a,b)=>b[1]-a[1]), max=catRows[0]?.[1]||1;
  const trend=cmp.trend?`${amt(Math.abs(cmp.trend))} de ${cmp.trend<0?'moins':'plus'} que le mois précédent${cmp.partial?' à la même date':''}, hors charges fixes`:'';
  const used=d.budget?(d.netSpent+d.pendOut)/d.budget:0;
  return `<header class="hero"><div class="heroTop">${monthBar()}<button class="ico" data-go="reglages" aria-label="Réglages"><svg viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg></button></div>
   ${d.budget?`<p>${d.left<0?'Budget dépassé de':'Reste à dépenser'}</p><div class="big ${d.left<0?'neg':''}">${amt(Math.abs(d.left))}</div>${bar(used,used>1?'over':'')}
     <p class="sub">${d.cur&&d.left>0?`Environ ${amt(Math.floor(d.left/d.days/100)*100)} par jour pendant ${d.days} jour${d.days>1?'s':''}`:`Sur un budget de ${amt(d.budget)}`} · ${amt(d.spent)} dépensés</p>`
     :`<p>Dépensé à deux ce mois</p><div class="big">${amt(d.spent)}</div>`}
   ${trend?`<p class="sub">${cmp.trend<0?'▼':'▲'} ${trend}</p>`:!d.budget&&!d.spent?'<p class="sub">Touchez + pour noter votre première dépense.</p>':''}
   </header>
   ${!store.shared?`<p class="trial">${DEMO?'Démonstration avec des données inventées. Rien n’est enregistré.':store.persistent?'Mode essai : les données restent sur ce téléphone et ne sont pas partagées.':'Mode essai : ce navigateur bloque l’enregistrement, tout sera perdu à la fermeture.'}</p>`:''}
   ${alerts.map(c=>`<button class="alert ${c.level}" data-go="plafonds"><span class="em">${esc(cat(c.cat).icon)}</span><span><b>${esc(cat(c.cat).name)} : ${c.level==='over'?`plafond dépassé de ${amt(c.spent-c.cap)}`:`il reste ${amt(c.cap-c.spent)}`}</b><small>${amt(c.spent)} sur ${amt(c.cap)}</small></span></button>`).join('')}
   ${sg.months>=2&&!S().caps.size&&d.cur?'<button class="alert near" data-go="plafonds"><span class="em">🚦</span><span><b>Vos plafonds sont prêts à être fixés</b><small>Voir les montants proposés</small></span></button>':''}
   ${d.cur?L.plans(S(),today()).filter(p=>p.inMonths<=1).map(p=>`<button class="alert ${p.rest?'near':'fine'}" data-a="goal-view" data-id="${esc(p.id)}"><span class="em">${esc(p.icon)}</span><span><b>${esc(p.name)} : ${amt(p.target)} ${p.inMonths<0?'à payer':p.inMonths?'le mois prochain':'ce mois-ci'}</b><small>${p.rest?`${amt(p.balance)} de côté, il manque ${amt(p.rest)}`:'La somme est prête'}</small></span></button>`).join(''):''}
   ${d.cur&&steps.some(s=>!s[3])?`<section><h2>Pour bien démarrer</h2><div class="card list">${steps.map(s=>`<button class="row" data-a="${s[2]}"><span class="check ${s[3]?'on':''}">${s[3]?'✓':''}</span><span class="grow"><b>${s[0]}</b><small>${s[1]}</small></span><span class="chev">›</span></button>`).join('')}</div></section>`:''}
   ${aFaire(d)}
   ${parPersonne(d)}
   ${catRows.length?`<section><h2>Où va l’argent <button data-go="plafonds">Plafonds</button></h2><div class="card">${catRows.map(([id,v])=>{const c=cat(id),k=caps.find(x=>x.cat===id);return `<button class="catline" data-a="cat" data-id="${esc(id)}"><span class="em">${esc(c.icon)}</span><span class="grow"><span class="lr"><b>${esc(c.name)}</b><span class="num">${amt(v)}${k?`<small> / ${amt(k.cap)}</small>`:''}</span></span>${bar(k?k.pct:v/max,k?k.level:'')}</span></button>`;}).join('')}</div></section>`:''}`;
}
const sortTx=l=>[...l].sort((a,b)=>a.date===b.date?(b.at||0)-(a.at||0):a.date<b.date?1:-1);
function historique(){
  const q=filter.q.trim().toLowerCase();
  const l=sortTx(L.monthData(S(),M,today()).txs).filter(t=>(filter.type==='all'||(filter.type==='photo'?t.photos?.length:filter.type==='nophoto'?t.type==='expense'&&!t.photos?.length:filter.type.startsWith('c:')?t.type==='expense'&&t.cat===filter.type.slice(2):filter.type.startsWith('w:')?t.type==='expense'&&t.who===filter.type.slice(2):t.type===filter.type))
    &&(!q||[t.note,catOf(t).name,who(t.who),String(t.amount/100).replace('.',',')].join(' ').toLowerCase().includes(q)));
  const days=[...new Set(l.map(t=>t.date))], ex=l.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);
  const chips=[['all','Tout'],['expense','Dépenses'],['w:p1','Payé par '+who('p1')],['w:p2','Payé par '+who('p2')],...([...S().tx.values()].some(t=>t.who==='c')?[['w:c',who('c')]]:[]),['saving','Épargne'],['photo','Avec justificatif'],['nophoto','Sans justificatif']];
  if(filter.type.startsWith('c:')) chips.splice(1,0,[filter.type,cat(filter.type.slice(2)).name]);
  return top('Historique')+monthBar()+`<input id="q" type="search" placeholder="Rechercher" aria-label="Rechercher" value="${esc(filter.q)}"><div class="chips">${chips.map(c=>`<button data-a="filter" data-id="${esc(c[0])}" aria-pressed="${filter.type===c[0]}">${esc(c[1])}</button>`).join('')}</div>
  ${ex?`<p class="note">${l.length} opération${l.length>1?'s':''} · ${amt(ex)} dépensés</p>`:''}
  ${days.map(d=>`<section><h2 class="day">${dayLabel(d)}</h2><div class="card list">${l.filter(t=>t.date===d).map(txRow).join('')}</div></section>`).join('')||'<p class="empty">Aucune opération ne correspond.</p>'}`;
}
const monthly=(id,own)=>[...S().charges.values()].filter(c=>c.type==='saving'&&(c.goalId||null)===(id||null)&&(own===undefined||mine(c)===own));
const planLine=p=>p.put>0?`✓ ${amt(p.put)} ce mois-ci`:p.perMonth?`${amt(p.perMonth)} conseillés par mois`:p.rest?'Reprend le mois prochain':'La somme est prête';
function epargne(){
  const s=L.savings(S()), d=L.monthData(S(),curMonth(),today()), pls=L.plans(S(),today()), every=id=>monthly(id).reduce((a,c)=>a+c.amount,0);
  const g=[...S().goals.values()].filter(x=>!x.done).sort((a,b)=>(a.at||0)-(b.at||0));
  return top('Épargne')+`<div class="hero flat"><p>Épargne totale</p><div class="big">${amt(s.total)}</div></div>
  <section><h2>Nos épargnes <button data-a="new-goal">Ajouter</button></h2><div class="card list">
  ${g.map(x=>{const b=s.goals[x.id],p=pls.find(y=>y.id===x.id),m=every(x.id),eta=!p&&x.target?L.goalEta(S(),x,b,today()):null;
    const sub=[p?L.monthName(p.due):'',p?planLine(p):m?`${amt(m)} chaque mois`:'',!p&&x.target?(b>=x.target?'Objectif atteint':eta?`atteint vers ${L.monthName(eta).toLowerCase()}`:''):''].filter(Boolean).join(' · ');
    return `<button class="row" data-a="goal-view" data-id="${esc(x.id)}"><span class="em">${esc(x.icon||'🎯')}</span><span class="grow"><span class="lr"><b>${esc(x.name)}</b><span class="num">${amt(b)}${x.target?`<small> / ${amt(x.target)}</small>`:''}</span></span>${x.target?bar(b/x.target,'good'):''}<small>${sub||'Toucher pour épargner'}</small></span></button>`;}).join('')}
  ${s.general||monthly(null).length||!g.length?`<button class="row" data-a="goal-view" data-id=""><span class="em">🌱</span><span class="grow"><b>Épargne générale</b><small>${every(null)?`${amt(every(null))} chaque mois`:'Sans projet précis'}</small></span><span class="num">${amt(s.general)}</span></button>`:''}</div></section>
  <section><h2>Objectif de ${L.monthName(curMonth()).toLowerCase()} <button data-a="goal">${d.goal?'Modifier':'Fixer'}</button></h2><div class="card pad">${d.goal?`<div class="lr"><b>${amt(d.saved)}</b><span>sur ${amt(d.goal)}</span></div>${bar(d.saved/d.goal,'good')}<p class="note">${d.saved>=d.goal?'Objectif atteint, bravo !':`Encore ${amt(d.goal-d.saved)} à épargner.`}</p>`:'<p class="note">Facultatif : le total que vous voulez épargner à deux chaque mois.</p>'}</div></section>`;
}
function chart(ms,series,label){
  const W=340,H=150,b=H-20,max=Math.max(1,...ms.flatMap(m=>series.map(s=>Math.max(0,m[s.k])))), gw=W/ms.length, bw=Math.min(18,(gw-12)/series.length);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><line x1="0" x2="${W}" y1="${b}" y2="${b}"/>
  ${ms.map((m,i)=>`<g data-a="pick" data-id="${m.M}" class="${m.M===M?'sel':''}"><rect class="hit" x="${i*gw}" y="0" width="${gw}" height="${H}"/>${series.map((s,j)=>{const h=Math.max(0,m[s.k])/max*(b-10);const x=i*gw+gw/2+(j-series.length/2)*(bw+2)+1,r=Math.min(4,h);return h>0?`<path class="${s.c}" d="M${x} ${b}v${-(h-r)}q0 ${-r} ${r} ${-r}h${bw-2*r}q${r} 0 ${r} ${r}v${h-r}z"/>`:'';}).join('')}<text x="${i*gw+gw/2}" y="${H-4}">${L.monthName(m.M,1)}</text></g>`).join('')}</svg>`;
}
function bilan(){
  const base=M>curMonth()?M:curMonth();
  let ms=[-5,-4,-3,-2,-1,0].map(n=>L.addMonth(base,n)); if(!ms.includes(M)) ms=ms.map((_,i)=>L.addMonth(M,i-5));
  ms=ms.map(m=>({M:m,...L.monthData(S(),m,today())}));
  const d=ms.find(x=>x.M===M), cmp=L.compareCats(S(),M,today());
  return top('Bilan')+monthBar()+(S().tx.size?`<section><h2>Dépenses</h2><div class="card pad"><div class="legend"><b>${amt(d.spent)}</b> en ${L.monthName(M).toLowerCase()}</div>${chart(ms,[{k:'spent',c:'out'}],'Dépenses sur six mois')}<p class="note">Touchez un mois pour voir ses chiffres.</p></div></section>
  <section><h2>Argent mis de côté</h2><div class="card pad"><div class="legend"><b>${amt(d.saved)}</b> en ${L.monthName(M).toLowerCase()}</div>${chart(ms,[{k:'saved',c:'in'}],'Épargne sur six mois')}</div></section>
  ${parPersonne(d)}
  <section><h2>Par rapport au mois précédent</h2><div class="card list">${cmp.hasPrev?cmp.rows.map(r=>`<div class="row"><span class="em">${esc(cat(r.cat).icon)}</span><span class="grow"><b>${esc(cat(r.cat).name)}</b><small>${amt(r.before)} → ${amt(r.now)}</small></span><span class="num ${r.diff>0?'up':r.diff<0?'down':''}">${r.diff?(r.diff>0?'▲ ':'▼ ')+esc(fmt(r.diff,1)):'='}</span></div>`).join(''):'<p class="note padded">La comparaison apparaîtra dès qu’il y aura des dépenses sur le mois précédent.</p>'}</div>${cmp.partial&&cmp.hasPrev?'<p class="note">Mois en cours : comparé au mois précédent arrêté au même jour.</p>':''}</section>
  <section><h2>Mois par mois</h2><div class="card scroll"><table><thead><tr><th>Mois</th><th>Dépenses</th><th>Épargne</th></tr></thead><tbody>${[...ms].reverse().map(m=>`<tr><th>${L.monthName(m.M,1)}</th><td>${amt(m.spent)}</td><td>${amt(m.saved)}</td></tr>`).join('')}</tbody></table></div></section>`:'<p class="empty">Votre bilan se construira au fil des opérations.</p>');
}
function plafonds(){
  const d=L.monthData(S(),curMonth(),today()), sg=L.suggestCaps(S(),today()), caps=L.capStatus(S(),d);
  const l=cats().filter(c=>!c.fixed||S().caps.has(c.id)), todo=l.filter(c=>sg.caps[c.id]&&!S().caps.has(c.id));
  return top('Plafonds','accueil')+(sg.months<2?`<div class="info"><b>Phase d’observation</b><p>Notez vos dépenses normalement. Après 2 mois complets, l’appli proposera ici un plafond pour chaque catégorie.${sg.months===1?' Déjà 1 mois sur 2.':''}</p></div>`
   :todo.length?`<div class="info"><b>Vos plafonds peuvent être fixés</b><p>Propositions basées sur votre moyenne des ${sg.months} derniers mois. Ajustez-les un par un, ou adoptez-les tous.</p><button class="btn" data-a="adopt">Adopter les ${todo.length} propositions</button></div>`:'')
  +`<div class="card list"><button class="row" data-a="budget"><span class="em">👛</span><span class="grow"><span class="lr"><b>Tout le mois</b><span class="num">${d.budget?`${amt(d.netSpent)} / ${amt(d.budget)}`:sg.budget?`Moyenne : ${amt(sg.budget)}`:'Fixer'}</span></span>${d.budget?bar(d.netSpent/d.budget,d.netSpent>d.budget?'over':d.netSpent>=d.budget*.8?'near':''):'<small>Budget total, facultatif</small>'}</span></button></div><div class="card list">${l.map(c=>{const k=caps.find(x=>x.cat===c.id),s=d.netCat[c.id]||0;return `<button class="row" data-a="cap" data-id="${esc(c.id)}"><span class="em">${esc(c.icon)}</span><span class="grow"><span class="lr"><b>${esc(c.name)}</b><span class="num">${k?`${amt(s)} / ${amt(k.cap)}`:sg.caps[c.id]?`Proposé : ${amt(sg.caps[c.id])}`:'Fixer'}</span></span>${k?bar(k.pct,k.level):`<small>${s?`${amt(s)} ce mois`:'Pas de dépense ce mois'}</small>`}</span></button>`;}).join('')}</div><p class="note">Vous êtes prévenus dans l’appli à 80 % du plafond, puis en cas de dépassement.</p>`;
}
const sortDay=m=>[...m.values()].sort((a,b)=>a.day-b.day);
const ended=c=>!!c.n&&L.monthsBetween(c.from,curMonth())>=c.n;
const paidOf=c=>[...S().tx.values()].filter(t=>t.id.startsWith(`r_${c.id}_`)&&!t.skipped);
const chargeRow=c=>`<button class="row" data-a="rec" data-id="${esc(c.id)}"><span class="em">${esc(catOf(c).icon)}</span><span class="grow"><b>${esc(c.note||catOf(c).name)}</b><small>Le ${c.day} du mois · ${esc(who(c.who))}${S().tx.get(L.recId(c.id,M))?.skipped?` · ignorée en ${L.monthName(M).toLowerCase()}`:''}</small></span><span class="num">${amt(c.amount)}</span></button>`;
const payRow=c=>{const l=paidOf(c),p=l.reduce((s,t)=>s+t.amount,0);return `<button class="row" data-a="rec" data-id="${esc(c.id)}"><span class="em">${esc(catOf(c).icon)}</span><span class="grow"><span class="lr"><b>${esc(c.note||catOf(c).name)}</b><span class="num">${amt(p)} / ${amt(c.total)}</span></span>${bar(p/c.total,'good')}<small>${l.length>=c.n?'Tout est payé':`${l.length} versement${l.length>1?'s':''} sur ${c.n} payé${l.length>1?'s':''} · ${amt(L.chargeAt(c,c.from).amount)} par mois`}</small></span></button>`;};
function charges(){
  const all=sortDay(S().charges), x=all.filter(mine), fix=x.filter(c=>c.type==='expense'&&!c.n), sav=x.filter(c=>c.type==='saving'), pay=x.filter(c=>c.n), on=pay.filter(c=>!ended(c)), off=pay.filter(ended), other=all.filter(c=>!mine(c)&&c.type==='expense'&&!ended(c));
  const sum=l=>l.map(c=>L.chargeAt(c,curMonth())).filter(Boolean).reduce((s,c)=>s+c.amount,0), oth=me==='p1'?'p2':'p1';
  return top('Charges fixes','reglages')+`<section><h2>Mes charges de chaque mois <button data-a="new-out">Ajouter</button></h2><div class="card list">${fix.map(chargeRow).join('')||'<p class="note padded">Loyer, école, crédit…</p>'}</div></section>
  <section><h2>Payé en plusieurs fois <button data-a="plan-pay">Ajouter</button></h2><div class="card list">${on.map(payRow).join('')||'<p class="note padded">Ex. une assurance de 6 000 DH en 3 fois.</p>'}</div></section>
  ${fix.length||on.length?`<p class="note">Total pour moi ce mois-ci : ${amt(sum([...fix,...on]))}</p>`:''}
  ${sav.length?`<section><h2>Mes virements d’épargne</h2><div class="card list">${sav.map(chargeRow).join('')}</div></section>`:''}
  ${other.length?`<section><h2>Charges de ${esc(who(oth))}</h2><div class="card list">${other.map(c=>c.n?payRow(c):chargeRow(c)).join('')}</div><p class="note">Consultation seulement · Total : ${amt(sum(other))}</p></section>`:''}
  ${off.length?`<section><h2>Terminés</h2><div class="card list">${off.map(payRow).join('')}</div></section>`:''}`;
}
function reglages(){
  const s=S().settings;
  return top('Réglages','accueil')+`<div class="card list">
  <button class="row" data-go="charges"><span class="em">🔁</span><span class="grow"><b>Charges fixes</b><small>Loyer, école, crédit, paiements en plusieurs fois…</small></span><span class="chev">›</span></button>
  <button class="row" data-a="budget"><span class="em">👛</span><span class="grow"><b>Budget de dépenses du mois</b><small>${s.budget?amt(s.budget):'Facultatif'}</small></span><span class="chev">›</span></button>
  <button class="row" data-a="goal"><span class="em">🌱</span><span class="grow"><b>Objectif d’épargne mensuel</b><small>${s.goal?amt(s.goal):'Non défini'}</small></span><span class="chev">›</span></button>
  <button class="row" data-go="plafonds"><span class="em">🚦</span><span class="grow"><b>Plafonds par catégorie</b></span><span class="chev">›</span></button>
  <button class="row" data-a="names"><span class="em">👫</span><span class="grow"><b>Prénoms et début du mois</b><small>${esc(who('p1'))} et ${esc(who('p2'))} · le ${start()}</small></span><span class="chev">›</span></button>
  <button class="row" data-go="categories"><span class="em">🏷️</span><span class="grow"><b>Catégories</b><small>Ajouter, renommer ou retirer</small></span><span class="chev">›</span></button>
  <button class="row" data-a="csv"><span class="em">📄</span><span class="grow"><b>Exporter vers Excel</b><small>Toutes les opérations, sans les photos</small></span><span class="chev">›</span></button>
  <button class="row" data-go="sauvegarde"><span class="em">💾</span><span class="grow"><b>Sauvegarde complète</b><small>${localGet('backup')?`Dernière sur ce téléphone : ${dayLabel(localGet('backup')).toLowerCase()}`:'Avec les photos'}</small></span><span class="chev">›</span></button>
  <button class="row" data-go="corbeille"><span class="em">🗑️</span><span class="grow"><b>Corbeille</b><small>${S().trash.size?`${S().trash.size} élément${S().trash.size>1?'s':''}`:'Vide'}</small></span><span class="chev">›</span></button></div>
  ${store.claude?`<div class="info"><b>Partager avec votre conjoint</b><p>Touchez « Partager » (Share) dans Claude, saisissez son e-mail et choisissez le rôle « Éditeur » (Editor). N’activez pas l’accès par lien public.</p></div>`:store.shared?`<div class="card list"><button class="row" data-a="invite"><span class="em">🔗</span><span class="grow"><b>Code pour rejoindre le budget</b><small>À donner uniquement à votre conjoint</small></span><span class="chev">›</span></button><button class="row" data-a="logout"><span class="em">🚪</span><span class="grow"><b>Se déconnecter</b><small>${esc(user?.email)}</small></span></button></div>`:''}`;
}

function categories(){
  const l=allCats(), row=c=>`<button class="row" data-a="editcat" data-id="${esc(c.id)}"><span class="em">${esc(c.icon)}</span><span class="grow"><b>${esc(c.name)}</b></span><span class="chev">›</span></button>`, off=l.filter(c=>c.hidden);
  return top('Catégories','reglages')+`<div class="card list">${l.filter(c=>!c.hidden).map(row).join('')}</div><p></p><button class="btn soft" data-a="editcat">Ajouter une catégorie</button>${off.length?`<section><h2>Retirées</h2><div class="card list">${off.map(row).join('')}</div></section>`:''}`;
}
const TRASH_DAYS=30;
function corbeille(){
  const l=[...S().trash.values()].filter(x=>x.coll==='goals'||mine(x.doc)).sort((a,b)=>b.at-a.at);
  return top('Corbeille','reglages')+(l.length?`<p class="note">Les éléments sont effacés pour de bon après ${TRASH_DAYS} jours.</p><div class="card list">${l.map(x=>{const d=x.doc,n=x.coll==='goals'?d.name:d.note||catOf(d).name;return `<div class="row"><span class="em">${esc(x.coll==='goals'?d.icon:catOf(d).icon)}</span><span class="grow"><b>${esc(n)}</b><small>${amt(Math.abs(d.amount??d.target))} · ${x.coll==='tx'?dayLabel(d.date):x.coll==='charges'?'charge fixe':'projet'}</small></span><button class="mini" data-a="restore" data-id="${esc(x.id)}">Rétablir</button></div>`;}).join('')}</div><button class="btn danger" data-a="empty">Vider la corbeille</button>`:'<p class="empty">La corbeille est vide.</p>');
}
function sauvegarde(){
  return top('Sauvegarde','reglages')+`<div class="info"><b>Créer une sauvegarde</b><p>Un fichier avec tout : opérations, projets, réglages et photos. Gardez-le hors du téléphone, par exemple dans votre espace en ligne ou sur un ordinateur. Il n’est pas protégé par un mot de passe.</p><button class="btn" data-a="backup">Préparer le fichier</button></div>
  <div class="info"><b>Récupérer une sauvegarde</b><p>L’appli ajoute ce qui manque et ne remplace rien de ce qui existe déjà.</p><button class="btn" data-a="pickbackup">Choisir un fichier</button><input type="file" id="bk" hidden></div>`;
}

/* ---------- Corbeille et dépenses prévues ---------- */
async function trash(coll,doc){
  await store.put('trash',doc.id,{id:doc.id,coll,doc,at:Date.now()});
  if(coll==='goals') await store.put('goals',doc.id,{...doc,done:true});
  else{ if(coll==='tx'&&doc.planId) await unpay(doc); await store.del(coll,doc.id); }
}
const wid=id=>'w_'+id;
async function pay(t){ // retire la somme mise de côté et prépare l'échéance suivante
  const g=S().goals.get(t.planId); if(!g) return;
  if(t.covered>0) await store.put('tx',wid(t.id),{id:wid(t.id),type:'saving',plan:true,amount:-t.covered,goalId:g.id,who:t.who,date:t.date,note:g.name,at:t.at,photos:[]});
  await store.put('goals',g.id,{...g,paidIn:curMonth(),...(g.yearly?{due:L.addMonth(t.planDue,12)}:{done:true})});
}
async function unpay(t){
  await store.del('tx',wid(t.id));
  const g=S().goals.get(t.planId); if(g&&(g.done||g.due===L.addMonth(t.planDue,12))) await store.put('goals',g.id,{...g,due:t.planDue,done:false,paidIn:null});
}
async function purge(all){
  for(const x of [...S().trash.values()]) if(x.coll==='goals'||mine(x.doc)) if(all||Date.now()-x.at>TRASH_DAYS*864e5){
    if(x.coll==='tx'&&!S().tx.has(x.id)) for(const p of x.doc.photos||[]) await store.delPhoto(p);
    await store.del('trash',x.id);
  }
}

/* ---------- Fenêtres ---------- */
function open(html,onSubmit){
  sheet.innerHTML=`<form novalidate><button type="button" class="ico close" data-a="close" aria-label="Fermer">✕</button>${html}</form>`;
  const f=$('form',sheet);
  f.onsubmit=async e=>{e.preventDefault();const b=$('.btn.main',f);if(b.disabled)return;b.disabled=true;try{await onSubmit(f);}catch(x){fail(x);}finally{b.disabled=false;}};
  if(!sheet.open) sheet.showModal(); sheet.scrollTop=0; return f;
}
const close=()=>{if(sheet.open)sheet.close();};
const need=(f,name)=>{const v=L.parseAmount(f[name].value);if(!v){toast('Indiquez un montant.','bad');f[name].focus();}return v;};
const money=(name,label,v,big)=>`<label class="${big?'amount':''}"><span>${label}</span><span class="money"><input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0" value="${v?String(v/100).replace('.',','):''}"><em>DH</em></span></label>`;
const ofWho=(w,t='Dépense')=>`<p class="of">${t} de : ${badge(w)}</p>`;
// Les 7 catégories les plus utiles d'abord, les autres derrière « Voir tout ».
const byUse=(l,v)=>{const n={};for(const t of S().tx.values())if(t.type==='expense'&&t.who===me&&!t.id.startsWith('r_'))n[t.cat]=(n[t.cat]||0)+1;return [...l].sort((a,b)=>(b.id===v)-(a.id===v)||(n[b.id]||0)-(n[a.id]||0)||!!a.fixed-!!b.fixed);};
const catPick=(l,v,few)=>`<fieldset class="cats"><legend>Catégorie</legend>${l.map((c,i)=>`<label ${few&&l.length>8&&i>6?'hidden':''}><input type="radio" name="cat" value="${esc(c.id)}" ${v===c.id?'checked':''}><span><i>${esc(c.icon)}</i>${esc(c.name)}</span></label>`).join('')}${few&&l.length>8?'<button type="button" class="allcats"><span><i>➕</i>Voir tout</span></button>':''}</fieldset>`;
const openCats=f=>{$$('.cats label[hidden]',f).forEach(x=>x.hidden=false);$('.allcats',f)?.remove();};
const delBtn=t=>`<button type="button" class="btn danger" data-a="del">${t}</button>`;
function onDelete(f,fn){const b=$('[data-a=del]',f);if(b)b.onclick=async e=>{e.stopPropagation();if(!b.dataset.ok){b.dataset.ok=1;b.textContent='Toucher encore pour confirmer';return;}try{await fn();close();toast(b.dataset.msg||'Supprimé.');}catch(x){fail(x);}};}

function txSheet(t,preset={}){
  const isNew=!t, base=t||{type:'expense',who:me,date:M===curMonth()?today():L.monthStart(M,start()),...preset};
  const hab=isNew&&!base.planId?habits():[];
  let dupOk=false, type=base.type, sign=base.type==='saving'&&base.amount<0||base.out?-1:1, photos=(base.photos||[]).map(id=>({id})), busy=0;
  const f=open(`<h2>${isNew?'Ajouter':'Modifier'}</h2>${ofWho(me,type==='saving'?'Épargne':'Dépense')}${isNew?`<div class="seg tabs">${[['expense','Dépense'],['saving','Épargne']].map(x=>`<button type="button" data-t="${x[0]}">${x[1]}</button>`).join('')}</div>`:''}
   ${hab.length?`<div class="chips" id="hab" role="group" aria-label="Dépenses habituelles">${hab.map((h,i)=>`<button type="button" data-h="${i}" style="border:1.5px solid currentColor">${esc(cat(h.cat).icon)} ${esc(h.note||cat(h.cat).name)}${h.amount?` · ${amt(h.amount)}`:''}</button>`).join('')}</div>`:''}
   ${money('amount','Montant',Math.abs(base.amount||0),1)}<div id="dyn"></div>
   <div id="ph"><span class="lab">Justificatif</span><div class="photos"></div><p class="note" id="scan" aria-live="polite"></p><div class="two"><button type="button" class="btn soft" data-cam>📷 Photo</button><button type="button" class="btn soft" data-gal>Galerie</button></div>
   <input type="file" id="cam" accept="image/*" capture="environment" hidden><input type="file" id="gal" accept="image/*" multiple hidden></div>
   <button type="button" class="more" id="more"><span class="grow"><b>${dayLabel(base.date)}</b><small>Date, note${isNew?', chaque mois':''}</small></span><span class="lnk">Modifier</span></button>
   <div id="det" class="det" hidden><label><span>Date</span><input type="date" name="date" value="${base.date}" required></label>
   <label><span>Note (facultatif)</span><input name="note" maxlength="80" value="${esc(base.note||'')}" placeholder="Ex. Marjane, plein d’essence"></label>
   ${isNew?`<label class="switch" id="rep"><input type="checkbox" name="repeat"><span>Se répète chaque mois</span></label>`:''}</div>
   <button class="btn main">Enregistrer</button>${isNew?'':delBtn('Supprimer')}`,async f=>{
    if(busy) return toast('La photo est en cours de préparation…');
    const a=need(f,'amount'); if(!a) return;
    if(!f.date.value) return toast('Choisissez une date.','bad');
    const chosen=f.querySelector('[name=cat]:checked')?.value;
    if(type!=='saving'&&!chosen) return toast('Choisissez une catégorie.','bad');
    const before=type==='expense'?capLevel(chosen,f.date.value):'ok';
    const o={type,amount:type==='saving'?a*sign:a,who:me,date:f.date.value,note:f.note.value.trim(),at:base.at||Date.now(),photos:photos.map(p=>p.id)};
    if(type==='saving') o.goalId=f.goalId.value||null; else o.cat=chosen;
    if(o.type==='saving'&&sign<0){const s=L.savings(S()),av=(s.goals[o.goalId]??s.general)+(base.type==='saving'&&(base.goalId||null)===o.goalId?-(base.amount||0):0);if(a>av)return toast(`Il n’y a que ${fmt(av)} à retirer ici.`,'bad');}
    if(base.planId){Object.assign(o,{planId:base.planId,planDue:base.planDue,covered:Math.min(base.covered,a)});}
    const dup=isNew&&!dupOk&&L.findDuplicate(S(),o);
    if(dup){dupOk=true;$('.btn.main',f).textContent='Enregistrer quand même';return toast(`Déjà noté : ${fmt(dup.amount)}, ${dup.note||cat(dup.cat).name}, par ${who(dup.who)}. Est-ce une autre dépense ?`,'warn');}
    let id=base.id;
    if(isNew){
      id=uid();
      if(f.repeat?.checked&&!(type==='saving'&&sign<0)){
        const cid=uid(), mo=L.monthOf(o.date,start());
        await store.put('charges',cid,{id:cid,type,...(type==='saving'?{goalId:o.goalId}:{cat:o.cat}),note:o.note,amount:a,who:o.who,day:Number(o.date.slice(8)),from:mo});
        id=L.recId(cid,mo);
      }
    }
    for(const p of photos) if(p.data) await store.putPhoto(p.id,p.data);
    await store.put('tx',id,{id,...o});
    const w=base.planId&&S().tx.get(wid(id));if(w) await store.put('tx',w.id,{...w,amount:-o.covered,date:o.date,who:o.who});
    for(const pid of base.photos||[]) if(!o.photos.includes(pid)) await store.delPhoto(pid);
    close(); if(isNew&&L.monthOf(o.date,start())<=L.addMonth(curMonth(),1)) M=L.monthOf(o.date,start()); render();
    const k=type==='expense'&&capInfo(chosen,o.date);
    if(k&&k.level!=='ok'&&(k.level!==before||isNew)) toast(k.level==='over'?`${cat(chosen).name} : plafond dépassé de ${fmt(k.spent-k.cap)}.`:`${cat(chosen).name} : il reste ${fmt(k.cap-k.spent)} avant le plafond.`,k.level==='over'?'bad':'warn');
    else toast('Enregistré.');
  });
  if(store.claude&&isNew&&type==='expense') $('.amount',f).before($('#ph',f)); // la photo d'abord : elle remplit le reste
  const dyn=()=>{
    $$('[data-t]',f).forEach(b=>b.setAttribute('aria-pressed',b.dataset.t===type));
    $('.of',f).innerHTML=`${type==='saving'?'Épargne':'Dépense'} de : ${badge(me)}`;
    $('#dyn',f).innerHTML=type==='saving'?`<fieldset class="seg"><legend>Mouvement</legend>${[[1,'Épargner'],[-1,'Retirer']].map(x=>`<label><input type="radio" name="sign" value="${x[0]}" ${sign===x[0]?'checked':''}><span>${x[1]}</span></label>`).join('')}</fieldset><label><span>Quelle épargne ?</span><select name="goalId"><option value="">Épargne générale</option>${[...S().goals.values()].filter(g=>!g.done||g.id===base.goalId).map(g=>`<option value="${esc(g.id)}" ${base.goalId===g.id?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>`
      :catPick(byUse(cats(base.cat),base.cat),base.cat,1);
    const ac=$('.allcats',f);if(ac)ac.onclick=()=>openCats(f);
    const rep=()=>{if($('#rep',f)) $('#rep',f).hidden=type==='saving'&&sign<0;};
    $$('[name=sign]',f).forEach(r=>r.onchange=()=>{sign=Number(r.value);rep();});rep();
    if($('#hab',f)) $('#hab',f).hidden=type==='saving';
  };
  $$('[data-h]',f).forEach(b=>b.onclick=()=>{
    const h=hab[Number(b.dataset.h)]; $$('[data-h]',f).forEach(x=>x.setAttribute('aria-pressed',x===b));
    const ci=$(`[name=cat][value="${CSS.escape(h.cat)}"]`,f); if(ci.closest('label').hidden) openCats(f); ci.checked=true; f.note.value=h.note; if(h.note) $('#more small',f).textContent=`Note : ${h.note}`;
    if(h.amount){f.amount.value=String(h.amount/100).replace('.',',');f.amount.dataset.h=1;}
    else{if(f.amount.dataset.h) f.amount.value=''; f.amount.dataset.h='';}
    if(!f.amount.value) f.amount.focus();
  });
  f.amount.oninput=()=>f.amount.dataset.h='';
  $$('[data-t]',f).forEach(b=>b.onclick=()=>{type=b.dataset.t;dyn();});
  const det=()=>{$('#det',f).hidden=false;$('#more',f).hidden=true;}; $('#more',f).onclick=det; if(!isNew) det();
  const drawPhotos=()=>{$('.photos',f).innerHTML=photos.map((p,i)=>`<span class="ph"><button type="button" data-see="${i}" aria-label="Voir le justificatif ${i+1}">${p.data?`<img src="${esc(p.data)}" alt="">`:'📎'}</button><button type="button" class="x" data-rm="${i}" aria-label="Retirer le justificatif ${i+1}">✕</button></span>`).join('')+(busy?'<span class="ph wait">…</span>':'');
    $$('[data-rm]',f).forEach(b=>b.onclick=()=>{photos.splice(Number(b.dataset.rm),1);drawPhotos();});
    $$('[data-see]',f).forEach(b=>b.onclick=()=>see(photos[Number(b.dataset.see)]));};
  let scanned=false;
  // Remplit seulement ce qui est encore vide : ce que la personne a saisi n'est jamais remplacé.
  const scan=async data=>{scanned=true;const h=$('#scan',f),d0=f.date.value;h.textContent='Lecture du ticket… Vous pouvez continuer.';
    try{const l=cats(),raw=await (await import('./claude.js')).readTicket(data,l,today());if(!f.isConnected)return;
      const r=L.cleanTicket(raw,l.map(c=>c.id),today()),did=[];
      if(r.amount&&!f.amount.value){f.amount.value=String(r.amount/100).replace('.',',');did.push(fmt(r.amount));}
      if(r.date&&f.date.value===d0&&r.date!==d0){f.date.value=r.date;did.push(dayLabel(r.date).toLowerCase());}
      if(r.note&&!f.note.value){f.note.value=r.note;did.push(r.note);}
      if(r.cat&&type==='expense'&&!f.querySelector('[name=cat]:checked')){const c=f.querySelector(`[name=cat][value="${r.cat}"]`);if(c){c.checked=true;did.push(cat(r.cat).name);}}
      h.textContent=!raw?'':r.amount?`Lu sur le ticket : ${did.join(', ')}. Vérifiez avant d’enregistrer.`:'Montant illisible sur la photo. Saisissez-le vous-même.';
    }catch(e){console.error(e?.code||e);if(f.isConnected)h.textContent=e?.code==='rate_limited'?'Lecture indisponible pour le moment (limite Claude atteinte). Saisissez le montant.':'Le ticket n’a pas pu être lu. Saisissez le montant.';}};
  const add=async e=>{const fs=[...e.target.files];e.target.value='';
    for(const x of fs){busy++;drawPhotos();try{const p={id:uid(),data:await shrink(x)};photos.push(p);if(isNew&&!scanned&&type==='expense'&&store.claude&&!f.amount.value)scan(p.data);}catch(err){console.error(err);toast('Cette image ne peut pas être lue. Essayez une autre photo.','bad');}busy--;drawPhotos();}};
  $('[data-cam]',f).onclick=()=>$('#cam',f).click(); $('[data-gal]',f).onclick=()=>$('#gal',f).click();
  $('#cam',f).onchange=$('#gal',f).onchange=add;
  if(!isNew)$('[data-a=del]',f).dataset.msg='Mis à la corbeille.';
  onDelete(f,()=>trash('tx',S().tx.get(base.id)||base));
  dyn();drawPhotos();
  photos.filter(p=>!p.data).forEach(p=>store.getPhoto(p.id).then(d=>{if(okImg(d)&&!p.data){const im=d;p.view=im;const i=photos.indexOf(p),b=$(`[data-see="${i}"]`,f);if(b)b.innerHTML=`<img src="${esc(im)}" alt="">`;}}).catch(()=>{}));
}
const LOCK=w=>`<div class="lock"><b>🔒 Vous pouvez seulement consulter</b><p>Seul le compte de ${esc(who(w))} peut modifier ou supprimer.</p></div>`;
function viewSheet(t){
  const c=catOf(t), ph=t.photos||[], out=t.type==='expense';
  const f=open(`<h2>${esc(t.note||c.name)}</h2>${ofWho(t.who,out?'Dépense':'Épargne')}<div class="big">${t.amount<0?'Retrait ':''}${amt(Math.abs(t.amount))}</div><div class="row flat"><span class="em">${esc(c.icon)}</span><span class="grow"><b>${esc(c.name)}</b><small>${dayLabel(t.date)}</small></span></div>${ph.map((p,i)=>`<button type="button" class="btn soft" data-see="${i}">📎 Voir le justificatif${ph.length>1?' '+(i+1):''}</button>`).join('')}${LOCK(t.who)}`,async()=>close());
  $$('[data-see]',f).forEach(b=>b.onclick=()=>see({id:ph[Number(b.dataset.see)]}));
}
function viewCharge(c){
  open(`<h2>${esc(c.note||catOf(c).name)}</h2>${ofWho(c.who,c.type==='saving'?'Virement':'Charge')}<div class="big">${amt(c.n?c.total:c.amount)}</div><p class="note">${c.n?`En ${c.n} fois, ${paidOf(c).length} déjà payé${paidOf(c).length>1?'s':''}`:`Le ${c.day} de chaque mois`}</p>${LOCK(c.who)}`,async()=>close());
}
/* ---------- Épargnes ---------- */
function goalView(id){
  const g=id?S().goals.get(id):{name:'Épargne générale',icon:'🌱'}; if(!g||g.done) return;
  const s=L.savings(S()), b=id?s.goals[id]:s.general, p=id&&L.plans(S(),today()).find(x=>x.id===id), ms=monthly(id);
  const l=[...S().tx.values()].filter(t=>t.type==='saving'&&!t.skipped&&(id?t.goalId===id:!s.goals.hasOwnProperty(t.goalId))).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(b.at||0)-(a.at||0));
  open(`<h2>${esc(g.icon||'🎯')} ${esc(g.name)}</h2><div><div class="big">${amt(b)}</div>${g.target?`<p class="note">sur ${amt(g.target)}</p>${bar(b/g.target,'good')}`:''}</div>
  ${p?`<div class="info"><b>${p.put>0?planLine(p):p.todo?`Conseillé ce mois-ci : ${amt(p.todo)}`:planLine(p)}</b><p>${L.monthName(p.due)}${p.put>0&&p.next?` · ensuite ${amt(p.next)} conseillés par mois`:p.rest?` · il manque ${amt(p.rest)}`:''}</p></div>`:ms.length?`<div class="info">${ms.map(c=>`<p><b>${amt(c.amount)}</b> chaque mois, le ${c.day} · ${esc(who(c.who))}</p>`).join('')}</div>`:''}
  <button type="button" class="btn main" data-a="save-in" data-id="${esc(id)}">Épargner</button>
  <div class="two"><button type="button" class="btn soft" data-a="goal-edit" data-id="${esc(id)}">Modifier</button><button type="button" class="btn soft" data-a="save-out" data-id="${esc(id)}">Retirer</button></div>
  ${p?`<button type="button" class="btn soft" data-a="goal-paid" data-id="${esc(id)}">La dépense est payée</button>`:''}
  ${l.length?`<div><span class="lab">Versements</span><div class="list lite">${l.slice(0,12).map(t=>`<button type="button" class="row" data-a="edit" data-id="${esc(t.id)}"><span class="grow"><b>${dayLabel(t.date)}</b><small>${badge(t.who)}</small></span><span class="num">${t.amount<0?'retrait ':''}${amt(Math.abs(t.amount))}</span></button>`).join('')}</div></div>`:''}`,async()=>{});
}
// Montant réellement épargné : le conseil est déjà écrit, il suffit de le corriger.
function saveSheet(id){
  const g=id?S().goals.get(id):{name:'Épargne générale',icon:'🌱'}, p=id&&L.plans(S(),today()).find(x=>x.id===id); if(!g) return;
  const f=open(`<h2>${esc(g.icon||'🎯')} ${esc(g.name)}</h2>${money('amount','Combien avez-vous épargné ?',p?p.todo:0,1)}${p&&p.todo?`<p class="note">Conseillé : ${amt(p.todo)}</p>`:''}${p?'<div class="info"><b id="calc"></b><p id="calc2"></p></div>':''}<button class="btn main">Enregistrer</button>`,async f=>{
    const a=need(f,'amount');if(!a)return;const i=uid();
    await store.put('tx',i,{id:i,type:'saving',amount:a,goalId:id||null,who:me,date:today(),note:'',at:Date.now(),photos:[]});close();toast('Épargne notée.');});
  const calc=()=>{const a=L.parseAmount(f.amount.value)||0,rest=Math.max(0,p.target-p.balance-a),n=p.inMonths-1,nx=L.monthName(L.addMonth(curMonth(),1)).split(' ')[0].toLowerCase();
    $('#calc',f).textContent=rest?`Il restera ${fmt(rest)}`:'La somme sera prête';$('#calc2',f).textContent=!rest?'Bravo !':n>0?`Conseillé dès ${nx} : ${fmt(L.advice(rest,n))} par mois`:'À compléter avant la dépense.';};
  if(p){f.oninput=calc;calc();}
}
const ICONS=['🌱','👶','✈️','🏖️','🚗','🏠','🎓','🎒','🕋','🐑','🌙','🛡️','🚑','🎁','💍','💻','🎯','🗓️'];
function goalSheet(g,kind){
  const isNew=!g, cur=curMonth(); g??={icon:kind==='date'?'✈️':'🌱'}; const mc=isNew?null:monthly(g.id,true)[0], date=kind==='date';
  const other=!isNew&&[...S().tx.values(),...S().charges.values()].some(x=>x.type==='saving'&&x.goalId===g.id&&!mine(x));
  const ms=Array.from({length:37},(_,i)=>L.addMonth(cur,i)); if(g.due&&!ms.includes(g.due)) ms.unshift(g.due);
  const f=open(`<h2>${isNew?(date?'Un objectif pour une date':'Un montant chaque mois'):'Modifier l’épargne'}</h2>
  <div class="pair icon"><label><span>Icône</span><select name="icon">${[...new Set([g.icon,...ICONS])].filter(Boolean).map(i=>`<option ${i===g.icon?'selected':''}>${esc(i)}</option>`).join('')}</select></label><label><span>Nom</span><input name="label" maxlength="40" value="${esc(g.name||'')}" placeholder="${date?'Ex. Voyage':'Ex. Épargne pour le petit'}"></label></div>
  ${date?`${money('target','Montant total à préparer',g.target,1)}<label><span>Mois de la dépense</span><select name="due">${ms.map(m=>`<option value="${m}" ${m===(g.due||L.addMonth(cur,6))?'selected':''}>${L.monthName(m)}</option>`).join('')}</select></label><div class="info"><b id="calc"></b><p id="calc2"></p></div>`
    :`${money('amount',isNew?'Mon virement de chaque mois':'Mon virement de chaque mois (facultatif)',mc?.amount,1)}<label><span>Jour du virement</span><select name="day">${Array.from({length:31},(_,i)=>`<option ${i+1===(mc?.day||Number(today().slice(8)))?'selected':''}>${i+1}</option>`).join('')}</select></label>`}
  <details><summary>Plus d’options</summary><div class="det">${money('start0','Déjà épargné avant l’appli',g.start)}${date?`<label class="switch"><input type="checkbox" name="yearly" ${g.yearly?'checked':''}><span>Revient chaque année</span></label>`:money('target','Objectif à atteindre',g.target)}</div></details>
  <button class="btn main">Enregistrer</button>${isNew?'':other?`<p class="note">${esc(who(me==='p1'?'p2':'p1'))} verse aussi dans cette épargne : elle ne peut pas être supprimée.</p>`:delBtn('Supprimer')+'<p class="note">L’argent déjà épargné passe dans l’épargne générale.</p>'}`,async f=>{
    const name=f.label.value.trim();if(!name)return toast('Donnez un nom à cette épargne.','bad');
    let a=0;if(date||isNew){a=need(f,date?'target':'amount');if(!a)return;}else a=L.parseAmount(f.amount.value)||0;
    const i=g.id||uid(),o={...g,id:i,name,icon:f.icon.value,target:L.parseAmount(f.target.value)||0,start:L.parseAmount(f.start0.value)||0,at:g.at||Date.now()};
    if(date)Object.assign(o,{due:f.due.value,yearly:f.yearly.checked});
    await store.put('goals',i,o);
    if(!date){if(a){const c=mc||{id:uid(),type:'saving',note:'',from:cur};await store.put('charges',c.id,{...c,goalId:i,amount:a,day:Number(f.day.value),who:me});}else if(mc)await store.del('charges',mc.id);}
    close();toast('Enregistré.');});
  if(date){const calc=()=>{const t=L.parseAmount(f.target.value);if(!t){$('#calc',f).textContent='Indiquez le montant total';$('#calc2',f).textContent='L’appli le divisera sur les mois qui restent.';return;}
      const i=g.id||'new',x=L.plans({...S(),goals:new Map([[i,{...g,id:i,target:t,due:f.due.value,start:L.parseAmount(f.start0.value)||0}]])},today())[0],n=Math.max(1,x.inMonths);
      $('#calc',f).textContent=x.perMonth?`${fmt(x.perMonth)} conseillés par mois`:x.rest?'Reprend le mois prochain':'La somme est déjà prête';$('#calc2',f).textContent=x.perMonth?`Pendant ${n} mois, de ${L.monthName(cur).toLowerCase()} à ${L.monthName(L.addMonth(cur,n-1)).toLowerCase()}. Vous pourrez mettre plus ou moins.`:'';};
    f.oninput=calc;calc();}
  const b=$('[data-a=del]',f);if(b)b.dataset.msg='Mis à la corbeille.';
  onDelete(f,async()=>{for(const c of monthly(g.id,true))await store.del('charges',c.id);await trash('goals',g);});
}
const capInfo=(id,date)=>L.capStatus(S(),L.monthData(S(),L.monthOf(date,start()),today())).find(c=>c.cat===id);
const capLevel=(id,date)=>capInfo(id,date)?.level||'ok';
const okImg=d=>typeof d==='string'&&(d.startsWith('data:image/jpeg;base64,')||/^\/_blob\/[\w-]+$/.test(d));
async function see(p){
  viewer.innerHTML='<button class="ico close" aria-label="Fermer">✕</button><p>Chargement…</p>';viewer.showModal();viewer.onclick=()=>viewer.close();
  try{const d=p.data||p.view||await store.getPhoto(p.id);$('p',viewer).outerHTML=okImg(d)?`<img src="${esc(d)}" alt="Justificatif">`:'<p>Photo introuvable.</p>';}
  catch{$('p',viewer).textContent='Photo indisponible sans connexion.';}
}
// Réduit la photo (environ 100 à 400 Ko) : lisible, rapide à envoyer, et sous la limite de 1 Mo par document.
async function shrink(file){
  const url=URL.createObjectURL(file);
  try{
    const im=new Image();im.src=url;await im.decode();
    let side=1500,q=.72,out;
    do{const k=Math.min(1,side/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k));
      const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);out=c.toDataURL('image/jpeg',q);side*=.8;q=Math.max(.5,q-.06);}while(out.length>550000&&side>300);
    if(!okImg(out)) throw Error('image'); return out;
  }finally{URL.revokeObjectURL(url);}
}
const goalPick=v=>`<label><span>Projet</span><select name="goalId"><option value="">Épargne générale</option>${[...S().goals.values()].filter(g=>!g.done||g.id===v).map(g=>`<option value="${esc(g.id)}" ${v===g.id?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>`;
function recSheet(c,type='expense'){
  if(c?.n) return paySheet(c);
  const isNew=!c; c??={type,who:me,day:5,...(type==='saving'?{}:{cat:'loyer'}),from:curMonth()};const sav=c.type==='saving';
  const done=!isNew&&S().tx.has(L.recId(c.id,M)), skipped=!isNew&&S().tx.get(L.recId(c.id,M))?.skipped;
  const f=open(`<h2>${sav?'Virement de chaque mois':'Charge de chaque mois'}</h2>${ofWho(me,sav?'Virement':'Charge')}${money('amount',sav?'Montant du virement':'Montant habituel',c.amount,1)}${sav?goalPick(c.goalId):catPick(cats(c.cat),c.cat)}
  <label><span>Nom (facultatif)</span><input name="note" maxlength="60" value="${esc(c.note||'')}" placeholder="${sav?'Ex. Virement livret':'Ex. Crédit voiture'}"></label>
  <div class="pair"><label><span>Jour du mois</span><select name="day">${Array.from({length:31},(_,i)=>`<option ${i+1===c.day?'selected':''}>${i+1}</option>`).join('')}</select></label></div>
  <button class="btn main">Enregistrer</button>${isNew||done&&!skipped?'':`<button type="button" class="btn soft" id="skip">${skipped?'Remettre':'Pas'} en ${L.monthName(M).toLowerCase()}</button>`}${isNew?'':delBtn('Arrêter définitivement')}<p class="note">${isNew?'Chaque mois, il suffira de toucher le bouton sur l’accueil.':'Les opérations déjà enregistrées ne changent pas.'}</p>`,async f=>{
    const a=need(f,'amount');if(!a)return;const id=c.id||uid();
    await store.put('charges',id,{id,type:c.type,...(sav?{goalId:f.goalId.value||null}:{cat:f.querySelector('[name=cat]:checked').value}),note:f.note.value.trim(),amount:a,who:me,day:Number(f.day.value),from:c.from});close();toast('Enregistré.');});
  const s=$('#skip',f);if(s)s.onclick=async()=>{try{const id=L.recId(c.id,M);if(skipped){await store.del('tx',id);close();return toast('Charge remise ce mois-ci.');}await store.put('tx',id,{id,type:c.type,...(sav?{goalId:c.goalId||null}:{cat:c.cat}),amount:0,skipped:true,date:L.dueDate(c.day,M,start()),who:me});close();toast('Ignoré pour ce mois.');}catch(e){fail(e);}};
  onDelete(f,()=>trash('charges',c));
}
function paySheet(c){
  const isNew=!c, cur=curMonth(); c??={who:me,cat:'autre',n:3};
  const f=open(`<h2>${isNew?'Payer en plusieurs fois':esc(c.note||catOf({...c,type:'expense'}).name)}</h2>
  <label><span>Nom</span><input name="label" maxlength="60" value="${esc(c.note||'')}" placeholder="Ex. Assurance voiture"></label>
  ${money('amount','Montant total',c.total,1)}
  <div class="pair"><label><span>En combien de fois ?</span><select name="n">${Array.from({length:47},(_,i)=>i+2).map(i=>`<option value="${i}" ${i===c.n?'selected':''}>${i} fois</option>`).join('')}</select></label><label><span>Premier versement</span><input type="date" name="date" value="${isNew?today():L.dueDate(c.day,c.from,start())}"></label></div>
  <div class="info"><b id="calc"></b><p id="calc2"></p></div>
  ${isNew?'<label id="al"><span>Versements déjà payés</span><select name="already"></select></label>':''}
  <label><span>Catégorie</span><select name="cat">${cats(c.cat).map(x=>`<option value="${esc(x.id)}" ${x.id===c.cat?'selected':''}>${esc(x.icon)} ${esc(x.name)}</option>`).join('')}</select></label>
  <button class="btn main">Enregistrer</button>${isNew?'':delBtn('Supprimer')+'<p class="note">Les versements déjà payés restent dans vos dépenses.</p>'}`,async f=>{
    const note=f.label.value.trim();if(!note)return toast('Donnez un nom à cette dépense.','bad');if(!need(f,'amount'))return;if(!f.date.value)return toast('Choisissez la date du premier versement.','bad');
    const id=c.id||uid(),o={...read(),id,type:'expense',cat:f.cat.value,note,who:me};
    await store.put('charges',id,o);
    for(let i=0;i<Number(f.already?.value||0);i++){const m=L.addMonth(o.from,i),k=L.recId(id,m);await store.put('tx',k,{id:k,type:'expense',cat:o.cat,note,amount:L.chargeAt(o,m).amount,who:o.who,date:L.dueDate(o.day,m,start()),at:Date.now(),photos:[]});}
    close();toast('Enregistré. Chaque versement apparaîtra sur l’accueil.');});
  const read=()=>{const total=L.parseAmount(f.amount.value)||0,n=Number(f.n.value),d=f.date.value;return {total,n,amount:Math.round(total/n),day:Number(d.slice(8)),from:L.monthOf(d,start())};};
  const calc=e=>{
    if(!f.date.value) return; const o=read(), day=m=>L.toDate(L.dueDate(o.day,m,start())).toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'});
    $('#calc',f).textContent=o.total?`${o.n} versements de ${fmt(o.amount)}`:'Indiquez le montant total';
    $('#calc2',f).textContent=`Du ${day(o.from)} au ${day(L.addMonth(o.from,o.n-1))}.`;
    if(f.already&&(!e||e.target.name==='n'||e.target.name==='date')){const past=Math.min(o.n,Math.max(0,L.monthsBetween(o.from,cur))),max=Math.min(o.n,Math.max(0,L.monthsBetween(o.from,cur)+1));
      f.already.innerHTML=Array.from({length:max+1},(_,i)=>`<option value="${i}" ${i===past?'selected':''}>${i||'Aucun'}</option>`).join('');$('#al',f).hidden=!max;}
  };
  f.oninput=calc;calc();
  onDelete(f,()=>trash('charges',c));
}
const download=file=>{const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);};
function paidSheet(p){
  const f=open(`<h2>${esc(p.name)} : payé</h2>${money('amount','Montant payé',p.target,1)}<label><span>Catégorie</span><select name="cat">${cats(p.cat).map(c=>`<option value="${esc(c.id)}" ${c.id===(p.cat||'autre')?'selected':''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}</select></label><label><span>Date</span><input type="date" name="date" value="${today()}"></label><p class="note">La somme mise de côté (${amt(p.balance)}) est utilisée en premier. Elle ne compte ni dans votre budget du mois ni dans vos plafonds.</p><button class="btn main">Enregistrer</button>`,async f=>{
    const a=need(f,'amount');if(!a)return;if(!f.date.value)return toast('Choisissez une date.','bad');const id=uid();
    const t={id,type:'expense',cat:f.cat.value,amount:a,who:me,date:f.date.value,note:p.name,at:Date.now(),photos:[],planId:p.id,planDue:p.due,covered:Math.min(a,Math.max(0,p.balance))};
    await store.put('tx',id,t);await pay(t);close();toast('Payé. Touchez la dépense pour ajouter le justificatif.');});
}
// Lecture ligne par ligne : une sauvegarde avec beaucoup de photos ne sature pas la mémoire du téléphone.
async function restoreFile(file){
  const f=open('<h2>Récupération</h2><p class="note" id="prog">Lecture…</p><button class="btn main" hidden>Fermer</button>',async()=>close()), say=t=>{const p=$('#prog',f);if(p)p.textContent=t;};
  const r=file.stream().pipeThrough(new TextDecoderStream()).getReader(), fresh=new Set(), skip=new Set();let buf='',first=true,n=0,ph=0,bad=0,oth=0;
  const one=async l=>{let x;try{x=JSON.parse(l);}catch{x=null;}
    if(first){first=false;if(x?.app!=='notre-budget'||x.v!==1)throw{user:'Ce fichier n’est pas une sauvegarde de Notre budget.'};return;}
    if(!x||typeof x.id!=='string'){bad++;return;}
    if(x.c==='settings'){const s={};for(const k of['p1','p2'])if(typeof x.d?.[k]==='string'&&!S().settings[k])s[k]=x.d[k].slice(0,20);for(const k of['goal','budget','savedStart'])if(Number.isSafeInteger(x.d?.[k])&&!S().settings[k])s[k]=x.d[k];if(x.d?.start>1&&x.d.start<=28&&!S().tx.size)s.start=Math.floor(x.d.start);if(Object.keys(s).length)await store.setSettings(s);}
    else if(x.c==='photos'){if(skip.has(x.id))return;if(!okImg(x.d)||!x.d.startsWith('data:')||!/^[\w-]{1,100}$/.test(x.id)){bad++;return;}if(fresh.has(x.id)||!(await store.getPhoto(x.id).catch(()=>null))){await store.putPhoto(x.id,x.d);say(`${++ph} photos récupérées…`);}}
    else if(['cats','goals','charges','caps','tx'].includes(x.c)&&x.d?.id===x.id&&L.validDoc(x.c,x.d)){if(store.hid&&['tx','charges'].includes(x.c)&&!mine(x.d)){for(const p of x.d.photos||[])skip.add(p);if(!S()[x.c].has(x.id))oth++;return;}if(!S()[x.c].has(x.id)){await store.put(x.c,x.id,store.hid&&['tx','charges'].includes(x.c)?{...x.d,who:me}:x.d);n++;for(const p of x.d.photos||[])fresh.add(p);if(S().trash.has(x.id))await store.del('trash',x.id);}}
    else bad++;};
  try{for(;;){const{value,done}=await r.read();if(value)buf+=value;let i;while((i=buf.indexOf('\n'))>=0){const l=buf.slice(0,i);buf=buf.slice(i+1);if(l)await one(l);}
      if(first&&buf.length>1000)throw{user:'Ce fichier n’est pas une sauvegarde de Notre budget.'};if(done){if(buf)await one(buf);break;}}
    if(first)throw{user:'Ce fichier est vide.'};
    say(`Ajouté : ${pl(n,'élément')} et ${pl(ph,'photo')}.`+(bad?` ${bad} élément${bad>1?'s':''} illisible${bad>1?'s':''} ignoré${bad>1?'s':''}.`:'')+(oth?` ${oth} élément${oth>1?'s':''} de ${who(me==='p1'?'p2':'p1')} à récupérer depuis son téléphone, avec le même fichier.`:'')+(!n&&!ph&&!bad&&!oth?' Tout était déjà là.':''));
  }catch(e){r.cancel().catch(()=>{});say((e.user||'La récupération s’est arrêtée avant la fin. Vous pouvez la relancer sans risque de doublon.'));if(!e.user)console.error(e);}
  const b=$('.btn.main',f);if(b)b.hidden=false;
}
const oneAmount=(title,text,v,save,allowNone)=>{const f=open(`<h2>${title}</h2><p class="note">${text}</p>${money('amount','Montant',v,1)}<button class="btn main">Enregistrer</button>${allowNone&&v?delBtn(allowNone):''}`,async f=>{const a=need(f,'amount');if(!a)return;await save(a);close();toast('Enregistré.');});onDelete(f,()=>save(0));};
const ACT={
  add:()=>txSheet(), close, edit:id=>{const t=S().tx.get(id.startsWith('w_')?id.slice(2):id)||S().tx.get(id);if(t)mine(t)?txSheet(t):viewSheet(t);}, done:()=>{showDone=!showDone;render();},
  month:(_,n)=>{M=L.addMonth(M,Number(n));render();}, pick:id=>{M=id;render();},
  filter:id=>{filter.type=id;render();}, cat:id=>{filter={q:'',type:'c:'+id};go('historique');}, whopaid:p=>{filter={q:'',type:'w:'+p};go('historique');},
  'new-out':()=>recSheet(), 'plan-pay':()=>paySheet(), rec:id=>{const c=S().charges.get(id);if(c)mine(c)?recSheet(c):viewCharge(c);},
  async confirm(id){const c=L.chargeAt(S().charges.get(id),M);if(!c||!mine(c))return;const k=L.recId(id,M),due=L.dueDate(c.day,M,start()),n=today();
    await store.put('tx',k,{id:k,type:c.type,...(c.type==='saving'?{goalId:c.goalId||null}:{cat:c.cat}),note:c.note||'',amount:c.amount,who:me,date:L.monthOf(n,start())===M?n:due,at:Date.now(),photos:[]});toast(c.type==='saving'?'Épargne notée.':'Payé. Pour ajouter le justificatif : « Voir », puis la ligne.');},
  'save-in':id=>saveSheet(id),'save-out':id=>txSheet(null,{type:'saving',out:true,goalId:id||null}),'goal-view':id=>goalView(id),
  'goal-edit':id=>{const g=S().goals.get(id);id?g&&goalSheet(g,g.due?'date':'month'):ACT.general();}, 'goal-paid':id=>{const p=L.plans(S(),today()).find(x=>x.id===id);if(p)paidSheet(p);}, 'goal-month':()=>goalSheet(null,'month'), 'goal-date':()=>goalSheet(null,'date'),
  'new-goal':()=>{open(`<h2>Nouvelle épargne</h2><div class="list lite"><button type="button" class="row" data-a="goal-month"><span class="em">🔁</span><span class="grow"><b>Un montant chaque mois</b><small>Ex. 500 DH pour le petit</small></span><span class="chev">›</span></button><button type="button" class="row" data-a="goal-date"><span class="em">📅</span><span class="grow"><b>Un objectif pour une date</b><small>Ex. voyage, 30 000 DH en août</small></span><span class="chev">›</span></button></div>`,async()=>{});},
  goal:()=>oneAmount('Objectif d’épargne mensuel','Le montant que vous souhaitez mettre de côté ensemble chaque mois.',S().settings.goal,a=>store.setSettings({goal:a}),'Retirer l’objectif'),
  budget:()=>{const s=L.suggestCaps(S(),today()).budget;oneAmount('Budget de dépenses du mois',s?`Vous dépensez en moyenne ${amt(s)} par mois. Fixez un peu moins pour épargner plus.`:'Le total que vous ne voulez pas dépasser, charges fixes comprises. Aucun revenu à indiquer.',S().settings.budget||s,a=>store.setSettings({budget:a}),'Retirer le budget');},
  general:()=>oneAmount('Épargne déjà constituée','Ce que vous aviez de côté avant d’utiliser l’appli, hors projets.',S().settings.savedStart,a=>store.setSettings({savedStart:a}),'Remettre à zéro'),
  cap:id=>{const s=L.suggestCaps(S(),today()).caps[id];oneAmount(`Plafond : ${esc(cat(id).name)}`,s?`Votre moyenne est d’environ ${amt(s)} par mois.`:'Montant maximum par mois.',S().caps.get(id)?.amount||s,a=>a?store.put('caps',id,{id,amount:a}):store.del('caps',id),S().caps.has(id)&&'Retirer le plafond');},
  async adopt(){const s=L.suggestCaps(S(),today()).caps;for(const c of cats())if(!c.fixed&&s[c.id]&&!S().caps.has(c.id))await store.put('caps',c.id,{id:c.id,amount:s[c.id]});toast('Plafonds activés.');},
  names(){const s=S().settings;open(`<h2>Prénoms et début du mois</h2><label><span>Première personne</span><input name="p1" maxlength="20" value="${esc(s.p1||'')}"></label><label><span>Deuxième personne</span><input name="p2" maxlength="20" value="${esc(s.p2||'')}"></label>${store.hid?'':`<fieldset class="seg"><legend>Ce téléphone est celui de</legend>${['p1','p2'].map(p=>`<label><input type="radio" name="me" value="${p}" ${me===p?'checked':''}><span>${esc(who(p))}</span></label>`).join('')}</fieldset>`}<label><span>Le mois commence le</span><select name="start">${Array.from({length:28},(_,i)=>`<option ${i+1===start()?'selected':''}>${i+1}</option>`).join('')}</select></label><p class="note">Par exemple 25 : les dépenses à partir du 25 compteront pour le mois suivant.</p><button class="btn main">Enregistrer</button>`,async f=>{if(!store.hid){me=f.me.value;localSet('pid',me);await store.setMember?.(me);}await store.setSettings({p1:f.p1.value.trim(),p2:f.p2.value.trim(),start:Number(f.start.value)});M=null;close();toast('Enregistré.');changed();});},
  editcat(id){const c=id?allCats().find(x=>x.id===id):{icon:'🏷️',name:''};const f=open(`<h2>${id?'Modifier la catégorie':'Nouvelle catégorie'}</h2><div class="pair icon"><label><span>Icône</span><input name="icon" value="${esc(c.icon)}" maxlength="8"></label><label><span>Nom</span><input name="label" maxlength="24" value="${esc(c.name)}" placeholder="Ex. Sport"></label></div><button class="btn main">${c.hidden?'Remettre dans les choix':'Enregistrer'}</button>${id&&!c.hidden?delBtn('Retirer des choix')+'<p class="note">Les dépenses déjà notées gardent cette catégorie.</p>':''}`,async f=>{const n=f.label.value.trim();if(!n)return toast('Donnez un nom à la catégorie.','bad');const i=id||uid();await store.put('cats',i,{id:i,name:n,icon:f.icon.value.trim()||'🏷️',hidden:false});close();toast('Enregistré.');});
    const b=$('[data-a=del]',f);if(b)b.dataset.msg='Catégorie retirée.';onDelete(f,async()=>{await store.put('cats',id,{id,name:c.name,icon:c.icon,hidden:true});if(S().caps.has(id))await store.del('caps',id);});},
  async restore(id){const x=S().trash.get(id);if(!x)return;
    if(x.coll==='goals')await store.put('goals',id,{...(S().goals.get(id)||x.doc),done:false});
    else{if(S()[x.coll].has(id))return toast('Déjà noté de nouveau : rien à rétablir.','warn');
      let d=x.doc;if(d.planId){const g=S().goals.get(d.planId);if(g&&!g.done&&g.due===d.planDue){d={...d,covered:Math.min(d.covered,Math.max(0,L.savings(S()).goals[g.id]))};await pay(d);}else{const{planId,planDue,covered,...r}=d;d=r;}}
      await store.put(x.coll,id,d);}
    await store.del('trash',id);toast('Rétabli.');},
  empty(){open(`<h2>Vider la corbeille ?</h2><p class="note">Ces éléments et leurs photos seront effacés pour toujours, sur les deux téléphones.</p><button class="btn main">Vider la corbeille</button>`,async()=>{await purge(true);close();toast('Corbeille vidée.');});},
  async backup(){
    const f=open('<h2>Sauvegarde</h2><p class="note" id="prog">Préparation…</p><button class="btn main" hidden>Enregistrer le fichier</button>',async()=>{
      if(store.save)await store.save(file);else if(navigator.canShare?.({files:[file]})&&matchMedia('(pointer:coarse)').matches){try{await navigator.share({files:[file]});}catch(e){if(e.name==='AbortError')return;throw e;}}else download(file);
      localSet('backup',today());close();render();toast('Sauvegarde créée.');});
    const parts=['{"app":"notre-budget","v":1}\n'],line=(c,id,d)=>parts.push(JSON.stringify({c,id,d})+'\n');let file,miss=0,n=0;
    line('settings','s',S().settings);for(const c of['cats','goals','charges','caps','tx'])for(const[id,d]of S()[c])line(c,id,d);
    const ph=[...S().tx.values()].flatMap(t=>t.photos||[]);
    for(const id of ph){if(!sheet.open)return;$('#prog',f).textContent=`Photo ${++n} sur ${ph.length}…`;let d=null;try{d=await(store.photoData||store.getPhoto)(id);}catch{}if(d){parts.push(new Blob([JSON.stringify({c:'photos',id,d})+'\n']));}else miss++;}
    file=new File(parts,`notre-budget-${today()}.txt`,{type:'text/plain'});
    $('#prog',f).textContent=`${pl(S().tx.size,'opération')} et ${pl(ph.length-miss,'photo')}, ${(Math.max(.1,file.size/1048576)).toFixed(1).replace('.',',')} Mo.`+(miss?` Attention : ${miss} photo${miss>1?'s':''} indisponible${miss>1?'s':''}. Vérifiez la connexion et recommencez.`:'');$('.btn.main',f).hidden=false;},
  pickbackup:()=>$('#bk').click(),
  async csv(){const file=new File([L.toCSV(S(),t=>catOf(t).name,who)],`budget-${today()}.csv`,{type:'text/csv'});
    if(store.save)return store.save(file);
    if(navigator.canShare?.({files:[file]})&&matchMedia('(pointer:coarse)').matches){try{await navigator.share({files:[file]});}catch(e){if(e.name!=='AbortError')throw e;}return;}
    download(file);},
  invite(){open(`<h2>Inviter votre conjoint</h2><p class="note">Sur l’autre téléphone : ouvrir l’appli, créer un compte, puis choisir « Rejoindre » et coller ce code. Il ne fonctionne qu’une fois.</p><p class="code">${esc(store.hid)}</p><button class="btn main">Envoyer le code</button>`,async()=>{if(navigator.share){try{await navigator.share({text:store.hid});}catch(e){if(e.name!=='AbortError')throw e;}}else{await navigator.clipboard.writeText(store.hid);toast('Code copié.');}});},
  async logout(){store.close();store=null;await api.logout();location.hash='';location.reload();},
};
document.addEventListener('click',e=>{
  const g=e.target.closest('[data-go]');if(g){if(g.dataset.go==='historique')filter={q:'',type:'all'};return go(g.dataset.go);}
  const b=e.target.closest('[data-a]');if(b&&ACT[b.dataset.a])Promise.resolve().then(()=>ACT[b.dataset.a](b.dataset.id,b.dataset.n)).catch(fail);
});
document.addEventListener('input',e=>{if(e.target.id==='q'){filter.q=e.target.value;render();}});
document.addEventListener('change',e=>{const x=e.target.id==='bk'&&e.target.files[0];if(x){e.target.value='';restoreFile(x).catch(fail);}});
sheet.addEventListener('close',()=>{if(sheet.open)return; /* déjà rouverte : ne pas la vider */ document.body.append($('#toast'));sheet.innerHTML='';});
addEventListener('hashchange',()=>{close();if(viewer.open)viewer.close();render();scrollTo(0,0);});
let lastDay=today();document.addEventListener('visibilitychange',()=>{if(!document.hidden&&store&&today()!==lastDay){lastDay=today();M=null;render();}});

/* ---------- Connexion (mode partagé) ---------- */
const AUTH={'auth/missing-password':'Saisissez aussi le mot de passe.','auth/missing-email':'Saisissez votre adresse e-mail.','auth/user-disabled':'Ce compte est désactivé.','auth/password-does-not-meet-requirements':'Choisissez un mot de passe plus long.','auth/invalid-credential':'E-mail ou mot de passe incorrect.','auth/email-already-in-use':'Un compte existe déjà avec cet e-mail. Choisissez « Se connecter ».','auth/weak-password':'Choisissez un mot de passe d’au moins 6 caractères.','auth/invalid-email':'Cet e-mail n’est pas valide.','auth/network-request-failed':'Pas de connexion internet.','auth/too-many-requests':'Trop d’essais. Patientez quelques minutes.','permission-denied':'Code incorrect, ou budget déjà complet.','not-found':'Code incorrect.','auth/operation-not-allowed':'La création de compte est désactivée.','auth/admin-restricted-operation':'La création de compte est désactivée.','unavailable':'Pas de connexion internet.'};
function gate(html,onSubmit){
  nav.hidden=true;view.className='gate';view.innerHTML=`<div class="brand"><img src="icon-192.png" alt=""><h1>Notre budget</h1></div><form novalidate>${html}<p class="err" role="alert"></p></form>`;
  const f=$('form',view);f.onsubmit=async e=>{e.preventDefault();const b=e.submitter||$('.btn.main',f);b.disabled=true;$('.err',f).textContent='';try{await onSubmit(f,b.value);}catch(x){console.error(x);$('.err',f).textContent=AUTH[x.code]||x.msg||'Une erreur est survenue. Réessayez.';}finally{b.disabled=false;}};
  return f;
}
function login(){
  const f=gate(`<p>Notez vos dépenses à deux et faites grandir votre épargne.</p><label><span>E-mail</span><input type="email" name="email" autocomplete="email"></label><label><span>Mot de passe</span><input type="password" name="pw" autocomplete="current-password"></label><button class="btn main" value="in">Se connecter</button><button class="btn soft" value="up">Créer un compte</button><button class="link" value="reset">Mot de passe oublié</button>`,
  async(f,v)=>{const e=f.email.value.trim();if(v==='reset'){await api.reset(e);$('.err',f).textContent='Un e-mail vous a été envoyé si ce compte existe.';}else await(v==='up'?api.signup:api.login)(e,f.pw.value);});
}
function household(){
  gate(`<h2>Créer notre budget</h2><label><span>Votre prénom</span><input name="p1" maxlength="20"></label><label><span>Prénom de votre conjoint</span><input name="p2" maxlength="20"></label><button class="btn main" value="new">Créer</button><hr><h2>Rejoindre un budget</h2><label><span>Code reçu</span><input name="code" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off"></label><button class="btn soft" value="join">Rejoindre</button><button class="link" value="out">Utiliser un autre compte</button>`,
  async(f,v)=>{if(v==='out')return api.logout();let m;
    if(v==='join'){const c=f.code.value.trim();if(!/^[A-Za-z0-9]{24}$/.test(c))throw{msg:'Ce code n’est pas complet.'};m=await api.join(user.uid,c);}
    else{if(!f.p1.value.trim()||!f.p2.value.trim())throw{msg:'Indiquez les deux prénoms.'};m=await api.create(user.uid,f.p1.value.trim(),f.p2.value.trim());}
    await enter(m);});
}
async function enter(p){
  me=p.pid;localSet('pid',me);nav.hidden=true;view.className='gate';view.innerHTML='<p>Chargement de votre budget…</p>';
  const s=api.open(p.hid,changed,p.pid);await s.loaded;store=s;render();purge().catch(console.error);
}
/* ---------- Version hébergée par Claude ---------- */
const info=(t,p)=>{nav.hidden=true;view.className='gate';view.innerHTML=`<div class="brand"><h1>Notre budget</h1></div><div class="info"><b>${t}</b><p>${p}</p></div>`;};
async function bootClaude(){
  info('Ouverture…','Chargement de votre budget.');
  const slow=setTimeout(()=>{if(!store)info('Connexion lente','Le budget n’a pas encore répondu. Il s’affichera dès que possible.');},12000);
  const s=await (await import('./claude.js')).claudeStore(changed,e=>{console.error(e?.code||e);if(store)toast('La connexion au budget est perdue. Fermez puis rouvrez l’appli.','bad');else info('Budget indisponible','Fermez puis rouvrez l’appli.');});
  if(s.denied||s.unavailable){clearTimeout(slow);return info(s.denied?'Accès limité':'Budget indisponible',s.denied?'Demandez à la personne qui a créé ce budget de vous inviter par e-mail avec le rôle « Éditeur ».':'Connectez-vous à votre compte Claude, puis rouvrez cette page.');}
  await s.loaded;clearTimeout(slow);
  const start=async pid=>{me=pid;localSet('pid',pid);store=s;render();purge().catch(console.error);};
  const known=s.uid&&s.members.get(s.uid)?.pid;
  if(s.state.settings.p1){
    if(known==='p1'||known==='p2') return start(known);
    gate(`<h2>Qui utilise ce téléphone ?</h2>${['p1','p2'].map(p=>`<button class="btn main" value="${p}">${esc(s.state.settings[p]||'Conjoint')}</button>`).join('')}`,async(f,v)=>{await s.setMember(v);await start(v);});
  }else gate('<p>Deux prénoms, et c’est prêt.</p><label><span>Votre prénom</span><input name="p1" maxlength="20"></label><label><span>Prénom de votre conjoint</span><input name="p2" maxlength="20"></label><button class="btn main">Commencer</button>',async f=>{
    const a=f.p1.value.trim(),b=f.p2.value.trim();if(!a||!b)throw{msg:'Indiquez les deux prénoms.'};await s.setSettings({p1:a,p2:b,start:1});await s.setMember('p1');await start('p1');});
}
async function boot(){
  if(window.BUDGET_CLAUDE) return bootClaude();
  if('serviceWorker'in navigator&&!DEMO&&location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(console.error);
  const cfg=window.BUDGET_CONFIG||firebaseConfig;
  if(!cfg||DEMO){store=await localStore(changed,DEMO);if(DEMO)await window.BUDGET_DEMO(store,L);render();return purge().catch(console.error);}
  api=(await import('./firebase.js')).start(cfg,{onError:fail,onUser:async u=>{
    user=u;if(!u)return login();
    try{const p=await api.profile(u.uid);p?await enter(p):household();}
    catch(e){console.error(e);gate('<p>Impossible d’ouvrir le budget sans connexion.</p><button class="btn main">Réessayer</button>',async()=>location.reload());}
  }});
}
boot().catch(e=>{console.error(e);view.innerHTML='<p class="empty">L’appli n’a pas pu démarrer. Fermez-la puis rouvrez-la.</p>';});
