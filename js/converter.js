function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>rej(new Error('Could not load '+src));document.head.append(s);});}
export async function ensureJSZip(){
 if(window.JSZip)return true;
 for(const url of ['https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js','https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js','https://unpkg.com/jszip@3.10.1/dist/jszip.min.js']){
  try{await loadScript(url);if(window.JSZip)return true;}catch(e){}
 }
 return false;
}

/* ASTIG Excel Converter. Conversion logic and review UI are the original convert-into-template code. */
/* ASTIG conversion: XLSX ZIP/XML input and output. No network or persistence. */
(() => {
const HEADERS=['LRN','First Name','Middle Name','Last Name','Extension','Parent Mobile No','Parent Email'];

/* ---------- small helpers ---------- */
const clean=v=>String(v??'').replace(/_x000D_/gi,' ').replace(/\s+/g,' ').trim();
const norm=v=>clean(v).toLowerCase().replace(/[^a-z0-9]/g,'');
const up=s=>String(s||'').replace(/\./g,'').toUpperCase();
const xml=s=>{const d=new DOMParser().parseFromString(s,'application/xml');if(d.getElementsByTagName('parsererror').length)throw Error('Invalid worksheet XML.');return d;};
const tags=(n,t)=>Array.from(n.getElementsByTagNameNS('*',t));
const inPhonetic=t=>{for(let p=t.parentNode;p;p=p.parentNode)if(p.localName==='rPh')return true;return false;};
const text=n=>tags(n,'t').filter(t=>!inPhonetic(t)).map(t=>t.textContent).join('');
const esc=v=>String(v??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const col=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
const idx=s=>[...s.toUpperCase()].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;

/* ---------- name splitting ---------- */
const PARTICLES=new Set(['DE','DEL','DELA','DELOS','DELAS','DI','DA','LA','LAS','LOS','SAN','SANTA','VAN','VON']);
/* Usually the 2nd half of a first name ("Ella MAE", "Mary GRACE") - not treated as a middle name when guessing. */
const SECOND_NAMES=new Set(['MAE','MAY','ANNE','ANN','ROSE','JOY','JANE','GRACE','MARIE','MARI','LYNN','LYN','CLAIRE','CLARE','FAITH','HOPE','LOVE','MARIA','LOUISE','ELAINE','KATE','JOHN','JAMES','PAUL','MARK','ANTHONY','ANDREW','LUIS','JOSEPH','MICHAEL','CARL','KIM','LEE','JAKE','JAY','RYAN','DALE','CJ','ISABEL','ISABELLE','ANGEL','JEAN','JOAN','LOUIE','KEITH','VINCENT','NOEL','LEO']);
const isInitial=t=>/^[A-Za-zÑñ]\.?$/.test(t);
const isSuffix=t=>/^(jr|sr|ii|iii|iv)\.?,?$/i.test(t);
const noMiddle=m=>/^(-+|n\/?a|none|nmn|no middle name)$/i.test(m);

function givenSplit(tokens,guess,notes){
 const t=[...tokens];let mid='';
 if(t.length>1&&isInitial(t.at(-1)))mid=t.pop();
 else if(guess&&t.length>1&&!SECOND_NAMES.has(up(t.at(-1))))mid=t.pop();
 else if(t.length>=3)notes.push('Check whether the last word is a middle name.');
 return [t.join(' '),mid];
}

/* o = {order:'last'|'first', explicit:boolean, guess:boolean} */
function splitName(value,o={}){
 const notes=[];let ext='';
 let name=clean(value).replace(/^\d+\s*[.)]\s*/,'');
 if(/\(modular\)/i.test(name)){notes.push('Enrollment note “modular” omitted from name.');name=name.replace(/\s*\(modular\)/gi,'');}
 name=clean(name.replace(/\s+[-–—]+\s*(?=,|$)/g,'')).replace(/^[\s,;:\-–—]+|[\s,;:\-–—]+$/g,'');
 let parts=name.split(',').map(clean).filter(Boolean);
 /* pull Jr./Sr./II/III/IV out wherever they sit */
 parts=parts.map((p,pi)=>{
   const toks=p.split(' ').filter(Boolean);
   if(pi>0&&toks.length===1&&isSuffix(toks[0])){ext=ext||toks[0].replace(/,$/,'');return '';}
   return toks.filter((t,i)=>{if(i>0&&isSuffix(t)){ext=ext||t.replace(/,$/,'');return false;}return true;}).join(' ');
 }).filter(Boolean);
 if(ext)ext=/^jr/i.test(ext)?'Jr.':/^sr/i.test(ext)?'Sr.':ext.replace(/\./g,'').toUpperCase();

 let first='',middle='',last='';
 if(parts.length>=3){
   last=parts[0];first=parts[1];middle=parts.slice(2).join(' ');
   if(parts.length>3)notes.push('Check extra commas in the original name.');
 }else if(parts.length===2){
   last=parts[0];[first,middle]=givenSplit(parts[1].split(' '),o.guess,notes);
 }else if(parts.length===1){
   const tk=parts[0].split(' ').filter(Boolean);
   if(tk.length<2){first=tk[0]||'';notes.push('Last name is missing.');}
   else{
     let ord=o.order==='last'?'last':'first';
     if(isInitial(tk.at(-1)))ord='last';          /* nobody's surname is a single initial */
     let rest;
     if(ord==='last'){let k=1;while(k<tk.length-1&&PARTICLES.has(up(tk[k-1])))k++;last=tk.slice(0,k).join(' ');rest=tk.slice(k);}
     else{let k=tk.length-1;while(k>1&&PARTICLES.has(up(tk[k-1])))k--;last=tk.slice(k).join(' ');rest=tk.slice(0,k);}
     [first,middle]=givenSplit(rest,o.guess,notes);
     if(!o.explicit)notes.push('Name has no comma; confirm the first/middle/last split.');
   }
 }
 if(noMiddle(middle))middle='';
 return {fields:[first,middle,last,ext],notes};
}

/* ---------- value formatting ---------- */
function fmtLrn(v){return clean(v).replace(/[\s'’`]/g,'');}
function fmtPhone(v,notes){
 let s=clean(v);if(!s)return '';
 const pieces=s.split(/\s*(?:\/|;|,|&|\bor\b)\s*/i).filter(Boolean);
 if(pieces.length>1)notes.push('Several parent numbers were listed; kept the first.');
 s=pieces[0]||'';
 const d=s.replace(/[^\d+]/g,'');
 let m;
 if(/^09\d{9}$/.test(d))return d;
 if(/^9\d{9}$/.test(d))return '0'+d;
 if((m=d.match(/^\+?63(9\d{9})$/)))return '0'+m[1];
 return s;
}

/* ---------- reading cells ---------- */
function cellValue(c,shared){
 const type=c.getAttribute('t'),vEl=tags(c,'v')[0],v=vEl?vEl.textContent:'';
 if(type==='s')return shared[Number(v)]??'';
 if(type==='inlineStr')return text(c);
 if(type==='b')return v==='1'?'TRUE':'FALSE';
 if(type==='e')return '';
 if(type==='str')return v;
 if(/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(v)){const n=Number(v);if(Number.isSafeInteger(n))return String(n);}   /* 1.22E11 -> 122000000000 */
 if(/^-?\d+\.0+$/.test(v))return v.replace(/\.0+$/,'');
 return v;
}

/* ---------- header detection ---------- */
const isParent=h=>/parent|guardian|mother|father|mom|dad/.test(h);
const NAME_PARTS=/^(firstname|lastname|middlename|givenname|surname|familyname|nameextension|extensionname|suffix)/;
function detect(rows){
 let best=null;
 for(let i=0;i<Math.min(rows.length,40);i++){
  const raw=rows[i],h=raw.map(norm);
  const find=fn=>h.findIndex((x,j)=>x&&fn(x,j));
  const pick=pred=>{const c=[];h.forEach((x,j)=>{if(x&&pred(x))c.push(j);});return c.find(j=>isParent(h[j]))??c[0]??-1;};
  const lrn=find(x=>x==='lrn'||x.includes('learnerreference')||(x.startsWith('lrn')&&x.length<=12));
  const first=find(x=>['firstname','givenname','first','fname'].includes(x));
  const last=find(x=>['lastname','surname','familyname','last','lname'].includes(x));
  const middle=find(x=>['middlename','middle','mi','middleinitial'].includes(x));
  const ext=find(x=>['extension','suffix','nameextension','extname'].includes(x));
  const full=find((x,j)=>x.includes('name')&&!isParent(x)&&!NAME_PARTS.test(x)&&!x.includes('school')&&!/^\d+[.)]/.test(clean(raw[j]))&&clean(raw[j]).length<=90);
  const email=pick(x=>x.includes('mail'));
  const phone=pick(x=>!x.includes('mail')&&(x.includes('phone')||x.includes('mobile')||x.includes('contact')||x.includes('cell')));
  if(!(full>=0||(first>=0&&last>=0)))continue;
  const useFull=!(first>=0&&last>=0);
  const m={row:i,lrn,full:useFull?full:-1,first,last,middle,ext,phone,email};
  if(useFull){
    const label=String(raw[full]||'');
    m.lastFirst=/(last\s*name|surname|family\s*name)[\s\S]*(first\s*name|given)/i.test(label);
    m.headerHasMiddle=/middle/i.test(label);
  }
  m.score=[lrn,phone,email,middle,ext].filter(x=>x>=0).length+2;
  if(!best||m.score>best.score)best=m;
 }
 return best;
}

function resolveOrder(map,rows,order){
 if(order==='first'||order==='last')return {order,explicit:true};
 if(map.lastFirst)return {order:'last',explicit:true};
 /* heading is silent: look at the data - mostly commas means a comma got missed */
 const names=rows.map(r=>clean(r[map.full])).filter(n=>n.split(' ').length>1);
 const withComma=names.filter(n=>n.includes(',')).length;
 return {order:names.length&&withComma*2>=names.length?'last':'first',explicit:false};
}

const norm_path=p=>{const out=[];for(const s of p.split('/')){if(s==='..')out.pop();else if(s&&s!=='.')out.push(s);}return out.join('/');};

/* ---------- workbook reading ---------- */
async function readWorkbook(buffer,filename,opts={}){
 const order=opts.order||'auto',middleMode=opts.middle||'auto';
 const zip=await JSZip.loadAsync(buffer);let expanded=0;
 for(const e of Object.values(zip.files)){expanded+=e._data?.uncompressedSize||0;if(expanded>100*1024*1024)throw Error('Workbook is too large after decompression (100 MB limit).');}
 const getFile=p=>zip.file(p)||Object.values(zip.files).find(f=>f.name.toLowerCase()===p.toLowerCase())||null;
 const read=async p=>{const f=getFile(p);if(!f)throw Error('Missing XLSX component: '+p);return xml(await f.async('string'));};
 const wb=await read('xl/workbook.xml'),rels=await read('xl/_rels/workbook.xml.rels');
 const paths=new Map(tags(rels,'Relationship').filter(r=>r.getAttribute('TargetMode')!=='External').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
 const shared=getFile('xl/sharedStrings.xml')?tags(await read('xl/sharedStrings.xml'),'si').map(text):[];
 const found=[],skipped=[],diagnostics=[];

 for(const sh of tags(wb,'sheet')){
  const sheetName=sh.getAttribute('name')||'Sheet';
  try{
   if(sh.getAttribute('state')==='veryHidden')continue;
   if(/^(instructions?|read ?me|notes?|help|guide)$/i.test(sheetName.trim())){skipped.push(sheetName+' (instructions sheet)');continue;}
   const id=sh.getAttribute('r:id')||sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
   const target=paths.get(id);if(!target){skipped.push(sheetName+' (cannot locate sheet data)');continue;}
   const path=target.startsWith('/')?norm_path(target):target.startsWith('xl/')?norm_path(target):norm_path('xl/'+target);
   const sheet=await read(path),sparse=[];
   let prevRow=-1;
   for(const row of tags(sheet,'row')){
    const ri=row.hasAttribute('r')?Number(row.getAttribute('r'))-1:prevRow+1;prevRow=ri;
    if(!(ri>=0&&ri<200000))throw Error('Worksheet has too many rows.');
    const vals=[];let prevCol=-1;
    for(const c of tags(row,'c')){
     const addr=c.getAttribute('r')||'',ci=addr?idx(addr.replace(/[0-9]/g,'')):prevCol+1;prevCol=ci;
     if(ci<0||ci>1000)continue;
     vals[ci]=cellValue(c,shared);
    }
    sparse[ri]=vals;
   }
   /* make every row a dense array: empty cells become '' (sparse holes caused "undefined" crashes) */
   const rows=Array.from({length:sparse.length},(_,i)=>Array.from(sparse[i]||[],v=>v??''));

   if(opts.roster){
    const header=rows.findIndex(row=>['lrn','firstname','lastname'].every(h=>row.map(norm).includes(h)));
    if(header<0)throw Error('Use Excel Converter for '+sheetName+' (expected LRN, First Name and Last Name headings).');
    const columns=HEADERS.slice(0,5).map(h=>rows[header].map(norm).indexOf(norm(h)));
    const records=rows.slice(header+1).map(row=>columns.map(i=>clean(row[i])))
      .filter(fields=>fields.slice(1).some(Boolean) && norm(fields[0])!=='lrn');
    if(records.length)found.push({records,hasLrn:true});
    continue;
   }
   const map=detect(rows);
   if(!map){
    const firstRow=rows.find(r=>r.some(v=>clean(v)))||[];
    diagnostics.push(sheetName+': no heading with a student name found (first row seen: '+firstRow.map(clean).filter(Boolean).slice(0,8).join(' | ')+')');
    skipped.push(sheetName+' (no name column)');continue;
   }
   const get=(r,c)=>c==null||c<0?'':clean(r[c]);
   const ord=map.full>=0?resolveOrder(map,rows.slice(map.row+1),order):null;

   /* Automatic: only guess a middle name if the list does not already write middles as initials */
   let initRatio=0;
   if(map.full>=0){
    const given=rows.slice(map.row+1).map(r=>clean(r[map.full]).split(',')[1]||'')
      .map(s=>s.split(' ').filter(t=>t&&!isSuffix(t))).filter(t=>t.length>1);
    initRatio=given.length?given.filter(t=>isInitial(t.at(-1))).length/given.length:0;
   }
   const guess=middleMode==='on'?true:middleMode==='off'?false:!!(map.lastFirst&&map.headerHasMiddle&&initRatio<0.2);
   const records=[];

   for(let i=map.row+1;i<rows.length;i++){
    const r=rows[i];
    const name=map.full>=0?get(r,map.full):[get(r,map.first),get(r,map.middle),get(r,map.last),get(r,map.ext)].filter(Boolean).join(' ');
    const lrn=fmtLrn(get(r,map.lrn)),phoneRaw=get(r,map.phone),emailRaw=get(r,map.email);
    if(!name&&!lrn)continue;
    if(norm(lrn)==='lrn')continue;                                    /* repeated heading row */
    if(!lrn&&!phoneRaw&&!emailRaw){
      const label=name.replace(/[^A-Za-z ]/g,' ').trim();
      if(!name.includes(',')&&(label.split(/\s+/).length<=1||/^(boys?|girls?|males?|females?|total|section|grade)\b/i.test(label)))continue;   /* "BOYS:", "GIRLS" */
    }
    const notes=[];
    const parsed=map.full>=0
      ?splitName(name,{order:ord.order,explicit:ord.explicit,guess})
      :{fields:[get(r,map.first),get(r,map.middle)&&noMiddle(get(r,map.middle))?'':get(r,map.middle),get(r,map.last),get(r,map.ext)],notes:[]};
    notes.push(...parsed.notes);
    const phone=fmtPhone(phoneRaw,notes);
    let email=emailRaw.replace(/^mailto:/i,'').trim();
    if(email&&!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)){
      const m=email.match(/[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/);          /* "me@x.com / mom@x.com" -> first address */
      if(m){notes.push('Several or messy email entries; kept '+m[0]+'.');email=m[0];}
      else{notes.push('Parent email “'+email+'” is not an email address and was left blank.');email='';}
    }
    records.push({sourceRow:i+1,sourceName:name,fields:[lrn,...parsed.fields,phone,email],notes,confirmed:false});
   }

   /* Drop leftover repeated names that have no LRN/phone/email and match an earlier student */
   const seen=new Set(),kept=[];let dropped=0;
   for(const rec of records){
    const key=norm(rec.sourceName),empty=!rec.fields[0]&&!rec.fields[5]&&!rec.fields[6];
    if(empty&&seen.has(key)){dropped++;continue;}
    seen.add(key);kept.push(rec);
   }
   if(dropped)skipped.push(sheetName+' ('+dropped+' repeated name row(s) with no LRN ignored)');

   if(kept.length)found.push({filename,sheet:sheetName,records:kept,hasLrn:map.lrn>=0});
   else skipped.push(sheetName+' (no students)');
  }catch(e){if(opts.roster)throw e;skipped.push(sheetName+' ('+e.message+')');}
 }

 /* If some sheets have an LRN column, ignore the ones that do not (e.g. an "address" sheet). */
 let output=found;
 if(found.some(g=>g.hasLrn)){
  output=found.filter(g=>g.hasLrn);
  for(const g of found)if(!g.hasLrn)skipped.push(g.sheet+' (no LRN column)');
 }
 if(!output.length){
  const empty=skipped.filter(x=>/no students/.test(x));
  if(empty.length&&!diagnostics.length)throw Error('This file has the right headings but no student rows ('+empty.join(', ')+'). Is it the blank template?');
  throw Error('No student list found. Required headings: Name (or First Name + Last Name). '+diagnostics.join(' ; '));
 }
 return {output,skipped};
}

/* ---------- checks ---------- */
function warnings(record,counts){
 const [lrn,first,,last,,phone,email]=record.fields,out=[];
 if(!lrn)out.push('Missing LRN');else if(!/^\d{12}$/.test(lrn))out.push('LRN must have exactly 12 digits');
 if(lrn&&(counts.get(lrn)||0)>1)out.push('Duplicate LRN across selected lists');
 if(!first)out.push('Missing first name');if(!last)out.push('Missing last name');
 if(phone&&!/^(09\d{9}|\+?639\d{9})$/.test(phone))out.push('Check parent mobile number');
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))out.push('Check parent email');
 if(!record.confirmed)out.push(...record.notes);return out;
}

/* ---------- writing the ASTIG workbook ---------- */
async function makeXlsx(records,headers=HEADERS,review=false){
 const zip=new JSZip(),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const sheet=(rows,mark=false)=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="7" width="28" customWidth="1"/></cols><sheetData>'+rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>'<c r="'+col(j)+(i+1)+'" '+(mark&&i>0&&records[i-1].review&&j<5?'s="1" ':'')+'t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>';
 zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
 zip.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
 zip.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/><sheet name="Instructions" sheetId="2" r:id="rId2"/></sheets></workbook>');
 zip.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>');
 zip.file('xl/worksheets/sheet1.xml',sheet([headers,...records.map(r=>r.fields)],review));
 zip.file('xl/worksheets/sheet2.xml',sheet(['ASTIG - Student Bulk Import Template','','Instructions','1. Enter one student per row, starting at row 2.','2. Do not rename the column headers.','3. Required: LRN, First Name, and Last Name.','4. Parent Mobile No is optional.','5. Enter LRN as text. You may prefix it with an apostrophe.','6. Duplicate LRNs will be rejected.','7. Select Grade and Section in ASTIG during import.'].map(t=>[t])));
 if(review){
  const append=async(path,end,entry)=>zip.file(path,(await zip.file(path).async('string')).replace(end,entry+end));
  await append('[Content_Types].xml','</Types>','<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>');
  await append('xl/_rels/workbook.xml.rels','</Relationships>','<Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>');
  zip.file('xl/styles.xml','<styleSheet xmlns="'+ns+'"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFADAD"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fillId="2" applyFill="1"/></cellXfs></styleSheet>');
  zip.file('xl/worksheets/sheet2.xml',sheet([['Red cells require staff review. Correct the student and LRN in the batch sheet before printing.']]));
 }
 return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
window.Astig={HEADERS,readWorkbook,makeXlsx,warnings,splitName};
})();

export function mountConverter(host,hooks){
host.innerHTML=`<h1>Excel Converter</h1>
<p>Choose your Excel class lists, press Convert, pick the folder where you want the files saved, then rename and download the ASTIG files.</p>
<p>Your student data stays in this browser. Files are not sent to a server. Internet is needed to load the conversion library.</p>
<p><label>Excel files (.xlsx): <input id="files" type="file" accept=".xlsx,.xlsm" multiple></label></p>
<p><label>Names without commas:
  <select id="order">
    <option value="auto">Automatic (use the column heading, else the file)</option>
    <option value="first">First Middle Last</option>
    <option value="last">Last First Middle</option>
  </select></label></p>
<p><label>Middle name when it is not written separately:
  <select id="middle">
    <option value="auto">Automatic (guess only if the list does not already use middle initials)</option>
    <option value="on">Always treat the last given-name word as the middle name</option>
    <option value="off">Keep everything in First Name</option>
  </select></label></p>
<p><label>Section (optional, attached when you send to QR Maker): <input id="conv-section" type="text" placeholder="e.g. 10-A" autocomplete="off"></label></p>
<p><button id="convert" type="button">Convert</button> <button id="clear" type="button" class="secondary">Clear</button></p>
<p id="folder" aria-live="polite"></p>
<p id="status" role="status" aria-live="polite">No files converted yet.</p>
<section id="messages" aria-label="Messages" hidden></section>
<section id="results-wrap" hidden><div id="results" aria-label="Converted files"></div></section>
<p><button id="download-all" type="button" hidden>Download all as ZIP</button> <button id="qr-all" type="button" hidden>Paste all into QR Maker →</button> <button id="copy-all" type="button" hidden class="secondary">Copy all as table</button> <button id="change-folder" type="button" hidden class="secondary">Change folder</button></p>
<details><summary>Supported format and important notes</summary>
<p>Accepts the class-list format with student name, parent name, parent email, parent phone and LRN; a two-column Name / LRN list; separate First / Middle / Last columns; or an existing ASTIG file. Blank columns, numbering columns and extra columns are ignored. If a workbook has several sheets, only sheets with an LRN column are converted (so an "address" sheet is skipped); if no sheet has an LRN column, every sheet with names is converted.</p>
<p>Output columns: LRN, First Name, Middle Name, Last Name, Extension, Parent Mobile No, Parent Email.</p>
<p>Names are split using the heading: “Last Name, First Name, Middle Name” means Last first, whether or not there are commas. In Automatic mode, if most names already end in a middle initial (like “O.”), no other middle names are guessed. Otherwise common second names (Mae, Anne, Grace, Joy…) stay in First Name. Section rows such as “BOYS:” and “GIRLS:” are skipped. Leftover repeated names with no LRN, phone or email are ignored. Check anything flagged under Review and edit. Missing or invalid LRNs are preserved for correction. Duplicate LRNs are flagged across all selected files. Parent names have no field in the ASTIG template.</p>
<p>Ten-digit mobile numbers beginning with 9 receive a leading 0. No LRN digits are guessed. Downloads include all listed students, including any unresolved warnings. ASTIG may reject invalid records. Select the grade and section in ASTIG when importing. Save older .xls files as .xlsx in Excel first.</p>
<p>Choosing a save folder works in Chrome, Edge and other Chromium browsers. In browsers without this feature (Firefox, Safari), files go to your normal Downloads folder instead; turn on “Ask where to save each file” in your browser settings if you want a prompt.</p>
</details>`;
const $=id=>document.getElementById(id);let groups=[],busy=false,views=[],dirHandle=null;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const canPickFolder=typeof window.showDirectoryPicker==='function';

/* ---------- folder picking and saving ---------- */
function updateFolderLabel(){
 const f=$('folder');
 if(dirHandle)f.textContent='Saving to folder: '+dirHandle.name;
 else if(canPickFolder)f.textContent='No folder chosen. Files will go to your normal Downloads folder.';
 else f.textContent='This browser cannot choose a folder. Files will go to your normal Downloads folder.';
 $('download-all').textContent=dirHandle?'Save all to folder':'Download all as ZIP';
 $('change-folder').hidden=!(canPickFolder&&groups.length);
}
/* Must be called straight from a click so the browser allows the picker. */
async function pickFolder(){
 if(!canPickFolder)return 'unsupported';
 try{dirHandle=await window.showDirectoryPicker({id:'astig-output',mode:'readwrite'});return 'ok';}
 catch(e){return e&&e.name==='AbortError'?'cancelled':'error';}
}
async function saveFile(bytes,name,type){
 if(dirHandle){
  try{
   const handle=await dirHandle.getFileHandle(name,{create:true});
   const writable=await handle.createWritable();
   await writable.write(bytes);await writable.close();
   return 'Saved '+name+' to folder “'+dirHandle.name+'”.';
  }catch(e){
   console.error(e);dirHandle=null;updateFolderLabel();
   /* fall through to a normal download */
  }
 }
 download(bytes,name,type);
 return 'Downloaded '+name+' to your Downloads folder.';
}

function counts(){const c=new Map();for(const g of groups)for(const r of g.records){const id=r.fields[0];if(id)c.set(id,(c.get(id)||0)+1);}return c;}
function refresh(){const c=counts();let total=0;for(const v of views){let flagged=0;for(const item of v.rows){const messages=Astig.warnings(item.record,c);item.warning.textContent=messages.join('; ');item.warning.className=messages.length?'warn':'ok';if(!messages.length)item.warning.textContent='OK';if(messages.length)flagged++;}v.summary.textContent=`${v.group.records.length} students. ${flagged} rows need review.`;total+=flagged;}return total;}
function download(bytes,name,type){const url=URL.createObjectURL(new Blob([bytes],{type})),a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
const safe=s=>s.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_');
function outputName(g,i){return safe(g.filename.replace(/\.xlsx?m?$/i,'')+(groups.filter(x=>x.filename===g.filename).length>1?'_'+g.sheet:'')+'_'+(i+1)+'_ASTIG_Bulk_Import.xlsx');}
/* The name the person typed (or the default), cleaned and always ending in .xlsx */
function finalName(g,i){
 let n=safe(String(g.outName||'').trim()).replace(/^\.+/,'');
 if(!n||/^\.xlsx$/i.test(n))n=outputName(g,i);
 return /\.xlsx$/i.test(n)?n:n.replace(/\.(xlsm?|xls)$/i,'')+'.xlsx';
}
/* Names for every file, adding _2, _3 if two files would share a name */
function allNames(){const used=new Set();return groups.map((g,i)=>{let n=finalName(g,i);const base=n.replace(/\.xlsx$/i,'');let k=2;while(used.has(n.toLowerCase()))n=base+'_'+(k++)+'.xlsx';used.add(n.toLowerCase());return n;});}
function report(){const c=counts(),lines=['ASTIG conversion review','Downloads include all rows, including unresolved issues. Select the grade and section in ASTIG.',''];groups.forEach(g=>{lines.push(g.filename+' / '+g.sheet);g.records.forEach(r=>{const w=Astig.warnings(r,c);if(w.length)lines.push('Source row '+r.sourceRow+' — '+r.sourceName+': '+w.join('; '));});lines.push('');});return lines.join('\r\n');}

const XLSX_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function render(){
 views=[];$('results').replaceChildren();
 groups.forEach((g,i)=>{
  if(!g.outName)g.outName=outputName(g,i);
  const section=el('section'),heading=el('h2',g.filename+' — '+g.sheet),summary=el('p'),button=el('button','Download ASTIG Excel'),details=el('details'),label=el('summary','Review and edit names, LRNs and contacts');
  /* rename box */
  const rename=el('label',undefined,'rename'),nameInput=el('input');
  rename.append('File name: ');nameInput.type='text';nameInput.value=g.outName;nameInput.setAttribute('aria-label','Output file name for '+g.filename+' '+g.sheet);
  nameInput.oninput=()=>{g.outName=nameInput.value;};
  nameInput.onblur=()=>{nameInput.value=finalName(g,i);g.outName=nameInput.value;};
  rename.append(nameInput);
  button.type='button';
  button.onclick=async()=>{button.disabled=true;try{nameInput.value=finalName(g,i);g.outName=nameInput.value;$('status').textContent=await saveFile(await Astig.makeXlsx(g.records),g.outName,XLSX_TYPE);}catch(e){$('status').textContent='Download failed: '+e.message;}finally{button.disabled=false;}};
  details.append(label,el('p','Edit any field below. “Checked” acknowledges name-split notes only; it does not dismiss LRN or contact problems.'));
  const table=el('table'),head=el('tr');
  ['Source row','Original name',...Astig.HEADERS,'Checked','Warnings'].forEach(h=>head.append(el('th',h)));
  const thead=el('thead');thead.append(head);table.append(thead);
  const tbody=el('tbody'),rows=[];
  for(const record of g.records){
   const tr=el('tr');tr.append(el('td',record.sourceRow),el('td',record.sourceName));
   record.fields.forEach((value,j)=>{const td=el('td'),input=el('input');input.type='text';input.value=value;input.size=j===6?25:18;input.setAttribute('aria-label',`${g.filename} row ${record.sourceRow} ${Astig.HEADERS[j]}`);input.oninput=()=>{record.fields[j]=input.value.trim();refresh();};td.append(input);tr.append(td);});
   const td=el('td'),check=el('input');check.type='checkbox';check.setAttribute('aria-label',`Checked: ${record.sourceName}`);check.onchange=()=>{record.confirmed=check.checked;refresh();};td.append(check);tr.append(td);
   const warning=el('td');tr.append(warning);tbody.append(tr);rows.push({record,warning});
  }
  table.append(tbody);const wrap=el('div',undefined,'wrap');wrap.append(table);details.append(wrap);
  const qrBtn=el('button','Paste into QR Maker →'),copyBtn=el('button','Copy as table','secondary');qrBtn.type=copyBtn.type='button';
  qrBtn.onclick=()=>sendToQr(g.records);copyBtn.onclick=()=>copyTable(g.records);
  section.append(heading,summary,rename,button,qrBtn,copyBtn,details);$('results').append(section);views.push({group:g,summary,rows});
 });
 $('results-wrap').hidden=!groups.length;
 refresh();$('download-all').hidden=!groups.length;$('qr-all').hidden=!groups.length;$('copy-all').hidden=!groups.length;updateFolderLabel();
}

function showMessages(errors,notes){
 const box=$('messages');box.replaceChildren();
 for(const m of errors)box.append(el('p','⚠ '+m,'err'));
 for(const m of notes)box.append(el('p','ℹ '+m));
 box.hidden=!(errors.length||notes.length);
}

$('convert').onclick=async()=>{
 if(busy)return;
 const files=[...$('files').files];
 if(!files.length){$('status').textContent='Choose at least one .xlsx file first.';return;}
 busy=true;$('convert').disabled=true;$('clear').disabled=true;$('download-all').hidden=true;$('qr-all').hidden=true;$('copy-all').hidden=true;
 /* Ask for the save folder first, while the click is still fresh. */
 const picked=await pickFolder();
 const folderNote=picked==='cancelled'?'No folder chosen, so files will go to your normal Downloads folder.':picked==='error'?'Could not open the folder picker, so files will go to your normal Downloads folder.':'';
 updateFolderLabel();
 groups=[];$('results').replaceChildren();$('results-wrap').hidden=true;showMessages([],[]);
 const errors=[],notes=[];
 if(folderNote)notes.push(folderNote);
 try{
  $('status').textContent='Loading Excel library…';
  if(!await ensureJSZip()){$('status').textContent='The Excel library could not be loaded. Check your internet connection and refresh.';return;}
  const opts={order:$('order').value,middle:$('middle').value};
  for(const file of files){
   $('status').textContent='Converting '+file.name+'…';
   try{
    if(!/\.xls[xm]$/i.test(file.name))throw Error('Only .xlsx files are supported. Open it in Excel and use Save As → Excel Workbook (.xlsx).');
    if(file.size>25*1024*1024)throw Error('File exceeds the 25 MB limit.');
    const result=await Astig.readWorkbook(await file.arrayBuffer(),file.name,opts);
    groups.push(...result.output);
    if(result.skipped.length)notes.push(file.name+': skipped '+result.skipped.join(', '));
   }catch(e){errors.push(file.name+': '+(e&&e.message?e.message:String(e)));console.error(file.name,e);}
  }
  render();
  $('status').textContent=`Converted ${groups.length} list(s), ${groups.reduce((n,g)=>n+g.records.length,0)} students. ${refresh()} rows need review. You can rename each file below before downloading.`;
  showMessages(errors,notes);
 }catch(e){
  $('status').textContent='Something went wrong: '+(e&&e.message?e.message:String(e));console.error(e);
 }finally{busy=false;$('convert').disabled=false;$('clear').disabled=false;}
};

$('change-folder').onclick=async()=>{
 const result=await pickFolder();
 if(result==='ok')$('status').textContent='Folder changed to “'+dirHandle.name+'”.';
 updateFolderLabel();
};

$('download-all').onclick=async()=>{
 const button=$('download-all');button.disabled=true;
 try{
  const names=allNames();
  if(dirHandle){
   let message='';
   for(let i=0;i<groups.length;i++)message=await saveFile(await Astig.makeXlsx(groups[i].records),names[i],XLSX_TYPE);
   await saveFile(report(),'REVIEW_BEFORE_IMPORT.txt','text/plain');
   $('status').textContent=dirHandle?`Saved ${groups.length} file(s) and REVIEW_BEFORE_IMPORT.txt to folder “${dirHandle.name}”.`:message;
  }else{
   const zip=new JSZip();
   for(let i=0;i<groups.length;i++)zip.file(names[i],await Astig.makeXlsx(groups[i].records));
   zip.file('REVIEW_BEFORE_IMPORT.txt',report());
   download(await zip.generateAsync({type:'uint8array',compression:'DEFLATE'}),'ASTIG_Converted_Files.zip','application/zip');
  }
 }catch(e){$('status').textContent='Download failed: '+e.message;}
 finally{button.disabled=false;}
};

$('clear').onclick=()=>{groups=[];views=[];$('files').value='';$('results').replaceChildren();$('results-wrap').hidden=true;showMessages([],[]);$('download-all').hidden=true;$('qr-all').hidden=true;$('copy-all').hidden=true;$('change-folder').hidden=true;$('status').textContent='No files converted yet.';};

updateFolderLabel();

/* ---------- new: send to QR Maker, copy as table ---------- */
const tidy=v=>String(v==null?'':v).replace(/\s+/g,' ').trim();
const allRecords=()=>groups.flatMap(g=>g.records);
const fullName=r=>[r.fields[1],r.fields[2],r.fields[3],r.fields[4]].map(tidy).filter(Boolean).join(' ');
function sendToQr(recs){
 if(!recs.length){$('status').textContent='Nothing to send yet. Convert a file first.';return;}
 const sec=tidy($('conv-section').value);
 const text=['Student name\tLRN\tSection'].concat(recs.map(r=>[fullName(r),tidy(r.fields[0]),sec].join('\t'))).join('\n');
 hooks.sendToQr(text,sec);
}
async function copyTable(recs){
 if(!recs.length)return;
 const text=[Astig.HEADERS.join('\t')].concat(recs.map(r=>r.fields.map(f=>String(f==null?'':f).replace(/[\t\r\n]+/g,' ')).join('\t'))).join('\n');
 let ok=false;
 try{await navigator.clipboard.writeText(text);ok=true;}catch(e){const t=document.createElement('textarea');t.value=text;document.body.appendChild(t);t.select();try{ok=document.execCommand('copy');}catch(x){}t.remove();}
 $('status').textContent=ok?'Copied '+recs.length+' rows. Paste them into Excel.':'Copy failed. Try again.';
}
$('qr-all').onclick=()=>sendToQr(allRecords());
$('copy-all').onclick=()=>copyTable(allRecords());

}
