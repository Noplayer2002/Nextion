/* Display catalog for PlatformIO May_ra_dong_ver0.3, FC 40..4F.
 * Demo values are layout fixtures, not factory defaults or device calibration.
 * Operating edit/TX lives in calib-write.js + app.js; other groups are read-only.
 */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object' && module.exports) module.exports=api;
  if(root) root.NextionCalib=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const fields=Object.freeze([
    {key:'sp_t_operator',fc:'40',label:'Operating temperature',group:'operating'},
    {key:'sp_t_hot',fc:'41',label:'Disinfection temperature',group:'operating'},
    {key:'sp_fan',fc:'42',label:'Fan setpoint',group:'operating'},
    {key:'t_min',fc:'44',label:'Minimum temperature',group:'operating'},
    {key:'t_max',fc:'43',label:'Maximum temperature',group:'operating'},
    {key:'t_offset_1',fc:'45',label:'Sensor 1 · Temperature offset',group:'sensors'},
    {key:'r_cal_1',fc:'46',label:'Sensor 1 · R Cal',group:'sensors'},
    {key:'t_offset_2',fc:'47',label:'Sensor 2 · Temperature offset',group:'sensors'},
    {key:'r_cal_2',fc:'48',label:'Sensor 2 · R Cal',group:'sensors'},
    {key:'t_offset_3',fc:'49',label:'Sensor 3 · Temperature offset',group:'sensors'},
    {key:'r_cal_3',fc:'4A',label:'Sensor 3 · R Cal',group:'sensors'},
    {key:'t_offset_4',fc:'4B',label:'Sensor 4 · Temperature offset',group:'sensors'},
    {key:'r_cal_4',fc:'4C',label:'Sensor 4 · R Cal',group:'sensors'},
    {key:'pid_kp',fc:'4D',label:'Proportional',symbol:'Kp',group:'pid'},
    {key:'pid_ti',fc:'4E',label:'Integral',symbol:'Ti',group:'pid'},
    {key:'pid_td',fc:'4F',label:'Derivative',symbol:'Td',group:'pid'}
  ].map(Object.freeze));
  const demo=Object.freeze({
    sp_t_operator:37.0,sp_t_hot:55.0,sp_fan:60.0,t_min:35.0,t_max:42.0,
    t_offset_1:0.0,r_cal_1:100.0,t_offset_2:0.2,r_cal_2:100.0,
    t_offset_3:-0.1,r_cal_3:100.0,t_offset_4:0.0,r_cal_4:100.0,
    pid_kp:2.0,pid_ti:120.0,pid_td:30.0
  });
  const waiting=Object.freeze(Object.fromEntries(fields.map(field=>[field.key,null])));
  const presets=Object.freeze({demo,waiting});
  return Object.freeze({
    fields,presets,
    getPreset:key=>({...((Object.hasOwn(presets,key) && presets[key]) || waiting)}),
    formatValue:value=>Number.isFinite(value)?value.toFixed(1):'—'
  });
});
