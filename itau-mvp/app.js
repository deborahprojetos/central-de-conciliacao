(()=>{
'use strict';
const $=id=>document.getElementById(id),S={i:[],d:[],r:null};
const brl=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n||0);
const STATUS={
 CONCILIADO:'CONCILIADO',
 CONCILIADO_AGRUPADO:'CONCILIADO AGRUPADO',
 CONCILIADO_VALOR:'CONCILIADO VALOR',
 ANALISAR_CONCILIACAO:'ANALISAR CONCILIAÇÃO',
 NAO_ENCONTRADO:'NÃO ENCONTRADO',
 ENCONTRADO_PARCIAL:'ENCONTRADO PARCIAL'
};
const statusLabel=s=>STATUS[s]||s;
const statusClass=s=>({CONCILIADO:'ok',CONCILIADO_AGRUPADO:'ok',CONCILIADO_VALOR:'value',ANALISAR_CONCILIACAO:'review',NAO_ENCONTRADO:'bad',ENCONTRADO_PARCIAL:'partial'}[s]||'');
const analyzeBtn=$('analyze');

/* Marcação manual, independente da conciliação automática. */
const reviewStorageKey=()=> 'cf:pagamentos:dealer-manual:v1:'+
  ((window.CentralShell&&window.CentralShell.company())||'sem-empresa');
function loadManualReviews(){
  try{
    const data=JSON.parse(localStorage.getItem(reviewStorageKey())||'{}');
    return data&&typeof data==='object'&&!Array.isArray(data)?data:{};
  }catch(e){return {}}
}
const manualReviews=loadManualReviews();
let dealerReviewFilter='all';
function manualStatus(key){return manualReviews[key]==='concluido'?'concluido':'pendente'}
function saveManualStatus(key,status){
  if(!/^[a-f0-9]{16}-\d+$/.test(key)||!['concluido','pendente'].includes(status))return false;
  const old=manualReviews[key];
  if(status==='concluido')manualReviews[key]='concluido';
  else delete manualReviews[key];
  try{localStorage.setItem(reviewStorageKey(),JSON.stringify(manualReviews));return true}
  catch(e){if(old===undefined)delete manualReviews[key];else manualReviews[key]=old;return false}
}
function normalizedReviewText(v){
  return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toUpperCase();
}
function bankReviewSignature(i){
  return JSON.stringify([
    dt(i.date),normalizedReviewText(i.name||i.payee||i.bankName),
    String(i.taxId||i.document||'').replace(/\D/g,''),
    Math.round(Number(i.value||0)*100),
    normalizedReviewText(i.account),normalizedReviewText(i.history)
  ]);
}
function bankReviewHash(s){
  let h=14695981039346656037n;
  for(let i=0;i<s.length;i++){
    h^=BigInt(s.charCodeAt(i));
    h=BigInt.asUintN(64,h*1099511628211n);
  }
  return h.toString(16).padStart(16,'0');
}
function buildBankReviewKeys(items){
  const occurrence=new Map(),keys=new Map();
  items.slice().sort((a,b)=>(a.itau[0]?._order??0)-(b.itau[0]?._order??0)).forEach(x=>{
    const sig=bankReviewSignature(x.itau[0]);
    const n=(occurrence.get(sig)||0)+1;
    occurrence.set(sig,n);
    keys.set(x,bankReviewHash(sig)+'-'+n);
  });
  return keys;
}
function manualDealerSelect(x,key){
  const status=manualStatus(key),i=x.itau[0]||{};
  return '<select class="manual-dealer-select is-'+status+'" data-review-key="'+esc(key)+
    '" aria-label="Situação no Dealer para '+esc(i.name||i.payee||'pagamento')+' de '+brl(i.value)+'">'+
    '<option value="pendente"'+(status==='pendente'?' selected':'')+'>Pendente</option>'+
    '<option value="concluido"'+(status==='concluido'?' selected':'')+'>Concluído</option></select>';
}
function manualDealerToolbar(total,shown,pending,completed){
  const options=[['all','Todos',total],['pendente','Pendentes',pending],['concluido','Concluídos',completed]];
  return '<div class="manual-review-tools">'+
    '<label class="manual-filter-label">Filtrar registro no Dealer <select id="dealerReviewFilter" aria-label="Filtrar situação manual no Dealer">'+
    options.map(o=>'<option value="'+o[0]+'"'+(dealerReviewFilter===o[0]?' selected':'')+'>'+o[1]+' ('+o[2]+')</option>').join('')+
    '</select></label><span class="manual-review-count">'+shown+' de '+total+' exibidos</span></div>';
}


function updateAnalyzeState(){
  analyzeBtn.disabled=!(S.i.length>0 && S.d.length>0);
  if(analyzeBtn.disabled && !S.i.length && !S.d.length) $('message').textContent='';
}
function dms(v){if(typeof v==='number')return Number.isFinite(v)?v:NaN;let s=String(v??'').replace(/R\$/gi,'').replace(/\s/g,'').trim();if(!s)return NaN;const paren=/^\(.*\)$/.test(s);s=s.replace(/[()]/g,'');let sign=1;if(s.startsWith('-')){sign=-1;s=s.slice(1)}else if(s.startsWith('+'))s=s.slice(1);if(/\d{1,3}(\.\d{3})*,\d+$/.test(s)||/^\d+,\d+$/.test(s))s=s.replace(/\./g,'').replace(',','.');else if(/^\d{1,3}(,\d{3})*\.\d+$/.test(s))s=s.replace(/,/g,'');else if(/^\d+(?:\.\d+)?$/.test(s)){}else return NaN;const n=Number(s);return Number.isFinite(n)?(paren?-1:sign)*n:NaN}
function dm(v){const n=dms(v);return Number.isFinite(n)?Math.abs(n):NaN}
function dt(v){if(v instanceof Date&&!isNaN(v))return String(v.getDate()).padStart(2,'0')+'/'+String(v.getMonth()+1).padStart(2,'0')+'/'+v.getFullYear();let s=String(v??'').trim(),m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);if(m)return `${m[3].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[1]}`;m=s.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);return m?`${m[1].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[3]}`:''}
function parseI(text){
 const raw=String(text||'').replace(/\r/g,'').split('\n').map(x=>x.trim()).filter(Boolean);
 const lines=[];
 // Algumas colagens do Excel quebram a célula do valor para a linha seguinte.
 for(const line of raw){
   if(/^[-−]\s*(?:R\$\s*)?[\d.,]+$/.test(line) && lines.length && /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\s*$|\d{14}\s*$/.test(lines[lines.length-1])) lines[lines.length-1]+=' '+line;
   else lines.push(line);
 }
 const out=[];
 lines.forEach((line,n)=>{
   const c=(line.includes('\t')?line.split('\t'):line.includes('|')?line.split('|'):line.includes(';')?line.split(';'):[line]).map(x=>String(x??'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim()).filter(Boolean);
   const whole=c.join(' ');
   const tax=whole.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{14}\b|\b\d{11}\b/);
   const taxId=tax?tax[0].replace(/\D/g,''):'';
   const valueMatch=whole.replace(/−/g,'-').match(/(?:^|\s|[|;])(-(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})*|\d+)(?:,\d{1,2})?)(?=\s|$|[|;])/g);
   const lastNegative=valueMatch?.at(-1)?.trim();
   const signedValue=lastNegative?dms(lastNegative):NaN;
   // Mantém também o formato original com data, histórico e colunas completas.
   const date=c.map(dt).find(Boolean)||'';
   const history=c.length>1&&date?c[1]:'';
   const h=history.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
   if(/recebimento|entrada pix|deposito|boleto recebido|cielo/.test(h))return;
   if(!Number.isFinite(signedValue)||signedValue>=0)return;
   let name='';
   if(date && c.length>=4)name=c[3];
   else if(tax)name=whole.slice(0,whole.indexOf(tax[0])).replace(/^\s*\|?\s*/,'').trim();
   else name=whole.slice(0,whole.indexOf(lastNegative)).trim();
   name=name.replace(/\s*[|;]\s*$/,'').trim();
   if(!name||/^(data|historico|histórico|valor|favorecido|raz[aã]o social)$/i.test(name))return;
   out.push({id:'I'+n,name,payee:name,value:Math.abs(signedValue),date,history,account:c[2]||'',taxId,document:taxId,bankName:name,rawText:c.join(' | '),originalColumns:c,original:line,signedValue});
 });
 if(!out.length)throw Error('Não consegui identificar pagamentos negativos. Cole as linhas com favorecido, CPF/CNPJ e valor.');
 return out;
}

