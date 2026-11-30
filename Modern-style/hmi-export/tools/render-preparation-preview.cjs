'use strict';
// Preview the current home layout with sample values from its serialized events.
const fs=require('node:fs'),path=require('node:path');
const {readHmi}=require('./read-hmi.cjs'),{createRuntime}=require('./hmi-event-runtime.cjs');
const P=require('../../nextion-html/protocol.js'),rtc=require('./rtc-native.cjs'),calib=require('./calib-editor-native.cjs');
const root=path.resolve(__dirname,'..'),views=[...JSON.parse(fs.readFileSync(path.join(root,'current-views/views.json'))),...rtc.definitions(),...calib.definitions()];
const project=readHmi(path.join(root,'build/may_ra_dong_ui_preparation_barcode.HMI')),r=createRuntime(project).enter('home');
const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
['year','month','day','hour','minute','second'].forEach((key,i)=>r.context['rtc'+i]=parts[key]);
for(const [fc,payload]of [[0x31,'0005'],[0x12,'365'],[0x1e,'02'],[0x20,'13'],[0x30,'12'],[0x40,'0370']])r.receive(P.encode(fc,payload));
for(let i=0;i<16;i++)r.receive(P.encode(i+1,('BAG-'+(i<8?'A':'B')+(i%8+1)+'-20261118').padEnd(32)));
r.second();
const resources=[...views.map(v=>v.name),'wifi_0','wifi_1',...[0,1].flatMap(p=>[0,1,2,3].map(s=>'usb_'+p+'_'+s)),...['unknown','0','1','2','3'].map(s=>'water-level-'+s),...['unknown','0','1','2','3'].map(s=>'warming-level-'+s),...['blue','green','yellow','red'].flatMap(t=>[0,1,2,3].map(l=>'warming-level-'+l+'-'+t)),'clean-header'];
const fields=r.active.components.filter(c=>c.attributes.type===116).map(({attributes:a})=>({...a,txt:r.context[a.objname].txt,pco:r.context[a.objname].pco,height:{3:18,4:24,5:32,6:72,7:88,8:48}[a.font]||18}));
const pictures=['wifi','usba','usbb','tank'].map(name=>{const a=r.context[name];return {x:a.x,y:a.y,w:a.w,h:a.h,file:path.join(root,'current-views',resources[a.pic-4]+'.png')};});
fs.writeFileSync(process.argv[2],JSON.stringify({background:path.join(root,'current-views/home.png'),fields,pictures,led:r.context.stDev.pco,method:'GDI preview using current HMI event values; sample data, no browser or hardware capture'},null,2));
