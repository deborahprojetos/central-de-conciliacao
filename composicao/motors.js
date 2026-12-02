(function(){
'use strict';
const $=id=>document.getElementById(id), KEY='cf:composicao:motors:v1';
const fmt=n=>Number.isSafeInteger(n)?(n/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const money=n=>Number.isSafeInteger(n)?'R$ '+fmt(n):'—';
const monthLabel=m=>m.slice(5)+'/'+m.slice(0,4);
function br(s){s=String(s??'').trim();if(!/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(s))return null;const n=Math.round(Number(s.replace(/\./g,'').replace(',','.'))*100);return Number.isSafeInteger(n)?n:null;}
function us(s){if(!/^(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$/.test(s))return null;return Math.round(Number(s.replace(/,/g,''))*100);}
function dateKey(s){const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);if(!m)return null;const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));return d.getUTCDate()===+m[1]&&d.getUTCMonth()===+m[2]-1?m[3]+'-'+m[2]+'-'+m[1]:null;}
function bands(points){const out=[];for(const v of points){const last=out[out.length-1];if(last&&v-last[1]<=2)last[1]=v;else out.push([v,v]);}return out;}
function locateGridStrict(canvas){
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
 return {count:rows.length,footer,columns:X,rows,header};
}


/* A impressão do Outlook pode clarear, interromper ou reduzir a grade.
   O modo alternativo exige alinhamento consistente e as 20 colunas do modelo;
   não inventa coordenadas nem aceita valores sem revisão. */
function locateGridAdaptive(canvas){
 const w=canvas.width,h=canvas.height,d=canvas.getContext('2d').getImageData(0,0,w,h).data;
 const luminance=new Uint8Array(w*h);
 for(let i=0;i<luminance.length;i++){const j=i*4;luminance[i]=Math.round(d[j]*.299+d[j+1]*.587+d[j+2]*.114);}
 const gap=Math.max(2,Math.round(w*.0025)),align=Math.max(5,Math.round(w*.012));
 for(const threshold of [170,195,215,235]){
  const rules=[];
  for(let y=0;y<h;y++){
   let start=-1,last=-1,ink=0,best=null;
   const finish=()=>{const span=last-start+1;if(start>=0&&span>=w*.30&&ink/span>=.70&&(!best||span>best.span))best={y,left:start,right:last,span};};
   for(let x=0;x<w;x++){
    if(luminance[y*w+x]<threshold){
     if(start<0||x-last>gap+1){finish();start=x;ink=0;}
     last=x;ink++;
    }
   }
   finish();if(best)rules.push(best);
  }
  const groups=[];
  for(const r of rules){
   let g=groups.find(g=>Math.abs(g.left-r.left)<=align&&Math.abs(g.right-r.right)<=align);
   if(!g){g={left:r.left,right:r.right,ys:[]};groups.push(g);}
   g.ys.push(r.y);
  }
  groups.sort((a,b)=>b.ys.length-a.ys.length);
  for(const g of groups){
   const Y=bands(g.ys);if(Y.length<3)continue;
   const top=Y[0][0],bottom=Y[Y.length-1][1],span=bottom-top+1;
   if(span<Math.max(18,h*.025))continue;
   const intervals=[];
   for(let i=0;i<Y.length-1;i++){
    const y=Y[i][1]+2,b=Y[i+1][0]-1,hh=b-y;
    if(hh>=5&&hh<=h*.06)intervals.push({y,b,hh});
   }
   if(!intervals.length)continue;
   const total=intervals.reduce((n,r)=>n+r.hh,0),xs=[];
   for(let x=Math.max(0,g.left-align);x<=Math.min(w-1,g.right+align);x++){
    let count=0,covered=0;
    for(const r of intervals){
     let dark=0;for(let y=r.y;y<r.b;y++)if(luminance[y*w+x]<threshold)dark++;
     if(dark>=r.hh*.65){count+=dark;covered++;}
    }
    if(count>=total*.22&&covered>=Math.max(1,Math.ceil(intervals.length*.25)))xs.push(x);
   }
   const X=bands(xs);
   if(X.length!==21||Math.abs(X[0][0]-g.left)>align||Math.abs(X[20][1]-g.right)>align)continue;
   if(X.some((x,i)=>i>0&&x[0]-X[i-1][1]<Math.max(5,w*.003)))continue;
   const rows=[],cols=[0,1,15,16,17,18,19];
   for(const r of intervals){
    const cells=cols.map(c=>({x:X[c][1]+2,y:r.y,w:X[c+1][0]-X[c][1]-3,h:r.hh}));
    if(cells.some(c=>c.w<3))continue;
    // Exclude blank spacer and continuation rows. Relative ink threshold
    // works even when the entire report is printed at a smaller scale.
    const populated=cells.slice(0,2).every(c=>{
     let ink=0;for(let y=c.y;y<c.y+c.h;y++)for(let x=c.x;x<c.x+c.w;x++)if(luminance[y*w+x]<170)ink++;
     return ink>=Math.max(8,c.w*c.h*.012);
    });
    if(populated)rows.push(cells);
   }
   if(!rows.length)continue;
   const header={x:Math.max(0,X[0][0]),y:Math.max(0,top-Math.round(h*.22)),w:X[20][1]-X[0][0]+1,h:Math.min(top,Math.round(h*.22))-2};
   const footer={x:Math.max(0,X[13][0]),y:bottom+2,w:Math.min(w,X[20][1]+Math.round(w*.025))-X[13][0],h:Math.min(h-bottom-2,Math.round(h*.10))};
   if(header.h<1||footer.h<1)continue;
   return {count:rows.length,footer,columns:X,rows,header,adaptive:true};
  }
 }
 throw Error('GRADE DA TABELA NÃO LOCALIZADA. NÃO FOI POSSÍVEL VALIDAR AS COLUNAS DA MOTORS.');
}
function locateGrid(canvas){
 try{return locateGridStrict(canvas);}catch(err){return locateGridAdaptive(canvas);}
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

function amount(raw){
 const v=String(raw||'').replace(/\s/g,'');
 return us(v);
}
function makeStrip(source,cells,scale=3,threshold=175){
 const h=Math.max(...cells.map(c=>c.h)),out=document.createElement('canvas');
 out.width=Math.ceil(cells.reduce((n,c)=>n+c.w*scale+60,0))+32;out.height=Math.ceil(h*scale)+48;
 const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);
 let x=16;for(const c of cells){ctx.drawImage(source,c.x,c.y,c.w,c.h,x+30,24,c.w*scale,c.h*scale);x+=c.w*scale+60;}
 if(threshold!==null){const im=ctx.getImageData(0,0,out.width,out.height);for(let j=0;j<im.data.length;j+=4){const v=im.data[j]*.299+im.data[j+1]*.587+im.data[j+2]*.114<threshold?0:255;im.data[j]=im.data[j+1]=im.data[j+2]=v;}ctx.putImageData(im,0,0);}
 return out;
}
async function readStrip(worker,source,cells,psm='7',scale=3,threshold=175){
 const c=makeStrip(source,cells,scale,threshold);
 try{await worker.setParameters({tessedit_pageseg_mode:psm,tessedit_char_whitelist:''});return (await worker.recognize(c)).data.text.trim();}finally{c.width=0;}
}
async function datesColumn(worker,source,grid){
 const cells=grid.rows.map(r=>r[1]),w=Math.ceil(Math.max(...cells.map(c=>c.w))*3)+48,hs=cells.map(c=>Math.ceil(c.h*3)+40);
 const out=document.createElement('canvas');out.width=w;out.height=hs.reduce((a,b)=>a+b,0)+24;
 const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,out.height);let y=12;
 for(let i=0;i<cells.length;i++){const c=cells[i];ctx.drawImage(source,c.x,c.y,c.w,c.h,24,y+20,c.w*3,c.h*3);y+=hs[i];}
 const im=ctx.getImageData(0,0,w,out.height);for(let j=0;j<im.data.length;j+=4){const v=im.data[j]*.299+im.data[j+1]*.587+im.data[j+2]*.114<175?0:255;im.data[j]=im.data[j+1]=im.data[j+2]=v;}ctx.putImageData(im,0,0);
 try{await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:''});const lines=(await worker.recognize(out)).data.text.trim().split(/\r?\n/).filter(x=>x.trim());return lines.length===cells.length?lines.map(normalizeStart):null;}finally{out.width=0;}
}


