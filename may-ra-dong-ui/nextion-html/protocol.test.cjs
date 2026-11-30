const {test}=require('node:test'),assert=require('node:assert/strict'),p=require('./protocol.js');
test('W1E accepts exact two-digit water levels, leaving temperature and FSM independent',()=>{
 const d={temperatures:{water:37.1},fsm:0};
 for(const payload of ['00','01','02','03']){
  const frame=p.decode(p.encode(0x1e,payload));assert.ok(frame);assert.equal(p.apply(d,frame),true);assert.equal(d.waterLevel,Number(payload));
 }
 for(const payload of ['','1','001','04','-1',' 1','1 ','0A']){assert.equal(p.apply(d,{fc:0x1e,payload}),false);assert.equal(d.waterLevel,3);}
 assert.equal(d.temperatures.water,37.1);assert.equal(p.deviceStatus(d),'ready');
});
test('actual ESP/LPC frames validate length and numeric-byte LRC',()=>{
 assert.deepEqual(p.decode(':W20021323\r\n'),{fc:0x20,payload:'13'});
 assert.equal(p.encode(0x11,'371'),':W1103371FA\r\n');
 for(const bad of [':W1103371FB',':W1104371FA',':W20021S00'])assert.equal(p.decode(bad),null);
});
test('Ready/Error follows only the last accepted LPC FSM, including standby during boot',()=>{
 for(const [fsm,expected]of [[null,'error'],[-1,'error'],[0,'ready'],[1,'initializing'],[2,'running'],[3,'error'],[4,'ready'],[5,'warming'],[6,'error']])assert.equal(p.deviceStatus({fsm}),expected,'FSM '+fsm);
 for(const overrides of [{sensorMask:null},{sensorMask:0},{sensorMask:1},{boot:true},{board:null},{board:NaN},{board:50.1},{connected:false},{error:0xE003}])assert.equal(p.deviceStatus({fsm:0,...overrides}),'ready');
 const d={temperatures:{},network:{},calib:{},fsm:null};
 assert.equal(p.deviceStatus(d),'error');
 assert.equal(p.apply(d,{fc:0x31,payload:'0000'}),true);
 for(const [fc,payload]of [[0x12,'501'],[0x33,'0'],[0x32,'E003']])assert.equal(p.apply(d,{fc,payload}),true);
 assert.equal(d.temperatures.water,50.1);assert.equal(p.deviceStatus(d),'ready');
 assert.equal(p.apply(d,{fc:0x31,payload:'0005'}),true);assert.equal(p.deviceStatus(d),'warming');
});
test('receiver handles fragmentation, noise and multiple frames on every page',()=>{
 const got=[],r=p.receiver(f=>got.push(f));assert.equal(r.push('noise:W11'),0);assert.equal(r.push('03371FA\r\n'+p.encode(0x12,'-1')),2);assert.deepEqual(got.map(f=>f.payload),['371','-1']);
});
test('network digits are independent from device FSM; negative calibration scales correctly',()=>{
 const d={temperatures:{},network:{},calib:{},fsm:0,error:0};
 for(const [fc,payload]of [[0x20,'13'],[0x45,'-012'],[0x11,'371'],[0x12,'-1'],[0x31,'0003']])assert.ok(p.apply(d,{fc,payload}));
 assert.deepEqual(d.network,{tcpStatus:1,netLevel:3});assert.equal(d.calib.t_offset_1,-1.2);assert.deepEqual(d.temperatures,{water:-0.1});assert.equal(d.fsm,3);assert.equal(p.apply(d,{fc:0x20,payload:'S'}),false);
 for(const payload of ['1','123','12345','2147483647','-2147483648'])assert.equal(p.apply(d,{fc:0x40,payload}),false);
});

