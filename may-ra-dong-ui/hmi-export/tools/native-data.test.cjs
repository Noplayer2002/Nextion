'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const native=require('./native-data.cjs');

const colors={neutral:35959,green:20214,blue:24159,red:64657};

// Numeric Nextion registers truncate assignments to integers. This matters for
// /10: plain JavaScript would leave 371/10 as37.1 and test the wrong arithmetic.
function register(value=0){
 let stored=Math.trunc(value);
 return Object.defineProperty({},'val',{
  enumerable:true,
  get(){return stored;},
  set(next){assert.ok(Number.isFinite(next),'numeric register must stay finite');stored=Math.trunc(next);},
 });
}
function state(values={}){
 const initial={warmActive:0,rxAge:0,boardAge:0,waterAge:0,netAge:0,usbAge:0,devState:0,errCode:0,gErr:0,tempWater:371,tempBoard:-1,tempValid:3,tempZoneA:371,tempZoneB:-1,zoneAValid:0,zoneBValid:0,zoneAAge:0,zoneBAge:0,netTcp:0,netCloud:0,...values};
 const home=Object.fromEntries(Object.entries(initial).map(([key,value])=>[key,register(value)]));
 for(let i=0;i<16;i++)home['cfg'+i]={txt:'config at FC'+(0x40+i).toString(16)};
 for(let i=0;i<16;i++)home['bc'+i]={txt:''};
 for(const key of ['netLocal','netMask','netServer','netPort'])home[key]={txt:key+' cache'};
 return {home,nTemp:register(),nDec:register(),tmpTime:{txt:''},out:{txt:'previous value',pco:0},stDev:{txt:''},water:{txt:''}};
}
function run(lines,context){
 const source=lines.map(line=>{
  const conversion=/^cov ([\w.]+),([\w.]+),0$/.exec(line);
  if(conversion)return `${conversion[2]}=String(${conversion[1]})`;
  assert.ok(!/^cov\b/.test(line),'unsupported numeric conversion in test VM: '+line);
  return line;
 }).join('\n');
 vm.runInNewContext(source,context,{timeout:1000});
 return context;
}
function temperature(id,source,values){
 const context=state(values);
 run([...native.field(id,'out'),...native.temperatureColor('out',source)],context);
 return context.out;
}
function network(values){
 const context=state(values);
 for(const [key,id]of Object.entries({wifi:'network-wifi-status',tcp:'network-tcp-status',cloud:'network-cloud-status',description:'network-cloud-description'})){
  context[key]={txt:'old status',pco:0};
  run(native.field(id,key),context);
 }
 run(native.header(),context);
 return context;
}

test('signed tenths render negative fractions, zero and ordinary temperatures',()=>{
 for(const [raw,expected]of [[-1,'-0.1'],[-12,'-1.2'],[0,'0.0'],[371,'37.1'],[370,'37.0']]){
  const context=state({tempWater:raw});
  run(native.formatTenths('out','home.tempWater.val','home.tempValid.val==1||home.tempValid.val==3'),context);
  assert.equal(context.out.txt,expected,'raw tenths '+raw);
  assert.equal(context.home.tempWater.val,raw,'formatting must not alter received data');
 }
});

test('native tank colors combine W1E level with W12 temperature, including missing readings',()=>{
 for(const level of [0,1,2,3])for(const [temp,offset]of [[349,5],[350,9],[369,9],[370,13],[400,13],[401,17],[550,17]]){
  const context=state({waterLevel:level,levelAge:0,tempWater:temp});context.tank={pic:0};
  run(native.bathLevel(40),context);assert.equal(context.tank.pic,40+offset+level);
  run(native.processHeader(),context);assert.equal(context.stDev.txt,'Ready','red water must not create a fault');
 }
 for(const values of [{waterAge:8},{tempValid:0}]){
  const context=state({waterLevel:2,levelAge:0,...values});context.tank={pic:0};
  run(native.bathLevel(40),context);assert.equal(context.tank.pic,43,'valid level with unknown temperature is neutral');
 }
 const context=state({waterLevel:2,levelAge:8});context.tank={pic:0};run(native.bathLevel(40),context);assert.equal(context.tank.pic,40,'stale level uses unknown tank');
});

test('native process header has yellow Warming, Running or LPC Error without a waiting label',()=>{
 for(const [devState,label]of [[-1,'Error'],[0,'Ready'],[1,'Initializing'],[2,'Running'],[3,'Error'],[4,'Ready'],[5,'Warming'],[6,'Error']]){
  const context=state({devState,tempWater:550});run(native.processHeader(),context);assert.equal(context.stDev.txt,label);
  if(label==='Initializing')assert.equal(context.stDev.pco,65098);
 }
 const context=state({devState:5,warmActive:0});run(native.processHeader(),context);assert.equal(context.stDev.txt,'Warming');assert.equal(context.stDev.pco,65098);
 context.home.devState.val=3;run(native.processHeader(),context);assert.equal(context.stDev.txt,'Error');
});

