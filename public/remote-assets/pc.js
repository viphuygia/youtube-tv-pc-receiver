(() => {
  const $ = id => document.getElementById(id);
  try { localStorage.removeItem('tvpc.device'); } catch {}
  const help = 'status   Trạng thái PC\nhide     Ẩn TV\nwake     Bật TV\nlist     Danh sách tác vụ\nrun 3    Chạy tác vụ số 3\nlogs     Kết quả gần đây\nclear    Xóa màn hình';
  let tasks = [], timer, running = false, watching = false;
  $('screen').textContent = help;
  $('localURL').textContent = 'http://localhost:' + (location.protocol === 'https:' ? '8547' : location.port || '8547') + '/remote#pair';
  $('networkWarning').hidden = isSecureContext;

  function print(text) {
    $('screen').textContent = ($('screen').textContent + '\n' + text).slice(-16000);
    $('screen').scrollTop = $('screen').scrollHeight;
  }

  function lock() {
    window.agentView.stop();
    window.pairNeeded = true;
    $('tabs').hidden = true;
    $('pc').hidden = false;
    document.querySelector('main').hidden = true;
    $('conn-text').textContent = 'Cần ghép đôi';
    $('conn-dot').className = 'w-2 h-2 rounded-full bg-amber-400';
    $('conn-text').className = 'text-amber-400';
    $('pc').querySelector('h2').textContent = 'Kết nối với TV PC';
    tasks = [];
    $('workspace').hidden = true;
    $('pair').hidden = false;
    $('activity').replaceChildren();
    $('screen').textContent = help;
    watching = false;
  }
  window.addEventListener('tvpc-lock', lock);

  async function api(action, body = {}) {
    const response = await fetch('/api/pc/' + action, {
      method: 'POST', headers: {
        'Content-Type': 'application/json', 'X-TV-PC': '1'
      }, body: JSON.stringify(body)
    });
    if (response.status === 401) {
      lock();
      throw Error(action === 'list' ? '' : 'Vui lòng ghép đôi lại.');
    }
    if (!response.headers.get('content-type')?.includes('application/json')) throw Error('Hãy cập nhật TV PC trên máy tính.');
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    return data;
  }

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
    label.textContent = (index + 1) + '. ' + t.name;
    const run = button(t.enabled ? 'Chạy ngay' : 'Chưa cài', () => execute(t));
    run.disabled = !t.enabled;
    line.append(label, run);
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

  async function refresh() {
    const d = await api('list');
    if (window.pairNeeded) return location.reload();
    tasks = d.tasks;
    $('workspace').hidden = false;
    $('pair').hidden = true;
    $('addTask').hidden = $('devices').hidden = !d.local;
    if (d.local && !$('pairQR').src) {
      fetch('/api/remote-qr').then(r => r.json()).then(({url, qr}) => {
        $('pairURL').textContent = url;
        $('pairQR').src = qr;
        $('pairQR').hidden = false;
      }).catch(() => {});
    }
    $('forget').hidden = d.local;
    $('count').textContent = d.count + ' thiết bị';
    $('health').textContent = d.status.split(' · ').slice(0,3).join(' · ');
    window.agentView.start(api, d.local);
    $('tasks').replaceChildren(...tasks.map((t, i) => row(t, i, d.local)));
    if (tasks.some(t => !t.enabled)) {
      const note = document.createElement('p');
      note.textContent = 'Cài tác vụ ẩn và bật trong phần tự động hóa trên TV. Chạy ngay chỉ chạy tác vụ, giữ nguyên trạng thái TV.';
      $('tasks').append(note);
    }
    renderHistory(d.history);
    return d;
  }

  async function execute(task) {
    if (running) return;
    if (!task?.enabled) throw Error('Hãy chọn tác vụ đã cài bằng lệnh list.');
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

  $('promptLine').onsubmit = event => {
    event.preventDefault();
    const cmd = $('command').value.trim().toLowerCase();
    $('command').value = '';
    if (!cmd) return;
    print('tvpc > ' + cmd);
    attempt(async () => {
      if (cmd === 'clear') $('screen').textContent = '';
      else if (cmd === 'help') print(help);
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
      else if (/^run [0-9]+$/.test(cmd)) await execute(tasks[Number(cmd.slice(4)) - 1]);
      else print('Gõ help để xem lệnh TV PC.');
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
  $('addTask').onclick = () => attempt(async () => {
    $('notice').textContent = 'Chỉ chọn tệp bạn tin cậy trong cửa sổ Windows.';
    await api('add');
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
  function tab(pc) {
    if (!pc) window.agentView.stop();
    document.querySelector('main').hidden = pc;
    $('pc').hidden = !pc;
    $('tvTab').setAttribute('aria-pressed', String(!pc));
    $('pcTab').setAttribute('aria-pressed', String(pc));
    history.replaceState(null, '', location.pathname + (pc ? '#pc' : ''));
    if (pc) attempt(refresh);
  }
  $('pcTab').onclick = () => tab(true);
  $('tvTab').onclick = () => tab(false);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !$('pc').hidden) attempt(refresh);
  });
  const pairing = location.hash === '#pair';
  tab(location.hash === '#pc' || pairing);
  if (pairing) $('devices').open = true;
})();
