/* FC30: first digit Native, second CH376. No device commands are sent. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.NextionUsb=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const states=['empty','flash','barcode'];
 const labels={unknown:'Chưa nhận trạng thái',empty:'Cổng trống',flash:'USB flash đã kết nối',barcode:'Đầu đọc barcode đã kết nối'};
 function state(value,stale=false){return !stale&&Number.isInteger(value)&&value>=0&&value<=2?states[value]:'unknown';}
 function icon(kind){
  let shape;
  if(kind==='flash')shape='<rect x="13" y="1.5" width="10" height="8" rx="1"/><path d="M16 3.5v3m4-3v3"/><rect x="9" y="9" width="18" height="19" rx="4"/><path d="M15 23h6"/>';
  else if(kind==='barcode')shape='<path d="M5 9l17-5 7 11-17 5-7-6zM15 19l4 9 6-2-3-9"/><path d="M11 10l3 5m0-6 3 5m1-6 3 5m1-6 2 4"/>';
  else shape='<rect x="4" y="9" width="28" height="16" rx="3"/><rect x="8" y="13" width="20" height="8" rx="1"/><path d="M11 16h2m3 0h2m3 0h2"/>'+(kind==='unknown'?'<text x="27" y="7" stroke="none" fill="#e8c879" font-family="Segoe UI,Arial" font-size="9" font-weight="700">?</text>':'');
  return '<svg viewBox="0 0 36 30" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+shape+'</svg>';
 }
 function mount(header){
  const group=document.createElement('div');group.className='usb-status';group.setAttribute('aria-label','Trạng thái hai cổng USB');
  for(const [i,key]of ['native','ch376'].entries()){
   const port=document.createElement('div');port.id='usb-'+key;port.className='usb-port';port.innerHTML='<span class="usb-icon"></span><span class="usb-port-label">USB '+(i+1)+'</span>';group.append(port);
  }
  header.append(group);
  function render(values={},stale=false){for(const [i,key]of ['native','ch376'].entries()){
   const port=group.children[i],kind=state(values[key],stale);port.dataset.state=kind;port.title='USB '+(i+1)+(i===0?' (Native): ':' (CH376): ')+labels[kind];port.setAttribute('aria-label',port.title);port.querySelector('.usb-icon').innerHTML=icon(kind);
  }}
  render();return {render};
 }
 return {state,icon,mount};
});
