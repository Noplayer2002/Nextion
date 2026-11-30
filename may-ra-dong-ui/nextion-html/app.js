/* Browser preview wiring; device commands are not sent from this UI. */
(() => {
  'use strict';
  const L = window.NextionLogic;
  const state = L.createState();
  const N = window.NextionNetwork;
  let networkData = N.getPreset('waiting');
  const C = window.NextionCalib;
  let calibData = C.getPreset('waiting');
  const $ = id => document.getElementById(id);
  const pageNames = ['home','datetime','network','settings','calib','boot','info','history','setup','barcode','monitor','detail'];
  const temperatures = { water:null, board:null, zoneA:null, zoneB:null };
  const telemetry = {temperatures,network:networkData,calib:calibData,usb:{native:null,ch376:null},fsm:null,error:0,sensorMask:null,barcodes:Array(16).fill('')};
  const P=window.NextionProtocol;
  const CW=window.NextionCalibWrite;
  const configWriter=CW.create({encode:P.encode,now:()=>Date.now()});
  let configEditing=null,configLocalError="";
  const txLog=document.createElement('p');txLog.className='calib-tx-preview';txLog.innerHTML='HTML preview TX (no hardware transport): <code id="calib-tx-frame">--</code>';document.querySelector('.workspace').append(txLog);

  let protocolLastReceived = null, protocolWaterReceived = null, protocolLevelReceived = null, protocolNetworkReceived = null, protocolUsbReceived = null, protocolZoneReceived={zoneA:null,zoneB:null}, manualDeviceStatus = null, protocolActive = false;
  const protocolStale = (received=protocolLastReceived) => protocolActive && (received === null || Date.now() - received >= 8000);
  const displayTemperatures = () => {
    const shown={...temperatures};
    if(protocolActive){if(protocolWaterReceived===null||Date.now()-protocolWaterReceived>=8000)shown.water=null;shown.board=null;for(const key of ['zoneA','zoneB'])if(protocolZoneReceived[key]===null||Date.now()-protocolZoneReceived[key]>=8000)shown[key]=null;}
    return shown;
  };
  // Fixture controls deliberately remain usable without a connected sender.
  const beginManualPreview = () => { protocolLastReceived = null; protocolActive = false; };
  const header = document.createElement('header');
  header.id = 'device-header'; header.className = 'device-header'; header.setAttribute('aria-label','Trạng thái vận hành, thời gian và Wi-Fi');
  const preparationTitle=document.createElement('span');preparationTitle.id='preparation-title';preparationTitle.className='preparation-title';preparationTitle.textContent='Preparation';
  header.append($('device-status'),preparationTitle,$('home-clock'),$('wifi-toggle')); $('display').append(header);
  const W=window.NextionWarming;
  const peripherals=window.NextionUsb.mount($('peripheral-status'));
  const rawTemperature = $('temperature'); rawTemperature.className = 'raw-uart-value';
  rawTemperature.setAttribute('aria-label','Giá trị UART thô'); $('raw-temperature').replaceWith(rawTemperature);
  let workflow, support, bootInterval, preparation;
  support = window.NextionSupport.mount({
    host:$('display'), navigate:page => showPage(page === 'home' && ['info','history'].includes(state.page) ? 'settings' : page), replayBoot:startBoot,
    getHistory:() => workflow?.getHistory() || [], clearHistory:() => workflow.clearHistory(),
    formatTimestamp:value => { const p = L.partsFromEpoch(value); return `${String(p.day).padStart(2,'0')}/${String(p.month).padStart(2,'0')}/${p.year} ${String(p.hour).padStart(2,'0')}:${String(p.minute).padStart(2,'0')}`; }
  });
  workflow = window.NextionWorkflow.mount({host:$('display'),navigate:page => showPage(page),getTemperatures:displayTemperatures,canStart:()=>W.canStart(telemetry),onHistoryChange:records => support.renderHistory(records),onBarcodesChange:codes=>{telemetry.barcodes.splice(0,16,...codes);preparation?.render();}});
  preparation=window.NextionPreparation.mount({workflow,getFsm:()=>telemetry.fsm,isActive:()=>state.page==='home'});
  function startBoot() {
    clearInterval(bootInterval); showPage('boot'); support.setBootProgress(0,'Preparing interface');
    let step = 0;
    bootInterval = setInterval(() => {
      if (state.page !== 'boot') { clearInterval(bootInterval); return; }
      step++; support.setBootProgress(Math.min(100,step * 12.5),step < 6 ? 'Preparing interface' : 'Interface ready');
      if (step >= 8) { clearInterval(bootInterval); showPage('home'); }
    },200);
  }
  const storageKey = 'may-ra-dong.rtc-offset.v1';
  let rtcOffset = 0;
  let editorMode = null;
  let focusBeforeEditor;
  try {
    const savedOffset = Number(localStorage.getItem(storageKey));
    if (Number.isFinite(savedOffset) && Math.abs(savedOffset) < 4e12) rtcOffset = savedOffset;
  } catch { /* file:// storage can be unavailable. */ }
  const rtc = () => L.partsFromEpoch(Date.now() + rtcOffset);
  function fitDisplay() {
    $('display').style.setProperty('--screen-scale', String(document.querySelector('.display-shell').getBoundingClientRect().width / 800));
  }
  new ResizeObserver(fitDisplay).observe(document.querySelector('.display-shell'));
  fitDisplay();

  function renderClock() {
    const now = rtc();
    $('home-clock').textContent = L.formatHome(now);
    if (state.page === 'datetime') {
      $('date-time').textContent = L.formatTime(now);
      $('date-date').textContent = L.formatDate(now);
    }
  }
  function renderNetwork() {
    const status = N.getStatus(protocolStale(protocolNetworkReceived) ? N.getPreset('waiting') : networkData);
    for (const [id,key] of [['network-local-ip','localIp'],['network-subnet-mask','subnetMask'],['network-server-ip','serverIp'],['network-server-port','serverPort']]) {
      $(id).textContent = networkData[key] ?? '—';
    }
    for (const key of ['wifi','tcp','cloud']) {
      $(`network-${key}-status`).textContent = status[key].label;
      $(`network-${key}-status`).dataset.tone = status[key].tone;
    }
    const descriptions = {
      0:'Wi-Fi is not connected',
      1:'Waiting for cloud confirmation',
      2:'Cloud connection error',
      3:'Two-way connection confirmed'
    };
    $('network-cloud-description').textContent = protocolStale(protocolNetworkReceived) ? 'Waiting for network data' : (descriptions[networkData.netLevel] ?? 'Waiting for network data');
  }
  function renderLocalState() {
    $('temperature').textContent = String(state.temperature);
    const on = state.wifiPicture === 2;
    $('wifi-picture').src = `assets/wifi-${on ? 'on' : 'off'}.png`;
    $('wifi-picture').alt = on ? 'Wi-Fi có sóng' : 'Wi-Fi gạch chéo';
    $('wifi-status').textContent = `Ảnh ${state.wifiPicture}`;
    $('buffer-count').textContent = `${state.buffer.length} byte`;
  }
  function calibOutput(field) {
    const output = document.createElement('output');
    output.id = `calib-${field.key}`;
    output.className = 'calib-value';
    output.setAttribute('aria-label', field.label);
    output.title = field.key;
    return output;
  }
  function buildCalib() {
    for (const field of C.fields.filter(f => f.group === 'operating')) {
      const tile = document.createElement('div');
      tile.className = 'calib-param-tile';
      if (['t_min','t_max'].includes(field.key)) tile.classList.add('calib-param-wide');
      const label = document.createElement('dt'); label.textContent = field.label;
      const value = document.createElement('dd');
      const edit=document.createElement('button');edit.type='button';edit.className='calib-edit-value';edit.dataset.calibEdit=field.key;edit.setAttribute('aria-label','Edit '+field.label);edit.append(calibOutput(field));edit.addEventListener('click',()=>openConfigEditor(field.key));value.append(edit);
      tile.append(label,value); $('calib-operating-values').append(tile);
    }
    for (let sensor = 1; sensor <= 4; sensor++) {
      const row = document.createElement('tr');
      const label = document.createElement('th'); label.scope = 'row'; label.textContent = `Sensor ${sensor}`; row.append(label);
      for (const key of [`t_offset_${sensor}`,`r_cal_${sensor}`]) {
        const cell = document.createElement('td'); cell.append(calibOutput(C.fields.find(f => f.key === key))); row.append(cell);
      }
      $('calib-sensor-values').append(row);
    }
    for (const field of C.fields.filter(f => f.group === 'pid')) {
      const tile = document.createElement('div'); tile.className = 'calib-pid-tile';
      const label = document.createElement('dt');
      const name = document.createElement('span'); name.className = 'calib-pid-label'; name.textContent = field.label;
      const symbol = document.createElement('span'); symbol.className = 'calib-pid-symbol'; symbol.textContent = field.symbol;
      label.append(name,symbol);
      const value = document.createElement('dd'); value.append(calibOutput(field));
      tile.append(label,value); $('calib-pid-values').append(tile);
    }
  }
  function renderCalib() {
    for (const field of C.fields) $(`calib-${field.key}`).textContent = C.formatValue(calibData[field.key]);
  }
  function showCalibGroup(group, focusTab = false) {
    if (!['operating','sensors','pid'].includes(group)) return;
    document.querySelectorAll('[data-calib-tab]').forEach(tab => {
      const selected = tab.dataset.calibTab === group;
      tab.classList.toggle('is-active',selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      $(tab.getAttribute('aria-controls')).hidden = !selected;
      if (selected && focusTab) tab.focus();
    });
  }
  function closeEditor() {
    $('editor-overlay').hidden = true;
    document.querySelectorAll('.hmi-page').forEach(p => { p.inert = false; });
    document.querySelector('.preview-bar').inert = false;
    document.querySelector('.preview-footer').inert = false;
    $('uart-panel').inert = false;
    $('device-header').inert = false;
    document.querySelector('.preview-controls').inert = false;
    editorMode = null;
    if (focusBeforeEditor?.isConnected) focusBeforeEditor.focus();
  }
  function showPage(page, updateHash = true) {
    if (!pageNames.includes(page)) page = 'home';
    if (editorMode) closeEditor();
    if(configEditing)closeConfigEditor();
    if (support.hasOverlay()) support.closeOverlay();
    if (state.page !== page) L.navigate(state, page);
    document.querySelectorAll('.hmi-page').forEach(p => { p.hidden = p.id !== `${page}-page`; });
    const mainScreen=['monitor','setup','barcode','detail'].includes(page)?'monitor':'home';
    $('display').dataset.mainScreen=mainScreen;
    document.querySelectorAll('[data-page]').forEach(b => {
      const active = b.dataset.page === mainScreen;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-current', active ? 'page' : 'false');
    });
    document.querySelectorAll('button[data-main-screen]').forEach(b=>{
      const active=b.dataset.mainScreen===mainScreen;
      b.classList.toggle('is-active',active);
      b.setAttribute('aria-current',active?'page':'false');
    });
    const pageLabels = { home:'Điều khiển bể nước', datetime:'Settings · Date & Time', network:'Internet', settings:'Settings · cài đặt cơ bản',calib:'Settings · Calibration',boot:'Startup',info:'Settings · Info',history:'Settings · History',setup:'Running · chuẩn bị phiên chạy',barcode:'Running · Barcode',monitor:'Running · Zone A / B',detail:'Running · chi tiết ngăn' };
    $('page-status').textContent = pageLabels[page];
    document.querySelector('label[for="device-status-preview"]').hidden = false;
    $('network-preview').hidden = page !== 'network';
    $('network-preview-note').hidden = page !== 'network';
    $('calib-preview').hidden = page !== 'calib';
    $('calib-preview-note').hidden = page !== 'calib';
    if (updateHash) {
      try { history.replaceState(null, '', `#${page}`); } catch { location.hash = page; }
    }
    header.classList.toggle('is-preparation',page==='home');preparationTitle.hidden=page!=='home';
    workflow.beforeNavigate(page);if(page==='home')preparation.focus();
    if (page === 'history') support.renderHistory(workflow.getHistory());
    renderClock(); renderProtocolSnapshot();
  }
  document.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => b.dataset.page === 'setup' ? workflow.begin() : showPage(b.dataset.page)));
  $('warming-open-running').addEventListener('click',()=>{if(W.canStart(telemetry))workflow.begin();});
  $('open-network').addEventListener('click', () => showPage('network'));
  $('open-settings').addEventListener('click', () => showPage('settings'));
  $('display').addEventListener('click', e => {
    const main=e.target.closest('button[data-main-screen]');
    if(main){showPage(main.dataset.mainScreen);return;}
    const setting=e.target.closest('button[data-settings-target]');
    if(setting)showPage(setting.dataset.settingsTarget);
  });
  $('calib-home').addEventListener('click', () => showPage('settings'));
  $('calib-back').addEventListener('click', () => showPage('settings'));
  $('network-home').addEventListener('click', () => showPage('home'));
  $('network-back').addEventListener('click', () => showPage('home'));
  $('date-home').addEventListener('click', () => showPage('settings'));
  $('date-back').addEventListener('click', () => showPage('settings'));
  const pageFromHash = () => pageNames.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  window.addEventListener('hashchange', () => showPage(pageFromHash(), false));
  $('network-preset').value='waiting';$('calib-preset').value='waiting';
  $('network-preset').addEventListener('change', e => { beginManualPreview(); networkData = N.getPreset(e.target.value);telemetry.network=networkData; renderProtocolSnapshot(); });
  $('calib-preset').addEventListener('change', e => { beginManualPreview(); calibData = C.getPreset(e.target.value);telemetry.calib=calibData; renderProtocolSnapshot(); });
  document.querySelectorAll('[data-calib-tab]').forEach(tab => {
    tab.addEventListener('click', () => showCalibGroup(tab.dataset.calibTab));
    tab.addEventListener('keydown', e => {
      const groups = ['operating','sensors','pid'];
      let index = groups.indexOf(tab.dataset.calibTab);
      if (e.key === 'ArrowRight') index = (index + 1) % groups.length;
      else if (e.key === 'ArrowLeft') index = (index + groups.length - 1) % groups.length;
      else if (e.key === 'Home') index = 0;
      else if (e.key === 'End') index = groups.length - 1;
      else return;
      e.preventDefault(); showCalibGroup(groups[index],true);
    });
  });
  $('wifi-toggle').addEventListener('click', () => showPage('network'));
  function setDeviceStatus(value) {
    const labels = { ready:'Ready', warming:'Warming', running:'Running', initializing:'Initializing', error:'Error' };
    $('device-status-preview').value = value==='error'?'error':'ready';
    $('device-status').dataset.state = value;
    $('device-status-text').textContent = labels[value];
    $('device-status').setAttribute('aria-label', `Trạng thái thiết bị: ${labels[value]}`);
  }
  $('device-status-preview').addEventListener('change', e => {
    const labels = { ready:'Ready', error:'Error' };
    const value = e.target.value;
    if (!Object.hasOwn(labels, value)) return;
    beginManualPreview();
    manualDeviceStatus = value;
    renderProtocolSnapshot();
  });

  const fieldSets = {
    time: [{ key:'hour', label:'Giờ', min:0, max:23 },{ key:'minute', label:'Phút', min:0, max:59 },{ key:'second', label:'Giây', min:0, max:59 }],
    date: [{ key:'year', label:'Năm', min:2000, max:2099 },{ key:'month', label:'Tháng', min:1, max:12 },{ key:'day', label:'Ngày', min:1, max:31 }]
  };
  function openEditor(mode) {
    editorMode = mode;
    focusBeforeEditor = document.activeElement;
    const now = rtc();
    $('editor-title').textContent = mode === 'time' ? 'Chỉnh giờ' : 'Chỉnh ngày';
    $('editor-error').textContent = '';
    $('editor-fields').replaceChildren();
    for (const spec of fieldSets[mode]) {
      const label = document.createElement('label'); label.className = 'editor-field'; label.textContent = spec.label;
      const input = document.createElement('input');
      Object.assign(input, { type:'number', name:spec.key, min:String(spec.min), max:String(spec.max), step:'1', value:String(now[spec.key]), required:true, inputMode:'numeric' });
      label.append(input); $('editor-fields').append(label);
    }
    $('editor-overlay').hidden = false;
    document.querySelectorAll('.hmi-page').forEach(p => { p.inert = true; });
    document.querySelector('.preview-bar').inert = true;
    document.querySelector('.preview-footer').inert = true;
    $('uart-panel').inert = true;
    $('device-header').inert = true;
    document.querySelector('.preview-controls').inert = true;
    const first = $('editor-fields').querySelector('input'); first.focus(); first.select();
  }
  $('edit-time').addEventListener('click', () => openEditor('time'));
  $('edit-date').addEventListener('click', () => openEditor('date'));
  $('cancel-edit').addEventListener('click', closeEditor);
  $('editor-overlay').addEventListener('click', e => { if (e.target === $('editor-overlay')) closeEditor(); });
  $('rtc-editor').addEventListener('submit', e => {
    e.preventDefault();
    const parts = rtc();
    for (const spec of fieldSets[editorMode]) parts[spec.key] = Number($('rtc-editor').elements.namedItem(spec.key).value);
    const epoch = L.epochFromParts(parts);
    if (epoch === null) {
      $('editor-error').textContent = editorMode === 'date' ? 'Ngày không hợp lệ. Kiểm tra số ngày trong tháng và năm nhuận.' : 'Giờ phải từ 00:00:00 đến 23:59:59.';
      return;
    }
    rtcOffset = epoch - Date.now();
    try { localStorage.setItem(storageKey, String(rtcOffset)); } catch { /* Keep adjustment in this tab. */ }
    closeEditor(); renderClock();
  });
  document.addEventListener('keydown', e => {
    if(configEditing&&e.key==='Tab'){
      const nodes=[...$('calib-editor').querySelectorAll('input,button')].filter(n=>!n.disabled);
      if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1).focus();}
      else if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0].focus();}
    }
    if (e.key === 'Escape') {
      if(configEditing){e.preventDefault();closeConfigEditor();return;}
      if (editorMode) { e.preventDefault(); closeEditor(); }
      else if (!$('stop-overlay').hidden) return;
      else if (state.page === 'detail') showPage('monitor');
      else if (['datetime','calib','info','history'].includes(state.page)) showPage('settings');
      else if (['setup','barcode'].includes(state.page)) showPage('monitor');
      else if (state.page !== 'home') showPage('home');
    }
    if (editorMode && e.key === 'Tab') {
      const nodes = [...$('rtc-editor').querySelectorAll('input,button')];
      const first = nodes[0], last = nodes.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  function renderProtocolSnapshot() {
    const shown = displayTemperatures();
    const levelState=protocolLevelReceived!==null&&Date.now()-protocolLevelReceived<8000?String(telemetry.waterLevel):'unknown';
    const band=W.temperatureBand(shown.water);
    $('warming-temperature').textContent=Number.isFinite(shown.water)?shown.water.toFixed(1):'--';
    $('warming-target').textContent=C.formatValue(calibData.sp_t_operator);
    const tank=$('warming-level');
    tank.src='assets/water-level-'+levelState+(levelState==='unknown'?'':'-'+band)+'.svg';
    tank.dataset.state=levelState;tank.dataset.band=band;
    tank.alt=levelState==='unknown'?'Mức nước chưa có dữ liệu':levelState==='0'?'Bể cạn':'Mức nước '+levelState+'/3';
    $('warming-temperature').dataset.band=band;
    $('warming-internet').textContent=!protocolStale(protocolNetworkReceived)?(['Offline','Wi-Fi linked','Cloud error','Online'][networkData.netLevel]??'Waiting'):'Waiting';
    peripherals.render(telemetry.usb,protocolStale(protocolUsbReceived));
    $('warming-open-running').disabled=!W.canStart(telemetry);
    document.querySelectorAll('.preview-bar [data-page="monitor"]').forEach(b=>b.disabled=!W.canStart(telemetry));
    state.wifiPicture=!protocolStale(protocolNetworkReceived)&&networkData.netLevel>0?2:1;
    const status = W.header(telemetry.fsm);
    setDeviceStatus(manualDeviceStatus ?? status.state);
    renderNetwork();renderCalib();renderConfigWrite();renderLocalState();preparation.render();workflow.renderStartPermission();workflow.renderTemperatures();
  }
  const receiver=P.receiver(frame=>{
    if(!P.apply(telemetry,frame))return;
    configWriter.receive(frame);
    // W12 reports tank temperature. Zone preview
    // readings stay separate and are cleared when returning to UART data.
    if(!protocolActive){if(frame.fc!==0x14)temperatures.zoneA=null;if(frame.fc!==0x15)temperatures.zoneB=null;}
    protocolActive = true;
    if(frame.fc===0x12)protocolWaterReceived=Date.now();
    if(frame.fc===0x14||frame.fc===0x15)protocolZoneReceived[frame.fc===0x14?'zoneA':'zoneB']=Date.now();
    if(frame.fc===0x1e)protocolLevelReceived=Date.now();
    if(frame.fc===0x31)protocolLastReceived=Date.now();
    if(frame.fc===0x20)protocolNetworkReceived=Date.now();
    if(frame.fc===0x30)protocolUsbReceived=Date.now();
    if(frame.fc>=0x01&&frame.fc<=0x10)workflow.receiveBarcodes(telemetry.barcodes);
    manualDeviceStatus = null;
    renderProtocolSnapshot();
  });
  $('uart-form').addEventListener('submit', e => {
    e.preventDefault();
    const payload = $('uart-input').value;
    if (!payload) return;
    const count=receiver.push(payload.replace(/\\r/g,'\r').replace(/\\n/g,'\n')+'\r\n');
    $('uart-status').textContent = count?`Đã nhận ${count} khung hợp lệ (LRC).`:'Khung không hợp lệ hoặc chưa đủ dữ liệu.';
    $('buffer-count').textContent=`${receiver.length} byte`;
  });
  setInterval(() => { renderClock(); receiver.push(''); if (protocolActive) renderProtocolSnapshot(); }, 250);
  for (const [id,key] of [['preview-water','water'],['preview-board','board'],['preview-zone-a','zoneA'],['preview-zone-b','zoneB']]) {
    $(id).addEventListener('input', e => {
      const input = e.target;
      beginManualPreview();
      temperatures[key] = input.value !== '' && input.validity.valid ? Number(input.value) : null;
      renderProtocolSnapshot();
    });
  }
  function openConfigEditor(key){
    if(configWriter.pending)return;
    configWriter.resetFeedback();configLocalError='';configEditing=key;$('calib-editor-title').textContent=C.fields.find(f=>f.key===key).label;
    $('calib-editor-current').textContent=C.formatValue(calibData[key]);$('calib-editor-value').value=Number.isFinite(calibData[key])?calibData[key].toFixed(1):'';
    $('calib-editor-message').textContent='';$('calib-editor-overlay').hidden=false;
    $('calib-editor-value').disabled=false;$('calib-editor-save').disabled=false;
    document.querySelectorAll('.hmi-page').forEach(p=>p.inert=true);$('device-header').inert=true;
    $('calib-editor-value').focus();$('calib-editor-value').select();
  }
  function closeConfigEditor(){
    $('calib-editor-overlay').hidden=true;document.querySelectorAll('.hmi-page').forEach(p=>p.inert=false);$('device-header').inert=false;
    const previous=configEditing;configEditing=null;document.querySelector('[data-calib-edit="'+previous+'"]')?.focus();
  }
  function renderConfigWrite(){
    const state=configWriter.tick();const message=configLocalError||(state==='pending'?'Waiting for LPC readback...':state==='confirmed'?'Confirmed by LPC':state==='timeout'?'No confirmation. Retry.':'Tap a value to edit');
    $('calib-write-status').textContent=message;
    if(configEditing){$('calib-editor-message').textContent=configLocalError||(state==='idle'?'':message);$('calib-editor-value').disabled=!!configWriter.pending;$('calib-editor-save').disabled=!!configWriter.pending;$('calib-editor-cancel').textContent=configWriter.pending?'Close':'Cancel';$('calib-editor-current').textContent=C.formatValue(calibData[configEditing]);}
  }
  $('calib-editor-value').addEventListener('input',()=>{configLocalError='';});
  $('calib-editor-cancel').addEventListener('click',closeConfigEditor);
  $('calib-editor-overlay').addEventListener('click',e=>{if(e.target===$('calib-editor-overlay'))closeConfigEditor();});
  $('calib-editor').addEventListener('submit',e=>{
    e.preventDefault();if(!configEditing)return;
    try{configLocalError='';const frame=configWriter.begin(configEditing,$('calib-editor-value').value);$('calib-tx-frame').textContent=frame.replace(/\r/g,'\\r').replace(/\n/g,'\\n');
      window.dispatchEvent(new CustomEvent('nextion:tx',{detail:{frame}}));renderConfigWrite();
    }catch(error){configLocalError=error.message;$('calib-editor-message').textContent=error.message;}
  });
  setInterval(renderConfigWrite,250);
  buildCalib();
  for(const key of ['native','ch376'])$('preview-usb-'+key).addEventListener('change',e=>{beginManualPreview();telemetry.usb[key]=Number(e.target.value);renderProtocolSnapshot();});
  $('device-status-preview').value='error';$('device-status-preview').dispatchEvent(new Event('change'));
  if (!location.hash || location.hash === '#boot') startBoot(); else showPage(pageFromHash(), false);
})();
