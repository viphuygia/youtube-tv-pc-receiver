window.agentView = (() => {
  const $ = id => document.getElementById(id);
  const tabs = [...document.querySelectorAll('#sections button, #morePC button')];
  const tools=$('morePC');
  const trigger=tools.querySelector('summary');
  function closeTools(){
    if(!tools.open)return;
    if(tools.contains(document.activeElement))trigger.focus({preventScroll:true});
    tools.open=false;
  }
  for(const event of ['click','focusin'])document.addEventListener(event,e=>{
    if(!tools.contains(e.target))closeTools();
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeTools();});
  const names = {install:'Cài đặt',upgrade:'Cập nhật',uninstall:'Gỡ cài đặt',patch:'Cài bản vá'};
  const fmt = (v, unit='', decimals=0) => Number.isFinite(v) ? v.toFixed(decimals) + unit : '—';
  const gb = n => fmt(n == null ? null : n / 2**30,' GiB',1);
  const speed = n => fmt(n == null ? null : n/1e6,' MB/s',2);
  const temp = n => fmt(n,' °C');
  const stamp = t => new Date(t).toLocaleString('vi-VN');
  let api, local, live=false, generation=0, busy=false, page='actions', drives=[], timer, unlocked=false;
  let packageRequest=0, jobTimer, selected='packages';
  const switches=['collapseOnZeroVolume','pauseOnHide','restoreOnWake'];
  let current, editable=false, editTimer;
  const bindings=['onWake','onZeroVolume'];
  function editState(allowed) {
    editable=allowed;
    cameraButtons();
    $('settingsAccess').hidden=local;
    $('settingsUnlock').hidden=allowed;
    $('lockSettings').hidden=$('forgetOthers').hidden=!allowed;
    $('permitLocal').hidden=!allowed;
    $('permit').hidden=!local;
    $('testHide').disabled=$('testWake').disabled=$('saveTV').disabled=!allowed;
    if (!allowed) {
      window.panel.security({canEdit:false,protected:!$('lockNow').hidden},local);
      $('pinForm').reset(); $('pinNote').textContent=''; }
    bootButton();
  }
  function refreshTasks() { window.dispatchEvent(new Event('tvpc-task-refresh')); }
  const digits=$('settingsDigits');
  const useTV=$('useTVCode');
  useTV.onchange=()=>{digits.value='';digits.focus();};
  digits.oninput=()=>{
    digits.value=digits.value.replace(/\D/g,'');
    if(!digits.readOnly && digits.maxLength===6 && digits.value.length===6)
      $('settingsUnlock').requestSubmit();
  };
  $('settingsUnlock').onsubmit=async event=>{
    event.preventDefault();
    if(digits.readOnly)return;
    digits.readOnly=true;
    const code=$('settingsDigits').value;
    $('settingsDigits').value='';
    try {
      if(code.length>6 && location.protocol!=='https:')throw Error('Chỉ nhập PIN cố định khi dùng HTTPS.');
      const fixed=code.length>6 || (!$('tvCodeOption').hidden && !useTV.checked);
      await call(fixed?'unlock':'settings-unlock',{code});
      window.panel.refresh();
      await jobs();
      refreshTasks();
    } catch(e) { $('accessNote').textContent=error(e); }
    finally { digits.readOnly=false; }
  };
  $('lockSettings').onclick=async()=>{
    try {
      const result=await call('settings-lock');
      if (result.locked) { window.dispatchEvent(new Event('tvpc-guard')); return; }
      window.panel.refresh(); await jobs(); refreshTasks(); $('bootNote').textContent='';
    }
    catch(e) { $('accessNote').textContent=error(e); }
  };
  $('forgetOthers').onclick=async()=>{
    if (!confirm('Ngắt tất cả điện thoại khác? Các máy đó cần ghép đôi lại.')) return;
    try { await call('forget-others'); $('accessNote').textContent='Đã ngắt các điện thoại khác.'; }
    catch(e) { $('accessNote').textContent=error(e); }
  };
  let dirty=false, syncId=0;
  $('tvPreferences').addEventListener('input',()=>{dirty=true;});
  $('reloadSettings').onclick=()=>{
    if (!dirty || confirm('Bỏ thay đổi chưa lưu và đồng bộ lại từ PC?')) show('preferences');
  };
  window.addEventListener('tvpc-preferences',async()=>{
    if (!live || page!=='preferences' || $('tvPreferences').hidden) return;
    if ($('saveTV').disabled && editable) return;
    const id=++syncId;
    try {
      const state=await call('preferences');
      if (id!==syncId || page!=='preferences') return;
      if (dirty || $('bootMode').value!==current?.startup) {
        $('tvNote').textContent='Cài đặt trên PC đã đổi. Đồng bộ lại để xem trước khi lưu.';
        return;
      }
      fillSettings(state);
    } catch(e) { $('tvNote').textContent=error(e); }
  });
  for (const [button,key,fixed] of [['testHide','onZeroVolume','zero_volume'],['testWake','onWake','wake']]) {
    $(button).onclick=async()=>{
      const value=$(key).value;
      if (!value) { $('tvNote').textContent='Chọn một tác vụ để thử.'; return; }
      if (!confirm('Chạy thử trên PC? '+$(key).selectedOptions[0].textContent)) return;
      try {
        const result=await api('run',{id:value==='local'?fixed:value});
        $('tvNote').textContent=result.name+' · '+result.state;
      } catch(e) { $('tvNote').textContent=error(e); }
    };
  }
  function bootButton() {
    $('applyBoot').disabled=!editable || !unlocked || $('bootMode').disabled || $('bootMode').value===current?.startup;
  }
  $('defaultVolume').oninput=()=>{ $('levelText').textContent=$('defaultVolume').value+'%'; };
  function fillSettings(state) {
    dirty=false;
    syncId++;
    $('defaultVolume').value=state.defaultVolume;
    $('defaultVolume').oninput();
    for(const key of bindings) {
      const select=$(key);
      select.replaceChildren(new Option('Không chạy',''));
      if (state[key]==='local') select.add(new Option('Đã cấu hình riêng trên PC','local'));
      for (const task of state.taskOptions) select.add(new Option(task.name,task.id));
      select.value=state[key];
    }
    current=state;
    $('bootMode').value=state.startup;
    $('bootMode').disabled=!['off','remote','tv'].includes(state.startup);
    $('castName').value=state.name;
    $('targetScreen').replaceChildren(...state.displays.map(d=>new Option(
      'Màn hình '+d.id+(d.primary?' · Chính':'')+' · '+d.width+' × '+d.height,d.deviceName)));
    $('targetScreen').value=state.display;
    for(const key of switches) $(key).checked=state[key];
    $('tvPreferences').hidden=false;
    bootButton();
  }
  $('bootMode').onchange=()=>{ $('bootNote').textContent=''; bootButton(); };
  $('applyBoot').onclick=async()=>{
    const mode=$('bootMode').value;
    if(!confirm('Lưu cho lần đăng nhập Windows tiếp theo?\n'+$('bootMode').selectedOptions[0].text))return;
    $('applyBoot').disabled=true;
    try {
      const result=await call('startup',{mode});
      current.startup=result.mode;
      $('bootNote').textContent='Đã lưu. Máy tính không cần khởi động lại ngay.';
    } catch(e) {
      $('bootNote').textContent=error(e);
      await jobs().catch(()=>{});
    } finally { bootButton(); }
  };
  $('tvPreferences').onsubmit=async event=>{
    event.preventDefault();
    syncId++;
    const changes={};
    for (const key of bindings) if ($(key).value!==current[key]) changes[key]=$(key).value;
    const volume=Number($('defaultVolume').value);
    if(volume!==current.defaultVolume) changes.defaultVolume=volume;
    for(const key of switches) if($(key).checked!==current[key]) changes[key]=$(key).checked;
    if($('castName').value!==current.name) changes.name=$('castName').value;
    if($('targetScreen').value!==current.display) changes.display=$('targetScreen').value;
    if(!Object.keys(changes).length) { $('tvNote').textContent='Không có thay đổi.'; return; }
    const button=$('saveTV');
    button.disabled=true;
    $('tvNote').textContent='Đang lưu…';
    try {
      const state=await call('save-preferences',changes);
      const draft=$('bootMode').value;
      fillSettings(state);
      $('bootMode').value=draft;
      bootButton();
      $('tvNote').textContent='Đã lưu cài đặt TV.';
    } catch(e) { $('tvNote').textContent=error(e); }
    finally { button.disabled=!editable; }
  };
  let watched='', expected=0, screenCount=null, windows=[], lastInventory=0, chosenDrive='';
  const panels=['watch','recording'];
  const revisions={watch:0,recording:0}, drafts=new Set(), writing=new Set();
  let cameraRequest=0, cameraReady=false;
  function cameraButtons() {
    for (const section of panels) {
      const save=$(section+'Save');
      save.disabled=!cameraReady || writing.has(section);
      save.textContent=!editable?'Mở quyền cài đặt':
        section==='watch'?'Lưu theo dõi trên PC':'Lưu thông số trên PC';
      $(section+'Reload').disabled=writing.has(section);
    }
  }
  function renderApps() {
    const options=new Set(windows.map(w=>w.name));
    if (watched) options.add(watched);
    $('watchApp').replaceChildren(new Option('Không theo dõi',''),...[...options].sort().map(n=>new Option(n,n)));
    $('watchApp').value=watched;
  }
  function renderDrives() {
    const select=$('recordDrive');
    select.replaceChildren(...drives.map(d=>new Option(d.drive,d.drive)));
    if (chosenDrive) {
      if (!drives.some(d=>d.drive===chosenDrive)) {
        const missing=new Option(chosenDrive+' · Chưa kết nối',chosenDrive);
        missing.disabled=true;
        select.add(missing);
      }
      select.value=chosenDrive;
    }
    retention();
  }
  function markDraft(section) {
    drafts.add(section);
    $(section+'Note').textContent='Đang xem thử trên thiết bị này. Chưa lưu trên PC.';
  }
  async function loadCamera(reset='') {
    if (!live) return;
    const id=++cameraRequest;
    try {
      const {camera,canEdit}=await call('camera');
      if(id!==cameraRequest) return;
      editable=canEdit;
      cameraReady=true;
      for (const section of panels) {
        const item=camera[section];
        const note=$(section+'Note');
        if (writing.has(section)) continue;
        if (drafts.has(section) && reset!==section) {
          if ((item?.revision||0)!==revisions[section]) note.textContent='PC đã có thay đổi. Tải lại để xem bản mới.';
          continue;
        }
        drafts.delete(section);
        revisions[section]=item?.revision||0;
        if (section==='watch') {
          if (item) { watched=item.app; expected=item.screens; }
          else if (reset===section) { watched=''; expected=0; }
          $('watchScreens').value=String(expected);
          renderApps();
          watchStatus();
        } else if (item || reset===section) {
          chosenDrive=item?.drive||'';
          $('streams').value=item?.streams??2;
          $('bitrate').value=item?.bitrate??4;
          renderDrives();
        }
        note.textContent=item?'Đã đồng bộ từ PC.':'Chưa lưu cấu hình trên PC.';
      }
      cameraButtons();
    } catch(e) {
      if(id===cameraRequest) for(const section of panels) $(section+'Note').textContent=error(e);
    }
  }
  for (const section of panels) {
    $(section+'Reload').onclick=()=>{
      if(!drafts.has(section)||confirm('Bỏ thay đổi chưa lưu và tải lại từ PC?')) loadCamera(section);
    };
    $(section+'Save').onclick=async()=>{
      if(!editable) return show('preferences');
      const note=$(section+'Note');
      if (section==='recording' && (!drives.some(d=>d.drive===$('recordDrive').value) ||
          !$('streams').checkValidity() || !$('bitrate').checkValidity())) {
        note.textContent='Kiểm tra ổ đang kết nối, số camera và bitrate.';
        return;
      }
      const values=section==='watch'?{app:watched,screens:expected}:
        {drive:$('recordDrive').value,streams:Number($('streams').value),bitrate:Number($('bitrate').value)};
      const fields=section==='watch'?['watchApp','watchScreens']:['recordDrive','streams','bitrate'];
      writing.add(section);
      for(const field of fields) $(field).disabled=true;
      cameraButtons();
      try {
        const result=await call('save-camera',{section,revision:revisions[section],...values});
        revisions[section]=result.camera[section].revision;
        if (section==='recording') chosenDrive=values.drive;
        drafts.delete(section);
        note.textContent='Đã lưu trên PC.';
      } catch(e) { note.textContent=error(e); }
      finally {
        writing.delete(section);
        for(const field of fields) $(field).disabled=false;
        cameraButtons();
      }
    };
  }
  window.addEventListener('tvpc-camera',()=>loadCamera());
  try {
    watched=localStorage.getItem('camera.app')||'';
    expected=Number(localStorage.getItem('camera.screens'))||0;
  } catch {}
  $('watchScreens').value=String(expected);
  function watchStatus() {
    const notes=[];
    const found=windows.find(w=>w.name===watched);
    if (watched) notes.push(watched+' · '+(!found?'Không thấy cửa sổ':found.responding?'Đang phản hồi':'Chưa phản hồi'));
    if (expected && screenCount!==null) notes.push('Màn hình '+screenCount+'/'+expected);
    $('watchStatus').textContent=notes.join(' · ');
    $('watchStatus').className=(watched&&!found?.responding)||(expected&&screenCount!==null&&screenCount<expected)?'warning':'';
  }
  $('watchApp').onchange=$('watchScreens').onchange=()=>{
    watched=$('watchApp').value;expected=Number($('watchScreens').value);
    markDraft('watch');
    watchStatus();
  };
  function tag(type,text,cls) {
    const el=document.createElement(type);
    if (text != null) el.textContent=text;
    if (cls) el.className=cls;
    return el;
  }
  function line(label,value) {
    const el=tag('div',null,'line reading');
    el.append(tag('span',label),tag('b',value));
    return el;
  }
  function gauge(name,value,percent) {
    const el=tag('div');
    el.append(tag('small',name),tag('b',value));
    const meter=tag('progress');
    meter.max=100;
    meter.value=Number.isFinite(percent)?percent:0;
    meter.setAttribute('aria-label',name);
    el.append(meter);
    return el;
  }
  function error(e) { return e instanceof TypeError ? 'Kiểm tra kết nối với máy tính.' : e.message; }
  async function call(name,data,signal) {
    const id=generation;
    const result=await api('agent/'+name,data,signal);
    if (!live || generation!==id) throw Error('Phiên đã thay đổi.');
    return result;
  }
  async function sample() {
    if (!live || document.hidden || busy) return;
    window.panel.refresh();
    busy=true;
    try {
      const d=await call('metrics');
      const ram=(1-d.free/d.total)*100;
      $('quickHealth').textContent='CPU '+fmt(d.cpu,'%')+' · RAM '+fmt(ram,'%');
      const gpu=d.gpu[0];
      windows=d.windows||[];
      if (document.activeElement!==$('watchApp')) renderApps();
      watchStatus();
      if ((expected || page==='stats'||page==='storage') && Date.now()-lastInventory>60000)
        inventory().catch(()=>{screenCount=null;watchStatus();});
      const load=gpu?.load??d.engine;
      $('gauges').replaceChildren(gauge('CPU',fmt(d.cpu,'%'),d.cpu),gauge('RAM',fmt(ram,'%'),ram),
        gauge(gpu?'GPU NVIDIA':'GPU cao nhất',fmt(load,'%'),load),gauge('Nhiệt GPU',temp(gpu?.temp),gpu?.temp));
      $('measured').textContent=(d.partial?'Thiếu bộ đếm Windows · ':'')+
        'Cập nhật '+new Date(d.at).toLocaleTimeString('vi-VN')+' · '+gb(d.free)+' RAM trống';
      $('throughput').replaceChildren(
        line('Giải mã video · tải cao nhất',fmt(d.decode,'%')),
        line('Mạng vào / ra',speed(d.rx)+' / '+speed(d.tx)),
        line('Đọc / ghi đĩa',speed(d.read)+' / '+speed(d.write)),
        line('Nhiệt CPU',d.temp==null?'Chưa có cảm biến':temp(d.temp)+' · '+d.sensor),
        line('RAM sử dụng',gb(d.total-d.free)+' / '+gb(d.total)),
        line('Thời gian chạy',Math.floor(d.uptime/86400)+' ngày '+Math.floor(d.uptime/3600%24)+' giờ'),
        ...d.gpu.map(g=>line(g.name,'VRAM '+fmt(g.used)+' / '+fmt(g.total)+' MiB · Giải mã '+fmt(g.decode,'%'))));
      $('processes').replaceChildren(...(d.processes||[]).map(p=>line(p.name+' × '+p.count,gb(p.bytes))));
    } catch(e) { $('measured').textContent=error(e); }
    finally { busy=false; }
  }
  function retention() {
    const drive=drives.find(d=>d.drive===$('recordDrive').value);
    const n=Number($('streams').value), rate=Number($('bitrate').value);
    if (!drive) return $('retention').textContent='Chưa đọc được ổ ghi hình.';
    if (!n || !rate || !$('streams').checkValidity() || !$('bitrate').checkValidity())
      return $('retention').textContent='Kiểm tra số camera và bitrate.';
    const daily=n*rate*1e6*86400/8;
    const days=Math.max(0,drive.free-drive.size*0.1)/daily;
    $('retention').textContent=gb(daily)+'/ngày · Lưu thêm khoảng '+fmt(days,' ngày',2)+
      ' nếu giữ trống 10% dung lượng ổ. Chưa tính âm thanh và dữ liệu khác.';
  }
  for (const field of ['recordDrive','streams','bitrate']) $(field).oninput=()=>{
    chosenDrive=$('recordDrive').value;
    markDraft('recording');
    retention();
  };
  async function inventory() {
    const d=await call('inventory');
    lastInventory=d.at;screenCount=d.screens.length;watchStatus();
    $('appSizes').replaceChildren(...d.apps.map(a=>line(a.DisplayName,gb(a.EstimatedSize*1024))));
    if (!d.apps.length) $('appSizes').textContent='Chưa có dữ liệu kích thước.';
    $('hardware').replaceChildren(line(d.manufacturer,d.model),line(d.system,'Build '+d.build),
      line(d.cpu,d.cores+' nhân · '+d.threads+' luồng'),
      ...d.gpus.map(g=>line(g.Name,'Driver '+g.DriverVersion+(g.CurrentHorizontalResolution?' · '+g.CurrentHorizontalResolution+' × '+g.CurrentVerticalResolution:''))),
      ...(d.battery==null?[]:[line('Pin',fmt(d.battery,'%'))]));
    $('displays').replaceChildren(...d.screens.map((s,i)=>line('Màn hình '+(i+1)+(s.primary?' · Chính':''),s.width+' × '+s.height+' · '+s.x+', '+s.y)),
      tag('small',d.screens.length===1?'Windows chỉ báo một màn hình. Kích thước hiển thị theo tỉ lệ Windows.':'Kích thước theo tỉ lệ Windows. Không thay đổi vị trí cửa sổ.'));
    const volumes=d.volumes.map(v=>{
      const el=tag('div',null,'volume');
      el.append(line(v.drive+(v.physical?'':' · Ổ ảo hoặc chưa xác định'),v.size?gb(v.free)+' trống / '+gb(v.size):gb(v.capacity)+' · Chưa đọc được'));
      if (v.size) {
        const bar=tag('progress');bar.max=100;bar.value=100*(1-v.free/v.size);
        bar.setAttribute('aria-label',v.drive+' đã dùng');
        el.append(bar);
        if (bar.value>90) el.append(tag('small','Còn dưới 10% dung lượng.','warning'));
      }
      return el;
    });
    $('volumes').replaceChildren(...d.physical.map(p=>line(p.name,gb(p.size)+' · '+p.health+' · '+(p.temp?temp(p.temp):'Chưa có nhiệt độ'))),...volumes);
    drives=d.volumes.filter(v=>v.physical && v.size && v.free!=null);
    renderDrives();
  }
  let updateTarget='';
  $('checkTV').onclick=async()=>{
    $('applyTV').hidden=$('downloadTV').hidden=true;
    $('checkTV').disabled=true;
    updateTarget='';
    const note=$('updateTVNote');
    note.textContent='Đang kiểm tra GitHub…';
    try {
      const d=await call('check-update');
      note.textContent=[d.currentCommit,d.latestCommit].filter(Boolean).join(' → ')+' · '+d.statusMessage;
      if (!d.hasUpdate) return;
      if (!d.canAutoUpdate) { $('downloadTV').hidden=false; return; }
      if (d.isDirty) { note.textContent+=' Xử lý thay đổi cục bộ trên PC trước.'; return; }
      await jobs();
      updateTarget=d.latestCommit;
      $('applyTV').hidden=false;
      $('applyTV').disabled=!unlocked;
      if (!unlocked) $('bootNote').textContent='Nhập PIN bảo trì để cập nhật TV PC.';
    } catch(e) { note.textContent=error(e); }
    finally { $('checkTV').disabled=false; }
  };
  $('applyTV').onclick=async()=>{
    const target=updateTarget;
    if (!target || !confirm('Cập nhật TV PC lên '+target+' và mở lại TV? Remote sẽ ngắt kết nối tạm thời. Cửa sổ TV có thể che camera.')) return;
    $('applyTV').hidden=true;
    $('checkTV').disabled=true;
    const note=$('updateTVNote');
    note.textContent='Đang cập nhật TV PC…';
    try {
      const d=await call('apply-update',{target});
      if (!d.restarted) { note.textContent='TV PC đã ở bản mới nhất.'; return; }
      note.textContent='Đã cập nhật. Đang đợi TV PC mở lại…';
      await new Promise(resolve=>setTimeout(resolve,5000));
      for (let i=0;i<25;i++) {
        try {
          const r=await fetch('/api/status',{cache:'no-store',signal:AbortSignal.timeout(3000)});
          if (r.ok && (await r.json()).receiverStartedAt!==d.receiverStartedAt) {location.reload();return;}
        } catch {}
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
      note.textContent='Chưa kết nối lại được. Kiểm tra TV PC trên máy tính.';
    } catch(e) { note.textContent=error(e); await jobs().catch(()=>{}); }
    finally { $('checkTV').disabled=false; }
  };
  async function jobs() {
    clearTimeout(jobTimer);
    const result=await call('jobs');
    window.panel.security(result,local);
    unlocked=result.unlocked;
    $('applyTV').disabled=!unlocked;
    $('deletePin').hidden=!result.hasPin;
    const fixed=result.settingsPin && result.pinAllowed && location.protocol==='https:';
    $('settingsLabel').textContent=fixed?'PIN cài đặt cố định':'Trên TV chọn PIN → Mã cài đặt';
    $('tvCodeOption').hidden=!fixed||!result.sixDigits;
    digits.maxLength=fixed&&!result.sixDigits?12:6;
    digits.pattern=digits.maxLength===12?'[0-9]{6}|[0-9]{8,12}':'[0-9]{6}';
    digits.placeholder=digits.maxLength===12?'PIN cũ hoặc mã TV':'6 chữ số';
    $('settingsHelp').textContent=fixed?'Mở trong 15 phút. Quên PIN? Dùng mã cài đặt 6 số từ TV.':'Mã TV có hiệu lực 2 phút. Quyền cài đặt mở trong 15 phút.';
    $('startSetup').hidden=!local;
    $('pinTitle').textContent=result.hasPin?'Đổi hoặc xóa PIN':'Đặt PIN cài đặt cố định';
    $('lockNow').hidden=local || !result.protected;
    $('windowsRights').textContent='Quyền Windows · '+({admin:'Quản trị viên',standard:'Người dùng'}[result.rights]||'Chưa xác định');
    $('openUpdates').disabled=!result.canEdit||!result.pinAllowed;
    $('secureStatus').textContent=(local?'Trên PC':location.protocol==='https:'?'HTTPS':'HTTP chưa mã hóa')+
      (result.protected?' · PIN bảo vệ đang bật':result.settingsPin?' · Đã đặt PIN cài đặt':' · Chưa bật PIN bảo vệ');
    $('secureHelp').hidden=local || (result.pinAllowed && result.tlsReady);
    $('pinEditor').hidden=!result.pinAllowed || !result.tlsReady;
    $('protectRemote').disabled=!result.tlsReady;
    if (!$('pinEditor').open) $('protectRemote').checked=result.hasPin?result.protected:result.tlsReady;
    $('protectRemote').onchange=()=>{
      const protect=$('protectRemote').checked;
      $('protectionHint').textContent=protect?'PIN này mở toàn bộ remote và cài đặt trong 15 phút. Dùng PIN riêng, không dùng PIN mở máy.':'PIN cố định mở cài đặt và bảo trì trong 15 phút. Remote đã ghép đôi có thể điều khiển TV và chạy tác vụ mà không cần PIN.';
    };
    $('protectRemote').onchange();
    $('unlockLabel').textContent=result.hasPin&&result.pinAllowed?'PIN bảo trì hoặc mã một lần':'Mã bảo trì từ Cài đặt trên PC';
    $('maintDigits').maxLength=result.hasPin&&result.pinAllowed?12:6;
    clearTimeout(editTimer);
    editState(local||result.canEdit);
    $('accessNote').textContent=result.canEdit&&!local?'Mở đến '+new Date(result.editUntil).toLocaleTimeString('vi-VN'):'';
    if (!local && result.canEdit) editTimer=setTimeout(()=>{
      editState(false);
      if (result.protected) window.dispatchEvent(new Event('tvpc-guard'));
      $('accessNote').textContent='Đã hết quyền cài đặt.';
      refreshTasks();
    },result.editRemaining+100);
    $('permitPhone').hidden=local||unlocked||(page==='preferences' && (fixed||!result.hasPin));
    bootButton();
    $('policy').textContent=unlocked?'Xác nhận từng gói. Trình cài đặt có thể yêu cầu quyền trên PC hoặc gián đoạn ứng dụng.':
      'Mở quyền bảo trì để thay đổi phần mềm. Bạn vẫn có thể xem và tìm kiếm.';
    $('jobLog').textContent=result.jobs.map(j=>stamp(j.time)+' · '+names[j.op]+' '+j.name+' · '+j.state).join('\n')||'Chưa thực hiện bảo trì trong phiên này.';
    $('jobStatus').textContent=result.jobs.length?result.jobs[0].name+' · '+result.jobs[0].state:'';
    if (result.active && live && !document.hidden && ['programs','logs'].includes(page))
      jobTimer=setTimeout(()=>jobs().catch(e=>$('jobStatus').textContent=error(e)),4000);
    return result;
  }
  async function savePin(pin) {
    try {
      const protect=$('protectRemote').checked;
      await call('maintenance-pin',{pin,protect,settings:true});
      $('pinEditor').open=false;
      $('pinForm').reset();
      $('permitCode').textContent='';
      $('pinNote').textContent=pin?(protect?'Đã bật PIN bảo vệ. Chọn Khóa để thử.':'Đã lưu PIN cài đặt cố định.'):'Đã xóa PIN.';
      await jobs();
    } catch(e) { $('pinNote').textContent=error(e); }
  }
  $('pinForm').onsubmit=event=>{
    event.preventDefault();
    const pin=$('newPin').value;
    if(pin!==$('repeatPin').value) return $('pinNote').textContent='Hai PIN chưa khớp.';
    savePin(pin);
  };
  $('deletePin').onclick=()=>{
    if(confirm('Xóa PIN và tắt bảo vệ remote? Điện thoại đã ghép đôi sẽ dùng được các nút TV.')) savePin(null);
  };
  $('permit').onclick=async()=>{
    try {
      const d=await call('authorize');
      clearTimeout(timer);
      $('permitCode').textContent=d.code+' · Một lần trong 2 phút';
      timer=setTimeout(()=>$('permitCode').textContent='',120000);
    } catch(e){$(page==='preferences'?'bootNote':'jobStatus').textContent=error(e);}
  };
  $('permitPhone').onsubmit=async event=>{
    event.preventDefault();
    try {
      const code=$('maintDigits').value;
      $('maintDigits').value='';
      await call('unlock',{code});
      await jobs();
      if(page==='preferences') $('bootNote').textContent='Đã mở quyền bảo trì trong 15 phút.';
    } catch(e) { $(page==='preferences'?'bootNote':'jobStatus').textContent=error(e); }
  };
  function packageRow(it) {
    const row=tag('div',null,'package');
    row.append(tag('b',it.name),tag('small',it.patch || it.eligible!==undefined ?
      (it.size?gb(it.size)+' tối đa · ':'')+(it.patch?'Sẵn sàng':'Kiểm tra trực tiếp trong Windows Update'):
      it.id+' · '+it.version+(it.available?' → '+it.available:'')));
    for (const [op,title] of Object.entries(names)) {
      if (!it[op]) continue;
      const btn=tag('button',title);
      btn.onclick=async()=>{
        btn.disabled=true;
        try {
          const d=await jobs();
          if (!d.unlocked || d.active) throw Error(d.active?'Hãy đợi tác vụ hiện tại hoàn tất.':'Nhập mã bảo trì ở đầu danh sách trước.');
          if (!confirm(title+' '+it.name+' ('+it.id+')?\nThao tác có thể làm gián đoạn camera.'+
              (op==='uninstall'?' Dữ liệu ứng dụng có thể bị xóa.':''))) return;
          await call('execute',{key:it[op],confirm:it.id});
          row.querySelectorAll('button').forEach(b=>b.remove());
          await jobs();
          $('jobStatus').scrollIntoView({block:'center'});
        } catch(e) { $('jobStatus').textContent=error(e);$('jobStatus').scrollIntoView({block:'center'}); }
        finally { btn.disabled=false; }
      };
      row.append(btn);
    }
    return row;
  }
  async function list(mode) {
    const id=++packageRequest;
    selected=mode;
    $('packages').replaceChildren();
    $('packageStatus').textContent=mode==='patches'?'Đang quét Windows Update…':'Đang đọc WinGet…';
    try {
      const d=await call(mode==='upgrades'?'packages':mode,{query:$('findApp').value});
      if (id!==packageRequest) return;
      const items=mode==='upgrades'?d.items.filter(p=>p.available):d.items;
      const label={patches:'bản vá Windows',upgrades:'bản cập nhật',packages:'ứng dụng WinGet nhận diện',search:'kết quả WinGet'};
      $('packageStatus').textContent=items.length+' '+label[mode]+(d.reboot?' · Windows yêu cầu khởi động lại.':'');
      $('packages').replaceChildren(...items.map(packageRow));
    } catch(e) { if(id===packageRequest) $('packageStatus').textContent=error(e); }
  }
  $('installed').onclick=()=>list('packages');
  $('upgrades').onclick=()=>list('upgrades');
  $('patches').onclick=()=>list('patches');
  $('lookup').onsubmit=e=>{e.preventDefault();list('search');};
  $('openUpdates').onclick=async()=>{
    if(!confirm('Mở Windows Update trên PC? Nếu Windows yêu cầu quyền quản trị, hãy xác nhận tại PC.'))return;
    try{$('updateMessage').textContent=(await call('desktop',{action:'updates'})).note;}
    catch(e){$('updateMessage').textContent=error(e);}
  };
  let windowRevision=0,windowsTimer;
  function clearWindows(){
    clearTimeout(windowsTimer);
    windowRevision++;
    $('windowRows').replaceChildren();
    $('processRows').replaceChildren();
    $('processNote').textContent='';
    $('windowNote').textContent='';
    $('refreshWindows').disabled=false;
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearWindows();});
  async function loadWindows(message='',checkDialog='',automatic=false){
    if(!live||page!=='openWindows'||document.hidden)return;
    if(automatic){
      windowRevision++;
      for(const b of $('openWindows').querySelectorAll('button'))b.disabled=true;
    }else clearWindows();
    const rev=windowRevision;
    $('refreshWindows').disabled=true;
    $('windowNote').textContent='Đang đọc danh sách…';
    try{
      const {list,processesByApp=[],processStatus}=await call('windows');
      if(rev!==windowRevision)return;
      $('windowRows').replaceChildren();
      $('processRows').replaceChildren();
      $('processNote').textContent='';
      if(checkDialog)message=list.some(item=>item.dialog && item.title===checkDialog)
        ?'Hộp lỗi vẫn còn. Hãy kiểm tra màn hình Windows. Không đóng cửa sổ camera.'
        :'Không còn thấy hộp lỗi. Kiểm tra hình camera ở mục Màn hình.';
      $('windowNote').textContent=message||(list.length ? 'Hộp lỗi và cửa sổ ứng dụng được liệt kê riêng.' : 'Không thấy hộp lỗi hoặc cửa sổ có thể đóng.');
      for(const item of list){
        const row=document.createElement('div'),info=document.createElement('div');
        const title=document.createElement('b'),app=document.createElement('small'),button=document.createElement('button');
        row.className='line';
        title.textContent=item.title;
        const camera=/^(imou|ezviz|yoosee|smartpss)/i.test(item.app);
        app.textContent=item.dialog ? (item.blocked?'Không thể đóng trực tiếp. Kiểm tra tiến trình bên dưới.':'Đóng hộp lỗi có thể kết thúc '+item.app+'.')
          : (camera?'Ứng dụng camera · Đóng sẽ ngắt màn hình xem.':'Cửa sổ ứng dụng · '+item.app)+(item.minimized?' · Đang thu nhỏ':'');
        if(item.dialog)row.classList.add('errorWindow');
        button.textContent=item.dialog?'Đóng lỗi':'Đóng cửa sổ';
        button.onclick=async()=>{
          const question=item.dialog ? 'Đóng hộp lỗi này?\n\n'+item.title+'\n\nWindows có thể kết thúc chương trình. Nếu là camera, hình trực tiếp có thể dừng.'
            : 'Đóng cửa sổ '+item.app+' trên PC?\n\n'+item.title+'\n\n'+(camera?'Bạn sẽ ngắt màn hình camera. Đây là cửa sổ chính, không phải hộp lỗi.':'Các tab trong cửa sổ này cũng có thể đóng.');
          if(!confirm(question)||rev!==windowRevision)return;
          if(!item.dialog && camera && !confirm('Xác nhận đóng ứng dụng camera '+item.app+'?'))return;
          clearTimeout(windowsTimer);
          for(const b of $('openWindows').querySelectorAll('button'))b.disabled=true;
          $('refreshWindows').disabled=true;
          try{
            await call('close-window',item.dialog?{id:item.id,confirmError:true}:{id:item.id});
            if(rev!==windowRevision)return;
            $('windowNote').textContent='Đã gửi yêu cầu đóng.';
            await new Promise(resolve=>setTimeout(resolve,600));
            if(rev===windowRevision)await loadWindows('Đã gửi yêu cầu. Nếu cửa sổ còn mở, kiểm tra hộp thoại trên PC.',item.dialog?item.title:'');
          }catch(e){if(rev===windowRevision)await loadWindows(error(e));}
        };
        info.append(title,app);row.append(info);if(!item.blocked)row.append(button);$('windowRows').append(row);
      }
      $('processNote').textContent=processStatus==='locked'?'Dùng remote HTTPS đã mở khóa bằng PIN bảo vệ.':
        processStatus!=='ready'?'Không đọc được tiến trình. Hãy cập nhật TV PC.':
        processesByApp.length?'Chỉ hiện ứng dụng được hỗ trợ trong phiên Windows của bạn.':
        'Không thấy tiến trình được hỗ trợ. Ứng dụng có thể đã thoát hoặc chạy với quyền khác.';
      for(const {app,entries,all,camera} of processesByApp.sort((a,b)=>Number(b.camera)-Number(a.camera))){
        const group=document.createElement('section');
        const label=document.createElement('b');
        label.textContent=app+'.exe';
        group.append(label);
        const add=(id,pids,batch)=>{
          const row=document.createElement('div'),info=document.createElement('span'),button=document.createElement('button');
          row.className='line';
          info.textContent=batch?pids.length+' tiến trình':'PID '+pids[0];
          button.textContent=batch?'Dừng tất cả':'Buộc dừng';
          button.onclick=async()=>{
            const warning=camera?'Hình trực tiếp và ghi hình trên PC có thể dừng.':'Dữ liệu chưa lưu có thể mất.';
            if(!confirm('Buộc dừng '+pids.length+' tiến trình '+app+'.exe?\nPID '+pids.join(', ')+'\n\n'+warning))return;
            if((camera||batch)&&!confirm('Xác nhận tắt ngay '+app+'.exe ('+pids.length+' tiến trình)?'))return;
            if(rev!==windowRevision||document.hidden)return;
            clearTimeout(windowsTimer);
            for(const b of $('openWindows').querySelectorAll('button'))b.disabled=true;
            $('windowNote').textContent='Đang dừng '+app+'…';
            try{
              const {ended,total}=await call('end-app',{id,count:pids.length,confirm:true});
              if(rev===windowRevision)await loadWindows('Đã dừng '+ended+'/'+total+' tiến trình '+app+'.'+
                (ended<total?' Tiến trình có thể đã đổi hoặc Windows từ chối.':''));
            }catch(e){if(rev===windowRevision)await loadWindows(error(e));}
          };
          row.append(info,button);group.append(row);
        };
        if(all)add(all,entries.map(e=>e.pid),true);
        for(const entry of entries)add(entry.id,[entry.pid],false);
        $('processRows').append(group);
      }
    }catch(e){if(rev===windowRevision)$('windowNote').textContent=error(e);}
    finally{
      if(rev===windowRevision){
        $('refreshWindows').disabled=false;
        if(live && page==='openWindows' && !document.hidden)
          windowsTimer=setTimeout(()=>loadWindows('','',true),30000);
      }
    }
  }
  $('refreshWindows').onclick=()=>loadWindows();
  async function show(next) {
    window.appHub.stop();
    clearWindows();
    window.screenView.stop();
    window.radioView.stop();
    page=next;
    closeTools();
    const selectedTool=Array.from(tools.querySelectorAll('button')).find(b=>b.dataset.page===page);
    trigger.querySelector('span').textContent=selectedTool?.textContent.trim()||'Công cụ';
    tools.classList.toggle('selected',!!selectedTool);
    for(const b of tabs) {
      const on=b.dataset.page===page;
      b.setAttribute('aria-pressed',String(on));
      $(b.dataset.page).hidden=!on;
    }
    try {
      if (page==='preferences'||page==='programs') {
        $(page==='preferences'?'bootAccess':'programAccess').append($('permitLocal'),$('permitPhone'));
      }
      if (page==='preferences') {
        $('bootNote').textContent='';
        $('tvNote').textContent='';
        $('bootMode').disabled=true;
        $('applyBoot').disabled=true;
        $('tvPreferences').hidden=true;
        const [state]=await Promise.all([call('preferences'),jobs()]);
        fillSettings(state);
      }
      if (page==='wireless') window.radioView.start(call);
      if (page==='actions') window.appHub.start(call);
      if (page==='snapshots') window.screenView.start(call);
      if (page==='openWindows') await loadWindows();
      if (page==='stats'||page==='storage') await inventory();
      if (page==='programs') await Promise.all([jobs(),list(selected)]);
      if (page==='logs') {
        $('eventLog').textContent='Đang đọc nhật ký…';
        const [d]=await Promise.all([call('events'),jobs()]);
        $('eventLog').textContent=d.events.map(e=>stamp(e.time)+' · '+e.log+' · '+['','Nghiêm trọng','Lỗi','Cảnh báo'][e.level]+'\n'+e.source+' #'+e.id+' · '+e.text).join('\n\n')||'Không có sự kiện khả dụng.';
      }
    } catch(e) { $('notice').textContent=error(e); }
  }
  tabs.forEach(b=>b.onclick=()=>show(b.dataset.page));
  let interval;
  function stop() {
    window.appHub.stop();
    closeTools();
    clearWindows();
    window.screenView.stop();
    window.radioView.stop();
    window.panel.stop();
    cameraRequest++;
    cameraReady=false;
    clearTimeout(editTimer);
    generation++;
    live=false;
    updateTarget='';
    $('applyTV').hidden=true;
    clearInterval(interval);clearTimeout(jobTimer);clearTimeout(timer);
    for(const id of ['gauges','measured','permitCode','packages','jobLog','eventLog','jobStatus','hardware','volumes','throughput','processes','displays','appSizes','watchStatus']) $(id).replaceChildren();
  }
  return {stop,start(client,admin) {
    if($('pc').hidden) return;
    api=client;local=admin;
    window.panel.start(call);
    if(!live) {live=true;interval=setInterval(sample,15000);}
    loadCamera();
    sample();
    show(page);
  }};
})();
