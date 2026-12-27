// Runs only in the receiver's isolated CDP world, including on a page already open.
(() => {
  if (window !== window.top || location.origin !== 'https://www.youtube.com' ||
      !/^\/tv(?:\/|$)/.test(location.pathname) || window.__tvpcShowPin) return;
  let button, output, timer;
  const messages = {
    authorized:'Đã cấp quyền cài đặt trong 15 phút.',
    paired:'Đã ghép đôi thành công',
    locked:'Đã nhập sai 5 lần. Hãy tạo PIN mới.',
    expired:'PIN đã hết hạn.',
    replaced:'PIN đã được thay thế.',
    revoked:'PIN đã bị hủy.',
    offline:'Chưa kết nối được TV PC. Hãy thử lại.'
  };
  function finish(reason) {
    clearInterval(timer);
    if (!button) return;
    button.disabled = false;
    button.textContent = button.classList.contains('settings-pin-button')?'Mã cài đặt':'Tạo PIN mới';
    output.textContent = messages[reason] || messages.offline;
  }
  window.__tvpcShowPin = value => {
    clearInterval(timer);
    if (!button?.isConnected) return;
    if (!/^\d{6}$/.test(value)) return finish(value);
    button.disabled = false;
    button.textContent = button.classList.contains('settings-pin-button')?'Mã cài đặt':'Tạo PIN mới';
    const deadline = Date.now()+120000;
    const digits = document.createElement('strong');
    digits.style.cssText = 'display:block;color:#fff;font:700 clamp(34px,5vw,48px)/1.2 monospace;letter-spacing:.1em;user-select:none';
    digits.textContent = value.slice(0,3)+' '+value.slice(3);
    const remaining = document.createElement('span');
    output.replaceChildren(digits,remaining);
    function tick() {
      if (!button.isConnected) { clearInterval(timer); output.textContent=''; return; }
      const seconds = Math.ceil((deadline-Date.now())/1000);
      if (seconds <= 0) return finish('expired');
      remaining.textContent = 'Dùng một lần · Còn '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    }
    timer = setInterval(tick,500);
    tick();
  };
  const outputs = new WeakMap();
  window.addEventListener('click', event => {
    if (!event.isTrusted) return;
    const host = document.getElementById('yt-tv-receiver-overlay-root');
    const root = host?.shadowRoot;
    if (!root) return;
    if (event.composedPath().includes(root.querySelector('.pin-shortcut'))) {
      setTimeout(()=>requestPin(root.querySelector('.pair-pin-button')),0);
      return;
    }
    const trigger = [...root.querySelectorAll('.pair-pin-button')].find(b=>event.composedPath().includes(b));
    if (!trigger || !event.composedPath().includes(trigger) || trigger.disabled) return;
    requestPin(trigger);
  },true);
  function requestPin(trigger) {
    if (!trigger || trigger.disabled) return;
    clearInterval(timer);
    if (output) output.textContent='';
    if (button) button.disabled=false;
    button = trigger;
    const slot = trigger.closest('.pair-pin-panel').querySelector('.pair-pin-output');
    if (!outputs.has(slot)) {
      const node = document.createElement('div');
      slot.attachShadow({mode:'closed'}).append(node);
      outputs.set(slot,node);
    }
    output = outputs.get(slot);
    output.textContent='Đang tạo PIN…';
    button.disabled=true;
    timer=setTimeout(()=>finish('offline'),5000);
    try { window.__tvpcRequestPin(trigger.classList.contains('settings-pin-button')?'settings':'pair'); } catch { finish('offline'); }
  }
})();
