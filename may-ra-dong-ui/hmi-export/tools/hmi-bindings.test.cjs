'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {readHmi}=require('./read-hmi.cjs');
const {createRuntime}=require('./hmi-event-runtime.cjs');
const P=require('../../nextion-html/protocol.js');
const target=process.env.NEXTION_AUDIT_HMI||path.resolve(__dirname,'../build/may_ra_dong_ui_preparation_barcode.HMI');
// These tests execute the events read back from the HMI, not binding helpers.
const project=readHmi(target);
const field=(r,x,y)=>{
 const list=r.active.components.filter(c=>c.attributes.type===116&&c.attributes.x===x&&c.attributes.y===y);
 assert.equal(list.length,1,'Expected one visible text field at '+r.active.name+':'+x+','+y);
 return list[0].attributes.objname;
};
const value=(r,x,y)=>r.context[field(r,x,y)].txt;
const send=(r,fc,payload)=>r.receive(P.encode(fc,payload));

test('serialized home shows W12 without W31, during Warming and after heartbeat silence',()=>{
 const r=createRuntime(project).enter('home');
 assert.equal(value(r,300,126),'--');assert.equal(r.context.stDev.txt,'Error');
 send(r,0x12,'375').second();assert.equal(value(r,300,126),'37.5');assert.equal(r.context.stDev.txt,'Error');assert.equal(r.context.startAction.touchEnabled,false);
 for(const [fc,payload]of [[0x11,'999'],[0x13,'888'],[0x14,'361'],[0x15,'362']])send(r,fc,payload);
 r.second();assert.equal(value(r,300,126),'37.5','other temperature functions cannot overwrite the bath field');
 send(r,0x31,'0005');send(r,0x12,'-15').second();assert.equal(value(r,300,126),'-1.5');assert.equal(r.context.stDev.txt,'Warming');
 for(let i=0;i<8;i++)r.second();assert.equal(value(r,300,126),'--');
 send(r,0x12,'382').second();assert.equal(value(r,300,126),'38.2');assert.equal(r.context.stDev.txt,'Warming');assert.ok(r.home.rxAge.val>=8);
 send(r,0x31,'0003').second();assert.equal(value(r,300,126),'38.2');assert.equal(r.context.stDev.txt,'Error');assert.equal(r.context.startAction.touchEnabled,false);
 send(r,0x31,'0000').second();assert.equal(r.context.stDev.txt,'Ready');assert.equal(r.context.startAction.touchEnabled,true);
});

test('serialized tank, Internet and peripheral icons use their own functions and independent expiry',()=>{
 const r=createRuntime(project).enter('home');
 send(r,0x12,'360');send(r,0x1e,'02');send(r,0x20,'13');send(r,0x30,'12');r.second();
 assert.equal(value(r,47,161),'Online');assert.equal(r.context.stDev.txt,'Error');
 assert.equal(r.context.wifi.pic,27);assert.equal(r.context.usba.pic,30);assert.equal(r.context.usbb.pic,35);assert.equal(r.context.tank.pic,52);
 for(let i=0;i<8;i++)r.second();send(r,0x31,'0005').second();
 assert.equal(value(r,47,161),'Waiting');assert.equal(r.context.usba.pic,28);assert.equal(r.context.usbb.pic,32);assert.equal(r.context.tank.pic,41);
 send(r,0x20,'01').second();assert.equal(value(r,47,161),'Wi-Fi linked');assert.equal(r.context.usba.pic,28);
 send(r,0x30,'20').second();assert.equal(r.context.usba.pic,31);assert.equal(r.context.usbb.pic,33);assert.equal(value(r,300,126),'--');
 send(r,0x1e,'03').second();assert.equal(r.context.tank.pic,45,'fresh level with expired temperature is neutral');
 send(r,0x12,'401').second();assert.equal(r.context.tank.pic,61,'fresh W12 colors the received level red');assert.equal(r.context.stDev.txt,'Warming');
});