// Remove a marcação amarela pelo canal mais claro e normaliza a altura dos
// caracteres, em vez de ampliar repetidamente a célula inteira (incluindo espaços).
function normalizedCell(source,cell,height=48,threshold=null){
 const src=source.getContext('2d').getImageData(cell.x,cell.y,cell.w,cell.h),w=src.width,h=src.height,d=src.data;
 let left=w,right=-1,top=h,bottom=-1;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const i=(y*w+x)*4,v=Math.max(d[i],d[i+1],d[i+2]);
 d[i]=d[i+1]=d[i+2]=threshold===null?v:v<threshold?0:255;d[i+3]=255;
 if(v<155){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 }
 if(right<left||bottom<top)return null;
 const sw=right-left+1,sh=bottom-top+1,scaled=Math.max(1,Math.round(sw*height/sh));
 if(scaled>1800||sh<2)return null;
 const base=document.createElement('canvas');base.width=w;base.height=h;base.getContext('2d').putImageData(src,0,0);
 const out=document.createElement('canvas');out.width=scaled+60;out.height=height+44;
 const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(base,left,top,sw,sh,30,22,scaled,height);base.width=0;return out;
}
async function readNormalized(worker,source,cell,{height=48,threshold=null,psm='7',whitelist=''}={}){
 const c=normalizedCell(source,cell,height,threshold);if(!c)return '';
 try{await worker.setParameters({tessedit_pageseg_mode:psm,tessedit_char_whitelist:whitelist});
 return (await worker.recognize(c)).data.text.trim();}finally{c.width=0;}
}

