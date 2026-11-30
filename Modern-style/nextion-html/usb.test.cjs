const test=require('node:test'),assert=require('node:assert/strict'),usb=require('./usb.js'),protocol=require('./protocol.js');
test('FC30 uses Native first and CH376 second for all nine device pairs',()=>{
 const names=['empty','flash','barcode'];
 for(let native=0;native<=2;native++)for(let ch376=0;ch376<=2;ch376++){
  const data={};const packet=protocol.decode(protocol.encode(0x30,''+native+ch376));assert.ok(packet);assert.ok(protocol.apply(data,packet));
  assert.deepEqual(data.usb,{native,ch376});assert.equal(usb.state(data.usb.native),names[native]);assert.equal(usb.state(data.usb.ch376),names[ch376]);
 }
});
test('unknown and stale differ from confirmed empty; malformed status cannot replace cached state',()=>{
 for(const value of [undefined,null,-1,3,10,'1'])assert.equal(usb.state(value),'unknown');
 for(const value of [0,1,2])assert.equal(usb.state(value,true),'unknown');
 const data={usb:{native:1,ch376:2}};for(const payload of ['','0','000','30','03','-1','FF'])assert.equal(protocol.apply(data,{fc:0x30,payload}),false);
 assert.deepEqual(data.usb,{native:1,ch376:2});assert.equal(usb.state(0),'empty');
 assert.notEqual(usb.icon('unknown'),usb.icon('empty'));assert.notEqual(usb.icon('flash'),usb.icon('barcode'));
});