test('Warming shares W12 temperature and FC40 target without using zone or board readings',()=>{
 const context=state({tempWater:374,tempBoard:999,tempZoneA:888});
 run(native.field('warming-temperature','out'),context);assert.equal(context.out.txt,'37.4');
 context.home.cfg0.txt='38.0';run(native.field('warming-target','out'),context);assert.equal(context.out.txt,'38.0');
 context.home.waterAge.val=8;run(native.field('warming-temperature','out'),context);assert.equal(context.out.txt,'--');
});

test('Warming phase retains only LPC state and peripheral summaries expire independently of Ready',()=>{
 const labels=['Ready','Initializing','Running','Error','Complete','Warming'];
 for(const devState of [-1,0,1,2,3,4,5]){
  const context=state({devState,rxAge:60});run(native.field('warming-phase','out'),context);
  assert.equal(context.out.txt,labels[devState]||'Waiting for LPC');
 }
 const context=state({usbNative:2,usbCh376:1,netCloud:3});
 for(const [id,expected]of [['warming-internet','Online'],['warming-usb-native','Barcode'],['warming-usb-ch376','USB flash']]){run(native.field(id,'out'),context);assert.equal(context.out.txt,expected);}
 context.home.netAge.val=8;context.home.usbAge.val=8;
 for(const id of ['warming-internet','warming-usb-native','warming-usb-ch376']){run(native.field(id,'out'),context);assert.equal(context.out.txt,'Waiting');}
 run(native.header(),context);assert.equal(context.stDev.txt,'Ready');
});

test('Warming total and Running zone counts share all sixteen barcode slots',()=>{
 const context=state();for(const i of [0,7,8])context.home['bc'+i].txt='BAG';
 for(const [id,expected]of [['warming-barcode','3 / 16'],['monitor-count-a','2 / 8 bags'],['monitor-count-b','1 / 8 bags']]){run(native.field(id,'out'),context);assert.equal(context.out.txt,expected);}
});

test('Zone A/B have independent validity and never alias water or board channels',()=>{
 for(const a of [0,1])for(const b of [0,1]){
  const zoneA=temperature('zone-temp-a','home.tempZoneA.val',{zoneAValid:a,zoneBValid:b,tempWater:999,tempBoard:888});
  const zoneB=temperature('zone-temp-b','home.tempZoneB.val',{zoneAValid:a,zoneBValid:b,tempWater:999,tempBoard:888});
  assert.equal(zoneA.txt,a?'37.1':'--','Zone A validity '+a);
  assert.equal(zoneA.pco,a?colors.red:colors.neutral);
  assert.equal(zoneB.txt,b?'-0.1':'--','Zone B validity '+b);
  assert.equal(zoneB.pco,b?colors.blue:colors.neutral);
 }
});

test('readouts expire by their own ages while FSM and other fresh values remain independent',()=>{
 for(const age of [8,9,60]){
  for(const [id,source]of [['zone-temp-a','home.tempZoneA.val'],['zone-temp-b','home.tempZoneB.val']]){
   const result=temperature(id,source,{rxAge:0,zoneAAge:age,zoneBAge:age,zoneAValid:1,zoneBValid:1});
   assert.equal(result.txt,'--');assert.equal(result.pco,colors.neutral);
  }
  const context=state({rxAge:0,waterAge:age});run(native.header(),context);
  assert.equal(context.water.txt,'--');assert.equal(context.stDev.txt,'Ready');
 }
 const fresh=temperature('zone-temp-a','home.tempZoneA.val',{rxAge:60,zoneAValid:1});
 assert.equal(fresh.txt,'37.1','fresh W14 does not require W31');
 const context=state({rxAge:60});run(native.header(),context);assert.equal(context.water.txt,'37.1');
});

test('temperature color boundaries use tenths consistently at30 and37 degrees',()=>{
 for(const [raw,expected]of [[-1,colors.blue],[0,colors.blue],[299,colors.blue],[300,colors.green],[370,colors.green],[371,colors.red]]){
  const actual=temperature('zone-temp-a','home.tempZoneA.val',{tempZoneA:raw,zoneAValid:1});
  assert.equal(actual.pco,expected,'Zone A raw '+raw);
 }
});

test('TCP and four-level Wi-Fi/cloud statuses remain independent for all valid status pairs',()=>{
 const cloudLabels=['Offline','Waiting','Error','Online'];
 const cloudColors=[colors.red,colors.neutral,colors.red,colors.green];
 for(const netTcp of [0,1])for(const netCloud of [0,1,2,3]){
  const actual=network({netTcp,netCloud,devState:0});
  assert.equal(actual.wifi.txt,netCloud===0?'Offline':'Connected');
  assert.equal(actual.tcp.txt,netTcp===1?'Connected':'Offline');
  assert.equal(actual.cloud.txt,cloudLabels[netCloud]);
  assert.equal(actual.cloud.pco,cloudColors[netCloud]);
  assert.equal(actual.stDev.txt,'Ready','network state must not set machine Error');
 }
 assert.equal(network({netCloud:1}).description.txt,'Waiting for cloud confirmation');
 assert.equal(network({netCloud:3}).description.txt,'Two-way connection confirmed');
});

