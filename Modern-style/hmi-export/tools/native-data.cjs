'use strict';
// Shared display model. ascii-native.cjs fills these globals from Test1 UART1 frames.
const cfgKeys=['sp_t_operator','sp_t_hot','sp_fan','t_max','t_min','t_offset_1','r_cal_1','t_offset_2','r_cal_2','t_offset_3','r_cal_3','t_offset_4','r_cal_4','pid_kp','pid_ti','pid_td'];
const stale='home.netAge.val>=8';
const ready='home.devState.val==0';
function globals({number,variable,apply}) {
 const nums={cfgSel:0,cfgWhole:0,cfgFrac:0,cfgDot:0,cfgFracSet:0,cfgNeg:0,cfgFresh:1,cfgDirty:0,cfgWant:0,cfgPending:0,cfgAge:0,cfgResult:0,cfgRaw0:0,cfgRaw1:0,cfgRaw2:0,cfgRaw3:0,cfgRaw4:0,cfgKnown0:0,cfgKnown1:0,cfgKnown2:0,cfgKnown3:0,cfgKnown4:0,warmActive:0,warmDone:0,rxAge:60,waterAge:60,netAge:60,usbAge:60,levelAge:60,waterLevel:-1,boardAge:60,rxSecond:-1,devState:-1,errCode:0,tempWater:0,tempBoard:0,tempValid:0,tempZoneA:0,tempZoneB:0,zoneAValid:0,zoneBValid:0,zoneAAge:60,zoneBAge:60,netTcp:-1,netCloud:-1,usbNative:-1,usbCh376:-1};
 return [...Object.entries(nums).map(([k,v])=>number(k,v,true)),...['cfgTx','cfgPayload','netLocal','netMask','netServer','netPort',...cfgKeys.map((_,i)=>'cfg'+i)].map(k=>apply(variable(k),{sta:1,txt:'--',txt_maxl:64,vscope:1}))];
}
function temperatureAge(source){return source==='home.tempZoneA.val'?'home.zoneAAge.val':source==='home.tempZoneB.val'?'home.zoneBAge.val':source==='home.tempBoard.val'?'home.boardAge.val':'home.waterAge.val';}
function formatTenths(target,source,valid) {
 return [`${target}.txt="--"`,`if(${valid})`,'{',`if(${temperatureAge(source)}<8)`,'{',`nTemp.val=${source}`,`${target}.txt=""`,'if(nTemp.val<0)','{',`${target}.txt="-"`,'nTemp.val=0-nTemp.val','}','nDec.val=nTemp.val/10','cov nDec.val,tmpTime.txt,0',`${target}.txt+=tmpTime.txt`,`${target}.txt+="."`,'nDec.val=nTemp.val%10','cov nDec.val,tmpTime.txt,0',`${target}.txt+=tmpTime.txt`,'}','}'];
}
function waterLevel(base=0,target='lvl') {
 return [`${target}.pic=${base}`,'if(home.levelAge.val<8)','{',...[0,1,2,3].flatMap(value=>[`if(home.waterLevel.val==${value})`,'{',`${target}.pic=${base+value+1}`,'}']),'}'];
}
function header() {
 return [...processHeader(),...formatTenths('water','home.tempWater.val','home.tempValid.val==1||home.tempValid.val==3')];
}
function status(target,condition,yes,no) {return [`if(${stale})`,'{',`${target}.txt="Waiting"`,`${target}.pco=35959`,'}else','{',`if(${condition})`,'{',`${target}.txt="${yes}"`,`${target}.pco=20214`,'}else','{',`${target}.txt="${no}"`,`${target}.pco=64657`,'}','}'];}
function field(id,name) {
 if(id==='warming-temperature')return formatTenths(name,'home.tempWater.val','home.tempValid.val==1||home.tempValid.val==3');
 if(id==='warming-target')return [`${name}.txt=home.cfg0.txt`];
 if(id==='warming-phase')return [`${name}.txt="Waiting for LPC"`,...['Ready','Initializing','Running','Error','Complete','Warming'].flatMap((label,value)=>[`if(home.devState.val==${value})`,'{',`${name}.txt="${label}"`,'}'])];
 if(id==='warming-internet')return [`${name}.txt="Waiting"`,`if(home.netAge.val<8)`,'{',...['Offline','Wi-Fi linked','Cloud error','Online'].flatMap((label,value)=>[`if(home.netCloud.val==${value})`,'{',`${name}.txt="${label}"`,'}']),'}'];
 if(id==='warming-usb-native'||id==='warming-usb-ch376'){const source=id==='warming-usb-native'?'usbNative':'usbCh376';return [`${name}.txt="Waiting"`,'if(home.usbAge.val<8)','{',...['Empty','USB flash','Barcode'].flatMap((label,value)=>[`if(home.${source}.val==${value})`,'{',`${name}.txt="${label}"`,'}']),'}'];}
 if(id==='warming-barcode'||id==='preparation-count')return ['nDec.val=0',...Array.from({length:16},(_,i)=>[`if(home.bc${i}.txt!="")`,'{','nDec.val++','}']).flat(),`cov nDec.val,${name}.txt,0`,`${name}.txt+=" / 16"`];
 if(/^preparation-barcode-(?:[0-9]|1[0-5])$/.test(id)){const slot=id.slice('preparation-barcode-'.length);return [`${name}.txt="--"`,`${name}.pco=35959`,`if(home.bc${slot}.txt!="")`,'{',`${name}.txt=home.bc${slot}.txt`,`${name}.pco=65535`,'}'];}
 if(['count-a','count-b','monitor-count-a','monitor-count-b'].includes(id)){const first=id==='count-a'||id==='monitor-count-a'?0:8;return ['nDec.val=0',...Array.from({length:8},(_,i)=>[`if(home.bc${first+i}.txt!="")`,'{','nDec.val++','}']).flat(),`cov nDec.val,${name}.txt,0`,`${name}.txt+="${id.startsWith('monitor-')?' / 8 bags':' / 8'}"`];}
 const keys={'network-local-ip':'netLocal','network-subnet-mask':'netMask','network-server-ip':'netServer','network-server-port':'netPort'};
 if(keys[id])return [`${name}.txt=home.${keys[id]}.txt`];
 if(id.startsWith('calib-')){const i=cfgKeys.indexOf(id.slice(6));if(i>=0)return [`${name}.txt=home.cfg${i}.txt`];}
 if(id==='network-wifi-status')return [`if(home.netCloud.val<0)`,'{',`${name}.txt="Waiting"`,`${name}.pco=35959`,'}else','{',...status(name,'home.netCloud.val>0','Connected','Offline'),'}'];
 if(id==='network-tcp-status')return [`if(home.netTcp.val<0)`,'{',`${name}.txt="Waiting"`,`${name}.pco=35959`,'}else','{',...status(name,'home.netTcp.val==1','Connected','Offline'),'}'];
 if(id==='network-cloud-status')return [`${name}.txt="Waiting"`,`${name}.pco=35959`,`if(home.netAge.val<8)`,'{','if(home.netCloud.val==3)','{',`${name}.txt="Online"`,`${name}.pco=20214`,'}','if(home.netCloud.val==2)','{',`${name}.txt="Error"`,`${name}.pco=64657`,'}','if(home.netCloud.val==0)','{',`${name}.txt="Offline"`,`${name}.pco=64657`,'}','}'];
 if(id==='network-cloud-description')return [`${name}.txt="Waiting for network data"`,'if(home.netAge.val<8)','{','if(home.netCloud.val==0)','{',`${name}.txt="Wi-Fi is not connected"`,'}','if(home.netCloud.val==1)','{',`${name}.txt="Waiting for cloud confirmation"`,'}','if(home.netCloud.val==2)','{',`${name}.txt="Cloud connection error"`,'}','if(home.netCloud.val==3)','{',`${name}.txt="Two-way connection confirmed"`,'}','}'];
 if(id==='zone-temp-a')return formatTenths(name,'home.tempZoneA.val','home.zoneAValid.val==1');
 if(id==='zone-temp-b')return formatTenths(name,'home.tempZoneB.val','home.zoneBValid.val==1');
 return [];
}
function temperatureColor(name,source){const board=source==='home.tempBoard.val';const valid=source==='home.tempZoneA.val'?'home.zoneAValid.val==1':source==='home.tempZoneB.val'?'home.zoneBValid.val==1':board?'home.tempValid.val==2||home.tempValid.val==3':'home.tempValid.val==1||home.tempValid.val==3';return [`${name}.pco=35959`,`if(${valid})`,'{',`if(${temperatureAge(source)}<8)`,'{',`${name}.pco=20214`,...(!board?[`if(${source}<300)`,'{',`${name}.pco=24159`,'}']:[]),`if(${source}>${board?500:370})`,'{',`${name}.pco=64657`,'}','}','}'];}
function usbPictures(base){return ['usbNative','usbCh376'].flatMap((key,port)=>{
 const name=port?'usbb':'usba',first=base+port*4;
 return [`${name}.pic=${first}`,'if(home.usbAge.val<8)','{',...[0,1,2].flatMap(value=>[`if(home.${key}.val==${value})`,'{',`${name}.pic=${first+value+1}`,'}']),'}'];
});}
module.exports={ready,processHeader,bathLevel,globals,header,waterLevel,field,formatTenths,temperatureColor,cfgKeys,usbPictures};