test('serialized Network fields put W1A..1D and W20 into their labeled positions',()=>{
 const r=createRuntime(project).enter('network');
 for(const [fc,payload]of [[0x1a,'10.11.12.13'],[0x1b,'255.255.0.0'],[0x1c,'10.20.30.40'],[0x1d,'65535'],[0x20,'13']])send(r,fc,payload);
 r.second();
 for(const [x,y,expected]of [[64,250,'10.11.12.13'],[64,328,'255.255.0.0'],[433,250,'10.20.30.40'],[433,328,'65535'],[260,161,'Connected'],[629,161,'Connected'],[150,420,'Online']])assert.equal(value(r,x,y),expected);
 send(r,0x20,'01').second();assert.equal(value(r,260,161),'Connected');assert.equal(value(r,629,161),'Offline');assert.equal(value(r,150,420),'Waiting');
 send(r,0x20,'S');send(r,0x1d,'65536');send(r,0x1d,'000001');r.second();assert.equal(value(r,433,328),'65535');assert.equal(r.home.devState.val,-1);
});

const operating=[{fc:0x40,x:79,y:274},{fc:0x41,x:308,y:274},{fc:0x42,x:536,y:274},{fc:0x43,x:422,y:372},{fc:0x44,x:79,y:372}];
test('serialized Operating, Sensors and PID fields preserve the complete W40..4F order',()=>{
 const r=createRuntime(project).enter('home');
 for(let i=0;i<16;i++)send(r,0x40+i,String(100+i*11).padStart(4,'0'));
 r.second();assert.equal(value(r,412,334),'10.0','Control Target must use W40, not W41');
 r.enter('cal_oper');for(const b of operating)assert.equal(value(r,b.x,b.y),((100+(b.fc-0x40)*11)/10).toFixed(1));
 r.enter('cal_sens');for(let sensor=0;sensor<4;sensor++)for(let column=0;column<2;column++)assert.equal(value(r,column?484:224,263+sensor*40),((100+(5+sensor*2+column)*11)/10).toFixed(1));
 r.enter('cal_pid');for(let column=0;column<3;column++)assert.equal(value(r,85+column*230,335),((100+(13+column)*11)/10).toFixed(1));
 assert.equal(r.machine.tx.length,0,'receiving/displaying config must not transmit');
});

test('touching each serialized Operating tile sends the FC assigned to that tile and requires readback',()=>{
 const r=createRuntime(project).enter('cal_oper');
 for(const b of operating){
  r.enter('cal_oper');const key=field(r,b.x,b.y);const before=r.machine.tx.length;r.touch(key);
  assert.equal(r.home.cfgSel.val,b.fc-0x40);assert.equal(r.machine.tx.length,before);
  r.enter('cal_edit');r.touch('clear');for(const key of ['key2','key6','key11','key4'])r.touch(key);r.touch('send');
  assert.equal(Buffer.from(r.machine.tx.slice(before)).toString('latin1'),P.encode(b.fc,'0375'));
  assert.equal(r.home.cfgPending.val,1);send(r,b.fc,'0375').second();assert.equal(r.home.cfgPending.val,0);assert.equal(r.home.cfgResult.val,1);
 }
});

test('serialized Zone A/B summaries, detail pages and all sixteen barcode rows share the right slots',()=>{
 const r=createRuntime(project).enter('monitor');send(r,0x14,'364');send(r,0x15,'-15');
 for(let slot=1;slot<=16;slot++)send(r,slot,('BAG-'+String(slot).padStart(2,'0')).padEnd(32));
 r.second();assert.equal(value(r,74,215),'36.4');assert.equal(value(r,456,215),'-1.5');
 r.enter('barcode');for(let slot=0;slot<16;slot++)assert.equal(value(r,slot<8?62:447,199+(slot%8)*29),'BAG-'+String(slot+1).padStart(2,'0'));
 for(const [page,first,temp]of [['detail_a',1,'36.4 C'],['detail_b',9,'-1.5 C']]){
  r.enter(page);assert.equal(value(r,665,114),temp);
  for(let row=0;row<8;row++)assert.equal(value(r,119,160+row*33),'BAG-'+String(first+row).padStart(2,'0'));
 }
 for(let i=0;i<8;i++)r.second();send(r,0x14,'380').second();assert.equal(value(r,665,114),'-- C','fresh W14 must not revive expired W15');
 r.enter('detail_a');assert.equal(value(r,665,114),'38.0 C');
});

