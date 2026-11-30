'use strict';
const fs=require('node:fs'),path=require('node:path');
const fields=[{key:'edYear',label:'Year',rtc:'rtc0',min:2000,max:2099},{key:'edMonth',label:'Month',rtc:'rtc1',min:1,max:12},{key:'edDay',label:'Day',rtc:'rtc2',min:1,max:31},{key:'edHour',label:'Hour',rtc:'rtc3',min:0,max:23},{key:'edMinute',label:'Minute',rtc:'rtc4',min:0,max:59},{key:'edSecond',label:'Second',rtc:'rtc5',min:0,max:59}];
const ref=f=>'home.'+f.key+'.val';
function definitions(){return ['rtc_time','rtc_date','rtc_key'].map(name=>({name,page:name,rtcEditor:true,fields:[],buttons:[]}));}
function initialize(kind){return [...fields.flatMap(f=>[`${ref(f)}=${f.rtc}`,`if(${ref(f)}<${f.min})`,'{',`${ref(f)}=${f.min}`,'}',`if(${ref(f)}>${f.max})`,'{',`${ref(f)}=${f.max}`,'}']),`home.edKind.val=${kind}`];}
function validation(){return ['ok.val=1',...fields.slice(0,3).flatMap(f=>[`if(${ref(f)}<${f.min}||${ref(f)}>${f.max})`,'{','ok.val=0','}']),
 'maxDay.val=31','if(home.edMonth.val==4||home.edMonth.val==6||home.edMonth.val==9||home.edMonth.val==11)','{','maxDay.val=30','}',
 'if(home.edMonth.val==2)','{','maxDay.val=28','rem.val=home.edYear.val%4','if(rem.val==0)','{','maxDay.val=29','}','}',
 'if(home.edDay.val>maxDay.val)','{','ok.val=0','}'];}
