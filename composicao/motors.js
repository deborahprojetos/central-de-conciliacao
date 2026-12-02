(function(){
'use strict';
const $=id=>document.getElementById(id), KEY='cf:composicao:motors:v1';
const fmt=n=>Number.isSafeInteger(n)?(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const money=n=>Number.isSafeInteger(n)?'R$ '+fmt(n):'—';
const monthLabel=m=>m.slice(5)+'/'+m.slice(0,4);
function br(s){s=String(s??'').trim();if(!/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(s))return null;const n=Math.round(Number(s.replace(/\./g,'').replace(',','.'))*100);return Number.isSafeInteger(n)?n:null;}
function us(s){if(!/^(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$/.test(s))return null;return Math.round(Number(s.replace(/,/g,''))*100);}
function dateKey(s){const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);if(!m)return null;const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));return d.getUTCDate()===+m[1]&&d.getUTCMonth()===+m[2]-1?m[3]+'-'+m[2]+'-'+m[1]:null;}
function numericCells(tokens,allowRepair){
 if(tokens.length!==5)throw Error('COLUNAS DA POSIÇÃO ATUALIZADA NÃO IDENTIFICADAS.');
 const a=tokens.map(v=>{const n=us(v);if(n!==null)return n;if(/^\d{3,12}$/.test(v))return Number(v);return null;});
 if(a.some(n=>!Number.isSafeInteger(n)||n<0)||a[1]-a[2]-a[3]!==a[4])throw Error('VALORES DA POSIÇÃO NÃO CONFEREM: '+tokens.join(' '));
 return a;
}
function parse(text,expectedRows){
 const t=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const dates=[...new Set([...t.matchAll(/PORTFOLIO\s+DE\s+LETRA\s+DE\s+CAMBIO\s+EM\s+(\d{2}\/\d{2}\/\d{4})/g)].map(m=>m[1]))];
 if(dates.length!==1||!dateKey(dates[0]))throw Error('DATA DO PORTFÓLIO NÃO IDENTIFICADA COM SEGURANÇA.');
 if(!/NASA\s+MOTORS\s+LTDA/.test(t)||!t.replace(/\D/g,'').includes('26452796000107'))throw Error('RELATÓRIO NÃO IDENTIFICADO COMO NASA MOTORS.');
 const date=dates[0],day=dateKey(date),month=day.slice(0,7),rows=[],totals=[];
 for(const line of t.split(/\r?\n/)){
 const l=line.trim().replace(/[|:;]/g,' ').replace(/\s+/g,' ');
 if(/^TOTAL\b/.test(l)){
 const v=l.replace(/^TOTAL\s*/,'').split(' ').filter(Boolean);totals.push(numericCells(v,false));continue;}
 const m=l.match(/^(\d{10,16})\s+(\d{2}\/?\d{2}\/\d{4})\s+(.+)$/);if(!m)continue;
 const dt=m[2].replace(/^(\d{2})(\d{2}\/)/,'$1/$2'),key=dateKey(dt);
 if(!key||key>day)throw Error('DATA INÍCIO INVÁLIDA: '+dt);
 const a=numericCells(m[3].split(' '),true);
 rows.push({id:m[1],date:dt,principal:a[0],gross:a[1],ir:a[2],iof:a[3],net:a[4]});
 }
 if(!rows.length||rows.length!==expectedRows||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('NÃO FOI POSSÍVEL CONFERIR TODAS AS APLICAÇÕES ('+rows.length+' DE '+expectedRows+').');
 if(totals.length!==1)throw Error('LINHA TOTAL DO RELATÓRIO NÃO IDENTIFICADA.');
 const total=totals[0],keys=['principal','gross','ir','iof','net'];
 if(keys.some((k,i)=>rows.reduce((s,r)=>s+r[k],0)!==total[i]))throw Error('SOMA DAS APLICAÇÕES DIVERGE DOS TOTAIS DO PDF.');
 const fresh=rows.filter(r=>dateKey(r.date).slice(0,7)===month),sum=k=>fresh.reduce((s,r)=>s+r[k],0);
 return {month,date,rows,principal:sum('principal'),ir:sum('ir'),iof:sum('iof'),net:total[4],totalPrincipal:total[0],totalGross:total[1],totalIR:total[2],totalIOF:total[3]};
}
function reviewParse(text,expectedRows){
 const t=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const dates=[...new Set([...t.matchAll(/PORTFOLIO\s+DE\s+LETRA\s+DE\s+CAMBIO\s+EM\s+(\d{2}\/\d{2}\/\d{4})/g)].map(m=>m[1]))];
 if(dates.length!==1||!dateKey(dates[0])||!/NASA\s+MOTORS\s+LTDA/.test(t)||!t.replace(/\D/g,'').includes('26452796000107'))throw Error('DATA E EMPRESA NÃO CONFIRMADAS.');
 const date=dates[0],day=dateKey(date),month=day.slice(0,7),rows=[],footer=[];
 let bad=0,recognized=0,monthlyBad=0;const ids=new Set();
 for(const line of t.split(/\r?\n/)){
 const l=line.trim().replace(/[|:;]/g,' ').replace(/\s+/g,' ');
 if(/^TOTAL\b/.test(l)){footer.push(l.replace(/^TOTAL\s*/,'').split(' '));continue;}
 const m=l.match(/^(\d{10,16})\s+(\d{2}\/?\d{2}\/\d{4})\s+(.+)$/);if(!m)continue;
 recognized++;ids.add(m[1]);
 const dt=m[2].replace(/^(\d{2})(\d{2}\/)/,'$1/$2'),key=dateKey(dt);
 if(!key||key>day){bad++;continue;}
 try{const a=numericCells(m[3].split(' '),true);rows.push({id:m[1],date:dt,principal:a[0],gross:a[1],ir:a[2],iof:a[3],net:a[4]});}
 catch(e){if(key.slice(0,7)===month){monthlyBad++;const v=m[3].split(' ').map(us);if(v.length===5&&[0,2,3].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0))rows.push({id:m[1],date:dt,principal:v[0],gross:v[1],ir:v[2],iof:v[3],net:v[4],partial:true});}}
 }
 const complete=recognized===expectedRows&&bad===0&&monthlyBad===0&&ids.size===expectedRows;
 const fresh=rows.filter(r=>dateKey(r.date).slice(0,7)===month),sum=k=>fresh.reduce((n,r)=>n+r[k],0);
 const net=footer.length===1&&footer[0].length===5?us(footer[0][4]):null;
 return {month,date,rows,principal:(complete||fresh.length)?sum('principal'):null,ir:(complete||fresh.length)?sum('ir'):null,iof:(complete||fresh.length)?sum('iof'):null,net,review:true,reviewConfirmed:false,expectedRows};
}
function bands(points){const out=[];for(const v of points){const last=out[out.length-1];if(last&&v-last[1]<=2)last[1]=v;else out.push([v,v]);}return out;}
function makeMontage(canvas){
 const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d'),d=ctx.getImageData(0,0,w,h).data,dark=new Uint8Array(w*h);
 for(let i=0;i<dark.length;i++){let j=i*4;dark[i]=d[j]*.299+d[j+1]*.587+d[j+2]*.114<170?1:0;}
 const ys=[];
 for(let y=0;y<h;y++){let run=0,max=0;for(let x=0;x<w;x++){run=dark[y*w+x]?run+1:0;if(run>max)max=run;}if(max>w*.5)ys.push(y);}
 const Y=bands(ys);if(Y.length<3)throw Error('GRADE DA TABELA NÃO LOCALIZADA.');
 const top=Y[0][0],bottom=Y[Y.length-1][1],xs=[];
 for(let x=0;x<w;x++){let run=0,count=0;for(let y=top;y<=bottom+1;y++){if(y<=bottom&&dark[y*w+x])run++;else{if(run>=h*.012)count+=run;run=0;}}if(count>h*.035)xs.push(x);}
 const X=bands(xs);if(X.length!==21)throw Error('ESTRUTURA DO PORTFÓLIO DIFERENTE DO MODELO MOTORS ('+X.length+' LIMITES DE COLUNAS).');
 const cols=[0,1,15,16,17,18,19],rows=[];
 for(let i=0;i<Y.length-1;i++){
 const y=Y[i][1]+3,b=Y[i+1][0]-2,hh=b-y;if(hh<8||hh>h*.035)continue;
 const ink=[0,0];for(let c=0;c<2;c++)for(let yy=y;yy<b;yy++)for(let x=X[c][1]+3;x<X[c+1][0]-2;x++)ink[c]+=dark[yy*w+x];
 if(ink.some(n=>n<100))continue;
 const cells=cols.map(c=>({x:X[c][1]+3,y,w:X[c+1][0]-X[c][1]-5,h:hh}));
 rows.push(cells);
 }
 if(!rows.length)throw Error('NENHUMA LINHA DE APLICAÇÃO IDENTIFICADA.');
 const header={x:X[3][0],y:Math.max(0,top-Math.round(h*.15)),w:X[20][1]-X[3][0],h:Math.min(top,Math.round(h*.15))-4};
 const footer={x:Math.max(0,X[13][0]),y:bottom+3,w:Math.min(w,X[20][1]+Math.round(w*.025))-Math.max(0,X[13][0]),h:Math.min(h-bottom-3,Math.round(h*.065))};
 const width=Math.max(header.w,footer.w,...rows.map(r=>r.reduce((n,c)=>n+c.w+28,0)))+32;
 const height=header.h+footer.h+rows.reduce((n,r)=>n+r[0].h+16,0)+80;
 const out=document.createElement('canvas');out.width=width;out.height=height;const o=out.getContext('2d');o.fillStyle='#fff';o.fillRect(0,0,width,height);
 function draw(c,x,y){o.drawImage(canvas,c.x,c.y,c.w,c.h,x,y,c.w,c.h);}
 let y=12;draw(header,16,y);y+=header.h+20;
 for(const r of rows){let x=16;for(const c of r){draw(c,x+14,y);x+=c.w+28;}y+=r[0].h+16;}
 draw(footer,16,y+12);
 return {canvas:out,count:rows.length,footer,columns:X,rows,header};
}

function normalizeStart(raw){
 const s=String(raw||'').replace(/\s/g,'').replace(/[|Il]/g,'1').replace(/O/gi,'0');
 if(!/^[\d/.-]+$/.test(s))return null;
 const digits=s.replace(/\D/g,'');if(digits.length!==8)return null;
 const date=digits.slice(0,2)+'/'+digits.slice(2,4)+'/'+digits.slice(4);
 return dateKey(date)?date:null;
}
function reference(text){
 const t=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const dates=[...new Set([...t.matchAll(/PORTFOLIO\s+DE\s+LETRA\s+DE\s+CAMBIO\s+EM\s+(\d{2}\/\d{2}\/\d{4})/g)].map(m=>m[1]))];
 if(dates.length!==1||!dateKey(dates[0])||!/NASA\s+MOTORS\s+LTDA/.test(t)||!t.replace(/\D/g,'').includes('26452796000107'))return null;
 return {date:dates[0],month:dateKey(dates[0]).slice(0,7)};
}
async function cellText(worker,source,c,whitelist,scale=3){
 const out=document.createElement('canvas');out.width=Math.ceil(c.w*scale)+32;out.height=Math.ceil(c.h*scale)+32;
 const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);ctx.drawImage(source,c.x,c.y,c.w,c.h,16,16,c.w*scale,c.h*scale);
 const im=ctx.getImageData(0,0,out.width,out.height);
 for(let j=0;j<im.data.length;j+=4){const n=im.data[j]*.299+im.data[j+1]*.587+im.data[j+2]*.114<175?0:255;im.data[j]=im.data[j+1]=im.data[j+2]=n;}ctx.putImageData(im,0,0);
 try{await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:whitelist});return (await worker.recognize(out)).data.text.trim().replace(/\s+/g,'');}finally{out.width=0;}
}
async function readDateColumn(worker,canvas,crop){
 const list=crop.rows.map(r=>r[1]),w=Math.max(...list.map(c=>c.w))*3+48,heights=list.map(c=>c.h*3+38);
 const out=document.createElement('canvas');out.width=w;out.height=heights.reduce((a,b)=>a+b,0)+24;
 const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);
 let y=12;for(let i=0;i<list.length;i++){const c=list[i];ctx.drawImage(canvas,c.x,c.y,c.w,c.h,24,y+12,c.w*3,c.h*3);y+=heights[i];}
 const im=ctx.getImageData(0,0,out.width,out.height);for(let j=0;j<im.data.length;j+=4){const n=im.data[j]*.299+im.data[j+1]*.587+im.data[j+2]*.114<175?0:255;im.data[j]=im.data[j+1]=im.data[j+2]=n;}ctx.putImageData(im,0,0);
 try{await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:'0123456789/'});
 const raw=(await worker.recognize(out)).data.text.trim().split(/\r?\n/).filter(x=>x.trim());
 return raw.length===list.length?raw.map(normalizeStart):null;
 }finally{out.width=0;await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:''});}
}
async function readStartRows(worker,canvas,crop,ref,pageNumber){
 const results=[];let column=null;try{column=await readDateColumn(worker,canvas,crop);}catch(e){}
 try{
 for(let i=0;i<crop.rows.length;i++){
 const cells=crop.rows[i];status('CONFERINDO DATA INÍCIO · LINHA '+(i+1)+' DE '+crop.rows.length+' · PÁGINA '+pageNumber);
 let date=normalizeStart(await cellText(worker,canvas,cells[1],'0123456789/'));
 const alternative=column?.[i];
 if(!date||dateKey(date)>dateKey(ref.date)||(alternative&&alternative!==date)){const again=normalizeStart(await cellText(worker,canvas,cells[1],'0123456789/',4));date=again&&(again===date||again===alternative)?again:(!date?alternative||again:null);}
 const key=date&&dateKey(date);
 if(!key||key>dateKey(ref.date)){results.push({date:null});continue;}
 if(key.slice(0,7)!==ref.month){results.push({date});continue;}
 const id=await cellText(worker,canvas,cells[0],'0123456789');
 const values=[];for(const c of cells.slice(2))values.push(await cellText(worker,canvas,c,'0123456789,.'));
 let row=null;
 const rid=/^\d{10,16}$/.test(id)?id:'LINHA '+pageNumber+'/'+(i+1);
 try{const a=numericCells(values,true);row={id:rid,date,principal:a[0],gross:a[1],ir:a[2],iof:a[3],net:a[4]};}catch(e){
 const required=[0,2,3],a=values.map(us);
 for(const k of required)if(a[k]===null){const raw=await cellText(worker,canvas,cells[k+2],'0123456789,.',4);a[k]=us(raw);}
 if(required.some(k=>Number.isSafeInteger(a[k])&&a[k]>=0))row={id:rid,date,principal:a[0],gross:a[1],ir:a[2],iof:a[3],net:a[4],partial:true};
 }
 results.push({date,row});
 }
 return results;
 }finally{await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:''});}
}
function targetedPosition(ref,results,totalText,expectedRows){
 const rows=results.filter(r=>r.row).map(r=>r.row),selected=results.filter(r=>r.date&&dateKey(r.date).slice(0,7)===ref.month);
 const complete=results.length===expectedRows&&results.every(r=>r.date)&&selected.every(r=>r.row&&!r.row.partial);
 let net=null,verifiedTotal=false;
 const totalLines=totalText.split(/\r?\n/).map(l=>l.trim()).filter(l=>/^TOTAL\b/i.test(l));const line=totalLines.length===1?totalLines[0]:null;
 if(line){
 const tokens=line.replace(/^TOTAL\s*/i,'').split(/\s+/);
 if(tokens.length===5){try{net=numericCells(tokens,false)[4];verifiedTotal=true;}catch(e){net=us(tokens[4]);}}
 }
 const sum=k=>{if(!rows.length)return complete?0:null;if(rows.some(r=>!Number.isSafeInteger(r[k])||r[k]<0))return null;return rows.reduce((n,r)=>n+r[k],0);};
 // A leitura focada não audita toda a carteira. Valores só ficam livres após validação
 // das datas e das linhas da competência, com conferência do rodapé.
 return {...ref,rows,principal:sum('principal'),ir:sum('ir'),iof:sum('iof'),net,review:!(complete&&verifiedTotal),reviewConfirmed:false,expectedRows,focused:true,datesRead:results.filter(r=>r.date).length,selectedCount:selected.length};
}