test('sensor mask is exactly one digit and temperatures use bounded signed integers',()=>{
 const d={temperatures:{},network:{},calib:{},sensorMask:null};
 for(let n=0;n<4;n++){assert.equal(p.apply(d,{fc:0x33,payload:String(n)}),true);assert.equal(d.sensorMask,n);}
 for(const payload of ['','-1','4','03','3 '])assert.equal(p.apply(d,{fc:0x33,payload}),false);
 for(const payload of ['2147483648','-2147483648','+1','1.0',''])assert.equal(p.apply(d,{fc:0x12,payload}),false);
 assert.equal(p.apply(d,{fc:0x12,payload:'-2147483647'}),true);
 for(const payload of ['0006','FFFF'])assert.equal(p.apply(d,{fc:0x31,payload}),false);
});
test('barcodes preserve all 32 printable ASCII bytes and trim only trailing spaces',()=>{
 const d={};const code='  A"\\:W0010/xyz';
 for(let i=1;i<=16;i++){assert.equal(p.apply(d,{fc:i,payload:code.padEnd(32)}),true);assert.equal(d.barcodes[i-1],code);}
 const full='0123456789ABCDEF0123456789ABCDEF';assert.equal(p.apply(d,{fc:1,payload:full}),true);assert.equal(d.barcodes[0],full);
 for(const payload of ['short','x'.repeat(33),'x'.repeat(31)+'\n','x'.repeat(31)+'é'])assert.equal(p.apply(d,{fc:1,payload}),false);
 assert.equal(p.apply(d,{fc:1,payload:' '.repeat(32)}),true);assert.equal(d.barcodes[0],'');
});
test('length-aware scanner keeps :W in barcodes and recovers malformed, oversized and partial frames',()=>{
 const got=[],r=p.receiver(f=>got.push(f)),code='  A"\\:W0010/xyz'.padEnd(32),barcode=p.encode(1,code);
 assert.equal(r.push('garbage'+barcode.slice(0,19),0),0);assert.equal(r.push(barcode.slice(19)+p.encode(0x31,'0000'),1),2);assert.equal(got[0].payload,code);
 assert.equal(r.push(p.encode(0x11,'999').replace(/..\r\n$/,'00\r\n')+p.encode(0x12,'123')),1);
 assert.equal(r.push(':WFFFF'+p.encode(0x12,'124')),1);
 assert.equal(r.push(':W0120bad'+p.encode(0x12,'125'),10),0);assert.equal(r.push('',1011),1);assert.equal(got.at(-1).payload,'125');
 assert.equal(r.push('n'.repeat(4096)+p.encode(0x33,'3')),1);assert.ok(r.length<=512);
 for(const bad of [p.encode(1,'x'.repeat(33)),p.encode(0x12,'1').replace('\r\n','\n'),p.encode(0x12,'1').slice(0,-2)])assert.equal(p.decode(bad),null);
});
test('IPv4 and ports enforce the actual display field bounds',()=>{
 const d={network:{}};
 for(const [fc,payload] of [[0x1a,'256.1.2.3'],[0x1a,'1.2.3'],[0x1d,'65536'],[0x1d,'-1']])assert.equal(p.apply(d,{fc,payload}),false);
 for(const [fc,payload] of [[0x1a,'255.255.255.255'],[0x1d,'65535']])assert.equal(p.apply(d,{fc,payload}),true);
});

test('W12 tank temperature wins; W11 and W13 are ignored without changing FSM',()=>{const d={temperatures:{},fsm:0};p.apply(d,{fc:0x12,payload:'371'});p.apply(d,{fc:0x11,payload:'999'});p.apply(d,{fc:0x13,payload:'888'});assert.deepEqual(d.temperatures,{water:37.1});assert.equal(p.deviceStatus(d),'ready');});


test('Section 7 W14 and W15 are independent zones; decimal temperatures and FC16 are rejected',()=>{
 const d={temperatures:{}};
 for(const [fc,payload]of [[0x14,'-15'],[0x15,'382'],[0x12,'371']])assert.ok(p.apply(d,{fc,payload}));
 assert.deepEqual(d.temperatures,{zoneA:-1.5,zoneB:38.2,water:37.1});
 for(const frame of [{fc:0x14,payload:'37.1'},{fc:0x15,payload:'+371'},{fc:0x16,payload:'371'}])assert.equal(p.apply(d,frame),false);
 assert.deepEqual(d.temperatures,{zoneA:-1.5,zoneB:38.2,water:37.1});
});