// W31 is the sole authority for status, including Warming and Ready.
function processHeader(){return ['home.gErr.val=0','stDev.txt="Ready"','stDev.pco=20214','if(home.devState.val==1)','{','stDev.txt="Initializing"','stDev.pco=65098','}','if(home.devState.val==2)','{','stDev.txt="Running"','}','if(home.devState.val==5)','{','stDev.txt="Warming"','stDev.pco=65098','}','if(home.devState.val<0||home.devState.val>5||home.devState.val==3)','{','home.gErr.val=1','stDev.txt="Error"','stDev.pco=64657','}'];}
function bathLevel(base,target='tank'){
 const result=[...waterLevel(base,target),'if(home.waterAge.val<8&&home.levelAge.val<8)','{','if(home.tempValid.val==1||home.tempValid.val==3)','{'];
 for(const [condition,offset]of [['home.tempWater.val<350',5],['home.tempWater.val>=350&&home.tempWater.val<370',9],['home.tempWater.val>=370&&home.tempWater.val<=400',13],['home.tempWater.val>400',17]]){
  result.push('if('+condition+')','{',...[0,1,2,3].flatMap(value=>['if(home.waterLevel.val=='+value+')','{',target+'.pic='+(base+offset+value),'}']),'}');
 }
 return [...result,'}','}'];
}
