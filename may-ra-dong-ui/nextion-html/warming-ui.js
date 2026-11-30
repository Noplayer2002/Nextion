/* LPC W31: 0005 Warming, 0000 Standby/Ready. No temperature-based transitions. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.NextionWarming=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 function temperatureBand(value){return !Number.isFinite(value)?'neutral':value<35?'blue':value<37?'green':value<=40?'yellow':'red';}
 function header(fsm){
  const states=['ready','initializing','running','error','ready','warming'];
  const labels=['Ready','Initializing','Running','Error','Ready','Warming'];
  return Number.isInteger(fsm)&&fsm>=0&&fsm<=5?{state:states[fsm],label:labels[fsm]}:{state:'error',label:'Error'};
 }
 // Only the LPC Standby/Ready status opens Start. End (0004) stays locked.
 function canStart({fsm}={}){return fsm===0;}
 return {temperatureBand,header,canStart};
});
