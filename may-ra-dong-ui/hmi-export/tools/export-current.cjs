const fs=require('node:fs'),path=require('node:path');
const out=path.resolve(__dirname,'../current-views');fs.mkdirSync(out,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const targets=await fetch('http://127.0.0.1:9227/json/list').then(r=>r.json());
 const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
 let seq=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){const[r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(Error(JSON.stringify(m.error))):r(m.result)}});
 const send=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,[r,j]);ws.send(JSON.stringify({id,method,params}))});
 const run=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value};
 const defs=[{name:'home',page:'home',selector:'#warming-temperature,#warming-target,#warming-internet,#warming-level'},{name:'datetime',page:'datetime',selector:'#date-time,#date-date'},{name:'network',page:'network',selector:'.network-readouts dd'},{name:'cal_oper',page:'calib',group:'operating',selector:'#calib-operating output'},{name:'cal_sens',page:'calib',group:'sensors',selector:'#calib-sensors output'},{name:'cal_pid',page:'calib',group:'pid',selector:'#calib-pid output'},{name:'boot',page:'boot'},{name:'info',page:'info'},{name:'history',page:'history'},{name:'setup',page:'setup'},{name:'setup_t',page:'setup',timed:true},{name:'barcode',page:'barcode',selector:'.barcode-slot-value'},{name:'monitor',page:'monitor',selector:'#session-timer,#session-phase'},{name:'detail_a',page:'detail',selector:'.detail-barcode-row>span:last-child'},{name:'detail_b',page:'detail',zoneB:true,selector:'.detail-barcode-row>span:last-child'},{name:'setup_b',page:'setup',barcode:true},{name:'setup_tb',page:'setup',barcode:true,timed:true}];
 defs.find(d=>d.name==='network').selector+=',#network-wifi-status,#network-tcp-status,#network-cloud-status,#network-cloud-description';
 defs.find(d=>d.name==='barcode').selector+=',#count-a,#count-b';
 defs.find(d=>d.name==='monitor').selector+=',#zone-temp-a,#zone-temp-b,#session-mode,#monitor-count-a,#monitor-count-b';
 defs.filter(d=>d.page==='detail').forEach(d=>d.selector+=',#detail-temperature');
 defs.push({name:'settings',page:'settings'});
 const manifest=[];
 try{
  await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:800,height:480,deviceScaleFactor:1,mobile:false});
  for(const def of defs){
   await send('Page.navigate',{url:'http://127.0.0.1:4173/?hmi='+def.name+'#'+(def.zoneB?'monitor':def.page)});
   let ready=false;for(let attempt=0;attempt<35;attempt++){
    await wait(100);
    ready=await run(`document.readyState==='complete'&&!!document.getElementById('device-header')&&document.querySelector('.hmi-page:not([hidden])')?.id==='${def.zoneB?'monitor':def.page}-page'`);
    if(ready)break;
   }
   if(!ready)throw Error('Page did not finish loading: '+def.name);
   if(def.zoneB){await run(`document.getElementById('zone-b').click()`);}
   await run(`(()=>{const s=document.createElement('style');s.textContent='html,body{width:800px;height:480px;overflow:hidden}.workspace{width:800px;margin:0;padding:0}.preview-bar,.preview-footer,.preview-controls,.preview-note,.uart-panel{display:none!important}.display-shell{width:800px;height:480px;box-shadow:none}.display{transform:scale(1)!important}';document.head.append(s);${def.group?`document.querySelector('[data-calib-tab="${def.group}"]').click();`:''}${def.timed?`document.getElementById('mode-timed').click();`:''}${def.barcode?`document.getElementById('use-barcodes').click();`:''}document.activeElement.blur();document.querySelectorAll('.device-status-dot').forEach(e=>e.style.visibility='hidden');})()`);
   const selector='#home-clock,#device-status-text'+(def.selector?','+def.selector:'');
   const metadata=await run(`(()=>{const base=document.getElementById('display').getBoundingClientRect();const rect=e=>{const r=e.getBoundingClientRect();return{x:Math.round(r.x-base.x),y:Math.round(r.y-base.y),w:Math.round(r.width),h:Math.round(r.height)}};return{fields:[...document.querySelectorAll('${selector}')].map(e=>({id:e.id,text:e.textContent,...rect(e)})),buttons:[...document.querySelectorAll('.hmi-page:not([hidden]) button,.hmi-page:not([hidden]) .scan-toggle')].filter(e=>e.getBoundingClientRect().width>0).map(e=>({id:e.id||'',cls:e.className,tab:e.dataset.calibTab||'',mainScreen:e.dataset.mainScreen||'',settingsTarget:e.dataset.settingsTarget||'',pageTarget:e.dataset.page||'',index:e.dataset.index||'',label:e.textContent.trim(),...rect(e)}))}})()`);
   if(def.name==='home'){
    const tank=metadata.fields.find(f=>f.id==='warming-level');
    if(tank)for(const state of ['unknown','0','1','2','3']){
     await run(`(async()=>{const img=document.getElementById('warming-level');img.src='assets/water-level-${state}.svg';await img.decode()})()`);
     const icon=await send('Page.captureScreenshot',{format:'png',clip:{x:tank.x,y:tank.y,width:tank.w,height:tank.h,scale:1}});
     fs.writeFileSync(path.join(out,'warming-level-'+state+'.png'),Buffer.from(icon.data,'base64'));
    }
   }
   await run(`document.querySelectorAll('.usb-icon').forEach(e=>e.style.visibility='hidden');document.getElementById('wifi-picture').style.visibility='hidden';document.getElementById('warming-level')?.style.setProperty('visibility','hidden');document.querySelectorAll('${selector}').forEach(e=>{e.style.setProperty('color','transparent','important');e.style.setProperty('text-shadow','none','important')})`);
   const shot=await send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:800,height:480,scale:1}});
   const png=Buffer.from(shot.data,'base64');fs.writeFileSync(path.join(out,def.name+'.png'),png);
   if(metadata.fields.length<2||metadata.fields.some(f=>f.w===0||f.h===0))throw Error('Invalid rendered field bounds: '+def.name);
   manifest.push({...def,...metadata});console.log(def.name,metadata.fields.length,metadata.buttons.length);
  }
  await run(`document.getElementById('wifi-picture').style.visibility='visible'`);
  for(const [index,state]of ['off','on'].entries()){
   await run(`(async()=>{const e=document.getElementById('wifi-picture');e.src='assets/wifi-${state}.png';await e.decode()})()`);
   const icon=await send('Page.captureScreenshot',{format:'png',clip:{x:756,y:14,width:28,height:24,scale:1}});
   fs.writeFileSync(path.join(out,'wifi_'+index+'.png'),Buffer.from(icon.data,'base64'));
  }
  fs.writeFileSync(path.join(out,'views.json'),JSON.stringify(manifest,null,2));
 }finally{ws.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
