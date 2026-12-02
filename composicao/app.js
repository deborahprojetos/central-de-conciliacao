(function(){
'use strict';
const $=id=>document.getElementById(id);
const KEY='cf:composicao:france:v1';
const fmt=n=>Number.isSafeInteger(n)?(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const money=n=>Number.isSafeInteger(n)?'R$ '+fmt(n):'—';
const numberPattern=/(?<![\d.,])-?\d+(?:[.,]\d{3})*,\d{2}(?!\d|\s*%)/g;
function cents(s){const v=String(s??'').trim().replace(/\s|R\$/g,'');if(!/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(v))return null;const n=Math.round(Number(v.replace(/\./g,'').replace(',','.'))*100);return Number.isSafeInteger(n)?n:null;}
function nums(s){return [...s.replace(/§(?=\d)/g,'5').matchAll(numberPattern)].map(m=>{const v=m[0],i=v.lastIndexOf(',');return cents(v.slice(0,i).replace(/,/g,'.')+v.slice(i));});}
function dateKey(d){const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d||'');if(!m)return '';const day=+m[1],month=+m[2],year=+m[3],x=new Date(Date.UTC(year,month-1,day));return x.getUTCDate()===day&&x.getUTCMonth()===month-1&&x.getUTCFullYear()===year?m[3]+'-'+m[2]:'';}
function prevMonth(m){let [y,n]=m.split('-').map(Number);return n===1?(y-1)+'-12':y+'-'+String(n-1).padStart(2,'0');}
function label(m){return m.slice(5)+'/'+m.slice(0,4);}
// A competência é exclusivamente o mês/ano da DATA BASE do cabeçalho.
// Os saldos são exclusivamente os dois valores da linha TOTAL, na ordem do relatório.
function reportReference(lines){
 const firstTitle=lines.findIndex(l=>/^\s*LC\s*POS\b/i.test(l));
 const header=lines.slice(0,firstTitle<0?lines.length:firstTitle).join('\n').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const dates=[...header.matchAll(/\bDATA[ \t]*[-–]?[ \t]*BASE[ \t]*:?[ \t]*(?:\n[ \t]*)?(\d{2}\/\d{2}\/\d{4})(?!\d)/g)].map(m=>m[1]);
 const distinct=[...new Set(dates)];
 if(distinct.length!==1||!dateKey(distinct[0]))throw Error('DATA BASE DO CABEÇALHO NÃO IDENTIFICADA COM SEGURANÇA.');
 return {date:distinct[0],month:dateKey(distinct[0])};
}
function reportTotal(lines){
 // Não procura valores em linhas de aplicações ou em outros subtotais.
 const i=lines.findLastIndex(line=>/^\s*TOTAL\b/i.test(line));
 if(i<0)return null;
 const tail=lines[i].replace(/^\s*TOTAL\b\s*:?\s*/i,'');
 let a=nums(tail);
 if(!tail&&i+1<lines.length&&/^[\d.,\s]+$/.test(lines[i+1]))a=nums(lines[i+1]);
 return a.length===2&&a.every(n=>Number.isSafeInteger(n)&&n>=0)?a:null;
}
const monthNames=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
function namedMonth(m){return monthNames[Number(m.slice(5))-1]+'/'+m.slice(0,4);}
function parse(text){
 const lines=text.replace(/\r/g,'').replace(/[|]/g,' ').split('\n').map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
 const all=lines.join('\n').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const client=all.match(/CLIENTE\s*:?\s*([^\n]+)/),document=all.match(/CNPJ\s*:?\s*(\d{2}[.\s]?\d{3}[.\s]?\d{3}[\/\s]?\d{4}[-\s]?\d{2})/); if(!client||!/\bFRANCE\b/.test(client[1])||!document)throw Error('EMPRESA / CNPJ FRANCE NÃO CONFIRMADO.'); const cnpj=document[1].replace(/\D/g,'');
 const {date,month}=reportReference(lines);
 const total=reportTotal(lines);let rows=[];
 for(const line of lines){
  if(!/^\s*LC\s*POS\b/i.test(line))continue;
  const dates=[...line.matchAll(/\d{2}\/\d{2}\/\d{4}/g)].map(x=>x[0]);
  const a=nums(line);
  if(dates.length!==2||!dateKey(dates[0])||!dateKey(dates[1])||a.length!==5||a[0]!==a[1]||a.some(x=>!Number.isSafeInteger(x)||x<0)||a[2]-a[3]!==a[4]||dateKey(dates[0])>month)throw Error('LINHA DE APLICAÇÃO INCOMPLETA OU INCONSISTENTE: '+line.slice(0,110));
  rows.push({date:dates[0],due:dates[1],principal:a[1],gross:a[2],tax:a[3],net:a[4]});
 }
 if(!total||!rows.length)throw Error('TOTAIS OU APLICAÇÕES NÃO RECONHECIDOS.');
 const sum=k=>rows.reduce((s,r)=>s+r[k],0);
 if(sum('tax')!==total[0]||sum('net')!==total[1]||sum('gross')!==total[0]+total[1])throw Error('A SOMA DOS TÍTULOS NÃO CONFERE COM O TOTAL DO PDF.');
 return {month,date,client:client[1],cnpj,tax:total[0],net:total[1],gross:total[0]+total[1],rows};
}
function parseForReview(text){
 const lines=text.replace(/\r/g,'').replace(/[|]/g,' ').split('\n').map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
 const all=lines.join('\n').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const client=all.match(/CLIENTE\s*:?\s*([^\n]+)/),doc=all.match(/CNPJ\s*:?\s*(\d{2}[.\s]?\d{3}[.\s]?\d{3}[\/\s]?\d{4}[-\s]?\d{2})/);
 const {date,month}=reportReference(lines);
 if(!client||!/\bFRANCE\b/.test(client[1])||!doc)throw Error('NÃO FOI POSSÍVEL CONFIRMAR EMPRESA, CNPJ E DATA-BASE NO PDF.');
 const total=reportTotal(lines);let rows=[],uncertain=0;
 for(const line of lines){
  if(!/^\s*LC\s*POS\b/i.test(line))continue;
  const dates=[...line.matchAll(/\d{2}\/\d{2}\/\d{4}/g)].map(x=>x[0]);
  const a=nums(line);
  if(dates.length!==2||!dateKey(dates[0])||!dateKey(dates[1])||dateKey(dates[0])>month||a.length<2||a[0]!==a[1]||a[1]<0){uncertain++;continue;}
  const good=a.length===5&&a[2]-a[3]===a[4]&&a.slice(2).every(x=>Number.isSafeInteger(x)&&x>=0);
  rows.push({date:dates[0],due:dates[1],principal:a[1],gross:good?a[2]:null,tax:good?a[3]:null,net:good?a[4]:null});
 }
 if(!rows.length)throw Error('NENHUMA APLICAÇÃO RECONHECIDA COM SEGURANÇA.');
 const application=uncertain?null:rows.filter(r=>dateKey(r.date)===month).reduce((n,r)=>n+r.principal,0);
 return {month,date,client:client[1],cnpj:doc[1].replace(/\D/g,''),tax:total?total[0]:null,net:total?total[1]:null,gross:total?total[0]+total[1]:null,rows,review:true,reviewApplication:application,uncertain};
}
function pdfLines(items){
 const groups=[];
 for(const item of items){if(!item.str.trim())continue;const x=item.transform[4],y=item.transform[5];let row=groups.find(r=>Math.abs(r.y-y)<2.0);if(!row){row={y,items:[]};groups.push(row);}row.items.push({x,text:item.str});}
 return groups.sort((a,b)=>b.y-a.y).map(r=>r.items.sort((a,b)=>a.x-b.x).map(i=>i.text).join(' ')).join('\n');
}
function cleanTable(canvas){
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,img=ctx.getImageData(0,0,w,h),d=img.data;
 const dark=new Uint8Array(w*h),remove=new Uint8Array(w*h);
 for(let i=0;i<dark.length;i++){const j=i*4;dark[i]=(d[j]*.299+d[j+1]*.587+d[j+2]*.114<180)?1:0;}
 // Remove somente segmentos horizontais e verticais longos da grade.
 const horizontal=Math.round(w*.026),vertical=Math.round(h*.020);
 for(let y=0;y<h;y++){let x=0;while(x<w){while(x<w&&!dark[y*w+x])x++;const start=x;while(x<w&&dark[y*w+x])x++;if(x-start>=horizontal)remove.fill(1,y*w+start,y*w+x);}}
 for(let x=0;x<w;x++){let y=0;while(y<h){while(y<h&&!dark[y*w+x])y++;const start=y;while(y<h&&dark[y*w+x])y++;if(y-start>=vertical)for(let k=start;k<y;k++)remove[k*w+x]=1;}}
 for(let i=0;i<dark.length;i++){const v=dark[i]&&!remove[i]?0:255;const j=i*4;d[j]=d[j+1]=d[j+2]=v;d[j+3]=255;}
 ctx.putImageData(img,0,0);
}
async function readPDF(file,progress){
 if(!window.pdfjsLib)throw Error('LEITOR PDF INDISPONÍVEL. VERIFIQUE A CONEXÃO.');
 pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 const task=pdfjsLib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false});
 let worker=null;
 try{
 const pdf=await task.promise;let pages=[];
 for(let i=1;i<=pdf.numPages;i++){progress('LENDO PÁGINA '+i+' DE '+pdf.numPages+'...');const page=await pdf.getPage(i);const tc=await page.getTextContent();pages.push({page,text:pdfLines(tc.items)});}
 let parsed;
 try{parsed=parse(pages.map(p=>p.text).join('\n'));}catch(nativeError){
 if(pages.every(p=>p.text.length>150))throw nativeError;
 if(!window.Tesseract)throw Error('OCR INDISPONÍVEL. UTILIZE PDF COM TEXTO OU INFORME O SALDO INICIAL MANUAL.');
 progress('PDF DIGITALIZADO: INICIANDO OCR LOCAL...');
 worker=await Tesseract.createWorker('eng',1,{logger:m=>{if(m.status==='recognizing text')progress('RECONHECENDO PDF DIGITALIZADO: '+Math.round(m.progress*100)+'%');}});
 await worker.setParameters({tessedit_pageseg_mode:'6'});
 const ocr=[],retry=[];
 for(const p of pages){
 if(p.text.length>150){ocr.push(p.text);continue;}
 const v=p.page.getViewport({scale:1});
 const viewport=p.page.getViewport({scale:3,rotation:(p.page.rotate+(v.height>v.width?90:0))%360});
 const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
 await p.page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
 cleanTable(canvas);
 const result=await worker.recognize(canvas);ocr.push(result.data.text);retry.push(p);canvas.width=0;canvas.height=0;
 }
 try{parsed=parse(ocr.join('\n'));}catch(firstError){
 progress('CONFERINDO CAMPOS COM UMA SEGUNDA LEITURA...');
 const second=[];
 for(const p of pages){
 if(p.text.length>150){second.push(p.text);continue;}
 const v=p.page.getViewport({scale:1});
 const viewport=p.page.getViewport({scale:4,rotation:(p.page.rotate+(v.height>v.width?90:0))%360});
 const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
 await p.page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
 cleanTable(canvas);const result=await worker.recognize(canvas);second.push(result.data.text);canvas.width=0;canvas.height=0;
 }
 try{parsed=parse(second.join('\n'));}catch(secondError){
 const candidates=[];for(const data of [ocr,second]){try{candidates.push(parseForReview(data.join('\n')));}catch(e){}}
 if(!candidates.length)throw secondError;
 candidates.sort((a,b)=>Number(b.tax!==null)-Number(a.tax!==null)||a.uncertain-b.uncertain||b.rows.length-a.rows.length);
 parsed=candidates[0];
 }
 }
 parsed.ocr=true;
 }
 parsed.file=file.name;return parsed;
 }finally{if(worker)await worker.terminate();await task.destroy();}
}
let history={};try{history=JSON.parse(localStorage.getItem(KEY)||'{}');if(!history||Array.isArray(history)||typeof history!=='object')history={};}catch(e){history={};}
let current=null,busy=false,priorCandidate=null;
function status(s,error=false){$('message').textContent=s;$('message').dataset.error=String(error);}
function write(next){localStorage.setItem(KEY,JSON.stringify(next));history=next;renderHistory();}
function baseline(){if(!current)return null;const key=prevMonth(current.month);const p=history[key]?.position;return p&&p.cnpj===current.cnpj&&p.month===key&&Number.isSafeInteger(p.gross)&&(!p.review||p.reviewConfirmed||p.priorTotalsConfirmed)?p:null;}
const keyOf=r=>[r.date,r.due,r.principal].join('|');
function movement(){
 if(!current)return {application:null,missing:[]};
 const old=baseline(),remaining=new Map();
 if(old&&Array.isArray(old.rows))old.rows.forEach(r=>{const k=keyOf(r);remaining.set(k,(remaining.get(k)||0)+1);});
 let application=0;const fresh=[];
 for(const r of current.rows){const k=keyOf(r),n=remaining.get(k)||0;if(n)remaining.set(k,n-1);if(dateKey(r.date)===current.month){application+=r.principal;fresh.push(r);}}
 const missing=[];if(old&&Array.isArray(old.rows))for(const r of old.rows){const k=keyOf(r),n=remaining.get(k)||0;if(n){missing.push(r);remaining.set(k,n-1);}}
 return {application:current.review?cents($('reviewApplication').value):application,fresh,missing};
}
function values(){
 if(!current)return null;if(current.review&&(!$('reviewConfirmed').checked||![current.tax,current.net,current.gross].every(n=>Number.isSafeInteger(n)&&n>=0)))return null;const base=baseline(),initial=base?base.gross:cents($('manualInitial').value);
 const redemption=cents($('redemption').value),tax=cents($('tax').value),application=movement().application;
 if([initial,redemption,tax,application].some(n=>!Number.isSafeInteger(n)||n<0))return null;
 const yieldValue=current.gross-initial-application+redemption+tax;if(!Number.isSafeInteger(yieldValue))return null;
 return {initial,application,redemption,tax,yieldValue,gross:current.gross};
}
function renderDetails(m){
 const body=$('titles');body.replaceChildren();
 for(const r of [...current.rows,...m.missing]){
 const absent=m.missing.includes(r),tr=document.createElement('tr');
 [r.date,r.due,fmt(r.principal),fmt(r.gross),fmt(r.tax),fmt(r.net),absent?'NÃO CONSTA NO MÊS ATUAL':dateKey(r.date)===current.month?'NOVA APLICAÇÃO':'VIGENTE'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});body.append(tr);
 }
 $('detailText').textContent=m.fresh.length+' NOVA(S) APLICAÇÃO(ÕES) | '+(baseline()&&Array.isArray(baseline().rows)&&baseline().rows.length&&!baseline().review?m.missing.length+' TÍTULO(S) AUSENTE(S) (NÃO É VALOR DE RESGATE)':'SEM CARTEIRA ANTERIOR INTEGRALMENTE VALIDADA PARA COMPARAÇÃO')+(current.review?' | LEITURA PARCIAL: TOTAIS NÃO CONFERIDOS POR TÍTULO.':' | SOMA DOS TÍTULOS CONFERIDA COM OS TOTAIS DO PDF.');
}
function setupReview(p){$('reviewPanel').hidden=!p.review;$('reviewConfirmed').checked=!!p.reviewConfirmed;$('reviewApplication').value=Number.isSafeInteger(p.reviewApplication)?fmt(p.reviewApplication):'';$('reviewTax').value=Number.isSafeInteger(p.tax)?fmt(p.tax):'';$('reviewNet').value=Number.isSafeInteger(p.net)?fmt(p.net):'';}
function render(){
 $('work').hidden=!current;if(!current)return;
 if(current.review){current.tax=cents($('reviewTax').value);current.net=cents($('reviewNet').value);current.gross=[current.tax,current.net].every(n=>Number.isSafeInteger(n)&&n>=0)?current.tax+current.net:null;current.reviewApplication=cents($('reviewApplication').value);current.reviewConfirmed=$('reviewConfirmed').checked;}
 const base=baseline(),m=movement(),v=values();
 $('period').textContent=namedMonth(current.month);
 if($('periodMeta'))$('periodMeta').textContent='DATA BASE: '+current.date+' · '+current.client;
 $('count').textContent=current.rows.length+' TÍTULOS · '+(current.ocr?'OCR':'PDF COM TEXTO');
 $('manualInitialBox').hidden=!!base;
 if($('priorButton')){
 $('priorButton').textContent='IMPORTAR PDF DE '+namedMonth(prevMonth(current.month));
 $('priorButton').disabled=busy;
 $('priorReview').hidden=!!base||!priorCandidate;
 $('confirmPrior').disabled=busy;
 $('importButton').disabled=busy;
 }
 $('manualInitialLabel').textContent='SALDO INICIAL · SALDO FINAL DE '+namedMonth(prevMonth(current.month));
 $('initial').textContent=money(base?base.gross:cents($('manualInitial').value));$('initialSource').textContent=base?'SALDO FINAL DE '+namedMonth(base.month)+' · '+(history[base.month]?.values?'HISTÓRICO':'PDF ANTERIOR'):'SALDO FINAL DE '+namedMonth(prevMonth(current.month))+' PENDENTE';
 $('application').textContent=money(m.application);$('taxEstimate').textContent=money(current.tax);$('net').textContent=money(current.net);$('gross').textContent=money(current.gross);
 $('yield').textContent=money(v?.yieldValue);$('yield').className=v?(v.yieldValue<0?'cp-negative':'cp-positive'):'';
 $('calcStatus').textContent=v?'COMPOSIÇÃO PRONTA PARA FINALIZAR.':current.review&&!current.reviewConfirmed?'CONFIRME OS DADOS DO PDF.':!base&&cents($('manualInitial').value)===null?'OBTENHA O SALDO INICIAL.':cents($('redemption').value)===null?'INFORME O RESGATE PARA CALCULAR O RENDIMENTO.':'CONFIRA OS VALORES INFORMADOS.';
 $('save').disabled=$('copyYield').disabled=$('copyAll').disabled=!v||busy;$('copyApplication').disabled=busy||(current.review&&!v);$('copyGross').disabled=busy||(current.review&&!v);
 renderDetails(m);
}
function renderHistory(){
 const body=$('history');body.replaceChildren();const months=Object.keys(history).filter(k=>history[k]?.position).sort().reverse();$('emptyHistory').hidden=!!months.length;
 for(const m of months){const rec=history[m],v=rec.values,tr=document.createElement('tr');
 const p=rec.position,prior=history[prevMonth(m)]?.position;const validPrior=prior&&prior.cnpj===p.cnpj&&Number.isSafeInteger(prior.gross)&&(!prior.review||prior.reviewConfirmed||prior.priorTotalsConfirmed);const changed=!!(v&&validPrior&&prior.gross!==v.initial);const draft=rec.draft||{};const initial=v?.initial??(validPrior?prior.gross:cents(draft.initial));const application=v?.application??(p.review?p.reviewApplication:p.rows.filter(x=>dateKey(x.date)===m).reduce((n,x)=>n+x.principal,0));const stage=changed?'REVISAR':v?'FINALIZADA':rec.positionOnly?'POSIÇÃO':p.review&&!p.reviewConfirmed?'CONFERIR':'PENDENTE';
 [namedMonth(m),fmt(initial),fmt(application),fmt(v?-v.redemption:cents(draft.redemption)===null?null:-cents(draft.redemption)),fmt(v?-v.tax:cents(draft.tax)===null?null:-cents(draft.tax)),fmt(v?.yieldValue),fmt(p.gross)].forEach(x=>{const td=document.createElement('td');td.textContent=x;tr.append(td);});const st=document.createElement('td'),tag=document.createElement('span');tag.className='cp-state';tag.dataset.stage=stage;tag.textContent=stage;st.append(tag);tr.append(st);
 const td=document.createElement('td'),b=document.createElement('button');b.textContent='ABRIR';b.disabled=busy;b.addEventListener('click',()=>{if(busy)return;priorCandidate=null;current=structuredClone(rec.position);setupReview(current);$('manualInitial').value=v?fmt(v.initial):(draft.initial||'');$('redemption').value=v?fmt(v.redemption):(draft.redemption||'');$('tax').value=v?fmt(v.tax):(draft.tax??'0,00');$('currentName').textContent=current.file||'';status(changed?'SALDO ANTERIOR ALTERADO. REVISE E FINALIZE NOVAMENTE.':v?'COMPOSIÇÃO CARREGADA.':'POSIÇÃO CARREGADA. COMPLETE A COMPOSIÇÃO.');render();});td.append(b);tr.append(td);body.append(tr);
 }
}
async function importFile(input){
 const file=input.files?.[0];if(!file||busy)return;busy=true;priorCandidate=null;$('currentPdf').disabled=true;if($('importButton'))$('importButton').disabled=true;status('ARQUIVO RECEBIDO. INICIANDO LEITURA...');render();
 try{
 const p=await readPDF(file,s=>status(s));
 current=p;if($('priorStatus'))$('priorStatus').textContent='';setupReview(p);
 const saved=history[p.month];if(saved&&saved.position.cnpj!==p.cnpj)throw Error('CNPJ DIFERENTE DA POSIÇÃO SALVA.');const same=!!(saved&&saved.position.date===p.date&&saved.position.gross===p.gross&&saved.position.tax===p.tax&&saved.position.net===p.net&&JSON.stringify(saved.position.rows)===JSON.stringify(p.rows));
 if(saved?.values){if(same){current=structuredClone(saved.position);setupReview(current);}else if(!confirm('JÁ EXISTE COMPOSIÇÃO FINALIZADA DE '+namedMonth(p.month)+'. SUBSTITUIR POR UMA NOVA POSIÇÃO PENDENTE?')){current=structuredClone(saved.position);setupReview(current);$('currentName').textContent=current.file||'';$('manualInitial').value=fmt(saved.values.initial);$('redemption').value=fmt(saved.values.redemption);$('tax').value=fmt(saved.values.tax);status('COMPOSIÇÃO ANTERIOR PRESERVADA.');return;}}
 const draft=same?saved?.draft||{}:{};
 $('currentName').textContent=current.file||p.file;$('manualInitial').value=same&&saved.values?fmt(saved.values.initial):(draft.initial||'');$('redemption').value=same&&saved.values?fmt(saved.values.redemption):(draft.redemption||'');$('tax').value=same&&saved.values?fmt(saved.values.tax):(draft.tax??'0,00');
 if(!(same&&saved?.values)){write({...history,[p.month]:{position:structuredClone(current),draft:readDraft(),savedAt:new Date().toISOString(),positionOnly:false}});}
 status(current.review&&!current.reviewConfirmed?'POSIÇÃO REGISTRADA · CONFIRME OS DADOS DO PDF.':same&&saved?.values?'COMPOSIÇÃO JÁ FINALIZADA · SEM DUPLICIDADE.':'POSIÇÃO REGISTRADA NO HISTÓRICO.');
 }catch(e){current=null;$('currentName').textContent='';status('NÃO FOI POSSÍVEL PROCESSAR: '+(e.message||e),true);}
 finally{busy=false;$('currentPdf').disabled=false;if($('importButton'))$('importButton').disabled=false;input.value='';render();renderHistory();}
}

