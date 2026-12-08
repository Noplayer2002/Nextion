'use strict';
const fs=require('node:fs'),path=require('node:path');
const crc=require('./hmi-crc.cjs');
const root=path.resolve(__dirname,'..');
const baseHmiPath=[path.resolve(root,'../../may_ra_dong.HMI'),path.resolve(root,'build/may_ra_dong_v2.HMI')].find(p=>fs.existsSync(p));
if(!baseHmiPath)throw Error('Missing base template HMI (may_ra_dong.HMI or build/may_ra_dong_v2.HMI)');
const source=fs.readFileSync(baseHmiPath);
const project=JSON.parse(fs.readFileSync(path.join(__dirname,'project.json')));
const entries=crc.parseDirectory(source).filter(e=>!e.deleted);
const blob=e=>source.subarray(e.offset,e.offset+e.size);
const template=project.pages.find(p=>p.name==='page0');
const find=name=>template.components.find(c=>c.attributes.objname===name);
const clone=c=>({attrs:c.rawAttributes.map(a=>({name:a.name,bytes:Buffer.from(a.hex,'hex')})),events:c.events.map(e=>({kind:e.kind,lines:[...e.lines]}))});
const num=(n,w)=>{const b=Buffer.alloc(w);b.writeUIntLE(n<0?n+2**(8*w):n,0,w);return b};
const set=(c,key,value)=>{
 const a=c.attrs.find(a=>a.name===key);if(!a)throw Error('Missing attr '+key);
 a.bytes=typeof value==='string'?Buffer.from(value||'\0','ascii'):num(value,a.bytes.length);return c;
};
const apply=(c,attrs)=>{for(const [k,v]of Object.entries(attrs))set(c,k,v);return c};
const event=(c,kind,lines)=>{const e=c.events.find(e=>e.kind===kind);if(e)e.lines=lines;else c.events.push({kind,lines});return c};
const blankEvents=c=>{for(const e of c.events)e.lines=[];return c};
const u32=n=>num(n,4),str=s=>{const b=Buffer.from(s,'ascii');return Buffer.concat([u32(b.length),b])};
function serializeComponent(c,id){
 set(c,'id',id);
 const chunks=[str('att-'+c.attrs.length)];
 for(const a of c.attrs){const h=Buffer.alloc(20);h.writeUInt32LE(0x10+a.bytes.length);h.write(a.name,4,8,'ascii');chunks.push(h,a.bytes)}
 for(const e of c.events){chunks.push(str(e.kind+'-'+e.lines.length));for(const line of e.lines)chunks.push(str(line))}
 chunks.push(u32(0));return Buffer.concat(chunks);
}
function page(name,components){
 const chunks=components.map(serializeComponent);
 const header=Buffer.from(blob(entries.find(e=>e.name==='0.pa')).subarray(0,56));
 const table=Buffer.alloc(chunks.length*12);let at=table.length;
 chunks.forEach((b,i)=>{table.writeUInt32LE(at,i*12);table.writeUInt32LE(b.length,i*12+4);at+=b.length});
 header.writeUInt32LE(56+at,4);header.writeUInt32LE(chunks.length,12);header.fill(0,24,40);header.write(name,24,16,'ascii');
 return crc.sealPage(Buffer.concat([header,table,...chunks]));
}
function pageRoot(name){return blankEvents(apply(clone(find('page0')),{objname:name}));}
function picture(pic){return blankEvents(apply(clone(find('p0')),{objname:'bg',x:0,y:0,w:800,h:480,endx:799,endy:479,pic}));}
function hotspot(name,x,y,w,h,lines){
 const c=blankEvents(clone(find('p1')));c.attrs=c.attrs.filter(a=>a.name!=='pic');
 apply(c,{type:109,objname:name,x,y,w,h,endx:x+w-1,endy:y+h-1,sendkey:0});event(c,'codesup',lines);return c;
}
function text(name,x,y,w,h,value,pic,font=2){
 const c=blankEvents(clone(find('txtTime')));
 return apply(c,{objname:name,x,y,w,h,endx:x+w-1,endy:y+h-1,txt:value,txt_maxl:64,font,picc:pic,sta:0,pco:65535,xcen:1,ycen:1,vscope:1});
}
function timer(name,ms,lines){const c=blankEvents(clone(find('tmTime')));apply(c,{objname:name,tim:ms,en:1});event(c,'codestimer',lines);return c}
function variable(name){const c=blankEvents(clone(find('vaTemp')));return apply(c,{objname:name,vscope:0})}
function buildClock(target,parts){
 const lines=[`${target}.txt=""`];
 for(const p of parts){
  if(typeof p==='string'){lines.push(`${target}.txt+="${p}"`);continue}
  if(p.pad)lines.push(`if(${p.attr}<10)`,'{',`${target}.txt+="0"`,'}');
  lines.push(`cov ${p.attr},tmpTime.txt,0`,`${target}.txt+=tmpTime.txt`);
 }
 return lines;
}
const dateClock=[...buildClock('timeText',[{attr:'rtc3',pad:true},' : ',{attr:'rtc4',pad:true},' : ',{attr:'rtc5',pad:true}]),...buildClock('dateText',[{attr:'rtc0'},' - ',{attr:'rtc1',pad:true},' - ',{attr:'rtc2',pad:true}])];

module.exports={root,source,entries,blob,clone,find,apply,set,event,blankEvents,pageRoot,picture,hotspot,text,timer,variable,buildClock,page};
