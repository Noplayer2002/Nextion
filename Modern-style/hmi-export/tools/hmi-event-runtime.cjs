'use strict';
// Exercise the serialized page events and actual component names/attributes.
// Drawing is not simulated; values, page-local objects and touch gates are.
const assert=require('node:assert/strict');
const {createMachine,register}=require('./nextion-script-vm.cjs');
function createRuntime(project){
 const homePage=project.pages.find(p=>p.name==='home');assert.ok(homePage);
 const globalComponents=homePage.components.filter(c=>c.index>0&&c.attributes.vscope===1);
 const definitions=globalComponents.map(({attributes:a})=>a.sta===0&&'val' in a?{kind:'number',name:a.objname,value:a.val}:{kind:'text',name:a.objname,txt:a.txt||'',txt_maxl:a.txt_maxl||255});
 const machine=createMachine(definitions),context=machine.context;
 for(const [name,value]of Object.entries({rtc0:2026,rtc1:11,rtc2:18,rtc3:10,rtc4:0,rtc5:0}))context[name]=value;
 let active=null,localNames=[];
 const run=(component,kind)=>{const event=component.events.find(e=>e.kind===kind);if(event)machine.run(event.lines);};
 function enter(name){
  for(const name of localNames)delete context[name];localNames=[];
  active=project.pages.find(p=>p.name===name);assert.ok(active,'Missing page '+name);
  for(const c of active.components.slice(1)){
   const a=c.attributes;
   if(name==='home'&&a.vscope===1&&machine.home[a.objname])context[a.objname]=machine.home[a.objname];
   else{
    const object='val' in a?register(a.val):{};
    for(const [key,value]of Object.entries(a))if(key!=='val')object[key]=value;
    context[a.objname]=object;
   }
   localNames.push(a.objname);
  }
  run(active.components[0],'codesloadend');return api;
 }
 function timer(name){const c=active.components.find(c=>c.attributes.objname===name);assert.ok(c,'Missing timer '+name);assert.equal(context[name].en,1,'Timer disabled '+name);run(c,'codestimer');return api;}
 const api={machine,context,home:machine.home,enter,timer,
  receive(bytes){machine.push(bytes);for(let i=0;i<100&&machine.bytes.length;i++)timer('tmUart');assert.equal(machine.bytes.length,0);return api;},
  second(){context.rtc5=(context.rtc5+1)%60;timer('tmClock');return api;},
  touch(name){const c=active.components.find(c=>c.attributes.objname===name);assert.ok(c,'Missing touch target '+name);run(c,'codesup');return api;},
  get active(){return active;},
 };
 return api;
}
module.exports={createRuntime};
