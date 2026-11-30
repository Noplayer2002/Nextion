const fs=require('node:fs'),path=require('node:path'),rtc=require('./rtc-native.cjs');
(async()=>{
 const out=path.resolve(__dirname,'../current-views');
 const targets=await fetch('http://127.0.0.1:9227/json/list').then(r=>r.json());const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
 let seq=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){const[r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(Error(JSON.stringify(m.error))):r(m.result)}});const send=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,[r,j]);ws.send(JSON.stringify({id,method,params}))});
 try{await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:800,height:480,deviceScaleFactor:1,mobile:false});
  for(const v of rtc.definitions()){
   const file=path.join(out,v.name+'.svg');fs.writeFileSync(file,rtc.svg(v.name));
   await send('Page.navigate',{url:'file:///'+file.replaceAll('\\','/')});await new Promise(r=>setTimeout(r,300));
   const shot=await send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:800,height:480,scale:1}});fs.writeFileSync(path.join(out,v.name+'.png'),Buffer.from(shot.data,'base64'));console.log(v.name);
  }
 }finally{ws.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
