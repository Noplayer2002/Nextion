'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const native=require('./native-data.cjs');
const ascii=require('./ascii-native.cjs');
const {createMachine,register,helpers}=require('./nextion-script-vm.cjs');

function frame(fc,payload=''){
 const bytes=Buffer.from(payload,'latin1');
 const hex=n=>n.toString(16).toUpperCase().padStart(2,'0');
 const sum=87+fc+bytes.length+[...bytes].reduce((a,b)=>a+b,0);
 return ':W'+hex(fc)+hex(bytes.length)+payload+hex((-sum)&255)+'\r\n';
}
function machine(initial={}){
 const result=createMachine([...native.globals(helpers),...ascii.globals(helpers)],initial);
 result.tick=()=>result.run(ascii.code());
 result.feed=(data,ticks=1)=>{result.push(data);for(let i=0;i<ticks;i++)result.tick();return result;};
 return result;
}
function drain(result,maxTicks=50){
 for(let i=0;i<maxTicks&&result.bytes.length;i++)result.tick();
 assert.equal(result.bytes.length,0,'serial buffer should drain within the bounded number of ticks');
 return result;
}

test('W1E level frames retain their cache across navigation, reject bad input and expire independently',()=>{
 const m=machine();const show=()=>{m.run(native.waterLevel(34));return m.context.lvl.pic;};
 assert.equal(m.home.waterLevel.val,-1);assert.equal(show(),34);
 m.feed(frame(0x31,'0000'));
 for(const payload of ['00','01','02','03']){
  for(const char of frame(0x1e,payload))m.feed(char);
  assert.equal(m.home.waterLevel.val,Number(payload));assert.equal(m.home.levelAge.val,0);assert.equal(show(),35+Number(payload));
 }
 m.home.levelAge.val=4;
 for(const payload of ['','1','001','04','-1',' 1','0A'])m.feed(frame(0x1e,payload));
 m.feed(frame(0x1e,'01').replace(/..\r\n$/,'00\r\n'));
 assert.equal(m.home.waterLevel.val,3);assert.equal(m.home.levelAge.val,4);assert.equal(show(),38);
 m.home.levelAge.val=8;m.feed(frame(0x31,'0000'));assert.equal(show(),34);
 m.feed(frame(0x1e,'02'));assert.equal(show(),37);
 m.home.rxAge.val=8;assert.equal(show(),37,'fresh W1E does not require W31');
 m.home.levelAge.val=8;assert.equal(show(),34);
 m.run(native.header());assert.equal(m.context.stDev.txt,'Ready');
});

test('script VM follows Nextion left-to-right integer arithmetic and signed32 registers',()=>{
 const m=createMachine();m.run(['nTemp.val=4+3*100/4','nDec.val=371/10*10']);
 assert.equal(m.context.nTemp.val,175);assert.equal(m.context.nDec.val,370);
 m.run(['nTemp.val=2147483647','nTemp.val+=1']);assert.equal(m.context.nTemp.val,-2147483648);
});

test('Warming and Ready follow validated W31; every later status replaces Start permission',()=>{
 const m=machine();assert.equal(m.home.warmDone.val,0);
 const mayStart=()=>{m.context.page=-1;m.run(['if('+native.ready+')','{','page 99','}']);return m.context.page===99;};
 assert.equal(mayStart(),false);
 for(const fsm of ['0005','0000','0003','0000','0002','0004','0001','0005','0000']){
  for(const byte of frame(0x31,fsm))m.feed(byte);
  const value=Number(fsm);assert.equal(m.home.devState.val,value);
  assert.equal(m.home.warmDone.val,value===0?1:0);assert.equal(m.home.warmActive.val,value===5?1:0);
  assert.equal(mayStart(),value===0);
  m.run(native.processHeader());assert.equal(m.context.stDev.txt,['Ready','Initializing','Running','Error','Ready','Warming'][value]);
  if(value===5)assert.equal(m.context.stDev.pco,65098);
 }
 m.feed(frame(0x31,'0005'));m.feed(frame(0x12,'370')+frame(0x1e,'03')+frame(0x32,'0000')+frame(0x33,'3'));
 assert.equal(mayStart(),false,'temperature, full tank and W32 cannot complete warming');
 for(const invalid of [frame(0x31,'0006'),frame(0x31,'0000').replace(/..\r\n$/,'00\r\n'),frame(0x31,'000')])m.feed(invalid);
 assert.equal(m.home.devState.val,5);assert.equal(mayStart(),false);
 m.feed(frame(0x31,'0000'));m.home.rxAge.val=60;assert.equal(mayStart(),true,'last LPC state is retained independently of readout expiry');
 m.home.warmDone.val=1;m.home.warmActive.val=1;m.feed(frame(0x31,'0003'));assert.equal(mayStart(),false,'a prior completion cannot bypass Error');
});