test('all 22 serialized pages parse fragmented W12/W31, retain it across navigation and have unique in-bounds controls',()=>{
 assert.equal(project.pages.length,22);assert.equal(project.validation.valid,true);assert.match(project.program,/recmod=1/);
 for(const page of project.pages){
  const names=new Set();for(const {attributes:a}of page.components){assert.ok(!names.has(a.objname),page.name+': duplicate '+a.objname);names.add(a.objname);if('x'in a)assert.ok(a.x+a.w<=800&&a.y+a.h<=480,page.name+': bounds '+a.objname);}
  const uart=page.components.find(c=>c.attributes.objname==='tmUart');assert.equal(uart.attributes.en,1);assert.equal(uart.attributes.tim,50);
  const r=createRuntime(project).enter(page.name),packet=P.encode(0x12,'375');
  r.machine.push(packet.slice(0,8));r.timer('tmUart');assert.equal(r.machine.bytes.length,8);
  r.receive(packet.slice(8));send(r,0x31,'0005');r.second();r.enter('home');
  assert.equal(value(r,300,126),'37.5',page.name+' -> home');assert.equal(r.context.stDev.txt,'Warming');assert.equal(r.machine.tx.length,0);
 }
});

test('Preparation accepts all sixteen barcode functions during Warming and shares them across pages',()=>{
 const r=createRuntime(project).enter('home');send(r,0x31,'0005');r.second();
 assert.equal(r.context.startAction.touchEnabled,false);assert.equal(r.context.prepCount.txt,'0 / 16');
 const labels=Array.from({length:16},(_,i)=>i===15?'12345678901234567890123456789012':'PREP '+String(i+1).padStart(2,'0'));
 for(let i=0;i<16;i++)send(r,i+1,labels[i].padEnd(32));r.second();
 assert.equal(r.context.prepCount.txt,'16 / 16');assert.equal(r.context.stDev.txt,'Warming');assert.equal(r.context.startAction.touchEnabled,false);
 for(let i=0;i<16;i++){assert.equal(value(r,582,118+i*19),labels[i]);assert.equal(r.context['prepCode'+i].pco,65535);}
 const manage=r.active.components.find(c=>c.attributes.type===109&&c.attributes.x===534&&c.attributes.y===80);assert.ok(manage);r.touch(manage.attributes.objname);assert.equal(project.pages[r.context.page].name,'barcode');r.enter('barcode');
 for(let i=0;i<16;i++)assert.equal(value(r,i<8?62:447,199+(i%8)*29),labels[i]);
 send(r,0x10,' '.repeat(32)).second();r.enter('home');assert.equal(r.context.prepCount.txt,'15 / 16');assert.equal(r.context.prepCode15.txt,'--');
 r.enter('network');send(r,0x10,'RETURNED'.padEnd(32));r.enter('home');assert.equal(r.context.prepCode15.txt,'RETURNED');assert.equal(r.context.prepCount.txt,'16 / 16');assert.equal(r.machine.tx.length,0,'barcode display does not invent UART commands');
 send(r,0x31,'0000').second();r.touch('startAction');assert.equal(project.pages[r.context.page].name,'setup');assert.equal(r.home.bc15.txt,'RETURNED');
});

test('Preparation title is centered and left controls and USB stay outside the barcode panel',()=>{
 const home=project.pages.find(p=>p.name==='home'),a=name=>home.components.find(c=>c.attributes.objname===name).attributes;
 assert.equal(a('prepTitle').txt,'Preparation');assert.equal(a('prepTitle').x+a('prepTitle').w/2,400);
 assert.ok(a('stDev').x+a('stDev').w<=a('prepTitle').x);assert.ok(a('prepTitle').x+a('prepTitle').w<=a('clk').x);
 for(const name of ['usba','usbb']){assert.equal(a(name).y,403);assert.ok(a(name).x+a(name).w<282);}
 assert.equal(a('startAction').x+a('startAction').w/2,400);assert.equal(a('tank').x+a('tank').w/2,400);assert.equal(a('startAction').y+a('startAction').h,464);
 for(let i=0;i<16;i++){assert.ok(a('prepCode'+i).x>=534);assert.ok(a('prepCode'+i).y+a('prepCode'+i).h<=422);assert.equal(a('prepCode'+i).isbr,0,'Long barcodes stay on their assigned row');}
});