function save(kind,datePage){
 if(kind===1)return ['ok.val=1',...fields.slice(3).flatMap(f=>[`if(${ref(f)}<${f.min}||${ref(f)}>${f.max})`,'{','ok.val=0','}']),'if(ok.val==1)','{','rtc3=home.edHour.val','rtc4=home.edMinute.val','rtc5=home.edSecond.val','page '+datePage,'}else','{','error.txt="Invalid time: use 00:00:00 to 23:59:59"','}'];
 return [...validation(),'if(ok.val==1)','{','rtc2=1','rtc0=home.edYear.val','rtc1=home.edMonth.val','rtc2=home.edDay.val','page '+datePage,'}else','{','error.txt="Invalid date. Check month length / leap year."','}'];
}
function renderValues(kind){return fields.slice(kind?3:0,kind?6:3).flatMap((f,i)=>[`cov ${ref(f)},value${i}.txt,0`]);}
function step(f,delta){const val=ref(f);return [`if(${val}${delta>0?'<'+f.max:'>'+f.min})`,'{',val+(delta>0?'++':'--'),'}'];}
function keypadApply(pages){return ['ok.val=0',...fields.flatMap((f,i)=>[`if(home.edSel.val==${i})`,'{',`if(home.edKey.val>=${f.min}&&home.edKey.val<=${f.max})`,'{',`${ref(f)}=home.edKey.val`,'ok.val=1','}','}']),'if(ok.val==1)','{','if(home.edKind.val==1)','{','page '+pages.time,'}else','{','page '+pages.date,'}','}else','{','error.txt="Value outside the allowed range"','}'];}
function svg(name){
 const base=fs.readFileSync(path.resolve(__dirname,'../../nextion-html/assets/background.svg'),'utf8').replace(/^<svg[^>]*>/,'').replace(/<\/svg>\s*$/,'');
 const rect=(x,y,w,h,fill='#143e53',stroke='#2c768d')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${fill}" stroke="${stroke}"/>`;
 const label=(x,y,t,size=16,fill='#eafaff',anchor='start')=>`<text x="${x}" y="${y}" fill="${fill}" font-family="Segoe UI,Arial" font-size="${size}" text-anchor="${anchor}">${t}</text>`;
 let body=base+`<rect width="800" height="63" fill="#173e54"/><path d="M0 62H800" stroke="#03d7e8"/>`+label(284,34,'WATER',10,'#aac9d9')+label(411,36,'°C',17,'#bddbe6');
 body+=label(214,46,'USB 1',8,'#9fbece','middle')+label(258,46,'USB 2',8,'#9fbece','middle');
 const key=name==='rtc_key',kind=name==='rtc_time'?1:0;
 body+=label(35,104,key?'Enter value':kind?'Edit time':'Edit date',27)+label(35,132,key?'Enter a number, then Apply.':'Tap a value for the keypad, or use + and -.',13,'#91b8cb');
 if(key){
  body+=rect(230,147,340,50,'#0b2c40');
  for(let i=0;i<12;i++){const x=230+(i%3)*116,y=209+Math.floor(i/3)*51;body+=rect(x,y,108,44)+label(x+54,y+29,['1','2','3','4','5','6','7','8','9','Clear','0','Back'][i],19,'#dffaff','middle');}
  body+=rect(430,426,130,44)+label(495,454,'Cancel',14,'#dffaff','middle')+rect(580,426,160,44,'#13ceda','#35e7ef')+label(660,454,'Apply',15,'#092f3e','middle');
 }else{
  fields.slice(kind?3:0,kind?6:3).forEach((f,i)=>{const x=112+i*202;body+=label(x+86,171,f.label,16,'#a5d5e3','middle')+rect(x+19,185,134,46)+label(x+86,216,'+',27,'#52e3ed','middle')+rect(x,242,172,68,'#0b2c40')+rect(x+19,321,134,46)+label(x+86,351,'−',27,'#52e3ed','middle');});
  body+=rect(430,419,130,44)+label(495,447,'Cancel',14,'#dffaff','middle')+rect(580,419,160,44,'#13ceda','#35e7ef')+label(660,447,'Save',15,'#092f3e','middle');
 }
 return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">${body}</svg>`;
}
function add({v,c,load,number,text,hotspot,apply,pic,pid}){
 c.push(number('ok'),number('maxDay'),number('rem'));
 const key=v.name==='rtc_key',kind=v.name==='rtc_time'?1:0;
 if(key){
  c.push(apply(text('keyValue',235,149,330,46,'0',pic,2),{vscope:0}));load.push('cov home.edKey.val,keyValue.txt,0');
  for(let i=0;i<12;i++){
   const digit=[1,2,3,4,5,6,7,8,9,null,0,null][i];let lines;
   if(i===9)lines=['home.edKey.val=0','home.edFresh.val=0'];else if(i===11)lines=['home.edKey.val=home.edKey.val/10','home.edFresh.val=0'];
   else lines=['if(home.edFresh.val==1)','{','home.edKey.val=0','home.edFresh.val=0','}','if(home.edSel.val==0)','{','if(home.edKey.val<1000)','{','home.edKey.val=home.edKey.val*10',`home.edKey.val+=${digit}`,'}','}else','{','if(home.edKey.val<10)','{','home.edKey.val=home.edKey.val*10',`home.edKey.val+=${digit}`,'}','}'];
   c.push(hotspot('digit'+i,230+(i%3)*116,209+Math.floor(i/3)*51,108,44,[...lines,'cov home.edKey.val,keyValue.txt,0','error.txt=""']));
  }
  c.push(hotspot('cancel',430,426,130,44,['if(home.edKind.val==1)','{','page '+pid('rtc_time'),'}else','{','page '+pid('rtc_date'),'}']),hotspot('applyKey',580,426,160,44,keypadApply({time:pid('rtc_time'),date:pid('rtc_date')})));
 }else{
  fields.slice(kind?3:0,kind?6:3).forEach((f,i)=>{
   const x=112+i*202;c.push(apply(text('value'+i,x+4,246,164,60,'0',pic,1),{vscope:0}));
   c.push(hotspot('up'+i,x+19,185,134,46,[...step(f,1),...renderValues(kind)]),hotspot('down'+i,x+19,321,134,46,[...step(f,-1),...renderValues(kind)]));
   c.push(hotspot('edit'+i,x,242,172,68,[`home.edSel.val=${kind?i+3:i}`,`home.edKey.val=${ref(f)}`,'home.edFresh.val=1','page '+pid('rtc_key')]));
  });
  load.push(...renderValues(kind));
  c.push(hotspot('cancel',430,419,130,44,['page '+pid('datetime')]),hotspot('save',580,419,160,44,save(kind,pid('datetime'))));
 }
 c.push(apply(text('error',35,key?403:381,730,25,'',pic,0),{vscope:0,pco:64528,xcen:0}));
}
module.exports={fields,definitions,initialize,validation,save,renderValues,step,keypadApply,svg,add};
