'use strict';
const fs=require('node:fs'),path=require('node:path'),crc=require('./hmi-crc.cjs');
const {root,source,entries,blob,clone,find,apply,set,event,pageRoot,picture,hotspot,text,timer,variable,buildClock,page}=require('./hmi-core.cjs');
const rtcEditor=require('./rtc-native.cjs');
const live=require('./native-data.cjs');
const ascii=require('./ascii-native.cjs');
const configEditor=require('./calib-editor-native.cjs');
const views=[...JSON.parse(fs.readFileSync(path.join(root,'current-views/views.json'))),...rtcEditor.definitions(),...configEditor.definitions()];
const pages=[],rtcWrites=[],pid=name=>views.findIndex(v=>v.name===name);
function number(name,value=0,global=false){const c=variable(name);return apply(c,{sta:0,val:value,vscope:global?1:0})}
const go=name=>['page '+pid(name)];
const started=['home.gRun.val=1','home.gElap.val=0','home.gLeft.val=home.gDur.val*60',...go('monitor')];
const run=['if('+live.ready+')','{','if(home.gMode.val==1)','{','if(home.gDur.val>0)','{',...started,'}','}else','{',...started,'}','}'];
function setupTarget(timed,barcode){return timed?(barcode?'setup_tb':'setup_t'):(barcode?'setup_b':'setup')}
for(let i=0;i<views.length;i++){
 const v=views[i],pic=4+i,c=[pageRoot(v.name),picture(pic),apply(picture(40+views.length),{objname:'head',x:0,y:0,w:800,h:63,endx:799,endy:62,vscope:0}),apply(picture(4+views.length),{objname:'wifi',x:756,y:14,w:28,h:24,endx:783,endy:37,vscope:0})],load=[],tick=[];
 const preparation=v.name==='home';
 c.push(apply(text('stDev',45,17,preparation?230:300,34,'Error',40+views.length,2),{xcen:0,vscope:0}),apply(text('clk',preparation?520:485,11,preparation?225:260,40,'00:00 | 00/00/0000',40+views.length,0),{vscope:0}),variable('tmpTime'),number('vLed'),number('nTemp'),number('nDec'));
 if(preparation)c.push(apply(text('prepTitle',285,16,230,32,'Preparation',40+views.length,4),{vscope:0}));
 const clock=buildClock('clk',[{attr:'rtc3',pad:true},':',{attr:'rtc4',pad:true},' | ',{attr:'rtc2',pad:true},'/',{attr:'rtc1',pad:true},'/',{attr:'rtc0'}]);
 const status=live.processHeader();
 const age=['if(home.rxSecond.val!=rtc5)','{','home.rxSecond.val=rtc5',...configEditor.tick(),...['rxAge','levelAge','waterAge','boardAge','zoneAAge','zoneBAge','netAge','usbAge'].flatMap(name=>['if(home.'+name+'.val<60)','{','home.'+name+'.val++','}']),'}'];
 const wifi=['wifi.pic='+(4+views.length),'if(home.netCloud.val>0)','{','if(home.netAge.val<8)','{','wifi.pic='+(5+views.length),'}','}'];
 load.push(...age,...clock,...status,...wifi);
 tick.push(...age,...clock,...status,...wifi,'if(home.gRun.val==1)','{','home.gElap.val++','if(home.gMode.val==1)','{','if(home.gLeft.val>0)','{','home.gLeft.val--','}','if(home.gLeft.val==0)','{','home.gRun.val=0','}','}','}');
 c.push(timer('tmLed',600,['if(vLed.val==0)','{','if(home.gErr.val==0)','{','cirs 29,33,5,stDev.pco','}else','{','cirs 29,33,5,63488','}','vLed.val=1','}else','{','cirs 29,33,5,6371','vLed.val=0','}']));
 if(v.name==='home'){
  for(const [name,val]of [['gErr',1],['gMode',0],['gScan',0],['gDur',0],['gRun',0],['gElap',0],['gLeft',0]])c.push(number(name,val,true));
  for(const f of rtcEditor.fields)c.push(number(f.key,f.min,true));
  for(const name of ['edKind','edSel','edKey','edFresh'])c.push(number(name,0,true));
  for(let b=0;b<16;b++)c.push(apply(variable('bc'+b),{sta:1,txt:'',txt_maxl:32,vscope:1}));
  c.push(...live.globals({number,variable,apply}));
  c.push(...ascii.globals({number,variable,apply}));
 }
 if(v.name==='home'){
  const action=apply(text('startAction',282,400,236,64,'Start',pic,4),{vscope:0,pco:40408});event(action,'codesup',['if('+live.ready+')','{',...go('setup'),'}']);c.push(action);
  const permission=['tsw startAction,0','startAction.pco=40408','if('+live.ready+')','{','tsw startAction,1','startAction.pco=20214','}'];load.push(...permission);tick.push(...permission);
 }
 if(v.name==='home'){
  for(const [port,x]of [[0,78],[1,176]])c.push(apply(picture(6+views.length+port*4),{objname:port?'usbb':'usba',x,y:403,w:36,h:30,endx:x+35,endy:432,vscope:0}));
  const peripherals=live.usbPictures(6+views.length);load.push(...peripherals);tick.push(...peripherals);
 }
 if(v.name==='home'){const tank=v.fields.find(f=>f.id==='warming-level');if(tank){const base=19+views.length;c.push(apply(picture(base),{objname:'tank',x:tank.x,y:tank.y,w:tank.w,h:tank.h,endx:tank.x+tank.w-1,endy:tank.y+tank.h-1,vscope:0}));const drawing=live.bathLevel(base,'tank');load.push(...drawing);tick.push(...drawing);}}
 let fieldIndex=0;
 for(const f of v.fields.filter(f=>!['device-status-text','home-clock','water-temperature','water-level','warming-level'].includes(f.id))){
  let name=f.id.replace(/^network-|^calib-/g,'').replace(/[^a-zA-Z0-9_]/g,'').slice(0,14)||'bag'+fieldIndex;
  let {x,y,w,h}=f,value=f.text||'',font=2;
  if(v.page==='barcode'&&!f.id){name='bag'+fieldIndex;w=290;h=24;y-=3;font=0;value='Awaiting scan';const lines=[`${name}.txt="Awaiting scan"`,`if(home.bc${fieldIndex}.txt!="")`,'{',`${name}.txt=home.bc${fieldIndex}.txt`,'}'];load.push(...lines);tick.push(...lines);fieldIndex++;}
  if(f.id==='count-a'||f.id==='count-b'){font=0;w=50;x-=10;}
  if(v.page==='detail'&&!f.id){name='bag'+fieldIndex;w=610;h=26;y-=2;font=0;value='No barcode';const slot=(v.zoneB?8:0)+fieldIndex;const lines=[`${name}.txt="No barcode"`,`if(home.bc${slot}.txt!="")`,'{',`${name}.txt=home.bc${slot}.txt`,'}'];load.push(...lines);tick.push(...lines);fieldIndex++;}
  if(f.id==='session-phase'){name='phase';font=0;value='Not running';}
  if(f.id==='session-timer'){name='runTime';font=2;}
  if(f.id==='session-mode'){name='modeLabel';font=0;}
  if(f.id==='zone-temp-a'||f.id==='zone-temp-b'){font=6;w=215;h=Math.max(h,76);}
  if(f.id.startsWith('warming-')){font=f.id==='warming-temperature'?8:0;}
  if(f.id==='preparation-count'){name='prepCount';font=0;}
  if(f.id.startsWith('preparation-barcode-')){name='prepCode'+f.id.slice('preparation-barcode-'.length);font=0;}
  if(f.id==='monitor-count-a'||f.id==='monitor-count-b'){font=0;w=Math.max(w,100);}
  if(v.name==='cal_oper'){w=140;}
  if(v.name==='cal_pid'){x-=25;w=100;}
  if(f.id.startsWith('network-')&&f.id.includes('status')){font=0;x-=14;w+=28;h=Math.max(h,24);}
  if(f.id==='network-cloud-description'){font=0;x-=35;w+=35;}
  if(f.id==='date-time')name='timeText';if(f.id==='date-date')name='dateText';
  if(f.id==='detail-temperature'){font=0;x=665;y=114;w=110;h=24;value=value.replace(/[^\x20-\x7e]/g,'');}
  value=value.replace(/[^\x20-\x7e]/g,'-');
  const t=text(name,x,y,Math.max(w,40),Math.max(h,font===0?18:30),value,pic,font);set(t,'vscope',0);
  if(v.name==='cal_oper'||v.page==='barcode'||v.page==='detail'||f.id.startsWith('preparation-barcode-'))set(t,'xcen',0);
  if(f.id.startsWith('preparation-barcode-'))set(t,'isbr',0);
  if(f.id==='zone-temp-a')set(t,'pco',24159);if(f.id==='zone-temp-b')set(t,'pco',18358);
  c.push(t);
  if(v.name==='cal_oper'&&f.id.startsWith('calib-')){const index=configEditor.keys.indexOf(f.id.slice(6));if(index>=0)event(t,'codesup',configEditor.initialize(index,pid('cal_edit')));}
  const data=live.field(f.id,name);load.push(...data);tick.push(...data);
  if(f.id==='zone-temp-a'||f.id==='zone-temp-b'){const color=live.temperatureColor(name,f.id==='zone-temp-a'?'home.tempZoneA.val':'home.tempZoneB.val');load.push(...color);tick.push(...color);}
  if(f.id==='detail-temperature'){const zone=v.zoneB?'B':'A';const lines=live.formatTenths(name,'home.tempZone'+zone+'.val','home.zone'+zone+'Valid.val==1');lines.push(`${name}.txt+=" C"`);load.push(...lines);tick.push(...lines);}
 }
 if(v.name==='cal_oper'){c.push(apply(text('disinfLabel',304,246,191,24,'Disinfection temp.',pic,0),{sta:1,bco:2407,pco:65535,xcen:0}));c.push(apply(text('cfgNotice',65,430,670,24,'Tap a value to edit',pic,0),{vscope:0,xcen:0}));load.push(...configEditor.status('cfgNotice'));tick.push(...configEditor.status('cfgNotice'));}
 if(v.calibEditor)configEditor.add({c,load,tick,text,apply,event,pic,pid});
 if(v.name==='datetime'){
  const back=apply(text('settingsBack',650,78,125,38,'Settings',pic,0),{vscope:0,xcen:1});event(back,'codesup',go('settings'));c.push(back);
  const dt=[...buildClock('timeText',[{attr:'rtc3',pad:true},' : ',{attr:'rtc4',pad:true},' : ',{attr:'rtc5',pad:true}]),...buildClock('dateText',[{attr:'rtc0'},' - ',{attr:'rtc1',pad:true},' - ',{attr:'rtc2',pad:true}])];load.push(...dt);tick.push(...dt);
 }
 if(v.name==='monitor'){
  c.push(number('workN'),number('partN'));
  const stop=apply(text('stopLabel',626,429,148,38,'Prepare session',pic,0),{vscope:0,sta:0,pco:391});event(stop,'codesup',['home.gRun.val=0',...go('setup')]);c.push(stop);
  const modeLabel=['if(home.gMode.val==1)','{','modeLabel.txt="Timed"','}else','{','modeLabel.txt="Manual"','}','if(home.gRun.val==1)','{','stopLabel.txt="Stop session"','}else','{','stopLabel.txt="Prepare session"','}'];load.push(...modeLabel);tick.push(...modeLabel);
  const display=['phase.txt="Waiting"','if(home.rxAge.val<8)','{','if(home.devState.val==0)','{','phase.txt="Ready"','}','if(home.devState.val==1)','{','phase.txt="Init"','}','if(home.devState.val==2)','{','phase.txt="Running"','}','if(home.devState.val==3)','{','phase.txt="Error"','}','if(home.devState.val==4)','{','phase.txt="End"','}','if(home.devState.val==5)','{','phase.txt="Warming"','}','}','if(home.gMode.val==1)','{','workN.val=home.gLeft.val','}else','{','workN.val=home.gElap.val','}','partN.val=workN.val/60','cov partN.val,tmpTime.txt,0','runTime.txt=tmpTime.txt','runTime.txt+=":"','partN.val=workN.val%60','if(partN.val<10)','{','runTime.txt+="0"','}','cov partN.val,tmpTime.txt,0','runTime.txt+=tmpTime.txt'];load.push(...display);tick.push(...display);
 }
 if(v.timed){
  c.push(apply(text('duration',249,324,95,42,'0',pic,2),{vscope:0}),text('durHint',48,373,320,23,'Tap left - / right + to set minutes',pic,0));
  load.push('cov home.gDur.val,duration.txt,0');
  c.push(hotspot('durDown',249,324,47,42,['if(home.gDur.val>0)','{','home.gDur.val--','}','cov home.gDur.val,duration.txt,0']),hotspot('durUp',296,324,48,42,['if(home.gDur.val<1440)','{','home.gDur.val++','}','cov home.gDur.val,duration.txt,0']));
 }
 if(v.page==='setup'){load.push('home.gMode.val='+(v.timed?1:0),'home.gScan.val='+(v.barcode?1:0));}
 if(v.page==='detail'){
  c.push(timer('tmBack',3000,go('monitor')));
  event(c[0],'codesdown',['tmBack.en=0']);event(c[0],'codesup',['tmBack.en=0','tmBack.en=1']);
  event(c[1],'codesdown',['tmBack.en=0']);event(c[1],'codesup',['tmBack.en=0','tmBack.en=1']);
 }
 if(v.name==='boot')c.push(timer('tmBoot',1800,go('home')));
 if(v.rtcEditor)rtcEditor.add({v,c,load,number,text,hotspot,apply,pic,pid});
 let n=0;
 for(const b of v.buttons){
  let lines=[];
  const map={'preparation-open-barcodes':'barcode','open-settings':'settings','settings-back':'home','warming-open-running':'monitor','monitor-configure':'setup','monitor-barcodes':'barcode','open-start':'setup','open-info':'info','open-network':'network','open-calib':'cal_oper','open-datetime':'datetime','open-history':'history','open-barcode':'barcode','date-home':'settings','date-back':'settings','network-home':'home','network-back':'home','calib-home':'settings','calib-back':'settings','monitor-menu':'home','zone-a':'detail_a','zone-b':'detail_b','detail-return-now':'monitor','new-run':'setup'};
  if(b.mainScreen)lines=go(b.mainScreen);
  else if(b.settingsTarget)lines=go(b.settingsTarget==='calib'?'cal_oper':b.settingsTarget);
  else if(b.id==='edit-time')lines=[...rtcEditor.initialize(1),...go('rtc_time')];
  else if(b.id==='edit-date')lines=[...rtcEditor.initialize(0),...go('rtc_date')];
  else if(b.id==='warming-open-running')lines=[];
  else if(b.id==='new-run'&&v.name==='monitor')lines=[];
  else if(map[b.id])lines=go(map[b.id]);
  else if(b.tab)lines=go({operating:'cal_oper',sensors:'cal_sens',pid:'cal_pid'}[b.tab]);
  else if(b.cls.includes('flow-back'))lines=go(v.page==='detail'?'monitor':v.page==='barcode'?'setup':v.page==='setup'?'monitor':'home');
  else if(b.cls.includes('support-back')||b.cls.includes('support-open-menu'))lines=go(v.page==='boot'?'home':'settings');
  else if(b.cls.includes('support-replay'))lines=go('boot');
  else if(b.id==='mode-manual')lines=go(setupTarget(false,!!v.barcode));
  else if(b.id==='mode-timed')lines=go(setupTarget(true,!!v.barcode));
  else if(b.cls.includes('scan-toggle'))lines=go(setupTarget(!!v.timed,!v.barcode));
  else if(b.id==='prepare-next')lines=v.barcode?go('barcode'):run;
  else if(b.id==='barcode-run')lines=run;
  if(lines.length&&b.w>0&&b.h>0)c.push(hotspot('nav'+n++,b.x,b.y,b.w,b.h,lines));
 }
 c.push(timer('tmUart',50,ascii.code()),timer('tmClock',1000,tick));event(c[0],'codesloadend',load);
 for(const component of c){const font=component.attrs.find(a=>a.name==='font');if(font){const old=font.bytes.readUIntLE(0,font.bytes.length);if(old<3){const mapped=[3,8,5][old];set(component,'font',mapped);const height=component.attrs.find(a=>a.name==='h');const minimum=[18,48,32][old];if(height&&height.bytes.readUIntLE(0,height.bytes.length)<minimum){set(component,'h',minimum);const y=component.attrs.find(a=>a.name==='y').bytes.readUIntLE(0,2);set(component,'endy',y+minimum-1);}}}const componentName=component.attrs.find(a=>a.name==='objname').bytes.toString('ascii');for(const block of component.events){const writes=block.lines.filter(line=>/^\s*rtc[0-6]\s*=/.test(line));if(writes.length){if(componentName!=='save'||!['rtc_time','rtc_date'].includes(v.name))throw Error('Unexpected automatic RTC write: '+v.name+'.'+componentName);rtcWrites.push({page:v.name,component:componentName,event:block.kind,writes});}}}
 pages.push({name:i+'.pa',pageName:v.name,data:page(v.name,c),componentCount:c.length});
}
const imageFiles=[...views.map(v=>v.name),'wifi_0','wifi_1',...[0,1].flatMap(p=>[0,1,2,3].map(s=>'usb_'+p+'_'+s)),...['unknown','0','1','2','3'].map(state=>'water-level-'+state),...['unknown','0','1','2','3'].map(state=>'warming-level-'+state),...['blue','green','yellow','red'].flatMap(tone=>[0,1,2,3].map(level=>'warming-level-'+level+'-'+tone)),'clean-header'];
const imageEntries=[];for(let i=0;i<imageFiles.length;i++){const pair=require('./hmi-images.cjs').encodePair(fs.readFileSync(path.join(root,'current-views',imageFiles[i]+'.png')));imageEntries.push({name:(4+i)+'.is',data:pair.is},{name:(4+i)+'.i',data:pair.i});}
const originals=entries.filter(e=>/\.(i|is|zi)$/.test(e.name)).map(e=>({name:e.name,data:Buffer.from(blob(e))}));
const fontEntries=[18,24,32,72,88,48].map((size,i)=>({name:(5+i)+'.zi',data:fs.readFileSync(path.join(root,'fonts','SegoeUI'+size+'.zi'))}));
const refs=[...Array.from({length:4+imageFiles.length},(_,i)=>({type:'i',name:i+'.i'})),...['0.zi','3.zi','4.zi',...fontEntries.map(f=>f.name)].map(name=>({type:'zi',name})),...pages.map(p=>({type:'pa',name:p.name}))];
const main=Buffer.alloc(96+refs.length*16);blob(entries.find(e=>e.name==='main.HMI')).copy(main,0,0,96);main.writeUInt32LE(refs.length,28);refs.forEach((r,i)=>{main.write(r.type,96+i*16,8,'ascii');main.write(r.name,104+i*16,8,'ascii')});crc.sealManifest(main);
const program=Buffer.from('// Test1 ASCII frames are parsed by tmUart on every page.\r\nint sys0=0,sys1=0,sys2=0\r\nbaud=115200\r\ndim=100\r\nrecmod=1\r\npage 6\r\n','ascii');
if(/^\s*rtc[0-6]\s*=/m.test(program.toString('ascii')))throw Error('Startup must not overwrite the RTC');
const all=[{name:'Program.s',data:program},{name:'main.HMI',data:main},...originals,...fontEntries,...imageEntries,...pages];
const prefix=Buffer.from(source.subarray(0,0x700000));prefix.fill(0,0,0x100000);prefix.writeUInt32LE(all.length,0);let offset=prefix.length;
all.forEach((e,i)=>{const at=4+i*28;prefix.write(e.name,at,16,'ascii');prefix.writeUInt32LE(offset,at+16);prefix.writeUInt32LE(e.data.length,at+20);prefix[at+25]=(e.data.length>>>8)&255;prefix[at+26]=(e.data.length>>>16)&255;prefix[at+27]=(e.data.length>>>24)&255;offset+=e.data.length});
crc.sealDirectory(prefix);prefix.copy(prefix,0x80000,0,4+all.length*28+4);
const output=Buffer.concat([prefix,...all.map(e=>e.data)]),validation=crc.validate(output);if(!validation.valid)throw Error(JSON.stringify(validation));
const target=path.join(root,'build',path.basename(process.argv[2]||'may_ra_dong_ui_preparation_barcode.HMI'));fs.writeFileSync(target,output);fs.writeFileSync(path.join(root,'build/current-structure.json'),JSON.stringify({target,pages:pages.map(p=>({name:p.pageName,components:p.componentCount})),validation},null,2));fs.writeFileSync(path.join(root,'build/rtc-write-audit.json'),JSON.stringify({startupWritesRtc:false,rtcWrites},null,2));console.log(JSON.stringify({target,bytes:output.length,pages:pages.length,checksumsValid:validation.valid,rtcWriteHandlers:rtcWrites.length}));
