const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
// Requires a dedicated preview browser CDP session; never launches a personal browser.
const root=path.resolve(__dirname,'..');
const base=process.env.NEXTION_PREVIEW_URL||'http://127.0.0.1:4173/';
const cdp=process.env.NEXTION_CDP_URL||'http://127.0.0.1:9334';
const P=require(path.join(root,'nextion-html/protocol.js'));
(async()=>{
 const tabs=await fetch(cdp+'/json/list').then(r=>r.json()),tab=tabs.find(t=>t.url.startsWith(base));
 assert.ok(tab,'Preparation preview tab missing');
 const ws=new WebSocket(tab.webSocketDebuggerUrl),pending=new Map();let sequence=0;
 await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
 ws.onmessage=event=>{const msg=JSON.parse(event.data);if(msg.id){const callback=pending.get(msg.id);pending.delete(msg.id);if(msg.error)callback.reject(Error(JSON.stringify(msg.error)));else callback.resolve(msg.result);}};
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const evaluate=async(expression)=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
 const frames=async(entries)=>evaluate(`(()=>{document.getElementById('uart-input').value=${JSON.stringify(entries.map(([fc,payload])=>P.encode(fc,payload)).join('').replace(/\r/g,'\\r').replace(/\n/g,'\\n'))};document.getElementById('uart-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));})()`);
 try{
  await send('Page.enable');await send('Page.reload',{ignoreCache:true});
  await evaluate(`new Promise(resolve=>{if(document.readyState==='complete')resolve();else addEventListener('load',resolve,{once:true});})`);
  await frames([[0x31,'0005'],[0x12,'365'],[0x1e,'02'],[0x20,'13'],[0x30,'12'],[0x40,'0370']]);
  await evaluate(`document.getElementById('open-settings').focus()`);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'P',code:'KeyP',windowsVirtualKeyCode:80});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'P',code:'KeyP',windowsVirtualKeyCode:80});
  await send('Input.insertText',{text:'REP-HID-001'});
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  const scan=await evaluate(`({code:document.querySelector('.preparation-slot-code').textContent,count:document.getElementById('preparation-barcode-count').textContent,locked:document.getElementById('warming-open-running').disabled})`);
  assert.deepEqual(scan,{code:'PREP-HID-001',count:'1 / 16',locked:true});
  await frames(Array.from({length:16},(_,i)=>[i+1,(i===15?'12345678901234567890123456789012':'BAG-'+(i<8?'A':'B')+String(i%8+1)+'-20261118').padEnd(32)]));
  const layout=await evaluate(`(()=>{const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};return {display:box('#display'),title:box('#preparation-title'),internet:box('#open-network'),settings:box('#open-settings'),usb:box('#peripheral-status'),barcodes:box('.preparation-barcodes'),bath:box('.warming-bath'),start:box('#warming-open-running'),count:document.getElementById('preparation-barcode-count').textContent};})()`);
  assert.equal(layout.count,'16 / 16');assert.ok(Math.abs(layout.title.x+layout.title.w/2-layout.display.x-layout.display.w/2)<1,'Preparation title centered');
  assert.ok(Math.abs(layout.bath.x+layout.bath.w/2-layout.display.x-layout.display.w/2)<1,'Bath centered on display');
  assert.ok(Math.abs(layout.start.x+layout.start.w/2-layout.display.x-layout.display.w/2)<1,'Start centered below bath');
  assert.ok(Math.abs(layout.usb.y+layout.usb.h-layout.barcodes.y-layout.barcodes.h)<1,'USB and barcodes share bottom edge');
  assert.ok(Math.abs(layout.start.y+layout.start.h-layout.barcodes.y-layout.barcodes.h)<1,'Start and barcodes share bottom edge');
  assert.ok(Math.abs(layout.internet.h-layout.settings.h)<1,'Internet and Settings equal height');
  assert.ok(layout.internet.x+layout.internet.w<layout.bath.x);assert.ok(layout.settings.x+layout.settings.w<layout.bath.x);assert.ok(layout.usb.y>=layout.settings.y+layout.settings.h);
  assert.ok(layout.bath.x+layout.bath.w<layout.barcodes.x);assert.ok(layout.start.x+layout.start.w<layout.barcodes.x);
  for(const [key,b]of Object.entries(layout)){if(typeof b!=='object')continue;assert.ok(b.x>=layout.display.x-.1&&b.y>=layout.display.y-.1&&b.x+b.w<=layout.display.x+layout.display.w+.1&&b.y+b.h<=layout.display.y+layout.display.h+.1,key+' outside display');}
  await evaluate(`document.getElementById('preparation-scan-input').blur()`);
  const png=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:layout.display.x,y:layout.display.y,width:layout.display.w,height:layout.display.h,scale:1}});
  fs.writeFileSync(path.join(root,'hmi-export/build/preparation-preview.png'),Buffer.from(png.data,'base64'));
  fs.writeFileSync(path.join(root,'hmi-export/build/preparation-browser-qa.json'),JSON.stringify({passed:true,keyboardWedgeWithEnter:scan,layout,method:'Headless Edge CDP; real input events and screenshot'},null,2));
  console.log(JSON.stringify({passed:true,keyboardWedgeWithEnter:scan,layout}));
 }finally{ws.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