function mapD(rows){
 const h=(rows[0]||[]).map(x=>String(x??'').trim());
 const norm=x=>String(x??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim();
 const hn=h.map(norm);
 // IMPORTANTE: procurar primeiro os nomes exatos e específicos. Nunca usar apenas
 // "Nome" ou "Data" por substring, pois isso fazia TituloEmpresaNome ser lido
 // no lugar de TituloPessoaNome e TituloDataVencto no lugar de TitDataMov.
 const exact=(names)=>{
   for(const n of names){const idx=hn.indexOf(norm(n));if(idx>=0)return idx;}
   return -1;
 };
 const specificIncludes=(parts)=>{
   for(const part of parts){const np=norm(part);const idx=hn.findIndex(x=>x.includes(np));if(idx>=0)return idx;}
   return -1;
 };
 let a=exact(['TituloPessoaNome','Pessoa Nome','Fornecedor','Beneficiario','Sacado']);
 if(a<0)a=specificIncludes(['titulo pessoa nome','pessoa nome']);
 if(a<0)a=exact(['Nome']);
 let b=exact(['TituloValor','Valor Titulo','Valor']);
 if(b<0)b=specificIncludes(['titulo valor']);
 let c=exact(['TitDataMov','Data Movimento','Dt Movimento']);
 if(c<0)c=specificIncludes(['tit data mov','data movimento']);
 let cash=exact(['TitMovDataCaixa','Data Caixa','Dt Caixa']);
 if(cash<0)cash=specificIncludes(['tit mov data caixa','data caixa']);
 let d=exact(['TituloNumeroParcela','Nº - Parcela','Numero Parcela','Nº Parcela']);
 if(d<0)d=specificIncludes(['titulo numero parcela','numero parcela']);
 let cd=exact(['TituloCDDescr','CD Descr','Tipo Movimento']);
 if(cd<0)cd=specificIncludes(['titulo cd descr']);
 let hist=exact(['TituloHistorico','Histórico','Historico']);
 if(hist<0)hist=specificIncludes(['titulo historico']);
 let mult=exact(['TituloMultiplicador','Multiplicador']);
 if(mult<0)mult=specificIncludes(['titulo multiplicador']);
 let personCode=exact(['TituloPessoaCod','Pessoa Cod','Codigo Pessoa']);
 let titleCode=exact(['TituloCodigo','Título','Titulo Cod']);
 if(a<0||b<0) throw Error('Não encontrei TituloPessoaNome e TituloValor no Excel do Dealer.');
 return rows.slice(1).map((r,i)=>{
   const name=String(r[a]??'').trim(),value=dm(r[b]),movementDate=c>=0?dt(r[c]):'',cashDate=cash>=0?dt(r[cash]):'';
   const cdText=cd>=0?String(r[cd]??''):'',histText=hist>=0?String(r[hist]??''):'';
   const classText=(cdText+' '+histText).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
   const multiplier=mult>=0?dms(r[mult]):NaN;
   if((cdText||histText) && /recebimento de titulo/.test(classText))return null;
   if(cdText && !/pagamento de titulos/.test(classText))return null;
   if(Number.isFinite(multiplier) && multiplier>0)return null;
   const parcel=d>=0?String(r[d]??''):'';
   const note=titleCode>=0?String(r[titleCode]??'').trim():parcel.split(/[\/-]/)[0].replace(/\D/g,'');
   return {id:'D'+i,name,value,date:movementDate||cashDate,movementDate,cashDate,title:parcel,parcel,note,personCode:personCode>=0?String(r[personCode]??''):'',history:histText,cdDescr:cdText};
 }).filter(x=>x&&x.name&&Number.isFinite(x.value)&&x.value>0)
}
function esc(v){return String(v??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]))}
function partyName(x){return x?.name||x?.payee||'—'}
function sideSummary(items,side){
 if(!items.length)return '—';
 const first=partyName(items[0]);
 if(items.length===1)return esc(first);
 const noun=side==='I'?'pagamentos':'lançamentos';
 return `<strong>${esc(first)}</strong><small>${items.length} ${noun} agrupados</small>`;
}
function groupNote(x){
 if(x.status!=='CONCILIADO_AGRUPADO')return '';
 const ni=x.itau.length,nd=x.dealer.length;
 if(ni===1&&nd>1)return `Agrupou ${nd} lançamentos do Dealer · 1×${nd}`;
 if(ni>1&&nd===1)return `Agrupou ${ni} pagamentos do Itaú · ${ni}×1`;
 return `Agrupou ${ni} Itaú × ${nd} Dealer`;
}
function statusCell(x){
 const title=esc(x.reason||x.type||'');
 const note=groupNote(x);
 return `<strong title="${title}">${statusLabel(x.status)}</strong>${note?`<small>${esc(note)}</small>`:''}`;
}
let pgTab='';
function pgNorm(v){return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();}
function renderReadableAnalysis(r){
 const all=r.all.filter(x=>x.itau.length);
 const confirmed=all.filter(x=>['CONCILIADO','CONCILIADO_AGRUPADO'].includes(x.status));
 const review=all.filter(x=>['ANALISAR_CONCILIACAO','CONCILIADO_VALOR','ENCONTRADO_PARCIAL'].includes(x.status));
 const missing=all.filter(x=>x.status==='NAO_ENCONTRADO');
 const reviewKeys=buildBankReviewKeys(all);
 const manualFor=x=>manualStatus(reviewKeys.get(x));
 const completedCount=missing.filter(x=>manualFor(x)==='concluido').length;
 const pendingCount=missing.length-completedCount;
 const dealerOnly=r.all.filter(x=>!x.itau.length&&x.dealer.length).flatMap(x=>x.dealer);
 const iv=x=>x.itau.reduce((s,i)=>s+i.value,0), dv=x=>x.dealer.reduce((s,d)=>s+d.value,0);
 const sum=(l,f)=>l.reduce((s,x)=>s+f(x),0);
 const refs=x=>x.dealer.map(d=>`${d.parcel||d.title||d.note||d.id} · ${brl(d.value)}`).join(' + ');
 const names=x=>[...new Set(x.dealer.map(d=>d.name||d.payee).filter(Boolean))].join(' + ');
 const tabs=[
  {id:'missing',label:'Sem correspondência no Dealer',items:missing,value:sum(missing,iv),sub:missing.length?`${pendingCount} pendente${pendingCount===1?'':'s'} · ${completedCount} concluído${completedCount===1?'':'s'}`:'Nenhum pagamento',tone:'bad'},
  {id:'review',label:'Revisar vínculo',items:review,value:sum(review,iv),sub:'Valor encontrado, nome ou composição a conferir',tone:'warn'},
  {id:'confirmed',label:'Conciliados',items:confirmed,value:sum(confirmed,iv),sub:`${confirmed.filter(x=>x.dealer.length>1).length} agrupados`,tone:'ok'},
  {id:'dealer',label:'Só no Dealer',items:dealerOnly,value:sum(dealerOnly,d=>d.value),sub:'Títulos sem pagamento no extrato',tone:'muted'}
 ];
 if(!tabs.some(t=>t.id===pgTab)&&pgTab!=='tech')pgTab=(tabs.find(t=>t.items.length)||tabs[2]).id;
 $('pgTabs').innerHTML=tabs.map(t=>`<button type="button" id="pg-tab-${t.id}" role="tab" class="pg-tab tone-${t.tone}${pgTab===t.id?' is-on':''}" data-tab="${t.id}" tabindex="${pgTab===t.id?0:-1}" aria-controls="pgPanel" aria-selected="${pgTab===t.id}"><span class="pg-tab-label">${esc(t.label)}</span><span class="pg-tab-count">${t.items.length}</span></button>`).join('')+
  `<button type="button" id="pg-tab-tech" role="tab" class="pg-tab pg-tab-tech${pgTab==='tech'?' is-on':''}" data-tab="tech" tabindex="${pgTab==='tech'?0:-1}" aria-controls="pgPanel" aria-selected="${pgTab==='tech'}"><span class="pg-tab-label">Tabela completa</span></button>`;
 $('pgPanel').setAttribute('aria-labelledby','pg-tab-'+pgTab);
 const tech=pgTab==='tech';
 $('pgSummary').hidden=tech;
 if(!tech){
  const active=tabs.find(t=>t.id===pgTab);
  $('pgSummary').innerHTML=`<div class="pg-summary-main"><span>Total nesta situação</span><strong>${brl(active.value)}</strong></div><span class="pg-summary-sub">${esc(active.sub)}</span>`;
 }else $('pgSummary').innerHTML='';
 $('techPanel').hidden=!tech; $('analysisSections').hidden=tech; $('pgToolbar').hidden=tech;
 $('pgCaveat').textContent=pgTab==='missing'?'Pendente/Concluído é uma marcação manual salva neste navegador. Não altera a conciliação automática nem faz baixa no Dealer.':
  pgTab==='review'?'“Revisar” é uma sugestão: o valor bate, mas o favorecido ou a composição não confirmam o vínculo sozinhos. O CNPJ vem do Itaú e não existe no Dealer.':'';
 if(tech){$('pgFilterSlot').innerHTML='';return;}
 const q=pgNorm($('pgSearch').value.trim());
 const hay=x=>pgTab==='dealer'?pgNorm([x.name,x.parcel,x.title,x.note,brl(x.value)].join(' ')):pgNorm([...x.itau.map(i=>[i.name,i.payee,i.taxId,brl(i.value)].join(' ')),...x.dealer.map(d=>[d.name,d.parcel,d.title,d.note,brl(d.value)].join(' '))].join(' '));
 const tab=tabs.find(t=>t.id===pgTab);
 let items=tab.items.filter(x=>!q||hay(x).includes(q));
 if(pgTab==='missing'){
  items=items.filter(x=>dealerReviewFilter==='all'||manualFor(x)===dealerReviewFilter);
  const opts=[['all','Todos',missing.length],['pendente','Pendentes',pendingCount],['concluido','Concluídos',completedCount]];
  $('pgFilterSlot').innerHTML=`<span class="pg-seg" role="group" aria-label="Situação no Dealer">${opts.map(o=>`<button type="button" data-review-filter="${o[0]}" class="${dealerReviewFilter===o[0]?'is-on':''}">${o[1]} <b>${o[2]}</b></button>`).join('')}</span>`;
 } else $('pgFilterSlot').innerHTML='';
 const reasonOf=x=>{
  if(pgTab==='confirmed')return x.dealer.length>1?`Soma de ${x.dealer.length} títulos fecha o pagamento`:'Favorecido e valor compatíveis';
  if(x.status==='CONCILIADO_VALOR')return 'Valor igual; o nome do favorecido não confirma o vínculo';
  if(x.status==='ENCONTRADO_PARCIAL')return `Diferença de ${brl(iv(x)-dv(x))}; conferir antes de conciliar`;
  return x.reason||'Sem correspondência segura no Dealer';
 };
 const fmtDoc=v=>{const d=String(v||'').replace(/\D/g,'');return d.length===14?d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'):d.length===11?d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4'):String(v||'');};
 const bankCell=x=>`<strong>${esc(x.itau.map(i=>i.name||i.payee).join(' + '))}</strong>${x.itau[0]?.taxId?`<small>${esc(fmtDoc(x.itau[0].taxId))}</small>`:''}`;
 const dealerCell=x=>x.dealer.length?`<span class="pg-dealer">${esc(names(x))}</span><small>${esc(refs(x))}</small>`:'<span class="muted">—</span>';
 let head,body,foot;
 if(pgTab==='dealer'){
  head='<tr><th>Credor</th><th>Título</th><th class="num">Valor</th></tr>';
  body=items.map(d=>`<tr><td><strong>${esc(d.name)}</strong></td><td>${esc(d.parcel||d.title||d.note||d.id)}</td><td class="num">${brl(d.value)}</td></tr>`).join('');
  foot=`<tr><td>Total · ${items.length}</td><td></td><td class="num">${brl(sum(items,d=>d.value))}</td></tr>`;
 }else{
  const third=pgTab==='missing'?'Situação no Dealer':'Título(s) no Dealer';
  head=`<tr><th class="c-bank">Pagamento no Itaú</th><th class="num c-val">Valor Itaú</th><th class="c-dealer">${third}</th><th class="c-why">Motivo</th></tr>`;
  body=items.map(x=>`<tr><td>${bankCell(x)}</td><td class="num">${brl(iv(x))}${pgTab!=='missing'&&Math.abs(iv(x)-dv(x))>.01?`<small class="pg-diff">Dealer ${brl(dv(x))}</small>`:''}</td><td>${pgTab==='missing'?manualDealerSelect(x,reviewKeys.get(x)):dealerCell(x)}</td><td class="pg-why">${esc(reasonOf(x))}</td></tr>`).join('');
  foot=`<tr><td>Total · ${items.length}</td><td class="num">${brl(sum(items,iv))}</td><td>${pgTab==='missing'?'':brl(sum(items,dv))}</td><td></td></tr>`;
 }
 $('pgCount').textContent=items.length===tab.items.length?`${items.length} ${items.length===1?'linha':'linhas'}`:`${items.length} de ${tab.items.length}`;
 $('analysisSections').innerHTML=`<div class="pg-table-wrap"><table class="pg-table pg-${pgTab}"><thead>${head}</thead><tbody>${body||`<tr><td colspan="4" class="pg-empty">${q?'Nada encontrado para a busca.':'Nenhum item nesta situação.'}</td></tr>`}</tbody>${items.length?`<tfoot>${foot}</tfoot>`:''}</table></div>`;
}
function render(){
 let r=S.r;if(!r)return;$('results').classList.remove('hidden');renderReadableAnalysis(r);
 $('ki').textContent=r.totals.itauCount;$('kiv').textContent=brl(r.totals.itauValue);$('kde').textContent=r.totals.dealerCount;$('kdev').textContent=brl(r.totals.dealerValue);
 const closed=r.conciliado.length+r.agrupado.length;
 const pending=r.analisar.length+r.parcial.length+r.naoEncontrado.length;
 $('ko').textContent=closed;$('kd').textContent=pending;
 $('km').textContent=`${r.parcial.length} parciais · ${r.analisar.length} analisar · ${r.naoEncontrado.length} não encontrados`;
 let q=$('search').value.toUpperCase();
 const selectedStatus=$('statusFilter').value;
 const statusOrder={CONCILIADO:0,CONCILIADO_AGRUPADO:1,CONCILIADO_VALOR:2,ANALISAR_CONCILIACAO:3,ENCONTRADO_PARCIAL:4,NAO_ENCONTRADO:5};
 let rows=r.all.filter(x=>{
   if(selectedStatus && x.status!==selectedStatus)return false;
   return !q||[...x.itau,...x.dealer].some(y=>((y.name||y.payee||'')+' '+(y.title||y.note||'')+' '+(y.document||y.taxId||'')).toUpperCase().includes(q));
 }).sort((a,b)=>(statusOrder[a.status]??99)-(statusOrder[b.status]??99) || ((a.raw?._order??a.itau?.[0]?._order??999999)-(b.raw?._order??b.itau?.[0]?._order??999999)));
 $('body').innerHTML=rows.map(x=>{
   const i=x.itau.length?x.itau[0]:null,d=x.dealer.length?x.dealer[0]:null;
   const iv=x.itau.reduce((s,a)=>s+a.value,0),dv=x.dealer.reduce((s,a)=>s+a.value,0),diff=iv-dv;
   const itauLabel=sideSummary(x.itau,'I');
   const dealerLabel=sideSummary(x.dealer,'D');
   const history=i?.history?`<small>${esc(i.history)}</small>`:'';
   return `<tr>
    <td>${esc(i?.date||d?.date||d?.movementDate||d?.cashDate||'')}</td>
    <td>${x.itau.length===1?`<strong>${itauLabel}</strong>`:itauLabel}${history}</td>
    <td>${x.dealer.length===1?`<strong>${dealerLabel}</strong>`:dealerLabel}</td>
    <td>${brl(iv)}</td><td>${brl(dv)}</td>
    <td class="${Math.abs(diff)>.01?'bad':'ok'}">${brl(diff)}</td>
    <td class="${statusClass(x.status)} status-cell">${statusCell(x)}</td>
   </tr>`}).join('');
 $('rowCount').textContent=(rows.length===r.all.length)?`${rows.length} conciliações/ocorrências`:`${rows.length} de ${r.all.length} conciliações/ocorrências`;
}
function parseDealerTextInput(){
 let lines=$('dealerText').value.split(/\r?\n/).filter(Boolean),out=[];
 lines.forEach((l,i)=>{let c=l.includes('\t')?l.split('\t'):l.split('|'),dates=c.map(dt).filter(Boolean),nums=c.map(dm).filter(x=>Number.isFinite(x)&&x!==0);if(dates.length&&nums.length){const name=c.find(x=>!dt(x)&&!Number.isFinite(dm(x)))||l;out.push({id:'DT'+i,name,value:nums[nums.length-1],date:dates[0]})}});
 return out;
}
$('itauText').oninput=()=>{try{S.i=parseI($('itauText').value);$('itauStatus').textContent=`${S.i.length} pagamentos reconhecidos · ${brl(S.i.reduce((s,x)=>s+x.value,0))}`}catch(e){S.i=[];$('itauStatus').textContent=$('itauText').value.trim()?e.message:'Aguardando dados.'}S.r=null;$('results').classList.add('hidden');updateAnalyzeState()};
$('dealerFile').onchange=async e=>{let f=e.target.files[0],label=$('dealerFileLabel'),labelText=$('dealerFileLabelText'),info=$('dealerFileInfo'),fileName=$('dealerFileName'),fileMeta=$('dealerFileMeta');if(!f){S.d=[];label.classList.remove('loaded');labelText.textContent='Selecionar Excel do Dealer';info.classList.add('hidden');updateAnalyzeState();return}label.classList.remove('loaded');labelText.textContent='Lendo Excel...';info.classList.add('hidden');try{let wb=XLSX.read(await f.arrayBuffer(),{type:'array',cellDates:true}),rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});S.d=mapD(rows);const total=brl(S.d.reduce((s,x)=>s+x.value,0));$('dealerStatus').textContent=`${S.d.length} movimentos reconhecidos · ${total}`;label.classList.add('loaded');labelText.textContent='✓ Excel carregado';fileName.textContent=f.name;fileMeta.textContent=`${S.d.length} movimentos reconhecidos · ${total}`;info.classList.remove('hidden')}catch(err){S.d=[];label.classList.remove('loaded');labelText.textContent='Selecionar Excel do Dealer';fileName.textContent=f.name;fileMeta.textContent='Não foi possível carregar este arquivo.';info.classList.remove('hidden');$('dealerStatus').textContent=err.message||'Não foi possível ler o Excel do Dealer.'}S.r=null;$('results').classList.add('hidden');updateAnalyzeState()};
$('dealerText').oninput=()=>{S.d=parseDealerTextInput();$('dealerStatus').textContent=S.d.length?`${S.d.length} movimentos reconhecidos`:'Aguardando Excel ou dados do Dealer.';S.r=null;$('results').classList.add('hidden');updateAnalyzeState()};
$('clear').onclick=()=>{$('itauText').value='';S.i=[];$('dealerText').value='';S.d=[];S.r=null;$('dealerFile').value='';$('dealerFileLabel').classList.remove('loaded');$('dealerFileLabelText').textContent='Selecionar Excel do Dealer';$('dealerFileInfo').classList.add('hidden');$('dealerFileName').textContent='Excel carregado';$('dealerFileMeta').textContent='Arquivo pronto para leitura.';$('itauStatus').textContent='Aguardando dados.';$('dealerStatus').textContent='Aguardando dados.';$('results').classList.add('hidden');$('processBox').classList.add('hidden');$('message').textContent='';$('message').className='';$('search').value='';$('statusFilter').value='';updateAnalyzeState()};
$('analyze').onclick=async()=>{
 if(!S.i.length||!S.d.length){updateAnalyzeState();return;}
 const btn=$('analyze'),box=$('processBox'),title=$('processTitle'),detailBox=$('processDetail'),set=(t,d,cls='')=>{box.className='process-box '+cls;title.textContent=t;detailBox.textContent=d};
 btn.disabled=true;box.classList.remove('hidden');$('message').textContent='';
 try{
  set('Validando dados','Conferindo pagamentos do Itaú e movimentos do Dealer...');await new Promise(r=>setTimeout(r,40));
  set('Processando conciliação',`${S.i.length} pagamentos × ${S.d.length} movimentos. Testando correspondências e agrupamentos...`);await new Promise(r=>setTimeout(r,40));
  S.r=IntelligentReconciler.reconcile(S.i,S.d,{tolerance:.011,maxGroup:20,maxSubset:12});
  $('message').className='';$('message').textContent='';render();box.classList.add('hidden');
 }catch(e){$('message').className='error';$('message').textContent=e.message;box.classList.add('hidden')}finally{updateAnalyzeState()}
};
$('results').addEventListener('change',e=>{
 const el=e.target;
 if(el.id==='dealerReviewFilter'){
  dealerReviewFilter=el.value;
  if(S.r)renderReadableAnalysis(S.r);
  return;
 }
 if(!el.matches('.manual-dealer-select'))return;
 const key=el.getAttribute('data-review-key'),old=manualStatus(key);
 if(!saveManualStatus(key,el.value)){
  el.value=old;
  $('message').className='error';
  $('message').textContent='Não foi possível salvar a situação. Verifique o armazenamento do navegador.';
  return;
 }
 if(S.r)renderReadableAnalysis(S.r);
});
function activatePgTab(id){
 if(!S.r)return;
 pgTab=id;
 renderReadableAnalysis(S.r);
 const selected=$('pgTabs').querySelector('[data-tab="'+id+'"]');
 if(selected){selected.focus();selected.scrollIntoView({block:'nearest',inline:'nearest'});}
}
$('pgTabs').addEventListener('click',e=>{
 const b=e.target.closest('[data-tab]');
 if(b&&$('pgTabs').contains(b))activatePgTab(b.getAttribute('data-tab'));
});
$('pgTabs').addEventListener('keydown',e=>{
 if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
 const buttons=Array.from($('pgTabs').querySelectorAll('[role="tab"]'));
 const current=e.target.closest('[role="tab"]'),idx=buttons.indexOf(current);
 if(idx<0)return;
 e.preventDefault();
 let next=idx;
 if(e.key==='Home')next=0;
 else if(e.key==='End')next=buttons.length-1;
 else next=(idx+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
 activatePgTab(buttons[next].getAttribute('data-tab'));
});
$('pgToolbar').addEventListener('click',e=>{const b=e.target.closest('[data-review-filter]');if(!b||!S.r)return;dealerReviewFilter=b.getAttribute('data-review-filter');renderReadableAnalysis(S.r);});
$('pgSearch').addEventListener('input',()=>{if(S.r)renderReadableAnalysis(S.r);});
$('search').oninput=render;
$('statusFilter').onchange=render;
$('clearFilters').onclick=()=>{$('search').value='';$('statusFilter').value='';render()};
// Exposto apenas para validação técnica/regressão do parser.
window.MVPParsers={parseItauText:parseI,mapDealerRows:mapD};
// V48.12: carga automática pela pasta (extrato da empresa × TOTAIS PAGOS), mesma conciliação.
window.MVPAuto={
 load:(itau,dealer,info)=>{S.i=itau||[];S.d=dealer||[];S.r=null;
  $('itauStatus').textContent=`${S.i.length} pagamentos do extrato · ${brl(S.i.reduce((s,x)=>s+x.value,0))}`+(info&&info.itau?` · ${info.itau}`:'');
  $('dealerStatus').textContent=`${S.d.length} títulos do Dealer · ${brl(S.d.reduce((s,x)=>s+x.value,0))}`+(info&&info.dealer?` · ${info.dealer}`:'');
  $('results').classList.add('hidden');updateAnalyzeState();},
 analyze:()=>{if(S.i.length&&S.d.length)return $('analyze').onclick();},
 mapDealer:mapD
};
updateAnalyzeState();
})();