function readDraft(){return {initial:$('manualInitial').value,redemption:$('redemption').value,tax:$('tax').value};}
function saveDraft(){if(!current||busy)return;const rec=history[current.month];if(rec?.values)return;try{write({...history,[current.month]:{...rec,position:structuredClone(current),draft:readDraft(),positionOnly:!!rec?.positionOnly,savedAt:new Date().toISOString()}});}catch(e){status('NÃO FOI POSSÍVEL SALVAR O RASCUNHO: '+e.message,true);}}
function storePrior(p){
 if(!current)throw Error('IMPORTE PRIMEIRO A POSIÇÃO DO MÊS.');
 if(p.month!==prevMonth(current.month)||p.cnpj!==current.cnpj)throw Error('O PDF DEVE SER DA MESMA EMPRESA E DO MÊS IMEDIATAMENTE ANTERIOR: '+namedMonth(prevMonth(current.month))+'.');
 if(![p.tax,p.net,p.gross].every(n=>Number.isSafeInteger(n)&&n>=0)||p.gross!==p.tax+p.net)throw Error('TOTAIS DO PDF ANTERIOR NÃO CONFIRMADOS.');
 const existing=history[p.month];
 if(existing?.values)throw Error('JÁ EXISTE UMA COMPOSIÇÃO SALVA NESTE MÊS. NÃO SERÁ SUBSTITUÍDA.');
 const next={...history,[p.month]:{position:p,savedAt:new Date().toISOString(),positionOnly:true}};
 write(next);priorCandidate=null;
 $('priorStatus').textContent='SALDO ANTERIOR OBTIDO DO PDF: '+money(p.gross);
 status('SALDO INICIAL PREENCHIDO AUTOMATICAMENTE COM O PDF DE '+namedMonth(p.month)+'.');
 render();
}
async function importPrior(input){
 const file=input.files?.[0];if(!file||busy||!current)return;
 const target=current;busy=true;priorCandidate=null;$('currentPdf').disabled=true;$('priorPdf').disabled=true;
 $('priorStatus').textContent='LENDO PDF DO MÊS ANTERIOR...';render();
 try{
 const p=await readPDF(file,msg=>{$('priorStatus').textContent=msg;});
 if(current!==target||p.month!==prevMonth(target.month)||p.cnpj!==target.cnpj)throw Error('PDF INCORRETO. SELECIONE A POSIÇÃO DA FRANCE DE '+namedMonth(prevMonth(target.month))+'.');
 if(p.review){
 priorCandidate=p;
 $('priorTax').value=Number.isSafeInteger(p.tax)?fmt(p.tax):'';
 $('priorNet').value=Number.isSafeInteger(p.net)?fmt(p.net):'';
 $('priorStatus').textContent='LEITURA PARCIAL. CONFIRA SOMENTE OS DOIS TOTAIS DO PDF ANTERIOR.';
 }else storePrior(p);
 }catch(e){$('priorStatus').textContent='NÃO FOI POSSÍVEL OBTER O SALDO: '+(e.message||e);}
 finally{busy=false;$('currentPdf').disabled=false;$('priorPdf').disabled=false;input.value='';render();renderHistory();}
}
if($('importButton')){
 $('importButton').addEventListener('click',()=>$('currentPdf').click());
 $('priorButton').addEventListener('click',()=>$('priorPdf').click());
 $('priorPdf').addEventListener('change',e=>importPrior(e.target));
 $('confirmPrior').addEventListener('click',()=>{
 if(!priorCandidate||busy)return;
 const tax=cents($('priorTax').value),net=cents($('priorNet').value);
 if([tax,net].some(n=>!Number.isSafeInteger(n)||n<0)){$('priorStatus').textContent='CONFIRA OS DOIS TOTAIS ANTES DE CONTINUAR.';return;}
 try{storePrior({...priorCandidate,tax,net,gross:tax+net,reviewConfirmed:false,priorTotalsConfirmed:true,positionOnly:true});}catch(e){$('priorStatus').textContent=e.message;}
 });
}