async function read(file){
 if(!window.pdfjsLib||!window.Tesseract)throw Error('LEITOR PDF/OCR INDISPONÍVEL.');
 pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 const task=pdfjsLib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false});let worker;
 try{
 const pdf=await task.promise;worker=await Tesseract.createWorker('eng',1);await worker.setParameters({tessedit_pageseg_mode:'6'});
 const attempts=[];let targeted=[],targetRef=null,targetText='',targetCount=0;
 for(const scale of [4,5]){
 let texts=[],count=0;
 for(let i=1;i<=pdf.numPages;i++){
 status((scale===4?'LENDO PORTFÓLIO':'RECONFERINDO COLUNAS')+' · PÁGINA '+i+' DE '+pdf.numPages+'...');
 const page=await pdf.getPage(i),vp=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height);await page.render({canvasContext:canvas.getContext('2d'),viewport:vp}).promise;
 const crop=makeMontage(canvas);count+=crop.count;
 const result=await worker.recognize(crop.canvas);let text=result.data.text;
 // Reconhece a linha TOTAL novamente em um recorte independente, sem misturar as linhas da carteira.
 if(scale===5){
 const f=crop.footer,foot=document.createElement('canvas');foot.width=Math.ceil(f.w*1.5)+40;foot.height=Math.ceil(f.h*1.5)+40;
 const c=foot.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,foot.width,foot.height);c.drawImage(canvas,f.x,f.y,f.w,f.h,20,20,f.w*1.5,f.h*1.5);
 await worker.setParameters({tessedit_pageseg_mode:'6'});
 const raw=(await worker.recognize(foot)).data.text.trim();
 const total=raw.split(/\r?\n/).map(l=>l.trim()).find(l=>/^TOTAL\b/i.test(l));
 let totalLine=total;
 // Se o OCR geral perde pontuação ou corta o último valor, lê as cinco células isoladamente.
 let good=false;try{if(totalLine){numericCells(totalLine.trim().replace(/^TOTAL\s*/i,'').split(/\s+/),false);good=true;}}catch(e){}
 if(!good){
 const values=[];await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789,.'});
 try{for(let k=15;k<=19;k++){
 const left=crop.columns[k][0],right=crop.columns[k+1][1],cw=right-left,ch=f.h;
 const cell=document.createElement('canvas');cell.width=Math.ceil(cw*2)+32;cell.height=Math.ceil(ch*2)+32;
 const cc=cell.getContext('2d');cc.fillStyle='#fff';cc.fillRect(0,0,cell.width,cell.height);cc.drawImage(canvas,left,f.y,cw,ch,16,16,cw*2,ch*2);
 // Binarização preserva o texto escuro e elimina o fundo amarelo.
 const im=cc.getImageData(0,0,cell.width,cell.height);for(let j=0;j<im.data.length;j+=4){const v=im.data[j]*.299+im.data[j+1]*.587+im.data[j+2]*.114<160?0:255;im.data[j]=im.data[j+1]=im.data[j+2]=v;}cc.putImageData(im,0,0);
 const val=(await worker.recognize(cell)).data.text.replace(/\s+/g,'');values.push(val||'?');cell.width=0;
 }}finally{await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:''});}
 try{numericCells(values,false);totalLine='TOTAL '+values.join(' ');}catch(e){if(us(values[4])!==null&&values.every(v=>v!=='?'))totalLine='TOTAL '+values.join(' ');}
 }
 if(totalLine)text=text.split(/\r?\n/).filter(l=>!/^\s*TOTAL\b/i.test(l)).concat(totalLine).join('\n');
 foot.width=0;
 }
 if(scale===5){const ref=reference(text)||reference(attempts[0]?.text||'');if(ref){if(targetRef&&targetRef.date!==ref.date)throw Error('DATAS DO PORTFÓLIO DIVERGENTES.');targetRef=ref;targeted.push(...await readStartRows(worker,canvas,crop,ref,i));targetCount+=crop.count;targetText+='\n'+text;}}
 texts.push(text);canvas.width=0;crop.canvas.width=0;
 }
 const text=texts.join('\n');attempts.push({text,count});
 try{const p=parse(text,count);p.file=file.name;return p;}catch(e){if(scale===4)continue;}
 }
 if(targetRef&&targeted.length&&targetCount===attempts.at(-1)?.count){const p=targetedPosition(targetRef,targeted,targetText,targetCount);if(!p.review){p.file=file.name;return p;}}
 const candidates=[];if(targetRef&&targeted.length&&targetCount===attempts.at(-1)?.count)candidates.push(targetedPosition(targetRef,targeted,targetText,targetCount));for(const a of attempts){try{candidates.push(reviewParse(a.text,a.count));}catch(e){}}
 if(!candidates.length)throw Error('NÃO FOI POSSÍVEL CONFIRMAR A DATA DO PORTFÓLIO E A EMPRESA. ENVIE UMA CÓPIA MAIS NÍTIDA.');
 const score=p=>['principal','ir','iof'].filter(k=>Number.isSafeInteger(p[k])).length;candidates.sort((a,b)=>score(b)-score(a)||Number(b.net!==null)-Number(a.net!==null)||Number(!!b.focused)-Number(!!a.focused)||b.rows.length-a.rows.length);
 const p=candidates[0];p.file=file.name;return p;
 }finally{if(worker)await worker.terminate();await task.destroy();}
}
let history={};try{history=JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch(e){}
let current=null,busy=false;
function status(s,error=false){$('moMessage').textContent=s;$('moMessage').dataset.error=String(error);}
function saveRecord(record){const next={...history,[record.position.month]:record};localStorage.setItem(KEY,JSON.stringify(next));history=next;}
function difference(){const dealer=br($('moDealer').value);return current&&(!current.review||current.reviewConfirmed)&&Number.isSafeInteger(current.net)&&Number.isSafeInteger(dealer)?current.net-dealer:null;}
function setupReview(){if(!$('moReview')||!current)return;$('moReview').hidden=!current.review;for(const [id,k] of [['moReviewPrincipal','principal'],['moReviewIR','ir'],['moReviewIOF','iof'],['moReviewNet','net']])$(id).value=Number.isSafeInteger(current[k])?fmt(current[k]):'';$('moReviewCheck').checked=!!current.reviewConfirmed;}
function render(){
 $('moWork').hidden=!current;$('moImport').disabled=busy;
 if(current){
 if($('moReview'))$('moReview').hidden=!current.review;
 for(const [display,edit] of [['moPrincipal','moReviewPrincipal'],['moIR','moReviewIR'],['moIOF','moReviewIOF'],['moNet','moReviewNet']]){if($(edit)){ $(display).hidden=!!current.review;$(edit).hidden=!current.review;$(edit).disabled=busy; }}
 $('moPeriod').textContent=monthLabel(current.month);$('moDate').textContent='DATA DO PORTFÓLIO: '+current.date;
 $('moNet').textContent=money(current.net);$('moPrincipal').textContent=money(current.principal);$('moIR').textContent=money(current.ir);$('moIOF').textContent=money(current.iof);
 const diff=difference();$('moDifference').textContent=money(diff);$('moDifference').className=diff===null?'':diff<0?'cp-negative':'cp-positive';$('moSave').disabled=busy||diff===null;
 const body=$('moRows');body.replaceChildren();for(const r of current.rows.filter(r=>dateKey(r.date).slice(0,7)===current.month)){const tr=document.createElement('tr');[r.date,r.id,fmt(r.principal),fmt(r.ir),fmt(r.iof)].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});body.append(tr);}
 }
 const body=$('moHistory');body.replaceChildren();const months=Object.keys(history).sort().reverse();$('moEmpty').hidden=months.length>0;
 for(const m of months){const r=history[m],p=r.position,tr=document.createElement('tr');
 [monthLabel(m),fmt(p.principal),fmt(p.ir),fmt(p.iof),fmt(p.net),fmt(br(r.dealer)),fmt(r.finalized?p.net-br(r.dealer):null),r.finalized?'FINALIZADA':p.review&&!p.reviewConfirmed?'CONFERIR':'PENDENTE'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});
 const td=document.createElement('td'),b=document.createElement('button');b.textContent='ABRIR';b.disabled=busy;b.onclick=()=>{current=structuredClone(p);setupReview();$('moDealer').value=r.dealer||'';$('moName').textContent=p.file||'';status('COMPOSIÇÃO CARREGADA.');render();};td.append(b);tr.append(td);body.append(tr);}
}
$('moImport').onclick=()=>$('moPdf').click();
$('moPdf').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file||busy)return;busy=true;$('moDealer').disabled=true;render();status('ARQUIVO RECEBIDO.');try{const p=await read(file),old=history[p.month];if(old&&old.finalized&&!confirm('SUBSTITUIR COMPOSIÇÃO FINALIZADA DE '+monthLabel(p.month)+'?')){status('COMPOSIÇÃO ANTERIOR PRESERVADA.');return;}current=p;setupReview();$('moDealer').value=old?.dealer||'';$('moName').textContent=file.name;saveRecord({position:p,dealer:$('moDealer').value,finalized:false});status(p.review?'POSIÇÃO REGISTRADA · CONFIRA OS VALORES NA COMPOSIÇÃO COM O PDF ORIGINAL.':p.focused?'POSIÇÃO REGISTRADA · '+p.datesRead+' DATAS INÍCIO LIDAS · '+p.selectedCount+' APLICAÇÃO(ÕES) DA COMPETÊNCIA.':'POSIÇÃO REGISTRADA NO HISTÓRICO · '+p.rows.length+' TÍTULOS CONFERIDOS.');}catch(err){status('NÃO FOI POSSÍVEL PROCESSAR: '+err.message,true);}finally{busy=false;$('moDealer').disabled=false;e.target.value='';render();}});
$('moDealer').addEventListener('input',()=>{if(current){try{saveRecord({position:current,dealer:$('moDealer').value,finalized:false});}catch(e){status('ERRO AO SALVAR RASCUNHO: '+e.message,true);}}render();});
if($('moReview')){
 const fields=[['moReviewPrincipal','principal'],['moReviewIR','ir'],['moReviewIOF','iof'],['moReviewNet','net']];
 function updateReview(){if(!current||!current.review||busy)return;for(const [id,k] of fields)current[k]=br($(id).value);current.reviewConfirmed=$('moReviewCheck').checked&&fields.every(([,k])=>Number.isSafeInteger(current[k])&&current[k]>=0);try{saveRecord({position:current,dealer:$('moDealer').value,finalized:false});}catch(e){status('ERRO AO SALVAR: '+e.message,true);}render();}
 for(const [id] of fields)$(id).addEventListener('input',()=>{$('moReviewCheck').checked=false;updateReview();});
 $('moReviewCheck').addEventListener('change',updateReview);
}
$('moSave').onclick=()=>{if(difference()===null||busy)return;try{saveRecord({position:current,dealer:$('moDealer').value,finalized:true});status('COMPOSIÇÃO FINALIZADA.');render();}catch(e){status(e.message,true);}};
render();
})();