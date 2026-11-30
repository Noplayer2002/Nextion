'use strict';
// Read the serialized editor source, without modifying it or exporting assets.
const fs=require('node:fs');
const crc=require('./hmi-crc.cjs');
const zstr=bytes=>bytes.toString('utf8').replace(/\0.*$/s,'');
function readHmi(input){
 const bytes=Buffer.isBuffer(input)?input:fs.readFileSync(input);
 const directory=crc.parseDirectory(bytes).filter(e=>!e.deleted);
 const blob=entry=>bytes.subarray(entry.offset,entry.offset+entry.size);
 const program=directory.find(e=>e.name==='Program.s');
 const pages=directory.filter(e=>/\.pa$/.test(e.name)).map(entry=>{
  const page=blob(entry),components=[];
  for(let index=0;index<page.readUInt32LE(12);index++){
   const offset=56+page.readUInt32LE(56+index*12),length=page.readUInt32LE(60+index*12);
   const data=page.subarray(offset,offset+length);let pos=0;
   const string=()=>{if(pos+4>data.length)throw Error('Invalid HMI string');const size=data.readUInt32LE(pos);pos+=4;if(pos+size>data.length)throw Error('HMI string outside component');const value=data.subarray(pos,pos+size).toString('utf8');pos+=size;return value;};
   const marker=string();if(!/^att-\d+$/.test(marker))throw Error('Invalid component marker');
   const attributes={},events=[];
   for(let n=0;n<Number(marker.split('-')[1]);n++){
    const size=data.readUInt32LE(pos)-0x10,name=zstr(data.subarray(pos+4,pos+12));
    if(size<1||pos+20+size>data.length)throw Error('Invalid component attribute');
    const value=data.subarray(pos+20,pos+20+size);
    attributes[name]=['objname','txt','path'].includes(name)||size>6?zstr(value):value.readUIntLE(0,size);
    pos+=20+size;
   }
   while(pos+4<=data.length){
    const marker=string();if(!marker)break;
    const match=/^(codes\w*)-(\d+)$/.exec(marker);if(!match)throw Error('Invalid event marker '+marker);
    events.push({kind:match[1],lines:Array.from({length:Number(match[2])},()=>string())});
   }
   if(pos!==data.length)throw Error('Unparsed HMI component bytes');
   components.push({index,attributes,events});
  }
  return {file:entry.name,name:zstr(page.subarray(24,40)),components};
 }).sort((a,b)=>parseInt(a.file)-parseInt(b.file));
 return {program:program?blob(program).toString('utf8'):'',pages,validation:crc.validate(bytes)};
}
module.exports={readHmi};
