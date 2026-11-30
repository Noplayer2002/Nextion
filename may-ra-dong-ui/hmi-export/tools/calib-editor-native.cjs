'use strict';
const R=k=>'home.'+k+'.val',T=k=>'home.'+k+'.txt';
const block=(q,yes,no)=>['if('+q+')','{',...yes,...(no?['}else','{',...no]:[]),'}'];
const keys=['sp_t_operator','sp_t_hot','sp_fan','t_max','t_min'];
const labels=['Operating temperature','Disinfection temperature','Fan setpoint','Maximum temperature','Minimum temperature'];
function definitions(){return [{name:'cal_edit',page:'cal_edit',calibEditor:true,fields:[],buttons:[]}];}
function initialize(index,page){return block(R('cfgPending')+'==0',[
 R('cfgSel')+'='+index,R('cfgWhole')+'=0',R('cfgFrac')+'=0',R('cfgNeg')+'=0',
 ...block(R('cfgKnown'+index)+'==1',[R('cfgWhole')+'='+R('cfgRaw'+index),...block(R('cfgWhole')+'<0',[R('cfgNeg')+'=1',R('cfgWhole')+'=0-'+R('cfgWhole')]),R('cfgFrac')+'='+R('cfgWhole')+'%10',R('cfgWhole')+'='+R('cfgWhole')+'/10']),
 R('cfgDot')+'=1',R('cfgFracSet')+'=1',R('cfgFresh')+'=1',R('cfgDirty')+'=0',R('cfgResult')+'=0','page '+page]);}
function render(){return ['entry.txt=""',...block(R('cfgNeg')+'==1',['entry.txt="-"']),'cov '+R('cfgWhole')+',tmpTime.txt,0','entry.txt+=tmpTime.txt',...block(R('cfgDot')+'==1',['entry.txt+="."',...block(R('cfgFracSet')+'==1',['cov '+R('cfgFrac')+',tmpTime.txt,0','entry.txt+=tmpTime.txt'])])];}
function digit(value){return block(R('cfgPending')+'==0',[
 ...block(R('cfgFresh')+'==1',[R('cfgWhole')+'=0',R('cfgFrac')+'=0',R('cfgNeg')+'=0',R('cfgDot')+'=0',R('cfgFracSet')+'=0',R('cfgFresh')+'=0']),
 ...block(R('cfgDot')+'==1',block(R('cfgFracSet')+'==0',[R('cfgFrac')+'='+value,R('cfgFracSet')+'=1']),block(R('cfgWhole')+'<100',[R('cfgWhole')+'='+R('cfgWhole')+'*10',R('cfgWhole')+'+='+value])),R('cfgDirty')+'=1',R('cfgResult')+'=0',...render()]);}
function clear(){return block(R('cfgPending')+'==0',[R('cfgWhole')+'=0',R('cfgFrac')+'=0',R('cfgDot')+'=0',R('cfgFracSet')+'=0',R('cfgNeg')+'=0',R('cfgFresh')+'=0',R('cfgDirty')+'=1',R('cfgResult')+'=0',...render()]);}
function dot(){return block(R('cfgPending')+'==0',[...block(R('cfgFresh')+'==1',[R('cfgWhole')+'=0',R('cfgFrac')+'=0',R('cfgNeg')+'=0',R('cfgDot')+'=0',R('cfgFracSet')+'=0',R('cfgFresh')+'=0']),R('cfgDot')+'=1',R('cfgDirty')+'=1',...render()]);}
function back(){return block(R('cfgPending')+'==0',[...block(R('cfgFracSet')+'==1',[R('cfgFrac')+'=0',R('cfgFracSet')+'=0'],block(R('cfgDot')+'==1',[R('cfgDot')+'=0'],[R('cfgWhole')+'='+R('cfgWhole')+'/10'])),R('cfgFresh')+'=0',R('cfgDirty')+'=1',...render()]);}
function sign(){return block(R('cfgPending')+'==0',['if('+R('cfgNeg')+'==0)','{',R('cfgNeg')+'=1','}else','{',R('cfgNeg')+'=0','}',R('cfgFresh')+'=0',R('cfgDirty')+'=1',...render()]);}
function hexAppend(source){return ['nDec.val='+source,...Array.from({length:16},(_,i)=>block('nDec.val=='+i,[T('cfgTx')+'+="'+i.toString(16).toUpperCase()+'"'])).flat()];}
function save(){return block(R('cfgPending')+'==0',block(R('cfgDirty')+'==1',[
 'nTemp.val='+R('cfgWhole')+'*10','nTemp.val+='+R('cfgFrac'),'if('+R('cfgNeg')+'==1)','{','nTemp.val=0-nTemp.val','}',
 ...block('nTemp.val>=-999&&nTemp.val<=9999',[
 R('cfgWant')+'=nTemp.val',T('cfgPayload')+'=""','nTemp.val='+R('cfgWant'),
 ...block('nTemp.val<0',[T('cfgPayload')+'="-"','nTemp.val=0-nTemp.val',...block('nTemp.val<100',[T('cfgPayload')+'+="0"']),...block('nTemp.val<10',[T('cfgPayload')+'+="0"'])],[...block('nTemp.val<1000',[T('cfgPayload')+'+="0"']),...block('nTemp.val<100',[T('cfgPayload')+'+="0"']),...block('nTemp.val<10',[T('cfgPayload')+'+="0"'])]),
 'cov nTemp.val,tmpTime.txt,0',T('cfgPayload')+'+=tmpTime.txt',
 T('cfgTx')+'=":W4"','cov '+R('cfgSel')+',tmpTime.txt,0',T('cfgTx')+'+=tmpTime.txt',T('cfgTx')+'+="04"',T('cfgTx')+'+='+T('cfgPayload'),
 'nDec.val=87+64','nDec.val+='+R('cfgSel'),'nDec.val+=4',R('cfgAge')+'=0',
 ...block(R('cfgWant')+'<0',['nDec.val+=189'],['nDec.val+=192']),
 // nTemp is the absolute magnitude. Sum decimal digits as ASCII bytes.
 ...[1,10,100,1000].flatMap(divisor=>[R('cfgAge')+'=nTemp.val/'+divisor,R('cfgAge')+'='+R('cfgAge')+'%10','nDec.val+='+R('cfgAge')]),
 'nDec.val=nDec.val%256','nDec.val=256-nDec.val','nDec.val=nDec.val%256',R('cfgAge')+'=nDec.val',
 ...hexAppend(R('cfgAge')+'/16'),...hexAppend(R('cfgAge')+'%16'),
 R('cfgAge')+'=0',R('cfgResult')+'=0',R('cfgPending')+'=1','prints '+T('cfgTx')+',0','printh 0D 0A'
 ],[R('cfgResult')+'=3'])
 ],[R('cfgResult')+'=4']));}
