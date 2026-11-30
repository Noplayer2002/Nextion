/* Preparation shares the existing sixteen barcode slots with Run/Barcode. */
(function(root){
 'use strict';
 function mount({workflow,getFsm,isActive}){
  const $=id=>document.getElementById(id),list=$('preparation-barcode-list'),input=$('preparation-scan-input'),form=$('preparation-scan-form'),message=$('preparation-scan-message');
  const label=index=>(index<8?'A':'B')+(index%8+1);
  const editable=()=>workflow.session.status!=='running'&&getFsm()!==2;
  const rows=Array.from({length:16},(_,index)=>{
   const row=document.createElement('button');row.type='button';row.className='preparation-barcode-row';row.dataset.slot=index;row.setAttribute('role','option');
   const number=document.createElement('span');number.className='preparation-slot-number';number.textContent=label(index);
   const code=document.createElement('span');code.className='preparation-slot-code';row.append(number,code);list.append(row);
   row.addEventListener('click',()=>{workflow.selectBarcodeSlot(index);input.removeAttribute('aria-invalid');message.textContent='';focus();});
   return {row,code};
  });
  function render(){
   const codes=workflow.session.barcodes,selected=workflow.selectedSlot;
   for(let i=0;i<16;i++){
    rows[i].code.textContent=codes[i]||'—';rows[i].row.classList.toggle('is-filled',Boolean(codes[i]));rows[i].row.classList.toggle('is-selected',i===selected);
    rows[i].row.setAttribute('aria-selected',String(i===selected));rows[i].row.setAttribute('aria-label',label(i)+': '+(codes[i]||'Empty'));rows[i].row.title=codes[i]||'Empty slot';
   }
   $('preparation-barcode-count').textContent=codes.filter(Boolean).length+' / 16';
   input.disabled=!editable();form.querySelector('button').disabled=!editable();input.placeholder=editable()?'Scan barcode · '+label(selected):'Session running';
  }
  function focus(){if(isActive()&&editable())input.focus({preventScroll:true});}
  form.addEventListener('submit',event=>{
   event.preventDefault();if(!editable())return;
   try{
    const result=workflow.scanPreparedBarcode(input.value);input.value='';input.removeAttribute('aria-invalid');
    message.textContent=result.next===null?'All 16 slots filled.':'Added '+label(result.slot);render();focus();
   }catch(error){message.textContent=error.message;input.setAttribute('aria-invalid','true');focus();}
  });
  const onKey=event=>{
   if(!isActive()||!editable()||event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey||event.key.length!==1)return;
   const target=event.target;
   if(target.closest?.('input,textarea,select,[contenteditable="true"]')||document.querySelector('.hmi-page:not([hidden])[inert]'))return;
   event.preventDefault();focus();if(input.value.length<32)input.value+=event.key;
  };
  document.addEventListener('keydown',onKey);
  $('preparation-open-barcodes').addEventListener('click',()=>workflow.openBarcodes());
  render();return {render,focus,destroy(){document.removeEventListener('keydown',onKey);}};
 }
 root.NextionPreparation={mount};
})(window);
