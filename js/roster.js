const key=name=>name.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/).join(' ');
function similar(a,b){
 if(a===b)return true;
 if(Math.min(a.length,b.length)<4 || Math.abs(a.length-b.length)>1)return false;
 if(a.length>b.length)return similar(b,a);
 let i=0;
 while(i<a.length && a[i]===b[i])i++;
 if(a.length!==b.length)return a.slice(i)===b.slice(i+1);
 return a.slice(i+1)===b.slice(i+1) ||
  (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
}
export function matchRequest(request,rows){
 const name=key(request.name);
 const matches=rows.filter(([,first,middle,last,suffix])=>
  [[first,middle,last,suffix],[last,first,middle,suffix],[first,last,suffix],[last,first,suffix]]
   .some(parts=>key(parts.filter(Boolean).join(' '))===name));
 let reason='';
 if(!matches.length){
  const input=name.split(' ');
  const close=rows.filter(([,first,middle,last,suffix])=>[[first,middle,last,suffix],[first,last,suffix],[last,first,middle,suffix],[last,first,suffix]].some(parts=>{
   const words=key(parts.filter(Boolean).join(' ')).split(' ');
   return words.length===input.length && words.filter((w,i)=>w!==input[i]).length===1 && words.every((w,i)=>similar(w,input[i]));
  }));
  reason=close.length===1?'Check possible match: '+close[0].slice(1).filter(Boolean).join(' '):close.length?'Multiple possible matches':'Name not found';
 }
 else if(matches.length>1)reason='Multiple students match';
 else if(!matches[0][0])reason='Missing LRN';
 else if(!/^\d{12}$/.test(matches[0][0]))reason='LRN must contain 12 digits';
 else if(rows.filter(row=>row[0]===matches[0][0]).length>1)reason='Duplicate LRN';
 const fields=matches.length===1?matches[0].slice():['',request.name,'','',''];
 if(reason)fields[0]='';
 return {fields,reason};
}