test('W12 is the primary tank temperature; W11 and W13 cannot overwrite it',()=>{
 const m=machine();for(const char of frame(0x12,'0371'))m.feed(char);
 assert.equal(m.home.tempWater.val,371);assert.equal(m.home.tempValid.val,1);
 m.feed(frame(0x11,'999')+frame(0x13,'888')+frame(0x33,'0')+frame(0x31,'0000'));
 assert.equal(m.home.tempWater.val,371);assert.equal(m.home.tempValid.val,1);
 m.run(native.header());assert.equal(m.context.water.txt,'37.1');assert.equal(m.context.stDev.txt,'Ready');
 m.feed(frame(0x12,'-001'));assert.equal(m.home.tempWater.val,-1);
});

test('only a valid FSM heartbeat refreshes link age; unrelated traffic cannot manufacture Ready',()=>{
 const m=machine();const bootAge=m.home.rxAge.val;
 m.feed(frame(0x12,'250')+frame(0x33,'3')+frame(0x20,'13')+frame(0x32,'0000'));
 assert.equal(m.home.rxAge.val,bootAge);assert.equal(m.home.devState.val,-1);
 m.feed(frame(0x31,'0006')+frame(0x31,'GGGG'));assert.equal(m.home.rxAge.val,bootAge);
 m.feed(frame(0x31,'0000'));assert.equal(m.home.rxAge.val,0);
 m.home.rxAge.val=6;m.feed(frame(0x01,'BAG01'.padEnd(32,' ')));assert.equal(m.home.rxAge.val,6);
 m.feed(frame(0x31,'0000').replace(/..\r\n$/,'00\r\n'));assert.equal(m.home.rxAge.val,6,'a corrupt FSM frame is not a heartbeat');
});

test('legacy sensor masks do not suppress an accepted W12 tank reading',()=>{
 const m=machine();m.feed(frame(0x33,'3'));assert.equal(m.home.tempValid.val,0);
 m.feed(frame(0x12,'371'));for(const mask of ['0','1','2','3']){m.feed(frame(0x33,mask));assert.equal(m.home.tempValid.val,1);}
 assert.equal(m.home.tempWater.val,371);
});

test('bad header, length, LRC and CRLF cannot overwrite accepted values and resynchronize to a following frame',()=>{
 const malformed=[
  ':X1103371AA\r\n',
  ':W1G03371AA\r\n',
  ':W11G3371AA\r\n',
  ':W1121'+'1'.repeat(33)+'AA\r\n',
  frame(0x12,'371').replace(/..\r\n$/,'00\r\n'),
  frame(0x12,'371').slice(0,-2)+'\n\r',
  frame(0x12,'371').slice(0,-2)+'\n\n',
 ];
 for(const bad of malformed){
  const m=machine({tempWater:123});m.feed(bad);drain(m);assert.equal(m.home.tempWater.val,123,'reject '+JSON.stringify(bad));
  m.feed(frame(0x12,'456'));drain(m);assert.equal(m.home.tempWater.val,456,'recover after '+JSON.stringify(bad));
 }
 const combined=machine();combined.feed(malformed.join('')+frame(0x12,'500'));drain(combined);assert.equal(combined.home.tempWater.val,500);
});

