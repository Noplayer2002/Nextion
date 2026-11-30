'use strict';
// Code-native fallback for the three redesigned layouts. Coordinates follow
// main-screens.css and running-screen.css; no browser capture is claimed.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../current-views');
const fields=()=>[
 {id:'device-status-text',text:'Error',x:45,y:17,w:145,h:34},
 {id:'home-clock',text:'00:00 | 00/00/0000',x:530,y:11,w:220,h:40},
];
const field=(id,x,y,w,h,text='--')=>({id,x,y,w,h,text});
const button=(id,x,y,w,h,extra={})=>({id,x,y,w,h,cls:'',tab:'',...extra});
function canvas(name){
 const shapes=[];
 const rect=(x,y,w,h,fill='#123448',stroke='#2b566b',radius=10)=>shapes.push({type:'rect',x,y,w,h,fill,stroke,radius});
 const text=(x,y,value,size=14,color='#d8eff8',weight=0)=>shapes.push({type:'text',x,y,text:value,size,color,weight});
 const line=(x1,y1,x2,y2,color='#2b566b',width=1)=>shapes.push({type:'line',x1,y1,x2,y2,color,width});
 rect(0,0,800,480,'#0c2536',null,0);rect(0,0,800,63,'#14394f',null,0);line(0,62,800,62,'#09d7e8');
 return {name,shapes,rect,text,line};
}
function arrows(c,x,y){c.line(x,y,x+8,y,'#73c9d6',1.5);c.line(x+4,y-4,x+8,y,'#73c9d6',1.5);c.line(x+4,y+4,x+8,y,'#73c9d6',1.5);}
const home=canvas('home');
home.rect(24,80,242,136,'#13364a');home.rect(24,228,242,136,'#13364a');home.rect(282,80,236,304,'#153f50','#287184',12);
home.rect(24,376,242,88,'#13364a','#2b566b',9);home.text(38,385,'USB',10,'#81a6b8',1);home.text(81,437,'USB 1',9,'#9fbece');home.text(179,437,'USB 2',9,'#9fbece');
// Larger left controls balance the narrower barcode panel around the bath.
for(let i=0;i<3;i++){const inset=i*6;home.line(47+inset,112+i*7,61,105+i*7,'#63d6e4',2);home.line(61,105+i*7,75-inset,112+i*7,'#63d6e4',2);}
home.text(93,108,'Internet',21,'#f1faff',1);
for(const [x,yy]of [[51,284],[62,299],[73,283]]){home.line(x,277,x,308,'#8ea9ca',2);home.rect(x-3,yy,6,4,'#8ea9ca',null,1);}
home.text(93,280,'Settings',21,'#f1faff',1);
home.text(300,97,'BATH TEMPERATURE',10,'#8dd0da',1);home.text(465,152,'°C',22,'#97c8d6');home.line(300,327,500,327,'#2b6272');home.text(300,344,'Target',11,'#90b7c5');home.text(486,344,'°C',11,'#8bb4c5');
home.rect(282,400,236,64,'#234756','#527585',12);
home.rect(534,80,242,384,'#123448','#2b566b',11);home.text(550,90,'Barcodes',16,'#e4f6ff',1);arrows(home,633,101);home.line(534,117,776,117,'#295265');
for(let slot=0;slot<16;slot++){const y=118+slot*19;home.text(550,y+3,(slot<8?'A':'B')+(slot%8+1),10,'#83a7ba');home.line(549,y+18,761,y+18,'#24475a');}
home.line(550,434,760,434,'#315f72');home.text(550,441,'Scan barcode to add',11,'#7ca6b8');
const homeView={name:'home',page:'home',fields:[...fields(),field('warming-temperature',300,126,152,70),field('warming-target',412,334,68,30),field('warming-internet',47,161,194,24,'Waiting'),field('warming-level',348,222,104,88,''),field('preparation-count',694,87,66,24,'0 / 16'),...Array.from({length:16},(_,i)=>field('preparation-barcode-'+i,582,118+i*19,178,19))],buttons:[button('open-network',24,80,242,136),button('open-settings',24,228,242,136),button('preparation-open-barcodes',534,80,242,37)]};
const monitor=canvas('monitor');
monitor.text(26,80,'Running',27,'#eefaff',1);monitor.text(26,118,'TWO ZONES / SIXTEEN BAGS',9,'#789bae',1);monitor.rect(461,88,67,29,'#103246','#2c5265',5);
for(const [x,name,range,color]of [[26,'Zone A','01-08','#36d6e4'],[408,'Zone B','09-16','#7bbde6']]){
 monitor.rect(x,148,366,207,'#14384c','#2b6277',12);monitor.rect(x+1,170,3,163,color,null,0);monitor.text(x+20,167,name,20,'#f2fbff',1);monitor.text(x+99,177,range,10,'#7ea4b8');monitor.text(x+284,244,'°C',20,'#91b4c4');monitor.line(x+20,312,x+346,312,'#285469');monitor.text(x+20,326,'Bag list',11,'#87bfce');arrows(monitor,x+332,334);
}
monitor.text(26,380,'Tap a zone to view its 8 bags.',11,'#85a5b7');monitor.rect(559,371,116,36,'#123448','#2a586d',7);monitor.rect(684,371,90,36,'#123448','#2a586d',7);monitor.text(575,380,'Run settings',11,'#c7e0e9');monitor.text(698,380,'Barcodes',11,'#c7e0e9');
monitor.rect(26,429,229,38,'#0d293b','#2a5266',8);monitor.text(48,439,'Control',12,'#7fa6ba',1);monitor.rect(626,429,148,38,'#13d4df','#33e7ed',7);
const monitorView={name:'monitor',page:'monitor',fields:[...fields(),field('session-mode',466,89,60,27,'Manual'),field('session-phase',540,91,105,26,'Not running'),field('session-timer',690,82,84,40,'00:00'),field('zone-temp-a',74,215,215,77),field('zone-temp-b',456,215,215,77),field('monitor-count-a',277,172,100,22,'0 / 8 bags'),field('monitor-count-b',659,172,100,22,'0 / 8 bags')],buttons:[button('zone-a',26,148,366,207),button('zone-b',408,148,366,207),button('monitor-configure',559,371,116,36),button('monitor-barcodes',684,371,90,36),button('monitor-menu',30,433,108,30,{mainScreen:'home'}),button('new-run',626,429,148,38)]};
const settings=canvas('settings');settings.rect(25,85,39,39,'#15394c','#2c596e',8);settings.line(38,104,51,104,'#a9cfdf',2);settings.line(38,104,44,98,'#a9cfdf',2);settings.line(38,104,44,110,'#a9cfdf',2);settings.text(77,81,'DEVICE / SETTINGS',9,'#6d9cad',1);settings.text(77,98,'Settings',29,'#eefaff',1);settings.text(667,101,'Basic & service',11,'#7296ac');
const settingsButtons=[];
for(const [x,y,title,description,target]of [[25,150,'Date & time','Set the device clock and calendar','datetime'],[408,150,'History','Review completed run records','history'],[25,287,'Device information','Display, system and connection info','info'],[408,287,'Calibration','Advanced / received device parameters','calib']]){
 settings.rect(x,y,367,121,'#13364a',target==='calib'?'#344a64':'#2b566b',11);settings.text(x+71,y+32,title,17,'#dbedf6',1);settings.text(x+71,y+65,description,10,'#749bad');arrows(settings,x+335,y+59);settings.rect(x+23,y+40,28,28,'#13364a','#70cfdd',7);settings.line(x+36,y+45,x+36,y+56,'#70cfdd',2);settings.line(x+36,y+56,x+43,y+60,'#70cfdd',2);settingsButtons.push(button('',x,y,367,121,{settingsTarget:target}));
}
settings.text(169,439,'Operating mode and barcode setup are available from Running.',11,'#6e93a8');
const settingsView={name:'settings',page:'settings',fields:fields(),buttons:[button('',25,85,39,39,{mainScreen:'home'}),...settingsButtons]};
const manifestPath=path.join(root,'views.json'),manifest=JSON.parse(fs.readFileSync(manifestPath));
for(const view of [homeView,monitorView,settingsView]){const index=manifest.findIndex(v=>v.name===view.name);if(index<0)manifest.push(view);else manifest[index]=view;}
fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2));
const output={renderer:'Code-native GDI fallback; not browser screenshots',layouts:[...([home,monitor,settings].map(({name,shapes})=>({name,shapes}))),require('./calib-editor-native.cjs').layout()],warmingTank:{x:348,y:222,w:104,h:88}};
process.stdout.write(JSON.stringify(output));
