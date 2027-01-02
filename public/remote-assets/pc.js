(() => {
  const $ = id => document.getElementById(id);
  try { localStorage.removeItem('tvpc.device'); } catch {}
  let tasks = [], timer, running = false, watching = false;
  $('screen').textContent = '';
  $('localURL').textContent = 'http://localhost:' + (location.protocol === 'https:' ? '8547' : location.port || '8547') + '/remote#pair';
  $('networkWarning').hidden = isSecureContext;

  const pin=$('guardPin');
  const submitPin=$('guardForm').querySelector('button');
  function configurePin(d){
    const six=d.sixDigits===true;
    pin.maxLength=six?6:12;
    pin.pattern=six?'[0-9]{6}':'[0-9]{8,12}';
    submitPin.hidden=six;
    $('guardHint').textContent=six?'Nhập đủ 6 số để tự mở khóa trong 15 phút.':'Nhập PIN cũ đầy đủ. Đổi sang 6 số trong Máy tính → Cài đặt để tự mở khóa.';
    if(six)pin.dispatchEvent(new Event('input'));
  }
  pin.oninput=()=>{
    pin.value=pin.value.replace(/\D/g,'').slice(0,pin.maxLength);
    if(!pin.readOnly && pin.value.length===6 && pin.maxLength===6)
      $('guardForm').requestSubmit();
  };
  function guard() {
    if (!$('guard').hidden) return;
    window.mediaHub.stop();
    window.webView.stop();
    window.agentView.stop();
    if (ws) ws.close();
    $('guard').hidden=false;
    $('lockNow').hidden=true;
    $('tabs').hidden=$('pc').hidden=document.querySelector('main').hidden=true;
    $('conn-text').textContent='Đã khóa';
    $('screen').textContent=$('activity').textContent='';
    for (const field of document.querySelectorAll('input[type=password]')) field.value='';
    tasks=[];
    $('useKey').hidden=true;
    $('guardError').textContent='';
    pin.maxLength=12;
    submitPin.hidden=false;
    api('list').then(d=>{
      if(!d.locked || $('guard').hidden)return;
      configurePin(d);
      window.panel.notify(d.lastPair);
      $('useKey').hidden=!d.registered || !window.panel.supportsKey;
    }).catch(()=>{pin.pattern='[0-9]{6,12}';$('guardHint').textContent='Nhập PIN rồi bấm Mở khóa.';});
    if(!document.hidden)document.querySelector('#guard input').focus();
  }
  window.addEventListener('tvpc-guard',guard);
  $('useKey').onclick=async()=>{
    $('useKey').disabled=true;
    try{
      await window.panel.keyFlow((op,body)=>api('agent/'+op,body),true);
      location.reload();
    }catch(e){$('guardError').textContent=e.message;}
    finally{$('useKey').disabled=false;}
  };
  $('lockNow').onclick=async()=>{
    try {
      const result=await api('agent/settings-lock');
      if(result.locked) guard();
    } catch { $('conn-text').textContent='Chưa xác nhận khóa'; }
  };
  for (const [form,input,action] of [['guardForm','guardPin','unlock'],['guardRecovery','guardCode','settings-unlock']]) {
    $(form).onsubmit=async event=>{
      event.preventDefault();
      if(pin.readOnly)return;
      const code=$(input).value;
      pin.readOnly=true;
      $('guardError').textContent='Đang kiểm tra…';
      $(input).value='';
      const button=event.target.querySelector('button');
      button.disabled=true;
      try {
        await api('agent/'+action,{code});
        location.reload();
      } catch(e) {
        pin.readOnly=false;
        button.disabled=false;
        $('guardError').textContent=e.message;
        $(input).focus();
      }
    };
  }
  function print(text) {
    $('screen').textContent = ($('screen').textContent + '\n' + text).slice(-16000);
    $('screen').scrollTop = $('screen').scrollHeight;
  }

  function lock() {
    window.mediaHub.stop();
    window.webView.stop();
    window.agentView.stop();
    $('guard').hidden=true;
    window.pairNeeded = true;
    $('tabs').hidden = true;
    $('pc').hidden = false;
    document.querySelector('main').hidden = true;
    $('conn-text').textContent = 'Cần ghép đôi';
    $('conn-dot').className = 'w-2 h-2 rounded-full bg-amber-400';
    $('conn-text').className = 'text-amber-400';
    $('pc').querySelector('h2').textContent = 'Kết nối với TV PC';
    tasks = [];
    $('morePC').hidden=true;
    $('workspace').hidden = true;
    $('pair').hidden = false;
    $('activity').replaceChildren();
    $('screen').textContent = '';
    watching = false;
  }
  window.addEventListener('tvpc-lock', lock);

  async function api(action, body = {},signal) {
    if(!signal && ['agent/pointer','list','agent/windows','agent/jobs'].includes(action))
      signal=AbortSignal.timeout?.(action==='agent/pointer'?8000:20000);
    const response = await fetch('/api/pc/' + action, {
      method: 'POST',signal,keepalive:action==='agent/settings-lock'||(action==='agent/pointer'&&body.op==='stop'), headers: {
        'Content-Type': 'application/json', 'X-TV-PC': '1'
      }, body: JSON.stringify(body)
    });
    if (response.status === 401) {
      lock();
      throw Error(action === 'list' ? '' : 'Vui lòng ghép đôi lại.');
    }
    if (!response.headers.get('content-type')?.includes('application/json')) throw Error('Hãy cập nhật TV PC trên máy tính.');
    const data = await response.json();
    if(response.status===403 && data.locked)guard();
    if (!response.ok) throw Object.assign(Error(data.error),{status:response.status});
    return data;
  }

  $('saveLevel').onclick=async()=>{
    const value=Number($('volume-slider').value);
    const note=$('saveLevelNote');
    if(!value){note.textContent='Chọn âm lượng từ 1 đến 100%.';return;}
    if(!confirm('Lưu '+value+'% làm âm lượng mặc định khi mở TV và đổi video?'))return;
    $('saveLevel').disabled=true;
    note.textContent='Đang lưu…';
    try{
      const result=await api('agent/save-preferences',{defaultVolume:value});
      if(result.defaultVolume!==value)throw Error('PC chưa xác nhận mức âm lượng.');
      $('savedLevel').textContent=value+'%';
      note.textContent='Đã lưu '+value+'%. Khi đổi video, TV sẽ giữ mức thấp hơn nếu bạn đã giảm âm.';
    }catch(e){
      note.textContent=e instanceof TypeError?'Mất kết nối với PC.':e.message+' Mở Máy tính → Cài đặt để kiểm tra quyền.';
    }finally{$('saveLevel').disabled=false;}
  };

  async function attempt(fn) {
    $('notice').textContent = '';
    try { await fn(); }
    catch (e) {
      const message = e instanceof TypeError ? 'Mất kết nối. Kiểm tra PC rồi bấm Tải lại.' : e.message;
      $('notice').textContent = message;
      if (message && $('consolePanel').open) print(message);
    }
  }

  function button(label, action) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => attempt(action);
    return b;
  }

  function row(t, index, local) {
    const line = document.createElement('div');
    line.className = 'line task';
    const label = document.createElement('b');
    label.textContent = t.name;
    const run = button(t.enabled ? 'Chạy' : 'Chưa cài', () => execute(t));
    run.disabled = !t.enabled;
    line.append(label, run);
    if (local && index>=2) line.append(button('Đổi tên',async()=>{
      const name=prompt('Tên tác vụ',t.name)?.trim();
      if (!name || name===t.name) return;
      await api('rename',{id:t.id,name});
      await refresh();
    }));
    if (local && index >= 2) line.append(button('Gỡ', async () => {
      if (!confirm('Gỡ ' + t.name + ' khỏi remote? Tệp vẫn còn trên PC.')) return;
      await api('remove', { id: t.id });
      await refresh();
    }));
    return line;
  }

  const format = e => [new Date(e.time).toLocaleTimeString(), e.name, e.state].join(' · ') +
    (e.output ? '\n' + e.output : '');

  function renderHistory(history) {
    $('activity').textContent = history.map(format).join('\n\n') || 'Chưa chạy tác vụ nào trong phiên này.';
  }

  $('manageTasks').onclick=()=>document.querySelector('[data-page="preferences"]').click();
  window.addEventListener('tvpc-task-refresh',()=>attempt(()=>refresh(true)));
  async function refresh(tasksOnly=false) {
    const d = await api('list');
    window.panel.notify(d.lastPair);
    if (d.locked) { guard(); return {tasks:[],history:[],status:'Đã khóa'}; }
    if (window.pairNeeded) return location.reload();
    tasks = d.tasks;
    $('morePC').hidden=false;
    $('workspace').hidden = false;
    $('pair').hidden = true;
    $('presetPanel').hidden=!d.canEdit;
    $('addTask').hidden=!d.local;
    $('appCatalog').hidden=!d.canEdit||!d.protected;
    $('manageTasks').hidden=d.canEdit;
    $('devices').hidden = !d.local;
    if (d.local && !$('pairQR').src) {
      fetch('/api/remote-qr').then(r => r.json()).then(({url, qr}) => {
        $('pairURL').textContent = url;
        $('pairQR').src = qr;
        $('pairQR').hidden = false;
      }).catch(() => {});
    }
    $('forget').hidden = d.local;
    $('count').textContent = d.count + ' thiết bị';
    const [name,...info]=d.status.split(' · ');
    const heading=$('pcHeading').querySelector('h2');
    heading.textContent=name;
    heading.classList.toggle('longName',name.length>11);
    $('health').textContent = info.slice(0,2).join(' · ');
    if (!tasksOnly) window.agentView.start(api, d.local);
    $('tasks').replaceChildren(...tasks.map((t, i) => row(t, i, d.canEdit)));
    if (tasks.some(t => !t.enabled)) {
      const note = document.createElement('p');
      note.textContent = 'Chọn tác vụ ẩn và bật trong Cài đặt → Tự động hóa. Chạy ngay chỉ chạy tác vụ, giữ nguyên trạng thái TV.';
      $('tasks').append(note);
    }
    renderHistory(d.history);
    return d;
  }

  async function execute(task) {
    if (running) return;
    if (!task?.enabled) throw Error('Chọn tác vụ đã cài rồi nhấn Chạy ngay.');
    running = true;
    try {
      const entry = await api('run', { id: task.id });
      $('notice').textContent = entry.name + ' · ' + entry.state;
      print(format(entry));
      const d = await api('list');
      renderHistory(d.history);
      if (entry.state === 'Đang chạy') watch(entry);
    } finally { running = false; }
  }

  async function watch(entry) {
    const active = watching = entry.time;
    let previous = entry.output;
    for (let i = 0; i < 120 && watching === active; i++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (watching !== active || $('pc').hidden || document.hidden) return;
      try {
        const d = await api('list');
        if (watching !== active) return;
        renderHistory(d.history);
        const current = d.history.find(e => e.time === active);
        if (!current) return;
        if (current.output !== previous) {
          print(current.output.startsWith(previous) ? current.output.slice(previous.length) : current.output);
          previous = current.output;
        }
        if (current.state !== 'Đang chạy') {
          $('notice').textContent = current.name + ' · ' + current.state;
          print(current.state);
          return;
        }
      } catch { return; }
    }
  }

  $('quickActions').onclick = event => {
    const cmd = event.target.closest('button')?.dataset.action;
    if (!cmd) return;
    attempt(async () => {
      if (cmd === 'clear') $('screen').textContent = '';
      else if (cmd === 'hide' || cmd === 'wake') {
        await setStandby(cmd === 'hide');
        print($('actionError').textContent || $('tvState').textContent);
        await refresh();
      }
      else if (cmd === 'list') {
        await refresh();
        print(tasks.map((t,i) => (i+1) + '. ' + t.name + (t.enabled ? '' : ' (chưa cài)')).join('\n'));
      } else if (cmd === 'logs') print((await refresh()).history.map(format).join('\n') || 'Chưa có kết quả.');
      else if (cmd === 'status') print((await refresh()).status);
    });
  };
  $('pair').onsubmit = e => {
    e.preventDefault();
    attempt(async () => {
      await api('pair', {code:$('digits').value});
      $('digits').value = '';
      location.reload();
    });
  };
  $('presetControl').onchange=()=>{
    $('presetVolume').disabled=$('presetLevel').hidden=$('presetControl').value!=='setVolume';
  };
  $('presetForm').onsubmit=event=>{
    event.preventDefault();
    attempt(async()=>{
      const submit=event.target.querySelector('button');
      submit.disabled=true;
      try {
        await api('preset',{name:$('presetName').value,control:$('presetControl').value,volume:Number($('presetVolume').value)});
        $('presetForm').reset();
        $('presetControl').onchange();
        $('presetPanel').open=false;
        await refresh();
        $('notice').textContent='Đã tạo nút trong danh sách tác vụ.';
      } finally { submit.disabled=false; }
    });
  };
  $('appCatalog').ontoggle=()=>attempt(async()=>{
    $('appChoices').replaceChildren();
    if(!$('appCatalog').open)return;
    $('appNote').textContent='Đang đọc danh sách…';
    try{
      const {apps}=await api('agent/apps');
      if(!$('appCatalog').open)return;
      $('appNote').textContent=apps.length?'Chọn ứng dụng để thêm nút. Ứng dụng chưa chạy ngay.':'Đã thêm hết ứng dụng khả dụng.';
      for(const app of apps){
        const b=button('+ '+app.name,async()=>{
          b.disabled=true;
          try{
            await api('agent/add-app',{id:app.id});
            $('appCatalog').open=false;
            await refresh();
            $('notice').textContent='Đã thêm '+app.name+'.';
          }finally{b.disabled=false;}
        });
        $('appChoices').append(b);
      }
    }catch(e){$('appNote').textContent=e.message;}
  });
  $('addTask').onclick = () => attempt(async () => {
    $('notice').textContent = 'Chỉ chọn tệp bạn tin cậy trong cửa sổ Windows.';
    $('addTask').disabled=true;
    try { await api('add'); } finally { $('addTask').disabled=false; }
    $('notice').textContent = '';
    await refresh();
  });
  $('makeCode').onclick = () => attempt(async () => {
    const d = await api('code');
    clearTimeout(timer);
    $('code').textContent = d.code + ' · Một lần, 2 phút';
    timer = setTimeout(() => $('code').textContent = 'Mã hết hạn', 120000);
  });
  $('revoke').onclick = () => attempt(async () => {
    if (!confirm('Thu hồi quyền chạy tác vụ của mọi điện thoại?')) return;
    await api('revoke');
    clearTimeout(timer);
    $('code').textContent = '';
    await refresh();
  });
  $('forget').onclick = () => attempt(async () => { await api('forget'); location.reload(); });
  $('reload').onclick = () => attempt(refresh);
  function tab(pc,web=false) {
    window.mediaHub.stop();
    if (!pc) window.agentView.stop();
    if(web)window.webView.start(api);
    else window.webView.stop();
    document.querySelector('main').hidden = pc||web;
    $('pc').hidden = !pc;
    $('tvTab').setAttribute('aria-pressed', String(!pc&&!web));
    $('webTab').setAttribute('aria-pressed', String(web));
    $('pcTab').setAttribute('aria-pressed', String(pc));
    history.replaceState(null, '', location.pathname + (pc ? '#pc' : web?'#web':''));
    if (pc) attempt(refresh);
    if(!pc&&!web)window.mediaHub.start(api);
  }
  $('pcTab').onclick = () => tab(true);
  $('webTab').onclick = () => tab(false,true);
  $('tvTab').onclick = () => tab(false);
  document.addEventListener('visibilitychange', () => {
    if(document.hidden && !$('lockNow').hidden && $('backgroundLock').checked){
      guard();
      api('agent/settings-lock').catch(()=>{$('guardError').textContent='Chưa xác nhận khóa trên PC. Kiểm tra kết nối.';});
    }
  });
  window.addEventListener('tvpc-resume',()=>{
    if (!document.hidden && $('guard').hidden && !$('pc').hidden) attempt(refresh);
    if (!document.hidden && !$('guard').hidden) api('list').then(d=>{
      if(d.locked)configurePin(d);
      window.panel.notify(d.lastPair);
      $('useKey').hidden=!d.registered || !window.panel.supportsKey;
    }).catch(()=>{});
  });
  const pairing = location.hash === '#pair';
  tab(location.hash === '#pc' || pairing,location.hash==='#web');
  if (pairing) $('devices').open = true;
})();