test('partial header and incomplete payload wait for further bytes and stalled data eventually recovers',()=>{
 for(const prefix of [':',':W',':W11',':W1104',':W110403']){
  const m=machine();m.feed(prefix);for(let i=0;i<10;i++)m.tick();
  assert.equal(Buffer.from(m.bytes).toString('latin1'),prefix,'preserve partial '+prefix);
  for(let i=0;i<25;i++)m.tick();
  m.feed(frame(0x12,'499'));drain(m);assert.equal(m.home.tempWater.val,499);
 }
 const complete=frame(0x12,'501');const m=machine();m.feed(complete.slice(0,6));
 for(let i=0;i<10;i++)m.tick();m.feed(complete.slice(6));assert.equal(m.home.tempWater.val,501);
});

test('noise processing and frame dispatch are bounded while unprocessed bytes remain for later ticks',()=>{
 const m=machine();m.feed('x'.repeat(130)+frame(0x12,'250'));
 assert.ok(m.bytes.length>=66,'one tick must not consume unlimited noise');drain(m);assert.equal(m.home.tempWater.val,250);
 const many=machine();many.feed(Array.from({length:12},(_,i)=>frame(0x12,String(100+i))).join(''));
 assert.equal(many.home.tempWater.val,107,'one tick handles at most eight frames');
 assert.ok(many.bytes.length>0);drain(many);assert.equal(many.home.tempWater.val,111);
});

test('barcode bytes preserve colon, quote and backslash, replace shorter data, and clear empty or padded slots',()=>{
 const exact='BAG:"C:\\scan\\slot:'.padEnd(32,'1');assert.equal(exact.length,32);
 const m=machine();m.feed(frame(0x01,exact));assert.equal(m.home.bc0.txt,exact);
 m.feed(frame(0x01,'BAG2'));assert.equal(m.home.bc0.txt,exact,'short wire payload is invalid; Test1 barcode slots have exactly32 bytes');
 m.feed(frame(0x01,'BAG2'.padEnd(32,' ')));assert.equal(m.home.bc0.txt,'BAG2');
 m.feed(frame(0x01,''));assert.equal(m.home.bc0.txt,'BAG2','LEN0 must not clear a slot');
 m.feed(frame(0x01,'BAG3'.padEnd(32,' ')));assert.equal(m.home.bc0.txt,'BAG3');
 m.feed(frame(0x01,' '.repeat(32)));assert.equal(m.home.bc0.txt,'');
 m.feed(frame(0x10,'LAST-SLOT'.padEnd(32,' ')));assert.equal(m.home.bc15.txt,'LAST-SLOT');
 const trailingColon='X'.repeat(31)+':';m.feed(frame(0x10,trailingColon));assert.equal(m.home.bc15.txt,trailingColon,'payload colons are data, including the final byte');
});

test('numeric payloads validate digits and signed32 bounds before updating temperatures or formatted config',()=>{
 const m=machine({tempWater:371});
 for(const payload of ['', '-', '+25','25.0','2A5','12 3','2147483648','-2147483648','99999999999999999999999999999999']){
  m.feed(frame(0x12,payload));drain(m);assert.equal(m.home.tempWater.val,371,'reject '+JSON.stringify(payload));
 }
 for(const [payload,expected]of [['0',0],['-000',0],['-001',-1],['2147483647',2147483647],['-2147483647',-2147483647]]){
  m.feed(frame(0x12,payload));assert.equal(m.home.tempWater.val,expected,payload);
 }
 for(let i=0;i<16;i++){
  const raw=i%2?'-015':'0370';m.feed(frame(0x40+i,raw));assert.equal(m.home['cfg'+i].txt,i%2?'-1.5':'37.0');
 }
 m.feed(frame(0x40,'oops'));assert.equal(m.home.cfg0.txt,'37.0');
});

