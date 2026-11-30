(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.NextionCalibWrite=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const keys=['sp_t_operator','sp_t_hot','sp_fan','t_max','t_min'];
 function parse(value){
  const s=String(value).trim();
  if(!/^-?\d+(?:\.\d)?$/.test(s))throw Error('Enter a number with at most one decimal place.');
  const raw=Math.round(Number(s)*10);
  if(!Number.isSafeInteger(raw)||raw < -999||raw>9999)throw Error('Allowed range: -99.9 to 999.9.');
  return raw;
 }
 function payload(raw){return raw<0?'-'+String(-raw).padStart(3,'0'):String(raw).padStart(4,'0');}
 function create({encode,now=Date.now,timeout=3000}){
  let pending=null,result='idle';
  return {
   begin(key,value){if(pending)throw Error('Wait for the previous confirmation.');const index=keys.indexOf(key);if(index<0)throw Error('This field is read-only.');const raw=parse(value);const p=payload(raw);pending={key,raw,fc:0x40+index,deadline:now()+timeout};result='pending';return encode(pending.fc,p);},
   receive(frame){if(!pending)return false;if(now()>=pending.deadline){pending=null;result='timeout';return false;}if(frame.fc!==pending.fc||! /^(?:\d{4}|-\d{3})$/.test(frame.payload)||Number(frame.payload)!==pending.raw)return false;pending=null;result='confirmed';return true;},
   tick(){if(pending&&now()>=pending.deadline){pending=null;result='timeout';}return result;},
   resetFeedback(){if(!pending)result='idle';},
   get pending(){return pending;},get result(){return result;}
  };
 }
 return {keys,parse,payload,create};
});