function tick(){return block(R('cfgPending')+'==1',[R('cfgAge')+'++',...block(R('cfgAge')+'>=3',[R('cfgPending')+'=0',R('cfgResult')+'=2'])]);}
function status(target){return [target+'.txt="Tap a value to edit"',...block(R('cfgPending')+'==1',[target+'.txt="Waiting LPC readback..."']),...block(R('cfgResult')+'==1',[target+'.txt="Confirmed by LPC"']),...block(R('cfgResult')+'==2',[target+'.txt="No confirmation. Retry."']),...block(R('cfgResult')+'==3',[target+'.txt="Range: -99.9 to 999.9"']),...block(R('cfgResult')+'==4',[target+'.txt="Enter a value first"'])];}
function add({c,load,tick:clockTick,text,apply,event,pic,pid}){
 c.push(apply(text('entry',35,185,290,60,'--',pic,8),{vscope:0}),apply(text('fieldName',30,119,425,38,'',pic,4),{vscope:0,xcen:0}),apply(text('confirmed',535,123,180,30,'--',pic,0),{vscope:0}),apply(text('notice',30,310,320,64,'',pic,0),{vscope:0,xcen:0}));
 const display=[...keys.flatMap((_,i)=>block(R('cfgSel')+'=='+i,['fieldName.txt="'+labels[i]+'"','confirmed.txt='+T('cfg'+i)])),...status('notice')];
 load.push(...render(),...display);clockTick.push(...display);
 const control=(name,x,y,w,h,label,lines,font=4)=>{const t=apply(text(name,x,y,w,h,label,pic,font),{vscope:0});event(t,'codesup',lines);c.push(t);};
 for(let i=0;i<12;i++){const labels=['1','2','3','4','5','6','7','8','9','+/-','0','.'];control('key'+i,380+i%3*114,180+Math.floor(i/3)*54,106,46,labels[i],i===9?sign():i===11?dot():digit(i===10?0:i+1));}
 control('clear',380,405,164,44,'Clear',clear(),0);control('back',554,405,164,44,'Backspace',back(),0);
 control('cancel',30,405,100,44,'Back',['page '+pid('cal_oper')],0);control('send',150,405,180,44,'Save',save(),0);
}
function layout(){
 const shapes=[];const rect=(x,y,w,h,fill='#153e53',stroke='#2c768d',radius=8)=>shapes.push({type:'rect',x,y,w,h,fill,stroke,radius});const text=(x,y,t,size=16,color='#eafaff',weight=0)=>shapes.push({type:'text',x,y,text:t,size,color,weight});
 rect(0,0,800,480,'#0c2536',null,0);text(30,80,'Edit operating value',27);text(460,130,'Current',14,'#91b8cb');rect(30,180,300,70,'#0b2c40');text(30,269,'0.1 resolution / -99.9 to 999.9',14,'#91b8cb');
 for(let i=0;i<12;i++)rect(380+i%3*114,180+Math.floor(i/3)*54,106,46);
 rect(380,405,164,44);rect(554,405,164,44);rect(30,405,100,44);rect(150,405,180,44,'#135a64','#35d6dd');
 return {name:'cal_edit',shapes};
}
module.exports={keys,definitions,initialize,render,digit,clear,dot,back,sign,save,tick,status,add,layout};