test('network, USB and error codes decode their independent wire fields',()=>{
 const m=machine();
 m.feed(frame(0x1A,'192.168.1.88')+frame(0x1B,'255.255.255.0')+frame(0x1C,'192.168.1.100')+frame(0x1D,'5000')+frame(0x20,'13')+frame(0x30,'12')+frame(0x32,'E003'));
 assert.equal(m.home.netLocal.txt,'192.168.1.88');assert.equal(m.home.netMask.txt,'255.255.255.0');
 assert.equal(m.home.netServer.txt,'192.168.1.100');assert.equal(m.home.netPort.txt,'5000');
 assert.equal(m.home.netTcp.val,1);assert.equal(m.home.netCloud.val,3);assert.equal(m.home.usbNative.val,1);assert.equal(m.home.usbCh376.val,2);assert.equal(m.home.errCode.val,0xE003);
 m.feed(frame(0x20,'00')+frame(0x30,'00')+frame(0x32,'0000'));
 assert.equal(m.home.netTcp.val,0);assert.equal(m.home.netCloud.val,0);assert.equal(m.home.usbNative.val,0);assert.equal(m.home.usbCh376.val,0);assert.equal(m.home.errCode.val,0);
 for(const payload of ['23','14','A3','1','130']){m.feed(frame(0x20,payload));assert.equal(m.home.netTcp.val,0);assert.equal(m.home.netCloud.val,0);}
 for(const payload of ['GGGG','123','12345']){m.feed(frame(0x32,payload));assert.equal(m.home.errCode.val,0);}
});

test('network addresses and ports reject invalid payloads without replacing the last confirmed value',()=>{
 const m=machine();m.feed(frame(0x1A,'192.168.1.88')+frame(0x1D,'5000'));
 for(const payload of ['1.2.3','1.2.3.4.5','256.1.1.1','1..2.3','a.2.3.4','1.2.3.-1']){
  m.feed(frame(0x1A,payload));assert.equal(m.home.netLocal.txt,'192.168.1.88',payload);
 }
 for(const payload of ['65536','-1','port','123456']){m.feed(frame(0x1D,payload));assert.equal(m.home.netPort.txt,'5000',payload);}
 m.feed(frame(0x1D,'0'));assert.equal(m.home.netPort.txt,'0','read-only UI retains port0 accepted by the LPC bridge');
 m.feed(frame(0x1D,'65535'));assert.equal(m.home.netPort.txt,'65535');
});

test('nonprintable payload bytes and unknown function codes cannot mutate or refresh cached device state',()=>{
 const m=machine({rxAge:6});
 for(const payload of ['BAG\x00','BAG\x1F','BAG\x7F','BAG\xFF']){m.feed(frame(0x01,payload.padEnd(32,' ')));drain(m);assert.equal(m.home.bc0.txt,'');}
 m.feed(frame(0x70,'anything'));assert.equal(m.home.rxAge.val,6);assert.equal(m.home.devState.val,-1);
});

test('page navigation retains global cache and an in-flight frame for the next page parser timer',()=>{
 const m=machine();const data=frame(0x12,'501');m.feed(data.slice(0,8));
 // Page-local objects can be replaced while UART and home.* global registers
 // persist; every page executes this same generated parser event.
 m.context.tmpTime={txt:'new page'};m.context.nTemp=register();
 m.feed(data.slice(8)+frame(0x33,'3')+frame(0x31,'0002'));
 assert.equal(m.home.tempWater.val,501);assert.equal(m.home.tempValid.val,1);assert.equal(m.home.devState.val,2);
 m.run(native.header());assert.equal(m.context.stDev.txt,'Running','Running FSM controls status independently from hot board reading');
 m.feed(frame(0x12,'500'));m.run(native.header());assert.equal(m.context.stDev.txt,'Running');
});

test('all16 barcode function codes reach their own slot and lowercase hexadecimal is accepted',()=>{
 const m=machine();m.feed(Array.from({length:16},(_,i)=>frame(i+1,('BAG'+String(i+1).padStart(2,'0')).padEnd(32,' '))).join(''));drain(m);
 for(let i=0;i<16;i++)assert.equal(m.home['bc'+i].txt,'BAG'+String(i+1).padStart(2,'0'));
 const uppercase=frame(0x4A,'-015');const lowercase=uppercase.slice(0,2)+uppercase.slice(2,6).toLowerCase()+uppercase.slice(6,-4)+uppercase.slice(-4,-2).toLowerCase()+uppercase.slice(-2);
 m.feed(lowercase);assert.equal(m.home.cfg10.txt,'-1.5');
});

