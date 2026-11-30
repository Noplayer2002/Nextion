/* Test1 :W ASCII display preview. Browser input only; no device transport. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.NextionProtocol=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const keys=['sp_t_operator','sp_t_hot','sp_fan','t_max','t_min','t_offset_1','r_cal_1','t_offset_2','r_cal_2','t_offset_3','r_cal_3','t_offset_4','r_cal_4','pid_kp','pid_ti','pid_td'];
 function lrc(fc,payload){return (-(0x57+fc+payload.length+[...payload].reduce((n,c)=>n+c.charCodeAt(0),0)))&255;}
 function encode(fc,payload){const hex=n=>n.toString(16).toUpperCase().padStart(2,'0');return ':W'+hex(fc)+hex(payload.length)+payload+hex(lrc(fc,payload))+'\r\n';}
 function decode(line){
  const m=/^:W([\dA-Fa-f]{2})([\dA-Fa-f]{2})([\x20-\x7e]*)([\dA-Fa-f]{2})\r\n$/.exec(line);
  if(!m)return null;const fc=parseInt(m[1],16),length=parseInt(m[2],16),payload=m[3];
  return length<=32&&payload.length===length&&lrc(fc,payload)===parseInt(m[4],16)?{fc,payload}:null;
 }
 const integer=p=>/^-?\d{1,10}$/.test(p)&&p.length<=11&&Math.abs(Number(p))<=2147483647;
 const ipv4=p=>/^\d{1,3}(\.\d{1,3}){3}$/.test(p)&&p.split('.').every(v=>Number(v)<=255);
 function apply(data,frame){
  const {fc,payload:p}=frame;
  if(fc===0x12||fc===0x14||fc===0x15){if(!integer(p))return false;data.temperatures[{18:'water',20:'zoneA',21:'zoneB'}[fc]]=Number(p)/10;}
  else if(fc===0x1e){if(!/^0[0-3]$/.test(p))return false;data.waterLevel=Number(p);}
  else if(fc===0x11||fc===0x13){return true;} // Retired W11; W13 tank cross-check is temporarily disabled.
  else if(fc>=0x40&&fc<=0x4f){if(!/^(?:\d{4}|-\d{3})$/.test(p))return false;data.calib[keys[fc-0x40]]=Number(p)/10;}
  else if(fc>=0x1a&&fc<=0x1d){if(fc===0x1d?(!/^\d{1,5}$/.test(p)||Number(p)>65535):!ipv4(p))return false;data.network[['localIp','subnetMask','serverIp','serverPort'][fc-0x1a]]=fc===0x1d?Number(p):p;}
  else if(fc===0x20){if(!/^[01][0-3]$/.test(p))return false;data.network.tcpStatus=Number(p[0]);data.network.netLevel=Number(p[1]);}
  else if(fc===0x30){if(!/^[0-2]{2}$/.test(p))return false;data.usb={native:Number(p[0]),ch376:Number(p[1])};}
  else if(fc===0x31||fc===0x32){if(!/^[\da-f]{4}$/i.test(p)||(fc===0x31&&parseInt(p,16)>5))return false;data[fc===0x31?'fsm':'error']=parseInt(p,16);}
  else if(fc===0x33){if(!/^[0-3]$/.test(p))return false;data.sensorMask=Number(p);}
  else if(fc>=0x01&&fc<=0x10){if(!/^[\x20-\x7e]{32}$/.test(p))return false;if(!data.barcodes)data.barcodes=Array(16).fill('');data.barcodes[fc-1]=p.replace(/ +$/,'');}
  else return false;
  return true;
 }
 function receiver(onFrame){
  let pending='',lastSize=-1,waitSince=null;
  return {push(input,now=Date.now()){
   pending+=String(input);let count=0;
   // Process one byte at a time when malformed. Payload length, never a colon
   // search, determines the end of an otherwise complete candidate frame.
   for(;;){
    if(!pending.length)break;
    if(pending[0]!==':'){pending=pending.slice(1);continue;}
    if(pending.length<6){if(pending.length>1&&pending[1]!=='W'){pending=pending.slice(1);continue;}break;}
    if(!/^:W[\dA-Fa-f]{4}/.test(pending)){pending=pending.slice(1);continue;}
    const length=parseInt(pending.slice(4,6),16),size=length+10;
    if(length>32){pending=pending.slice(1);continue;}
    if(pending.length<size)break;
    const candidate=pending.slice(0,size);
    if(candidate.slice(-2)!=='\r\n'){pending=pending.slice(1);continue;}
    const frame=decode(candidate);pending=pending.slice(size);
    if(frame){onFrame(frame);count++;}
    waitSince=null;lastSize=-1;
   }
   if(pending.length){
    if(pending.length!==lastSize){lastSize=pending.length;waitSince=now;}
    else if(waitSince!==null&&now-waitSince>=1000){pending=pending.slice(1);lastSize=-1;waitSince=null;return count+this.push('',now);}
   }else{waitSince=null;lastSize=-1;}
   // A legal incomplete frame is at most 41 bytes; this is an extra input cap.
   if(pending.length>512)pending=pending.slice(-512);
   return count;
  },get length(){return pending.length;}};
 }
 function deviceStatus({fsm}){return Number.isInteger(fsm)&&fsm>=0&&fsm<=5?['ready','initializing','running','error','ready','warming'][fsm]:'error';}
 return {keys,lrc,encode,decode,apply,receiver,deviceStatus};
});
