const test=require('node:test'),assert=require('node:assert/strict'),ui=require('./warming-ui.js');
test('bath temperature colors cover both boundaries without representing faults',()=>{
 for(const [temperature,color]of [[null,'neutral'],[NaN,'neutral'],[-1,'blue'],[34.9,'blue'],[35,'green'],[36.9,'green'],[37,'yellow'],[40,'yellow'],[40.1,'red'],[55,'red']])assert.equal(ui.temperatureBand(temperature),color);
 assert.deepEqual(ui.header(0),{state:'ready',label:'Ready'});
});
test('only LPC Standby/Ready opens Start regardless of temperature, W32 or connection data',()=>{
 for(const fsm of [null,-1,0,1,2,3,4,5,6,'0'])for(const water of [null,34,37,40,55])assert.equal(ui.canStart({fsm,water,error:0xE003,sensorMask:0,connected:false,warmingComplete:true}),fsm===0);
 for(const [fsm,label]of [[null,'Error'],[-1,'Error'],[0,'Ready'],[1,'Initializing'],[2,'Running'],[3,'Error'],[4,'Ready'],[5,'Warming'],[6,'Error']])assert.equal(ui.header(fsm).label,label);
});

test('Warming is an explicit status independent from Ready, with LPC Error taking precedence',()=>{
 assert.deepEqual(ui.header(0),{state:'ready',label:'Ready'});
 assert.deepEqual(ui.header(5),{state:'warming',label:'Warming'});
 assert.equal(ui.canStart({fsm:5}),false);
 assert.equal(ui.canStart({fsm:0}),true);
 assert.deepEqual(ui.header(3,true),{state:'error',label:'Error'});
});