test('raw ASCII input starts Error and uses only accepted FSM for every status transition',()=>{
 const m=machine();const status=()=>{m.run(native.header());return m.context.stDev.txt;};
 assert.equal(status(),'Error');
 m.feed(frame(0x12,'500')+frame(0x33,'3')+frame(0x32,'0000'));assert.equal(status(),'Error','other functions cannot invent a known FSM');
 m.feed(frame(0x31,'0000'));assert.equal(status(),'Ready');
 m.feed(frame(0x12,'501')+frame(0x33,'0'));assert.equal(status(),'Ready','board over50 and invalid mask are LPC responsibilities');
 m.feed(frame(0x12,'499')+frame(0x31,'0003'));assert.equal(status(),'Error');
 m.feed(frame(0x31,'0000')+frame(0x32,'E003'));assert.equal(status(),'Ready','W32 does not override the FSM function');
 m.feed(frame(0x32,'0000'));assert.equal(status(),'Ready');
 m.home.rxAge.val=8;m.home.waterAge.val=60;assert.equal(status(),'Ready','stale readouts retain last accepted Standby');
 for(const invalid of [frame(0x31,'GGGG'),frame(0x31,'0006'),frame(0x31,'0003').replace(/..\r\n$/,'00\r\n')]){m.feed(invalid);assert.equal(status(),'Ready');assert.equal(m.home.rxAge.val,8);}
 for(const [fsm,expected]of [['0001','Initializing'],['0002','Running'],['0003','Error'],['0004','Ready'],['0005','Warming'],['0000','Ready']]){m.feed(frame(0x31,fsm));assert.equal(status(),expected);}
});

test('actual compiled Test1 C bridge UART1 output updates every generated HMI field and transitions Error to Ready',()=>{
 const directory=path.resolve(__dirname,'../../analysis/ascii-protocol-qa');
 const manifest=JSON.parse(fs.readFileSync(path.join(directory,'c-bridge-manifest.json'),'utf8'));
 const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
 for(const source of manifest.sources)if(fs.existsSync(source.path)){
  assert.equal(hash(fs.readFileSync(source.path)),source.sha256,'C source changed; regenerate actual UART fixtures with generate-ascii-fixture.cjs');
 }
 const m=machine();
 function receive(mode){
  const definition=manifest.fixtures[mode],data=fs.readFileSync(path.join(directory,definition.file));
  assert.equal(hash(data),definition.sha256);assert.equal(data.length,definition.bytes);
  const frames=data.toString('latin1').split('\r\n');assert.equal(frames.pop(),'');assert.equal(frames.length,46);
  let frameIndex=0,maxBuffered=0;
  // The real bridge emits one complete frame every20ms. The HMI parser event
  // runs every50ms; do not hide a serial-buffer overflow by feeding a full cycle
  // into a test-only unlimited queue in one instant.
  for(let time=10;time<=950;time+=10){
   if(time%20===0&&frameIndex<frames.length){m.push(frames[frameIndex++]+'\r\n');maxBuffered=Math.max(maxBuffered,m.bytes.length);assert.ok(m.bytes.length<=1024);}
   if(time%50===0)m.tick();
  }
  assert.equal(frameIndex,46);drain(m);assert.ok(maxBuffered<=126,'at most three42-byte barcode packets arrive between ticks; actual='+maxBuffered);
  m.run(native.header());
 }
 receive('error');
 assert.equal(m.home.tempWater.val,371);assert.equal(m.home.tempValid.val,1);assert.equal(m.home.waterLevel.val,1);
 assert.equal(m.home.devState.val,3);assert.equal(m.home.errCode.val,0xE003);assert.equal(m.context.stDev.txt,'Error');assert.equal(m.home.rxAge.val,0);
 assert.equal(m.home.netLocal.txt,'192.168.1.88');assert.equal(m.home.netMask.txt,'255.255.255.0');assert.equal(m.home.netServer.txt,'192.168.1.100');assert.equal(m.home.netPort.txt,'5000');
 assert.equal(m.home.netTcp.val,1);assert.equal(m.home.netCloud.val,3);assert.equal(m.home.usbNative.val,2);assert.equal(m.home.usbCh376.val,1);
 for(let i=0;i<16;i++){
  assert.equal(m.home['cfg'+i].txt,i%2?'-1.5':'37.0');
  const barcode=i===15?'X'.repeat(31)+':':'BAG'+String(i+1).padStart(2,'0')+':"C:\\scan\\slot:';
  assert.equal(m.home['bc'+i].txt,barcode);
 }
 assert.equal(m.home.tempZoneA.val,364);assert.equal(m.home.tempZoneB.val,376);assert.equal(m.home.zoneAValid.val,1);assert.equal(m.home.zoneBValid.val,1);
 receive('warming');assert.equal(m.home.devState.val,5);assert.equal(m.home.warmActive.val,1);assert.equal(m.home.warmDone.val,0);assert.equal(m.context.stDev.txt,'Warming');assert.equal(m.context.stDev.pco,65098);
 receive('ready');assert.equal(m.home.warmActive.val,0);assert.equal(m.home.warmDone.val,1);
 assert.equal(m.home.tempWater.val,371);assert.equal(m.home.waterLevel.val,3);assert.equal(m.home.devState.val,0);assert.equal(m.home.errCode.val,0);assert.equal(m.context.stDev.txt,'Ready');
});