function chooseStartDate(raws,ref){
 const valid=raws.map(normalizeStart).filter(d=>d&&dateKey(d)<=dateKey(ref.date));
 const unique=[...new Set(valid)];
 if(!unique.length)return {date:null,confirmed:false,candidates:[]};
 const counts=unique.map(d=>({d,n:valid.filter(x=>x===d).length})).sort((a,b)=>b.n-a.n);
 const monthly=unique.filter(d=>dateKey(d).slice(0,7)===ref.month);
 // A leitura conjunta nunca pode descartar uma data mensal encontrada no recorte individual.
 if(monthly.length&&dateKey(counts[0].d).slice(0,7)!==ref.month)return {date:monthly.length===1?monthly[0]:null,confirmed:false,candidates:unique};
 const best=counts[0];
 return {date:best.d,confirmed:best.n>=2&&(counts.length===1||best.n>counts[1].n)&&monthly.length<=1,candidates:unique};
}
async function readStartCell(worker,source,cell,bulk,ref){
 const readings=[];
 for(const opt of [{height:48,psm:'7'},{height:56,psm:'7',threshold:175},{height:40,psm:'8'}]){
 readings.push(await readNormalized(worker,source,cell,{...opt,whitelist:'0123456789/'}));
 }
 // Prefer a date independently supported by the normalized original cell.
 // A disagreement with the column montage is retained for the audit.
 const direct=chooseStartDate(readings,ref);
 if(direct.confirmed&&(!bulk||normalizeStart(bulk)===direct.date)){
 await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:''});
 return direct;
 }
 const raw=await readStrip(worker,source,[cell],'7',2,null);
 const result=chooseStartDate([...readings,raw,bulk||''],ref);
 if(direct.confirmed&&result.date!==direct.date)result.confirmed=false;
 if(direct.confirmed&&result.date===direct.date&&normalizeStart(bulk)&&normalizeStart(bulk)!==direct.date)result.confirmed=direct.candidates.length===1;
 return result;
}
function monthlyCells(raw,expectedDate){
 const tokens=String(raw).trim().split(/\s+/);
 if(tokens.length!==4||normalizeStart(tokens[0])!==expectedDate)return null;
 return {principal:amount(tokens[1]),ir:amount(tokens[2]),iof:amount(tokens[3])};
}

function reconcileTaxes(row,proof,iofCandidates){
 const {gross,net,ir}=proof;
 if(![gross,net,ir].every(n=>Number.isSafeInteger(n)&&n>=0)||ir!==row.ir)return row;
 const expected=gross-net-ir;
 if(expected<0||!Number.isSafeInteger(expected))return row;
 if(row.iof===expected)return {...row,taxCheck:true};
 // Never accept a majority OCR reading that contradicts the monetary identity.
 // If the implied IOF is not independently read, show it as a suggestion requiring review.
 const independentlyRead=iofCandidates.includes(expected);
 return {...row,iof:expected,taxCheck:true,iofReconciled:true,iofNeedsConfirmation:!independentlyRead,partial:!!row.otherUncertain||!independentlyRead};
}
async function confirmedCell(worker,source,cell){
 const vals=[];
 for(const opt of [{height:48,psm:'7'},{height:56,psm:'7',threshold:175},{height:40,psm:'8'}]){
 const v=amount(await readNormalized(worker,source,cell,{...opt,whitelist:'0123456789,.'}));if(Number.isSafeInteger(v))vals.push(v);
 }
 // The old strip is independent evidence, not the sole decision.
 const old=amount(await readStrip(worker,source,[cell],'7',2,null));if(Number.isSafeInteger(old))vals.push(old);
 const value=vals.find(v=>vals.filter(x=>x===v).length>=2);
 return {value:value??null,vals};
}

