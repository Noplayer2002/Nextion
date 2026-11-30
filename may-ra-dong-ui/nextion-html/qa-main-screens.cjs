'use strict';
// DOM integration regression: needs serve.cjs on 4173, no browser executable.
// Install jsdom outside the workspace in %TEMP%/nextion-dom-qa/node_modules,
// or set NEXTION_JSDOM to the jsdom module directory.
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os');
const {JSDOM,VirtualConsole}=require(process.env.NEXTION_JSDOM||path.join(os.tmpdir(),'nextion-dom-qa/node_modules/jsdom'));
const protocol=require('./protocol.js');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

(async()=>{
 const runtimeErrors=[],resourceErrors=[],checks=[];
 const virtualConsole=new VirtualConsole();
 virtualConsole.on('jsdomError',error=>{
  if(error.type==='resource-loading')resourceErrors.push(error.message);
 });
 const base=process.env.NEXTION_PREVIEW_URL||'http://127.0.0.1:4173/';
 const dom=await JSDOM.fromURL(base+'#home',{
  resources:'usable',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole,
  beforeParse(window){
   window.ResizeObserver=class{observe(){} unobserve(){} disconnect(){}};
   window.addEventListener('error',event=>runtimeErrors.push(event.error?.stack||event.message));
   window.addEventListener('unhandledrejection',event=>runtimeErrors.push(String(event.reason)));
  }
 });
 const {window}=dom,doc=window.document;
 const $=selector=>{const node=doc.querySelector(selector);assert.ok(node,'Missing element '+selector);return node;};
 const text=selector=>$(selector).textContent.trim();
 const click=selector=>{$(selector).click();assert.equal(runtimeErrors.length,0,runtimeErrors.join('\n'));};
 const submit=selector=>$(selector).dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
 const input=(selector,value)=>{const node=$(selector);node.value=String(value);node.dispatchEvent(new window.Event('input',{bubbles:true}));};
 const check=(label,run)=>{run();assert.equal(runtimeErrors.length,0,runtimeErrors.join('\n'));checks.push(label);};
 const page=name=>{
  const visible=[...doc.querySelectorAll('.hmi-page')].filter(node=>!node.hidden);
  assert.equal(visible.length,1,'Exactly one page should be visible');assert.equal(visible[0].id,name+'-page');
 };
 const frames=entries=>{
  $('#uart-input').value=entries.map(([fc,payload])=>protocol.encode(fc,payload)).join('').replace(/\r/g,'\\r').replace(/\n/g,'\\n');submit('#uart-form');
  assert.equal(runtimeErrors.length,0,runtimeErrors.join('\n'));
 };
 try{
  if(doc.readyState!=='complete')await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error('App load timeout')),7000);
   window.addEventListener('load',()=>{clearTimeout(timeout);resolve();},{once:true});
  });
  await delay(30);
  check('Preparation header and compact left controls omit duplicate strips and descriptive sublines',()=>{
   page('home');assert.doesNotMatch($('#home-page').textContent,/\bWarming\b/);assert.deepEqual([...$('#device-header').children].map(n=>n.id),['device-status','preparation-title','home-clock','wifi-toggle']);
   for(const selector of ['#water-temperature','#water-level','#warming-phase','.warming-peripherals'])assert.equal(doc.querySelector(selector),null,selector);
   assert.equal(text('#preparation-title'),'Preparation');assert.equal($('#preparation-title').hidden,false);assert.equal(doc.querySelector('.side-card-description'),null);assert.equal($('#preparation-barcode-list').children.length,16);
   assert.equal(text('#device-status-text'),'Error');assert.equal($('#warming-open-running').disabled,true);assert.match(text('#warming-open-running'),/Start/);
   assert.match(text('#warming-temperature'),/^[—-]+$/);assert.equal($('#warming-level').dataset.state,'unknown');assert.equal($('#usb-native').dataset.state,'unknown');assert.equal($('#usb-ch376').dataset.state,'unknown');
  });
  check('W12, water level, network and USB update from their own functions before the first W31',()=>{
   frames([[0x12,'375']]);assert.equal(text('#warming-temperature'),'37.5');assert.equal(text('#device-status-text'),'Error');assert.equal($('#warming-open-running').disabled,true);
   frames([[0x20,'13'],[0x30,'12'],[0x1e,'02']]);assert.equal(text('#warming-internet'),'Online');assert.equal($('#usb-native').dataset.state,'flash');assert.equal($('#usb-ch376').dataset.state,'barcode');assert.equal($('#warming-level').dataset.state,'2');assert.equal($('#warming-level').dataset.band,'yellow');assert.equal(text('#device-status-text'),'Error');
  });
  check('Keyboard scanning on Preparation works during Warming with Start locked and shares incoming UART slots',()=>{
   frames([[0x31,'0005']]);assert.equal($('#preparation-scan-input').disabled,false);assert.equal($('#warming-open-running').disabled,true);
   $('#open-settings').focus();$('#open-settings').dispatchEvent(new window.KeyboardEvent('keydown',{key:'P',bubbles:true,cancelable:true}));
   assert.equal(doc.activeElement,$('#preparation-scan-input'));assert.equal($('#preparation-scan-input').value,'P');
   input('#preparation-scan-input','PREP-001');submit('#preparation-scan-form');
   assert.equal(text('.preparation-barcode-row[data-slot="0"] .preparation-slot-code'),'PREP-001');assert.equal(text('#preparation-barcode-count'),'1 / 16');assert.match($('#preparation-scan-input').placeholder,/A2/);
   frames([[0x02,'UART 002'.padEnd(32)]]);assert.equal(text('#preparation-barcode-count'),'2 / 16');assert.equal(text('.preparation-barcode-row[data-slot="0"] .preparation-slot-code'),'PREP-001');assert.equal(text('.preparation-barcode-row[data-slot="1"] .preparation-slot-code'),'UART 002');
   assert.equal($('#warming-open-running').disabled,true);page('home');
  });
  check('Preparation keeps sixteen shared slots, prevents overwrites and permits clearing through Barcode management',()=>{
   for(let i=2;i<16;i++){input('#preparation-scan-input','PREP-'+String(i+1).padStart(3,'0'));submit('#preparation-scan-form');}
   assert.equal(text('#preparation-barcode-count'),'16 / 16');click('.preparation-barcode-row[data-slot="0"]');input('#preparation-scan-input','OVERWRITE');submit('#preparation-scan-form');assert.match(text('#preparation-scan-message'),/occupied/);assert.equal(text('.preparation-barcode-row[data-slot="0"] .preparation-slot-code'),'PREP-001');
   input('#preparation-scan-input','');click('#preparation-open-barcodes');page('barcode');assert.equal($('#preparation-title').hidden,true);assert.equal(text('#barcode-list-a .barcode-slot-value'),'PREP-001');assert.equal($('#barcode-run').disabled,true);
   click('#clear-slot');click('.preview-bar [data-page="home"]');page('home');assert.equal(text('#preparation-barcode-count'),'15 / 16');assert.equal(text('.preparation-barcode-row[data-slot="0"] .preparation-slot-code'),'—');
   input('#preparation-scan-input','RESCAN-A1');submit('#preparation-scan-form');assert.equal(text('#preparation-barcode-count'),'16 / 16');
   frames([[0x10,'12345678901234567890123456789012'],[0x31,'0003']]);assert.equal(text('.preparation-barcode-row[data-slot="0"] .preparation-slot-code'),'RESCAN-A1');assert.equal(text('.preparation-barcode-row[data-slot="15"] .preparation-slot-code'),'12345678901234567890123456789012');
  });
  check('Preparation scanner does not capture typing in UART tools or other pages',()=>{
   $('#uart-input').value='';$('#uart-input').focus();$('#uart-input').dispatchEvent(new window.KeyboardEvent('keydown',{key:'X',bubbles:true,cancelable:true}));assert.equal(doc.activeElement,$('#uart-input'));assert.equal($('#preparation-scan-input').value,'');
   click('#open-settings');page('settings');$('#settings-page').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Y',bubbles:true,cancelable:true}));assert.equal($('#preparation-scan-input').value,'');click('#settings-page [data-main-screen="home"]');
  });
  check('Internet and basic Settings retain their parent navigation',()=>{
   click('#open-network');page('network');click('#network-back');page('home');click('#open-settings');page('settings');
   for(const [target,back]of [['history','#history-page .support-back'],['info','#info-page .support-back'],['calib','#calib-back']]){click('[data-settings-target="'+target+'"]');page(target);click(back);page('settings');}
   click('#settings-page [data-main-screen="home"]');page('home');
  });
  check('Peripheral sockets independently become USB flash or barcode readers in the content panel',()=>{
   assert.equal($('#device-header').contains($('#usb-native')),false);assert.equal($('#device-header').contains($('#usb-ch376')),false);
   const names=['empty','flash','barcode'],markup=[];
   frames([[0x31,'0000']]);
   for(let native=0;native<=2;native++)for(let ch376=0;ch376<=2;ch376++){
    frames([[0x30,''+native+ch376]]);assert.equal($('#usb-native').dataset.state,names[native]);assert.equal($('#usb-ch376').dataset.state,names[ch376]);
    if(native===ch376)markup.push($('#usb-native .usb-icon').innerHTML);
   }
   assert.equal(new Set(markup).size,3,'socket, flash and scanner must use different images');
   frames([[0x30,'00']]);assert.equal($('#usb-native').dataset.state,'empty');assert.equal($('#usb-ch376').dataset.state,'empty');
   frames([[0x30,'99']]);assert.equal($('#usb-native').dataset.state,'empty');
   const original=window.Date.now.bind(window.Date);window.Date.now=()=>original()+9000;
   frames([[0x12,'370']]);assert.equal($('#usb-native').dataset.state,'unknown');assert.equal($('#usb-ch376').dataset.state,'unknown');
   window.Date.now=original;frames([[0x31,'0000'],[0x30,'12']]);assert.equal($('#usb-native').dataset.state,'flash');assert.equal($('#usb-ch376').dataset.state,'barcode');
  });
  check('Date/time edits still save and return to Settings',()=>{
   click('#open-settings');click('[data-settings-target="datetime"]');page('datetime');click('#edit-time');
   for(const [field,value]of [['hour',13],['minute',14],['second',15]])input('#rtc-editor [name="'+field+'"]',value);
   submit('#rtc-editor');assert.match(text('#date-time'),/^13\s*:\s*14\s*:\s*15$/);
   click('#edit-date');for(const [field,value]of [['year',2028],['month',2],['day',29]])input('#rtc-editor [name="'+field+'"]',value);
   submit('#rtc-editor');assert.match(text('#date-date'),/^2028\s*-\s*02\s*-\s*29$/);click('#date-back');page('settings');click('#settings-page [data-main-screen="home"]');
  });
  check('Operating edits send only on Save, keep confirmed values, and require matching LPC readback',()=>{
   const emitted=[];window.addEventListener('nextion:tx',event=>emitted.push(event.detail.frame));
   click('#open-settings');click('[data-settings-target="calib"]');page('calib');
   frames([[0x40,'0370'],[0x41,'0420'],[0x42,'0600'],[0x43,'0450'],[0x44,'0350']]);
   click('[data-calib-edit="sp_t_operator"]');input('#calib-editor-value','39.9');click('#calib-editor-cancel');assert.equal(emitted.length,0);assert.equal(text('#calib-sp_t_operator'),'37.0');
   for(const [key,fc,value,payload]of [['sp_t_operator',0x40,'38.5','0385'],['sp_t_hot',0x41,'43.0','0430'],['sp_fan',0x42,'61.0','0610'],['t_max',0x43,'46.0','0460'],['t_min',0x44,'34.0','0340']]){
    const before=text('#calib-'+key);click('[data-calib-edit="'+key+'"]');input('#calib-editor-value',value);submit('#calib-editor');
    assert.equal(emitted.at(-1),protocol.encode(fc,payload));assert.equal(text('#calib-'+key),before);assert.equal($('#calib-editor-save').disabled,true);
    frames([[fc,'0000']]);assert.match(text('#calib-editor-message'),/Waiting/);frames([[fc,payload]]);assert.equal(text('#calib-'+key),value);assert.match(text('#calib-editor-message'),/Confirmed/);click('#calib-editor-cancel');
   }
   assert.equal(emitted.length,5);click('#calib-back');click('#settings-page [data-main-screen="home"]');page('home');assert.equal(text('#warming-target'),'38.5');
  });
  check('Operating invalid values and missing readback never report a successful save',()=>{
   click('#open-settings');click('[data-settings-target="calib"]');click('[data-calib-edit="sp_t_operator"]');input('#calib-editor-value','1000');submit('#calib-editor');assert.match(text('#calib-editor-message'),/range/i);
   input('#calib-editor-value','39.0');submit('#calib-editor');assert.match(text('#calib-editor-message'),/Waiting/);
   const original=window.Date.now.bind(window.Date);window.Date.now=()=>original()+4000;frames([[0x31,'0000']]);assert.match(text('#calib-editor-message'),/No confirmation/);assert.equal(text('#calib-sp_t_operator'),'38.5');assert.equal($('#calib-editor-save').disabled,false);
   window.Date.now=original;click('#calib-editor-cancel');click('#calib-back');click('#settings-page [data-main-screen="home"]');
  });
  check('W12 temperature controls tank fill at each boundary without creating errors',()=>{
   frames([[0x31,'0000'],[0x1e,'02'],[0x40,'0370'],[0x41,'0550'],[0x20,'13']]);
   for(const [raw,band]of [['349','blue'],['350','green'],['369','green'],['370','yellow'],['400','yellow'],['401','red'],['550','red']]){
    frames([[0x12,raw]]);assert.equal($('#warming-level').dataset.band,band);assert.match($('#warming-level').getAttribute('src'),new RegExp('water-level-2-'+band+'\\.svg$'));assert.equal($('#warming-temperature').dataset.band,band);assert.equal(text('#device-status-text'),'Ready');assert.equal($('#warming-open-running').disabled,false);
   }
   assert.equal(text('#warming-target'),'37.0');assert.equal(text('#warming-internet'),'Online');
   frames([[0x13,'100'],[0x33,'0'],[0x1e,'04']]);assert.equal(text('#warming-temperature'),'55.0');assert.equal($('#warming-level').dataset.state,'2');
  });
  check('W31 Warming is yellow; only Standby/Ready unlocks Start and later states relock it',()=>{
   for(const [payload,label]of [['0001','Initializing'],['0002','Running'],['0003','Error'],['0004','Ready'],['0005','Warming']]){
    frames([[0x31,payload]]);assert.equal(text('#device-status-text'),label);assert.equal($('#warming-open-running').disabled,true);assert.equal($('.preview-bar [data-page="monitor"]').disabled,true);
    if(payload==='0005')assert.equal($('#device-status').dataset.state,'warming');
    click('#warming-open-running');page('home');
   }
   frames([[0x31,'0000']]);assert.equal(text('#device-status-text'),'Ready');assert.equal($('#warming-open-running').disabled,false);
   click('#warming-open-running');page('setup');click('#setup-page [data-flow-back]');page('monitor');click('#monitor-menu');page('home');
   frames([[0x31,'0003']]);assert.equal($('#warming-open-running').disabled,true);
   $('#device-status-preview').value='ready';$('#device-status-preview').dispatchEvent(new window.Event('change'));assert.equal($('#warming-open-running').disabled,true);
  });
  check('Missing or stale temperature uses neutral fill without inferring warming completion',()=>{
   const original=window.Date.now.bind(window.Date);window.Date.now=()=>original()+9000;
   frames([[0x31,'0005'],[0x1e,'03']]);assert.equal($('#warming-level').dataset.band,'neutral');assert.match(text('#warming-temperature'),/^[—-]+$/);assert.equal($('#warming-open-running').disabled,true);
   frames([[0x12,'360']]);assert.equal($('#warming-level').dataset.band,'green');assert.equal($('#warming-open-running').disabled,true);
   frames([[0x31,'0000']]);assert.equal($('#warming-open-running').disabled,false,'Ready does not require a fresh temperature');
   window.Date.now=original;
  });
  check('Run inspection preserves independent zones and guarded launch controls',()=>{
   frames([[0x31,'0005']]);
   window.location.hash='#monitor';window.dispatchEvent(new window.HashChangeEvent('hashchange'));page('monitor');
   assert.match(text('#zone-temp-a'),/^[—-]+$/);assert.match(text('#zone-temp-b'),/^[—-]+$/);
   click('#monitor-configure');page('setup');click('#mode-timed');input('#run-duration',2);const use=$('#use-barcodes');use.checked=false;use.dispatchEvent(new window.Event('change',{bubbles:true}));
   assert.equal($('#prepare-next').disabled,true);$('#prepare-next').dispatchEvent(new window.Event('click',{bubbles:true}));page('setup');
   use.checked=true;use.dispatchEvent(new window.Event('change',{bubbles:true}));click('#prepare-next');page('barcode');assert.equal($('#barcode-run').disabled,true);$('#barcode-run').dispatchEvent(new window.Event('click',{bubbles:true}));page('barcode');
   click('#barcode-page [data-flow-back]');page('setup');click('#setup-page [data-flow-back]');page('monitor');assert.equal(text('#session-phase'),'Not running');click('#monitor-menu');page('home');
  });
  check('LPC status refreshes setup and barcode launch buttons without losing the duration draft',()=>{
   frames([[0x31,'0000']]);click('#warming-open-running');page('setup');click('#mode-timed');input('#run-duration',7);
   const use=$('#use-barcodes');use.checked=false;use.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal($('#prepare-next').disabled,false);
   frames([[0x31,'0005']]);assert.equal($('#prepare-next').disabled,true);assert.equal($('#run-duration').value,'7');
   frames([[0x31,'0000']]);assert.equal($('#prepare-next').disabled,false);assert.equal($('#run-duration').value,'7');
   use.checked=true;use.dispatchEvent(new window.Event('change',{bubbles:true}));click('#prepare-next');page('barcode');assert.equal($('#barcode-run').disabled,false);
   for(const payload of ['0005','0003','0002','0004']){frames([[0x31,payload]]);assert.equal($('#barcode-run').disabled,true);$('#barcode-run').dispatchEvent(new window.Event('click',{bubbles:true}));page('barcode');}
   frames([[0x31,'0000']]);assert.equal($('#barcode-run').disabled,false);click('#barcode-run');page('monitor');assert.equal(text('#session-phase'),'Running');
  });
  check('Section 7 W14/W15 independently drive zones and expire without falling back to W12',()=>{
   window.location.hash='#monitor';window.dispatchEvent(new window.HashChangeEvent('hashchange'));page('monitor');
   frames([[0x31,'0000'],[0x12,'371'],[0x14,'364'],[0x15,'-15']]);assert.equal(text('#zone-temp-a'),'36.4');assert.equal(text('#zone-temp-b'),'-1.5');
   frames([[0x11,'999'],[0x13,'888'],[0x16,'777']]);assert.equal(text('#zone-temp-a'),'36.4');assert.equal(text('#zone-temp-b'),'-1.5');
   const original=window.Date.now.bind(window.Date);window.Date.now=()=>original()+9000;frames([[0x31,'0000'],[0x12,'380'],[0x14,'365']]);assert.equal(text('#zone-temp-a'),'36.5');assert.match(text('#zone-temp-b'),/^[—-]+$/);window.Date.now=original;
  });
  check('Preparation scan entry locks during a running session while UART barcode updates still display',()=>{
   click('#monitor-menu');page('home');assert.equal($('#preparation-scan-input').disabled,true);
   const before=text('.preparation-barcode-row[data-slot="0"] .preparation-slot-code');input('#preparation-scan-input','BLOCKED');submit('#preparation-scan-form');assert.equal(text('.preparation-barcode-row[data-slot="0"] .preparation-slot-code'),before);
   frames([[0x01,'LIVE-BAG'.padEnd(32)]]);assert.equal(text('.preparation-barcode-row[data-slot="0"] .preparation-slot-code'),'LIVE-BAG');
  });
  assert.equal(resourceErrors.length,0,resourceErrors.join('\n'));
  console.log(JSON.stringify({passed:checks.length,checks,runtimeErrors,resourceErrors,method:'jsdom DOM integration; no visual/layout validation'},null,2));
 }finally{dom.window.close();}
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