test('old board readout remains unavailable while fresh or stale Standby remains Ready; zones are not hardware aliases',()=>{
 const m=machine();m.feed(frame(0x12,'500')+frame(0x33,'3')+frame(0x31,'0000'));
 m.run(native.header());assert.equal(m.context.stDev.txt,'Ready');
 m.home.waterAge.val=8;
 m.feed(frame(0x31,'0000')+frame(0x33,'3'));assert.equal(m.home.rxAge.val,0);assert.equal(m.home.waterAge.val,8);
 m.run(native.header());assert.equal(m.context.stDev.txt,'Ready');
 m.run([...native.field('zone-temp-b','out'),...native.temperatureColor('out','home.tempZoneB.val')]);
 assert.equal(m.context.out.txt,'--');assert.equal(m.context.out.pco,35959);
 m.feed(frame(0x12,'500')+frame(0x33,'3'));assert.equal(m.home.waterAge.val,0);
 m.run(native.header());assert.equal(m.context.stDev.txt,'Ready');
 m.run(native.field('zone-temp-b','out'));assert.equal(m.context.out.txt,'--','W12 is tank, not Zone B');
 m.run(native.field('zone-temp-a','out'));assert.equal(m.context.out.txt,'--','W11 is board, not Zone A');
});

module.exports={frame,machine};


test('Section 7 zones decode signed tenths independently, ignore other channels and expire separately',()=>{
 const m=machine();m.feed(frame(0x14,'-15'));assert.equal(m.home.tempZoneA.val,-15);assert.equal(m.home.zoneAValid.val,1);assert.equal(m.home.zoneBValid.val,0);
 m.feed(frame(0x31,'0000')+frame(0x15,'382'));m.run(native.field('zone-temp-a','out'));assert.equal(m.context.out.txt,'-1.5');m.run(native.field('zone-temp-b','out'));assert.equal(m.context.out.txt,'38.2');
 m.home.zoneAAge.val=7;m.home.zoneBAge.val=8;
 m.feed(frame(0x12,'371')+frame(0x13,'888')+frame(0x11,'999')+frame(0x16,'777')+frame(0x14,'37.1'));
 assert.equal(m.home.tempZoneA.val,-15);assert.equal(m.home.zoneAAge.val,7);
 m.run(native.field('zone-temp-b','out'));assert.equal(m.context.out.txt,'--');
 m.feed(frame(0x15,'0'));assert.equal(m.home.zoneBAge.val,0);m.run(native.field('zone-temp-b','out'));assert.equal(m.context.out.txt,'0.0','a received zero is a real value, absent sensors must omit frames');
 m.feed(frame(0x40,'0370')+frame(0x41,'0550'));m.run(native.field('warming-target','out'));assert.equal(m.context.out.txt,'37.0');
});