async function monthRow(worker,source,cells,date,pageNumber,rowNumber){
 // Apenas DATA INÍCIO e as três colunas solicitadas. Índices 15, 17, 18 da tabela.
 const required=[cells[1],cells[2],cells[4],cells[5]];
 let first=monthlyCells(await readStrip(worker,source,required,'7'),date);
 let second=monthlyCells(await readStrip(worker,source,required,'7',4,190),date);
 const row={id:'LINHA '+pageNumber+'/'+rowNumber,date};let uncertain=false,otherUncertain=false;const iofCandidates=[first?.iof,second?.iof].filter(Number.isSafeInteger);
 for(const [i,k] of ['principal','ir','iof'].entries()){
 const v=first?.[k],w=second?.[k];
 if(Number.isSafeInteger(v)&&v===w){row[k]=v;continue;}
 const raw=await readStrip(worker,source,[required[i+1]],'7',3,175),z=amount(raw);if(k==='iof'&&Number.isSafeInteger(z))iofCandidates.push(z);
 if(Number.isSafeInteger(z)&&(z===v||z===w)){row[k]=z;continue;}
 if(Number.isSafeInteger(v)&&!Number.isSafeInteger(w)&&!Number.isSafeInteger(z)){row[k]=v;uncertain=true;if(k!=='iof')otherUncertain=true;continue;}
 if(Number.isSafeInteger(w)&&!Number.isSafeInteger(v)&&!Number.isSafeInteger(z)){row[k]=w;uncertain=true;if(k!=='iof')otherUncertain=true;continue;}
 if(Number.isSafeInteger(z)&&!Number.isSafeInteger(v)&&!Number.isSafeInteger(w)){row[k]=z;uncertain=true;if(k!=='iof')otherUncertain=true;continue;}
 row[k]=null;uncertain=true;if(k!=='iof')otherUncertain=true;
 }
 // A identificação da aplicação é informativa, não é condição para calcular.
 const id=(await readStrip(worker,source,[cells[0]],'7')).replace(/\s/g,'');if(/^\d{10,16}$/.test(id))row.id=id;
 row.partial=uncertain;row.otherUncertain=otherUncertain;
 // Gross and individual net are auxiliary evidence, never separate launch fields.
 const evidence=[];for(const index of [2,3,6,4,5])evidence.push(await confirmedCell(worker,source,cells[index]));const [principal,gross,net,ir,iof]=evidence;
 if(principal.value!==null){
 if(row.principal!==null&&row.principal!==principal.value){row.partial=true;row.otherUncertain=true;}
 else {row.principal=principal.value;}
 }
 if(iof.value!==null&&row.iof===null){row.iof=iof.value;row.partial=true;}
 
 if(ir.value!==null&&row.ir!==null&&ir.value!==row.ir){row.partial=true;row.otherUncertain=true;}
 if(row.ir===null&&ir.value!==null){row.ir=ir.value;row.otherUncertain=true;}
 const result=reconcileTaxes(row,{gross:gross.value,net:net.value,ir:ir.value},iofCandidates.concat(iof.vals));
 if(!result.taxCheck&&iof.value!==null&&iof.value!==result.iof){result.partial=true;result.iofNeedsConfirmation=true;result.iof=null;}
 if(!result.taxCheck)result.partial=true;
 if(!Number.isSafeInteger(result.principal)||!Number.isSafeInteger(result.ir)||!Number.isSafeInteger(result.iof))result.partial=true;
 return result;
}
async function readFooter(worker,source,grid){
 const f=grid.footer,X=grid.columns;
 const raw=await readStrip(worker,source,[f],'6',1.5,null);
 if(!/\bTOTAL\b/i.test(raw))return null;
 const c={x:X[19][0],y:f.y,w:X[20][1]-X[19][0]+2,h:f.h};
 const a=amount(await readStrip(worker,source,[c],'6',2,null)),b=amount(await readStrip(worker,source,[c],'7',3,175));
 const line=raw.split(/\r?\n/).find(x=>/\bTOTAL\b/i.test(x)),tokens=line?.trim().split(/\s+/)||[];
 const last=tokens.length===6?amount(tokens[5]):null;
 const candidates=[a,b,last].filter(Number.isSafeInteger);
 const verified=candidates.find(v=>candidates.filter(x=>x===v).length>=2);
 return {net:verified??(candidates.length&&candidates.every(v=>v===candidates[0])?candidates[0]:null),verified:verified!==undefined};
}
function composePosition(ref,dates,rows,footer){
 const selected=dates.filter(d=>d&&dateKey(d).slice(0,7)===ref.month).length;
 const complete=dates.length>0&&dates.every(Boolean)&&rows.length===selected;
 const sum=k=>{if(!rows.length)return complete?0:null;if(rows.some(r=>!Number.isSafeInteger(r[k])))return null;return rows.reduce((n,r)=>n+r[k],0);};
 const principal=rows.length?sum('principal'):null,ir=rows.length?sum('ir'):null,iof=rows.length?sum('iof'):null;
 const review=!(rows.length>0&&complete&&rows.every(r=>!r.partial)&&[principal,ir,iof,footer?.net].every(Number.isSafeInteger)&&footer?.verified);
 return {...ref,rows,principal,ir,iof,net:footer?.net??null,review,reviewConfirmed:false,expectedRows:dates.length,focused:true,datesRead:dates.filter(Boolean).length,selectedCount:selected};
}
async function read(file){
 if(!window.pdfjsLib||!window.Tesseract)throw Error('LEITOR PDF/OCR INDISPONÍVEL.');
 pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
 const task=pdfjsLib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false});let worker;
 try{
 const pdf=await task.promise;worker=await Tesseract.createWorker('eng',1);let ref=null,dates=[],rows=[],footers=[],dateAudit=[],usedAdaptive=false;
 for(let i=1;i<=pdf.numPages;i++){
 status('LOCALIZANDO TABELA · PÁGINA '+i+' DE '+pdf.numPages);
 const page=await pdf.getPage(i),vp=page.getViewport({scale:4}),canvas=document.createElement('canvas');canvas.width=Math.ceil(vp.width);canvas.height=Math.ceil(vp.height);
 try{
 await page.render({canvasContext:canvas.getContext('2d'),viewport:vp}).promise;
 const grid=locateGrid(canvas);usedAdaptive=usedAdaptive||!!grid.adaptive;
 const header=await readStrip(worker,canvas,[grid.header],'6',1,null);
 const found=reference(header)||reference(await readStrip(worker,canvas,[grid.header],'6',2,175));
 if(found){if(ref&&ref.date!==found.date)throw Error('DATAS DO PORTFÓLIO DIVERGENTES.');ref=found;}
 if(!ref)throw Error('DATA DO PORTFÓLIO E EMPRESA NÃO IDENTIFICADAS.');
 status('LENDO COLUNA DATA INÍCIO · PÁGINA '+i);
 const column=await datesColumn(worker,canvas,grid);
 for(let j=0;j<grid.rows.length;j++){
 const cells=grid.rows[j];status('CONFERINDO DATA INÍCIO · '+(j+1)+'/'+grid.rows.length);
 const result=await readStartCell(worker,canvas,cells[1],column?.[j],ref),dt=result.date;
 dateAudit.push({page:i,line:j+1,date:dt,confirmed:result.confirmed,candidates:result.candidates});
 dates.push(result.confirmed?dt:null);
 if(!dt||dateKey(dt).slice(0,7)!==ref.month)continue;
 status('EXTRAINDO PRINCIPAL, IR E IOF · '+dt);
 const row=await monthRow(worker,canvas,cells,dt,i,j+1);if(!result.confirmed)row.partial=true;rows.push(row);
 }
 if(i===pdf.numPages){status('LENDO VALOR LÍQUIDO TOTAL');const f=await readFooter(worker,canvas,grid);if(f)footers.push(f);}
 }finally{canvas.width=0;}
 }
 const p=composePosition(ref,dates,rows,footers.length===1?footers[0]:null);if(usedAdaptive){p.review=true;p.adaptive=true;}p.file=file.name;p.dateAudit=dateAudit;p.selectedCount=rows.length;return p;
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
 const audit=$('moDateAudit');if(audit){audit.replaceChildren();for(const d of current.dateAudit||[]){const tr=document.createElement('tr');[d.page,d.line,d.date||'NÃO LIDA',d.candidates.join(' / '),d.confirmed?'CONFIRMADA':'REVISAR'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});audit.append(tr);}}
 const body=$('moRows');body.replaceChildren();for(const r of current.rows.filter(r=>dateKey(r.date).slice(0,7)===current.month)){const tr=document.createElement('tr');[r.date,r.id,fmt(r.principal),fmt(r.ir),fmt(r.iof)].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});body.append(tr);}
 }
 const body=$('moHistory');body.replaceChildren();const months=Object.keys(history).sort().reverse();$('moEmpty').hidden=months.length>0;if($('moClearHistory'))$('moClearHistory').disabled=busy||(!months.length&&!current);
 for(const m of months){const r=history[m],p=r.position,tr=document.createElement('tr');
 [monthLabel(m),fmt(p.principal),fmt(p.ir),fmt(p.iof),fmt(p.net),fmt(br(r.dealer)),fmt(r.finalized?p.net-br(r.dealer):null),r.finalized?'FINALIZADA':p.review&&!p.reviewConfirmed?'CONFERIR':'PENDENTE'].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td);});
 const td=document.createElement('td'),b=document.createElement('button');b.textContent='ABRIR';b.disabled=busy;b.onclick=()=>{current=structuredClone(p);setupReview();$('moDealer').value=r.dealer||'';$('moName').textContent=p.file||'';status('COMPOSIÇÃO CARREGADA.');render();};td.append(b);tr.append(td);body.append(tr);}
}
if($('moClearHistory'))$('moClearHistory').onclick=()=>{
 if(busy)return;
 if(!confirm('APAGAR TODO O HISTÓRICO DA MOTORS NESTE NAVEGADOR? ESTA AÇÃO NÃO ALTERA A FRANCE.'))return;
 try{
 localStorage.removeItem(KEY);history={};current=null;
 for(const id of ['moPdf','moDealer','moReviewPrincipal','moReviewIR','moReviewIOF','moReviewNet'])$(id).value='';
 $('moReviewCheck').checked=false;$('moName').textContent='';$('moRows').replaceChildren();
 $('moSave').disabled=true;status('HISTÓRICO MOTORS LIMPO. IMPORTE UM NOVO PDF.');render();
 }catch(e){status('NÃO FOI POSSÍVEL LIMPAR O HISTÓRICO: '+e.message,true);}
};
$('moImport').onclick=()=>$('moPdf').click();
$('moPdf').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file||busy)return;busy=true;$('moDealer').disabled=true;render();status('ARQUIVO RECEBIDO.');try{const p=await read(file),old=history[p.month];if(old&&old.finalized&&!confirm('SUBSTITUIR COMPOSIÇÃO FINALIZADA DE '+monthLabel(p.month)+'?')){status('COMPOSIÇÃO ANTERIOR PRESERVADA.');return;}current=p;setupReview();$('moDealer').value=old?.dealer||'';$('moName').textContent=file.name;saveRecord({position:p,dealer:$('moDealer').value,finalized:false});status(!p.rows.length?'NENHUMA DATA DA COMPETÊNCIA CONFIRMADA. REVISE AS DATAS LIDAS NO DETALHAMENTO; ZERO NÃO SERÁ PRESUMIDO.':p.rows.some(r=>r.iofNeedsConfirmation)?'IOF SUGERIDO PELA CONFERÊNCIA BRUTO − IR − LÍQUIDO. CONFIRME COM O PDF ORIGINAL.':p.review?'POSIÇÃO REGISTRADA · CONFIRA OS VALORES NA COMPOSIÇÃO COM O PDF ORIGINAL.':p.focused?'POSIÇÃO REGISTRADA · '+p.datesRead+' DATAS INÍCIO LIDAS · '+p.selectedCount+' APLICAÇÃO(ÕES) DA COMPETÊNCIA.':'POSIÇÃO REGISTRADA NO HISTÓRICO · '+p.rows.length+' TÍTULOS CONFERIDOS.');}catch(err){status('NÃO FOI POSSÍVEL PROCESSAR: '+err.message,true);}finally{busy=false;$('moDealer').disabled=false;e.target.value='';render();}});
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