test('unknown or stale network data displays Waiting with neutral status text',()=>{
 for(const values of [{netTcp:-1,netCloud:-1},{netTcp:1,netCloud:3,netAge:8}]){
  const actual=network(values);
  for(const key of ['wifi','tcp','cloud']){
   assert.equal(actual[key].txt,'Waiting',key);
   assert.equal(actual[key].pco,colors.neutral,key);
  }
 }
});

test('Ready/Error follows only the LPC FSM, independently from network and readout state',()=>{
 for(const devState of [0,1,2,4,5]){
  const actual=network({devState,netTcp:0,netCloud:2,errCode:0});
  assert.equal(actual.stDev.txt,['Ready','Initializing','Running','Error','Ready','Warming'][devState]);
  assert.equal(actual.home.gErr.val,0);
 }
 for(const values of [{devState:3},{devState:-1},{devState:6}]){
  const context=state({...values,netTcp:1,netCloud:3});
  run(native.header(),context);
  assert.equal(context.stDev.txt,'Error');
  assert.equal(context.home.gErr.val,1);
 }
});

test('board temperature, masks, W32, stale data and boot cannot override accepted Standby',()=>{
 for(const overrides of [{tempBoard:501},{tempBoard:600},{tempValid:0},{tempValid:1},{errCode:0xE003},{rxAge:60},{boardAge:60}]){
  const context=state({devState:0,...overrides});run(native.header(),context);assert.equal(context.stDev.txt,'Ready',JSON.stringify(overrides));
 }
 const boot=state({devState:0,tempValid:0});run(native.header(true),boot);assert.equal(boot.stDev.txt,'Ready');
 const unknown=state({devState:-1});run(native.header(),unknown);assert.equal(unknown.stDev.txt,'Error');
 const latched=state({tempBoard:250,devState:3,errCode:0});run(native.header(),latched);assert.equal(latched.stDev.txt,'Error');
});
test('config fields follow FC40..4F order with FC43 maximum and FC44 minimum',()=>{
 const order=['sp_t_operator','sp_t_hot','sp_fan','t_max','t_min','t_offset_1','r_cal_1','t_offset_2','r_cal_2','t_offset_3','r_cal_3','t_offset_4','r_cal_4','pid_kp','pid_ti','pid_td'];
 for(let i=0;i<order.length;i++){
  const context=state();
  run(native.field('calib-'+order[i],'out'),context);
  assert.equal(context.out.txt,'config at FC'+(0x40+i).toString(16),order[i]);
 }
 assert.deepEqual(native.cfgKeys,order);
});

test('network address fields display their corresponding cached protocol fields',()=>{
 for(const [id,key]of [['network-local-ip','netLocal'],['network-subnet-mask','netMask'],['network-server-ip','netServer'],['network-server-port','netPort']]){
  const context=state();run(native.field(id,'out'),context);
  assert.equal(context.out.txt,key+' cache');
 }
});

test('global defaults wait for received data and expose all16 config slots',()=>{
 const definitions=native.globals({number:(name,value,global)=>({name,value,global}),variable:name=>({name}),apply:(target,attributes)=>({...target,...attributes})});
 const byName=new Map(definitions.map(definition=>[definition.name,definition]));
 assert.ok(byName.get('rxAge').value>=8,'initial screen data must be stale');
 assert.equal(byName.get('devState').value,-1);
 assert.equal(byName.get('tempValid').value,0);
 for(const key of ['zoneAValid','zoneBValid'])assert.equal(byName.get(key).value,0,'unmapped zones start unknown');
 assert.equal(byName.get('netTcp').value,-1);
 assert.equal(byName.get('netCloud').value,-1);
 for(let i=0;i<16;i++){
  const config=byName.get('cfg'+i);
  assert.equal(config.txt,'--');assert.equal(config.vscope,1);
 }
});
test('native USB sprites follow both ports independently, including detach and stale data',()=>{
 for(const native of [-1,0,1,2,3])for(const ch376 of [-1,0,1,2,3])for(const usbAge of [0,8]){
  const context=state({usbNative:native,usbCh376:ch376,usbAge});context.usba={pic:-1};context.usbb={pic:-1};
  run(nativeModulePictures(),context);
  const index=value=>usbAge<8&&value>=0&&value<=2?value+1:0;
  assert.equal(context.usba.pic,26+index(native));assert.equal(context.usbb.pic,30+index(ch376));
 }
 function nativeModulePictures(){return require('./native-data.cjs').usbPictures(26);}
});