$('currentPdf').addEventListener('change',e=>importFile(e.target));
['manualInitial','redemption','tax'].forEach(id=>$(id).addEventListener('input',()=>{render();saveDraft();}));
['reviewApplication','reviewTax','reviewNet'].forEach(id=>$(id).addEventListener('input',()=>{$('reviewConfirmed').checked=false;render();saveDraft();}));$('reviewConfirmed').addEventListener('change',()=>{render();saveDraft();});
$('save').onclick=()=>{const v=values();if(!v||busy)return;try{
 const existing=history[current.month];if(existing?.values&&!confirm('ATUALIZAR A COMPOSIÇÃO DE '+label(current.month)+'?'))return;
 const next={...history};
 next[current.month]={position:structuredClone(current),values:v,savedAt:new Date().toISOString()};write(next);status('COMPOSIÇÃO FINALIZADA.');
 }catch(e){status('NÃO FOI POSSÍVEL SALVAR NO NAVEGADOR: '+e.message,true);}};
async function copy(t){try{await navigator.clipboard.writeText(t);status('VALOR COPIADO.');}catch(e){status('NÃO FOI POSSÍVEL COPIAR AUTOMATICAMENTE. SELECIONE O VALOR.',true);}}
$('copyApplication').onclick=()=>copy(fmt(movement().application));$('copyGross').onclick=()=>copy(fmt(current.gross));$('copyYield').onclick=()=>{const v=values();if(v)copy(fmt(v.yieldValue));};
$('copyAll').onclick=()=>{const v=values();if(v)copy(['FRANCE · SANTANDER RCI · '+label(current.month),'SALDO INICIAL: '+fmt(v.initial),'APLICAÇÃO: '+fmt(v.application),'RESGATES: '+fmt(-v.redemption),'RENDIMENTO NAT. 12002: '+fmt(v.yieldValue),'IRRF NAT. 24525: '+fmt(-v.tax),'SALDO FINAL: '+fmt(v.gross)].join('\n'));};
function company(m){$('france').setAttribute('aria-pressed',String(m==='france'));$('motors').setAttribute('aria-pressed',String(m==='motors'));$('francePanel').hidden=m!=='france';$('motorsPanel').hidden=m!=='motors';}
$('france').onclick=()=>company('france');$('motors').onclick=()=>company('motors');renderHistory();
status('CARREGUE O RELATÓRIO DO MÊS.');
})();
