const test=require('node:test'),assert=require('node:assert/strict'),write=require('./calib-write.js'),protocol=require('./protocol.js');
test('Operating writes use their own FC and exactly four scaled ASCII characters',()=>{
 for(const [index,key]of write.keys.entries())for(const [value,payload]of [['37.5','0375'],['0.1','0001'],['-0.1','-001'],['999.9','9999'],['-99.9','-999']]){
  const writer=write.create({encode:protocol.encode});assert.equal(writer.begin(key,value),protocol.encode(0x40+index,payload));
 }
 for(const value of ['','abc','1.23','1000','-100','Infinity','1e2'])assert.throws(()=>write.parse(value));
 const writer=write.create({encode:protocol.encode});assert.throws(()=>writer.begin('pid_kp',1));
});
test('readback must match field/value and arrive before timeout; edits never optimistically confirm',()=>{
 let time=0;const writer=write.create({encode:protocol.encode,now:()=>time});writer.begin('sp_t_operator','38.5');assert.equal(writer.result,'pending');
 assert.equal(writer.receive({fc:0x41,payload:'0385'}),false);assert.equal(writer.receive({fc:0x40,payload:'0370'}),false);assert.throws(()=>writer.begin('t_min',1));
 assert.equal(writer.receive({fc:0x40,payload:'0385'}),true);assert.equal(writer.result,'confirmed');writer.begin('t_min','-1.5');time=3000;assert.equal(writer.tick(),'timeout');assert.equal(writer.receive({fc:0x44,payload:'-015'}),false);
});
