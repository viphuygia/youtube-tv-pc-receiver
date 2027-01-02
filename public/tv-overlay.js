(() => {
  if (window!==window.top || location.origin!=='https://www.youtube.com' || !/^\/tv(?:\/|$)/.test(location.pathname) || window.__ytTvOverlayInstalled) return;
  window.__ytTvOverlayInstalled = true;

  // 1. Spoof Page Visibility API so YouTube TV stays connected to iPhone even when minimized
  try {
    const proto = typeof Document !== 'undefined' ? Document.prototype : null;
    if (proto) {
      Object.defineProperty(proto, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(proto, 'webkitHidden', { configurable: true, get: () => false });
      Object.defineProperty(proto, 'visibilityState', { configurable: true, get: () => 'visible' });
      Object.defineProperty(proto, 'webkitVisibilityState', { configurable: true, get: () => 'visible' });
    }
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    Object.defineProperty(document, 'webkitHidden', { configurable: true, get: () => false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    Object.defineProperty(document, 'webkitVisibilityState', { configurable: true, get: () => 'visible' });
    document.hasFocus = () => true;

    const blockVisibilityEvent = (e) => {
      try { e.stopImmediatePropagation(); } catch {}
    };
    for (const evtName of ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'freeze']) {
      document.addEventListener(evtName, blockVisibilityEvent, true);
      window.addEventListener(evtName, blockVisibilityEvent, true);
    }
  } catch {}

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const initialDeviceName = (typeof window !== 'undefined' && window.__YT_TV_CONFIG && window.__YT_TV_CONFIG.deviceName)
    ? String(window.__YT_TV_CONFIG.deviceName)
    : 'Youtube TV (PC)';

  const configured=window.__YT_TV_CONFIG?.defaultVolume;
  const initialVolume=Number.isInteger(configured)&&configured>=1&&configured<=100?configured:30;
  const state = {
    localIp: '127.0.0.1',
    port: 8547,
    deviceName: initialDeviceName,
    displays: [],
    selectedDisplay: null,
    volumeReady: false,
    automationSettings: {
      defaultVolume: initialVolume,
      onZeroVolume: '',
      onWake: '',
      collapseOnZeroVolume: true,
      restoreOnWake: true,
      pauseOnHide: true
    },
    qrDataUrl: '',
    isStandby: false,
    volume: initialVolume,
    lastNonZeroVolume: initialVolume,
    muted: false,
    hasSeenNonZeroVolume: false,
    hasInitializedMediaState: false,
    isHiddenByZeroVol: false,
    pausedByStandby: false,
    wakeCooldownUntil: 0,
    lastVideoId: '',
    lastVideoChangeAt: 0,
    activeModal: null, // 'display' | 'qr' | 'settings' | 'update' | null
    testStatusText: '',
    testStatusError: false,
    updateInfo: {
      checking: false,
      updating: false,
      hasUpdate: false,
      canAutoUpdate: false,
      currentCommit: '',
      latestCommit: '',
      commitsBehind: 0,
      changelog: [],
      isDirty: false,
      dirtyFiles: [],
      statusMessage: '',
      error: '',
      lastCheckedAt: 0
    }
  };

  let mounted = false;
  let rootHost = null;
  let shadow = null;
  let ui = {};
  let osdHideTimer = null;
  let barHideTimer = null;
  let zeroHideTimer = null;
  let zeroHideRaf = null;
  let zeroHideStart = 0;
  let isBarHovered = false;
  let lastReportedVol = -1;
  let lastReportedMuted = null;
  let lastReportedMetaKey = '';
  let cancelNoticeActive = false;

  function rewriteLoungeUrl(urlStr) {
    if (typeof urlStr !== 'string' || !urlStr.includes('/api/lounge/')) return urlStr;
    try {
      const u = new URL(urlStr, window.location.origin);
      let changed = false;
      if (u.searchParams.has('name')) {
        u.searchParams.set('name', state.deviceName);
        changed = true;
      }
      if (u.searchParams.has('screen_name')) {
        u.searchParams.set('screen_name', state.deviceName);
        changed = true;
      }
      return changed ? u.toString() : urlStr;
    } catch {
      return urlStr;
    }
  }

  function rewriteLoungeBody(body) {
    if (!body) return body;
    try {
      if (body instanceof URLSearchParams) {
        if (!body.has('screen_name') && !body.has('name')) return body;
        const cloned = new URLSearchParams(body.toString());
        if (cloned.has('screen_name')) cloned.set('screen_name', state.deviceName);
        if (cloned.has('name')) cloned.set('name', state.deviceName);
        return cloned;
      }
      if (typeof body === 'string' && (body.includes('screen_name=') || body.includes('name='))) {
        const params = new URLSearchParams(body);
        let changed = false;
        if (params.has('screen_name')) {
          params.set('screen_name', state.deviceName);
          changed = true;
        }
        if (params.has('name')) {
          params.set('name', state.deviceName);
          changed = true;
        }
        return changed ? params.toString() : body;
      }
    } catch {}
    return body;
  }

  function installLoungeNameInterceptor() {
    try {
      if (typeof window.fetch === 'function' && !window.__ytTvFetchWrapped) {
        window.__ytTvFetchWrapped = true;
        const origFetch = window.fetch.bind(window);
        window.fetch = function(input, init) {
          try {
            if (typeof input === 'string' && input.includes('/api/lounge/')) {
              const nextUrl = rewriteLoungeUrl(input);
              const nextInit = init && init.body ? { ...init, body: rewriteLoungeBody(init.body) } : init;
              return origFetch(nextUrl, nextInit);
            }
            if (input instanceof Request && input.url && input.url.includes('/api/lounge/')) {
              const nextUrl = rewriteLoungeUrl(input.url);
              if (nextUrl !== input.url && input.method === 'GET' && !init) {
                return origFetch(new Request(nextUrl, input));
              }
            }
          } catch {}
          return origFetch(input, init);
        };
      }

      if (typeof XMLHttpRequest !== 'undefined' && !XMLHttpRequest.prototype.__ytTvXhrWrapped) {
        XMLHttpRequest.prototype.__ytTvXhrWrapped = true;
        const origOpen = XMLHttpRequest.prototype.open;
        const origSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function(method, url) {
          const args = Array.from(arguments);
          try {
            if (typeof url === 'string' && url.includes('/api/lounge/')) {
              this.__ytTvIsLounge = true;
              args[1] = rewriteLoungeUrl(url);
            } else {
              this.__ytTvIsLounge = false;
            }
          } catch {}
          return origOpen.apply(this, args);
        };
        XMLHttpRequest.prototype.send = function(body) {
          try {
            if (this.__ytTvIsLounge && body) {
              return origSend.call(this, rewriteLoungeBody(body));
            }
          } catch {}
          return origSend.apply(this, arguments);
        };
      }
    } catch {}
  }

  installLoungeNameInterceptor();

  function bridgeSend(payload) {
    try {
      if (typeof window.__ytTvBridge === 'function') {
        window.__ytTvBridge(JSON.stringify(payload));
      }
    } catch {}
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, String(v));
      }
    }
    return node;
  }

  function createSpeakerSvg(mode, sizePx) {
    const svg = svgEl('svg', {
      width: sizePx,
      height: sizePx,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2.2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    });
    svg.appendChild(svgEl('polygon', { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' }));
    if (mode === 'mute') {
      svg.appendChild(svgEl('line', { x1: '22', y1: '9', x2: '16', y2: '15' }));
      svg.appendChild(svgEl('line', { x1: '16', y1: '9', x2: '22', y2: '15' }));
    } else if (mode === 'low') {
      svg.appendChild(svgEl('path', { d: 'M15.54 8.46a5 5 0 0 1 0 7.07' }));
    } else {
      svg.appendChild(svgEl('path', { d: 'M15.54 8.46a5 5 0 0 1 0 7.07' }));
      svg.appendChild(svgEl('path', { d: 'M19.07 4.93a10 10 0 0 1 0 14.14' }));
    }
    return svg;
  }

  function clearChildren(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function getActiveMedia() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (videos.length === 0) return null;
    // Prefer actively playing or initialized video with an actual media source
    const playing = videos.find(v => !v.paused && v.readyState > 0 && (v.currentSrc || v.src));
    if (playing) return playing;
    const withSrc = videos.find(v => (v.currentSrc || v.src) && v.readyState > 0);
    return withSrc || null;
  }

  function getMoviePlayer() {
    const mp = document.getElementById('movie_player');
    if (mp && typeof mp.getVolume === 'function') return mp;
    return null;
  }

  function readCurrentAudioState() {
    const mp = getMoviePlayer();
    const vid = getActiveMedia();
    if (mp) {
      try {
        const v = Math.max(0, Math.min(100, Math.round(Number(mp.getVolume()))));
        const m = typeof mp.isMuted === 'function' ? Boolean(mp.isMuted()) : Boolean(vid?.muted);
        if (!Number.isNaN(v)) {
          return { volume: v, muted: m, hasSource: true };
        }
      } catch {}
    }
    if (vid) {
      return {
        volume: Math.max(0, Math.min(100, Math.round((vid.volume ?? 1) * 100))),
        muted: Boolean(vid.muted),
        hasSource: true
      };
    }
    return { volume: state.volume, muted: state.muted, hasSource: false };
  }

  let writingAudio=false;
  function applyAudioToPlayer(nextVol, nextMuted) {
    writingAudio=true;
    try { writeAudio(nextVol,nextMuted); }
    finally { writingAudio=false; }
  }
  function writeAudio(nextVol, nextMuted) {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
    const mp = getMoviePlayer();
    const videos = Array.from(document.querySelectorAll('video'));

    if (mp) {
      try {
        if (typeof mp.setVolume === 'function') mp.setVolume(clamped);
        if (nextMuted && typeof mp.mute === 'function') mp.mute();
        if (!nextMuted && typeof mp.unMute === 'function') mp.unMute();
      } catch {}
    }
    for (const v of videos) {
      try {
        v.volume = clamped / 100;
        v.muted = Boolean(nextMuted);
      } catch {}
    }
  }

  function cancelZeroVolumeHide(showCancelNotice) {
    const wasPending = Boolean(zeroHideTimer);
    if (zeroHideTimer) {
      clearTimeout(zeroHideTimer);
      zeroHideTimer = null;
    }
    if (zeroHideRaf) {
      cancelAnimationFrame(zeroHideRaf);
      zeroHideRaf = null;
    }
    if (wasPending && showCancelNotice) {
      cancelNoticeActive = true;
      setTimeout(() => {
        cancelNoticeActive = false;
        renderOsd(state.volume, state.muted, false);
      }, 1100);
    }
  }

  function renderOsd(vol, muted, popEffect) {
    if (!mounted || !ui.osd) return;

    const isZeroOrMute = muted || vol <= 0;
    const isLow = !isZeroOrMute && vol <= 10;
    const isCountdown = Boolean(zeroHideTimer);

    ui.osd.className = 'osd visible' +
      (isCountdown ? ' zero-mode' : (isZeroOrMute ? ' muted-mode' : (isLow ? ' low-mode' : ''))) +
      (popEffect ? ' pop' : '');

    if (popEffect) {
      setTimeout(() => {
        if (ui.osd) ui.osd.classList.remove('pop');
      }, 180);
    }

    clearChildren(ui.osdIcon);
    const iconSize = isCountdown ? 64 : 56;
    const iconMode = isZeroOrMute ? 'mute' : (vol <= 35 ? 'low' : 'high');
    ui.osdIcon.appendChild(createSpeakerSvg(iconMode, iconSize));

    if (muted && vol > 0) {
      ui.osdValue.textContent = 'MUTE';
    } else {
      ui.osdValue.textContent = `${vol}%`;
    }

    ui.osdBarFill.style.width = `${muted ? 0 : vol}%`;

    if (cancelNoticeActive) {
      ui.osdSub.textContent = 'Đã hủy ẩn TV';
      ui.osdSub.className = 'osd-sub ok';
      ui.osdCountdownTrack.classList.remove('active');
    } else if (isCountdown) {
      ui.osdSub.textContent = '0% — Đang ẩn TV...';
      ui.osdSub.className = 'osd-sub danger';
      ui.osdCountdownTrack.classList.add('active');
    } else if (isLow && state.automationSettings.collapseOnZeroVolume) {
      ui.osdSub.textContent = 'Giảm về 0% để ẩn TV';
      ui.osdSub.className = 'osd-sub warn';
      ui.osdCountdownTrack.classList.remove('active');
    } else if (isZeroOrMute) {
      ui.osdSub.textContent = vol === 0 && state.automationSettings.collapseOnZeroVolume ? 'Chế độ ẩn TV' : 'Đã tắt tiếng';
      ui.osdSub.className = 'osd-sub danger';
      ui.osdCountdownTrack.classList.remove('active');
    } else {
      ui.osdSub.textContent = 'Âm lượng TV';
      ui.osdSub.className = 'osd-sub';
      ui.osdCountdownTrack.classList.remove('active');
    }

    if (osdHideTimer) clearTimeout(osdHideTimer);
    if (!isCountdown) {
      osdHideTimer = setTimeout(() => {
        if (ui.osd && !zeroHideTimer) {
          ui.osd.classList.remove('visible');
        }
      }, 2400);
    }
  }

  function startZeroVolumeGracePeriod() {
    if (zeroHideTimer || state.isHiddenByZeroVol) return;
    if (!state.automationSettings.collapseOnZeroVolume) return;

    zeroHideStart = performance.now();
    const DURATION = 1500;

    if (ui.osdCountdownFill) {
      ui.osdCountdownFill.style.width = '100%';
    }

    const tick = () => {
      if (!zeroHideTimer) return;
      const elapsed = performance.now() - zeroHideStart;
      const pct = Math.max(0, 100 - (elapsed / DURATION) * 100);
      if (ui.osdCountdownFill) {
        ui.osdCountdownFill.style.width = `${pct}%`;
      }
      if (elapsed < DURATION) {
        zeroHideRaf = requestAnimationFrame(tick);
      }
    };

    zeroHideTimer = setTimeout(() => {
      zeroHideTimer = null;
      if (zeroHideRaf) {
        cancelAnimationFrame(zeroHideRaf);
        zeroHideRaf = null;
      }
      if (state.muted || state.volume!==0) return;
      state.isHiddenByZeroVol = true;
      bridgeSend({ type: 'volume_zero', volume: 0, muted: false });
      if (ui.osd) ui.osd.classList.remove('visible');
    }, DURATION);

    zeroHideRaf = requestAnimationFrame(tick);
  }

  // The player and the HTML video can reset independently. Never adopt a
  // full-scale reset as a new preference, even if the player API lags behind.
  let manualLevel=null;
  function safeLevel(){
    const limit=manualLevel??state.automationSettings.defaultVolume;
    return Math.min(limit,state.hasInitializedMediaState?(state.volume||state.lastNonZeroVolume):limit);
  }
  function limitElement(video){
    if(!video || writingAudio)return;
    const limit=safeLevel()/100;
    if(video.volume>limit){
      writingAudio=true;
      try{video.volume=limit;}finally{writingAudio=false;}
    }
  }
  function checkTrack(){
    let id='';
    try{id=getMoviePlayer()?.getVideoData?.()?.video_id;}catch{}
    if(!id)id=(location.hash+location.search).match(/[?&]v=([\w-]{11})/)?.[1];
    if(!id||id===state.lastVideoId)return;
    manualLevel=null;
    state.lastVideoId=id;
    state.lastVideoChangeAt=Date.now();
    state.lastNonZeroVolume=Math.min(state.lastNonZeroVolume,state.automationSettings.defaultVolume);
  }
  function protectPlayback(video){
    if(writingAudio)return;
    checkTrack();
    limitElement(video);
    const a=readCurrentAudioState();
    if(a.hasSource)handleObservedVolume(a.volume,a.muted,false);
  }
  let applyingDefaultVolume = false;
  function handleObservedVolume(vol, muted, isExplicitCommand) {
    // The media prototype hooks synchronously observe our own writes.
    if (applyingDefaultVolume || writingAudio) return;
    if (muted && vol===0) vol=state.volume || state.lastNonZeroVolume || state.automationSettings.defaultVolume;
    if (!state.hasInitializedMediaState && !isExplicitCommand) {
      if (!state.volumeReady || !readCurrentAudioState().hasSource) return;
      if (!state.isStandby && vol > 0) {
        vol = Math.min(vol,state.automationSettings.defaultVolume);
        applyingDefaultVolume = true;
        try { applyAudioToPlayer(vol, muted); }
        finally { applyingDefaultVolume = false; }
      }
    }
    if(!isExplicitCommand && vol>safeLevel()){
      muted=muted||state.muted;
      vol=safeLevel();
      applyAudioToPlayer(vol,muted);
    }
    const prevVol = state.volume;
    const prevMuted = state.muted;
    const changed = vol !== prevVol || muted !== prevMuted;

    state.volume = vol;
    state.muted = muted;

    if (muted) cancelZeroVolumeHide(false);
    if (!muted && vol > 0) {
      state.hasSeenNonZeroVolume = true;
      state.lastNonZeroVolume = vol;
      cancelZeroVolumeHide(true);

      const transitioningFromZero = prevMuted || prevVol === 0;
      const vid = getActiveMedia();
      const isActivelyPlayingAudio = Boolean(vid && !vid.paused && vid.readyState > 0);
      if ((state.isHiddenByZeroVol || state.isStandby) && (isExplicitCommand || transitioningFromZero || isActivelyPlayingAudio)) {
        state.isHiddenByZeroVol = false;
        state.isStandby = false;
        state.wakeCooldownUntil = Date.now() + 2000;
        if (state.pausedByStandby) {
          state.pausedByStandby = false;
          const mp = getMoviePlayer();
          if (mp && typeof mp.playVideo === 'function') {
            try { mp.playVideo(); } catch {}
          } else if (vid && vid.paused) {
            vid.play().catch(() => {});
          }
        }
        bridgeSend({ type: 'wake', volume: vol });
      }
    }

    if (!state.hasInitializedMediaState && !isExplicitCommand) {
      state.hasInitializedMediaState = true;
      if (!muted && vol > 0) {
        state.hasSeenNonZeroVolume = true;
        state.lastNonZeroVolume = vol;
      }
      lastReportedVol = vol;
      lastReportedMuted = muted;
      if (!state.isStandby && !muted && vol > 0) bridgeSend({ type: 'volume_change', volume: vol, muted });
      return;
    }
    state.hasInitializedMediaState = true;

    const atZero = vol === 0 && !muted;
    const onWatchPage = window.location.hash.includes('/watch');
    const pastCooldown = Date.now() > state.wakeCooldownUntil;
    const pastTransition = Date.now() - state.lastVideoChangeAt > 2000;
    const transitionedToZero = prevVol > 0 && atZero;
    const canPassiveHide = onWatchPage && pastCooldown && pastTransition && transitionedToZero;

    if (atZero && (isExplicitCommand || canPassiveHide)) {
      if (!state.isHiddenByZeroVol && state.automationSettings.collapseOnZeroVolume) {
        startZeroVolumeGracePeriod();
      }
    }

    if (changed || isExplicitCommand) {
      renderOsd(vol, muted, true);
    }

    if (vol !== lastReportedVol || muted !== lastReportedMuted) {
      lastReportedVol = vol;
      lastReportedMuted = muted;
      bridgeSend({ type: 'volume_change', volume: vol, muted });
    }
  }

  function showTopBar() {
    if (!mounted || !ui.topBar) return;
    ui.topBar.classList.add('visible');
    if (barHideTimer) clearTimeout(barHideTimer);
    if (!isBarHovered && !state.activeModal) {
      barHideTimer = setTimeout(() => {
        if (ui.topBar && !isBarHovered && !state.activeModal) {
          ui.topBar.classList.remove('visible');
        }
      }, 3500);
    }
  }

  function updateTopBarInfo() {
    if (!mounted || !ui.displayBtnLabel) return;
    const dispId = state.selectedDisplay ? state.selectedDisplay.id : 1;
    ui.displayBtnLabel.textContent = `Màn hình ${dispId}`;
    if (ui.updateDot) {
      ui.updateDot.style.display = state.updateInfo?.hasUpdate ? 'inline-block' : 'none';
    }
  }

  function openModal(kind) {
    state.activeModal = kind;
    showTopBar();
    renderModal();
  }

  function closeModal() {
    state.activeModal = null;
    state.testStatusText = '';
    renderModal();
    showTopBar();
  }

  function addPairingPanel(settings = false) {
    const panel = el('div','pair-pin-panel');
    const row = el('div','pair-pin-row');
    row.appendChild(el('strong','',settings?'Cho phép sửa cài đặt · 15 phút':'Ghép đôi iPhone'));
    const button = el('button','btn-primary pair-pin-button'+(settings?' settings-pin-button':''),settings?'Mã cài đặt':'Tạo PIN');
    button.type='button';
    row.appendChild(button);
    const output = el('div','pair-pin-output');
    output.setAttribute('role','status');
    panel.append(row,output,el('div','pair-pin-help',settings?'Nhập mã trong Máy tính → Cài đặt trên iPhone đã ghép đôi. Mã cho phép đổi tác vụ và PIN bảo trì.':'Nhập 6 số vào TV PC trên iPhone. Chỉ ghép đôi thiết bị bạn tin cậy.'));
    ui.modalCard.appendChild(panel);
  }

  function renderModal() {
    if (!mounted || !ui.modalBackdrop || !ui.modalCard) return;
    clearChildren(ui.modalCard);

    if (!state.activeModal) {
      ui.modalBackdrop.classList.remove('open');
      return;
    }

    ui.modalBackdrop.classList.add('open');

    const closeBtn = el('button', 'modal-close', '✕');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeModal);
    ui.modalCard.appendChild(closeBtn);

    if (state.activeModal === 'pin') {
      ui.modalCard.appendChild(el('h2', 'modal-title', 'PIN ghép đôi iPhone'));
      addPairingPanel();
      addPairingPanel(true);
      return;
    }
    if (state.activeModal === 'display') {
      ui.modalCard.appendChild(el('h2', 'modal-title', '🖥️ Chọn Màn Hình Hiển Thị'));
      ui.modalCard.appendChild(el('p', 'modal-desc', 'Chọn màn hình/TV để hiển thị cửa sổ YouTube TV. Lựa chọn được lưu tự động cho lần mở sau.'));

      const list = el('div', 'modal-list');
      const displays = Array.isArray(state.displays) ? state.displays : [];
      if (displays.length === 0) {
        list.appendChild(el('div', 'empty-note', 'Đang tải danh sách màn hình...'));
      } else {
        for (const d of displays) {
          const isSelected = state.selectedDisplay && state.selectedDisplay.deviceName === d.deviceName;
          const btn = el('button', 'list-item' + (isSelected ? ' selected' : ''));
          btn.type = 'button';
          const left = el('div', 'list-item-left');
          left.appendChild(el('div', 'list-item-title', `Màn hình ${d.id} (${d.primary ? 'Màn hình chính' : 'Màn hình phụ / TV'})`));
          left.appendChild(el('div', 'list-item-sub', `${d.width}×${d.height} · Vị trí (${d.x}, ${d.y})`));
          btn.appendChild(left);
          btn.appendChild(el('span', 'badge' + (isSelected ? ' badge-active' : ''), isSelected ? '✓ Đang chọn' : 'Chọn'));
          btn.addEventListener('click', () => {
            bridgeSend({ type: 'select_display', deviceName: d.deviceName, id: d.id });
            closeModal();
          });
          list.appendChild(btn);
        }
      }
      ui.modalCard.appendChild(list);
      return;
    }

    if (state.activeModal === 'qr') {
      ui.modalCard.appendChild(el('h2', 'modal-title', '📱 QR Remote'));
      addPairingPanel();
      ui.modalCard.appendChild(el('p', 'modal-desc', 'Đã mở remote trên iPhone? Chỉ cần tạo PIN ở trên. Nếu chưa, hãy quét QR hoặc mở địa chỉ bên dưới.'));

      const setup=el('button','btn-secondary','Thiết lập HTTPS và PIN cho iPhone');
      const address='http://127.0.0.1:'+state.port+'/setup-iphone';
      setup.onclick=()=>{
        window.open(address,'_blank','noopener,noreferrer');
        setup.textContent='Nếu chưa mở, vào '+address+' trên PC';
      };
      ui.modalCard.appendChild(setup);
      const qrBox = el('div', 'qr-wrap');
      if (state.qrDataUrl) {
        const img = document.createElement('img');
        img.src = state.qrDataUrl;
        img.alt = 'QR Remote';
        img.className = 'qr-img';
        qrBox.appendChild(img);
      } else {
        qrBox.appendChild(el('div', 'empty-note', 'Đang tạo mã QR...'));
      }
      ui.modalCard.appendChild(qrBox);

      const urlBox = el('div', 'url-box', state.remoteUrl || `http://${state.localIp}:${state.port}/remote`);
      ui.modalCard.appendChild(urlBox);

      const tip = el('div', 'tip-box');
      tip.appendChild(el('div', 'tip-title', '💡 Lấy mã TV 12 số chính chủ của Google:'));
      tip.appendChild(el('div', 'tip-text', 'Trong giao diện YouTube TV bên dưới, chọn Cài đặt (bánh răng) ➔ Liên kết bằng mã TV để lấy mã 12 số ghép đôi trực tiếp với iPhone/Android.'));
      ui.modalCard.appendChild(tip);
      return;
    }

    if (state.activeModal === 'settings') {
      ui.modalCard.appendChild(el('h2', 'modal-title', '⚙️ Cài đặt TV PC'));
      addPairingPanel(true);
      addPairingPanel();
      ui.modalCard.appendChild(el('p', 'modal-desc', 'Tự động thu nhỏ TV khi âm lượng giảm về 0% (sau 1.5s an toàn) và chạy ứng dụng/script Windows tùy chọn.'));

      const draft = {
        ...state.automationSettings,
        pauseOnHide: state.automationSettings.pauseOnHide !== false,
        customDeviceName: state.deviceName || ''
      };

      const original = {...draft};
      const form = el('div', 'settings-form');

      const attachInputGuards = (inputEl) => {
        for (const evtName of ['keydown', 'keyup', 'keypress', 'mousedown', 'paste', 'copy', 'cut']) {
          inputEl.addEventListener(evtName, (e) => {
            e.stopPropagation();
          });
        }
      };

      const noticeBox = el('div', 'notice-box' + (state.testStatusError ? ' err' : ''), state.testStatusText || '');
      noticeBox.style.display = state.testStatusText ? 'block' : 'none';
      // Insert notice right before form (replace earlier static notice if any)
      ui.settingsNotice = noticeBox;
      ui.modalCard.appendChild(noticeBox);

      const section = el('div','settings-sec');
      const label = el('label','field-label');
      const level = el('input');
      level.type = 'range';
      level.min = '1';
      level.max = '100';
      level.value = draft.defaultVolume;
      level.style.cssText = 'width:100%;height:36px;accent-color:#e11d48';
      level.id = 'default-volume';
      label.htmlFor = level.id;
      level.oninput = () => {
        draft.defaultVolume = Number(level.value);
        label.textContent = 'Âm lượng mặc định khi mở TV và đổi video · ' + level.value + '%';
      };
      level.oninput();
      attachInputGuards(level);
      section.append(label,level);
      form.appendChild(section);

      // Custom TV Device Name section
      const secName = el('div', 'settings-sec');
      secName.appendChild(el('label', 'field-label', '📺 Tên thiết bị TV hiển thị trên điện thoại:'));
      const inputName = document.createElement('input');
      inputName.type = 'text';
      inputName.className = 'text-input';
      inputName.placeholder = 'VD: Youtube TV (Phòng Khách)';
      inputName.value = draft.customDeviceName || '';
      attachInputGuards(inputName);
      inputName.addEventListener('input', () => { draft.customDeviceName = inputName.value; });
      secName.appendChild(inputName);
      secName.appendChild(el('div', 'list-item-sub', 'Đổi tên sẽ tự tải lại YouTube TV để đồng bộ tên mới.'));
      form.appendChild(secName);

      // Zero volume section
      const sec1 = el('div', 'settings-sec');
      sec1.appendChild(el('label', 'field-label', 'Khi kéo âm lượng về 0% (ẩn TV)'));
      const row1 = el('div', 'input-row');
      const inputZero = document.createElement('input');
      inputZero.type = 'text';
      inputZero.readOnly=true;
      inputZero.className = 'text-input';
      inputZero.placeholder = 'VD: notepad.exe hoặc C:\\Scripts\\hide.bat';
      const bindTask=(input,key)=>{
        const name=draft.taskNames?.[draft[key]];
        if (name) input.placeholder='Tác vụ · '+name;
        else input.value=draft[key]||'';
      };
      bindTask(inputZero,'onZeroVolume');
      attachInputGuards(inputZero);
      inputZero.addEventListener('input', () => { draft.onZeroVolume = inputZero.value; });
      const browseZeroBtn = el('button', 'btn-secondary', '📁 Chọn...');
      browseZeroBtn.type = 'button';
      browseZeroBtn.addEventListener('click', () => {
        bridgeSend({ type: 'browse_automation_file', target: 'zero_volume' });
      });
      const testZeroBtn = el('button', 'btn-secondary', 'Chạy thử');
      testZeroBtn.type = 'button';
      testZeroBtn.addEventListener('click', () => {
        if (!draft.onZeroVolume.trim()) return;
        bridgeSend({ type: 'test_automation', trigger: 'zero_volume', command: draft.onZeroVolume.trim() });
      });
      const clearZero=el('button','bar-btn','Bỏ');
      clearZero.onclick=()=>{inputZero.value=draft.onZeroVolume='';inputZero.placeholder='Không chạy';};
      row1.append(inputZero,clearZero);
      row1.appendChild(browseZeroBtn);
      row1.appendChild(testZeroBtn);
      sec1.appendChild(row1);

      const chkLabel1 = el('label', 'chk-row');
      const chk1 = document.createElement('input');
      chk1.type = 'checkbox';
      chk1.checked = draft.collapseOnZeroVolume !== false;
      chk1.addEventListener('change', () => { draft.collapseOnZeroVolume = chk1.checked; });
      chkLabel1.appendChild(chk1);
      chkLabel1.appendChild(el('span', '', 'Tự động ẩn (thu nhỏ) cửa sổ TV khi kéo âm lượng về 0%'));
      sec1.appendChild(chkLabel1);

      const chkLabelPause = el('label', 'chk-row');
      const chkPause = document.createElement('input');
      chkPause.type = 'checkbox';
      chkPause.checked = draft.pauseOnHide !== false;
      chkPause.addEventListener('change', () => { draft.pauseOnHide = chkPause.checked; });
      chkLabelPause.appendChild(chkPause);
      chkLabelPause.appendChild(el('span', '', 'Tạm dừng video khi ẩn TV (tắt để nút âm lượng cứng iPhone luôn bám TV)'));
      sec1.appendChild(chkLabelPause);
      form.appendChild(sec1);

      // Wake section
      const sec2 = el('div', 'settings-sec');
      sec2.appendChild(el('label', 'field-label', '🔊 Khi tăng âm lượng > 0% / Đánh thức TV:'));
      const row2 = el('div', 'input-row');
      const inputWake = document.createElement('input');
      inputWake.type = 'text';
      inputWake.readOnly=true;
      inputWake.className = 'text-input';
      inputWake.placeholder = 'VD: C:\\Scripts\\wake.bat (có thể để trống)';
      bindTask(inputWake,'onWake');
      attachInputGuards(inputWake);
      inputWake.addEventListener('input', () => { draft.onWake = inputWake.value; });
      const browseWakeBtn = el('button', 'btn-secondary', '📁 Chọn...');
      browseWakeBtn.type = 'button';
      browseWakeBtn.addEventListener('click', () => {
        bridgeSend({ type: 'browse_automation_file', target: 'wake' });
      });
      const testWakeBtn = el('button', 'btn-secondary', 'Chạy thử');
      testWakeBtn.type = 'button';
      testWakeBtn.addEventListener('click', () => {
        if (!draft.onWake.trim()) return;
        bridgeSend({ type: 'test_automation', trigger: 'wake', command: draft.onWake.trim() });
      });
      const clearWake=el('button','bar-btn','Bỏ');
      clearWake.onclick=()=>{inputWake.value=draft.onWake='';inputWake.placeholder='Không chạy';};
      row2.append(inputWake,clearWake);
      row2.appendChild(browseWakeBtn);
      row2.appendChild(testWakeBtn);
      sec2.appendChild(row2);

      ui.settingsDraft = draft;
      ui.settingsInputs = {
        zero_volume: inputZero,
        wake: inputWake
      };

      const chkLabel2 = el('label', 'chk-row');
      const chk2 = document.createElement('input');
      chk2.type = 'checkbox';
      chk2.checked = draft.restoreOnWake !== false;
      chk2.addEventListener('change', () => { draft.restoreOnWake = chk2.checked; });
      chkLabel2.appendChild(chk2);
      chkLabel2.appendChild(el('span', '', 'Tự động bung toàn màn hình TV khi tăng âm lượng / Cast mới'));
      sec2.appendChild(chkLabel2);
      form.appendChild(sec2);

      ui.modalCard.appendChild(form);

      const footer = el('div', 'modal-footer');
      const cancelBtn = el('button', 'btn-secondary', 'Đóng');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', closeModal);
      const saveBtn = el('button', 'btn-primary', 'Lưu cấu hình');
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', () => {
        const nextSettings = {
          defaultVolume: draft.defaultVolume,
          onZeroVolume: draft.onZeroVolume.trim(),
          onWake: draft.onWake.trim(),
          collapseOnZeroVolume: Boolean(draft.collapseOnZeroVolume),
          restoreOnWake: Boolean(draft.restoreOnWake),
          pauseOnHide: Boolean(draft.pauseOnHide)
        };
        const nextName = draft.customDeviceName.trim();
        const changed=Object.fromEntries(Object.entries(nextSettings).filter(([key,value])=>original[key]!==value));
        state.automationSettings={...state.automationSettings,...changed};
        bridgeSend({ type:'save_automation', settings:changed, customDeviceName:nextName===original.customDeviceName?undefined:nextName });
        closeModal();
      });
      footer.appendChild(cancelBtn);
      footer.appendChild(saveBtn);
      ui.modalCard.appendChild(footer);
      return;
    }

    if (state.activeModal === 'update') {
      const u = state.updateInfo || {};
      ui.modalCard.appendChild(el('h2', 'modal-title', '🔄 TV PC v1.20.0 · Cập nhật từ GitHub'));
      ui.modalCard.appendChild(el('p', 'modal-desc', 'Bản Git cập nhật từ nhánh main. Với bộ cài Windows hoặc ZIP portable, tải bản mới từ trang GitHub Releases của dự án.'));

      const grid = el('div', 'commit-grid');
      const boxCur = el('div', 'commit-box');
      boxCur.appendChild(el('div', 'commit-label', 'Phiên bản hiện tại (HEAD)'));
      boxCur.appendChild(el('div', 'commit-val', u.currentCommit || '—'));
      const boxLatest = el('div', 'commit-box');
      boxLatest.appendChild(el('div', 'commit-label', 'Mới nhất trên GitHub (origin/main)'));
      const latestText = u.latestCommit
        ? (u.commitsBehind > 0 ? `${u.latestCommit} (+${u.commitsBehind} mới)` : `${u.latestCommit} (Mới nhất)`)
        : '—';
      boxLatest.appendChild(el('div', 'commit-val' + (u.hasUpdate ? ' accent' : ''), latestText));
      grid.appendChild(boxCur);
      grid.appendChild(boxLatest);
      ui.modalCard.appendChild(grid);

      if (u.error) {
        ui.modalCard.appendChild(el('div', 'notice-box err', u.error));
      } else if (u.statusMessage) {
        ui.modalCard.appendChild(el('div', 'notice-box', u.statusMessage));
      }

      if (u.isDirty) {
        const warn = el('div', 'warn-box');
        warn.appendChild(el('div', 'warn-title', '⚠️ Phát hiện thay đổi cục bộ chưa commit'));
        warn.appendChild(el('div', 'warn-text', 'Khi bấm cập nhật, ứng dụng sẽ sao lưu an toàn các file sau vào git stash trước khi tải bản mới (không làm mất code của bạn):'));
        const list = el('ul', 'changelog-list');
        const files = Array.isArray(u.dirtyFiles) ? u.dirtyFiles.slice(0, 5) : [];
        for (const f of files) {
          list.appendChild(el('li', '', f));
        }
        if (Array.isArray(u.dirtyFiles) && u.dirtyFiles.length > 5) {
          list.appendChild(el('li', '', `... và ${u.dirtyFiles.length - 5} file khác`));
        }
        warn.appendChild(list);
        ui.modalCard.appendChild(warn);
      }

      if (Array.isArray(u.changelog) && u.changelog.length > 0) {
        const clWrap = el('div', 'settings-sec');
        clWrap.appendChild(el('div', 'field-label', '📋 Các thay đổi sắp được cập nhật:'));
        const clList = el('ul', 'changelog-list');
        for (const line of u.changelog) {
          clList.appendChild(el('li', '', line));
        }
        clWrap.appendChild(clList);
        ui.modalCard.appendChild(clWrap);
      }

      const footer = el('div', 'modal-footer');
      const closeBtn2 = el('button', 'btn-secondary', 'Đóng');
      closeBtn2.type = 'button';
      closeBtn2.addEventListener('click', closeModal);

      const recheckBtn = el('button', 'btn-secondary', u.checking ? 'Đang kiểm tra...' : 'Kiểm tra lại');
      recheckBtn.type = 'button';
      recheckBtn.disabled = Boolean(u.checking || u.updating);
      recheckBtn.addEventListener('click', () => {
        bridgeSend({ type: 'check_update' });
      });

      const applyLabel = u.updating
        ? 'Đang cập nhật...'
        : (u.isDirty ? 'Cất thay đổi & Cập nhật' : 'Cập nhật & Khởi động lại');
      const applyBtn = el('button', 'btn-primary', applyLabel);
      applyBtn.type = 'button';
      applyBtn.disabled = Boolean(u.checking || u.updating || !u.hasUpdate || !u.canAutoUpdate);
      applyBtn.addEventListener('click', () => {
        bridgeSend({ type: 'apply_update', forceStash: Boolean(u.isDirty) });
      });

      footer.appendChild(closeBtn2);
      footer.appendChild(recheckBtn);
      footer.appendChild(applyBtn);
      ui.modalCard.appendChild(footer);
    }
  }

  function buildStyles() {
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        color: #f8fafc;
      }
      * { box-sizing: border-box; }
      .root-wrap {
        position: fixed;
        inset: 0;
        pointer-events: none;
        user-select: none;
      }
      /* Top-right floating bar (auto-hides) */
      .top-bar {
        max-width: calc(100vw - 56px);
        flex-wrap: wrap;
        position: fixed;
        top: 16px;
        right: 16px;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 16px;
        background: rgba(10, 13, 22, 0.84);
        backdrop-filter: blur(14px);
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
        pointer-events: auto;
        opacity: 0;
        transform: translateY(-8px);
        transition: opacity 0.25s ease, transform 0.25s ease;
      }
      .top-bar.visible {
        opacity: 1;
        transform: translateY(0);
      }
      .bar-btn {
        appearance: none;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(30, 41, 59, 0.72);
        color: #f1f5f9;
        padding: 7px 12px;
        border-radius: 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: background 0.15s ease, transform 0.12s ease, border-color 0.15s ease;
      }
      .bar-btn:hover {
        background: rgba(51, 65, 85, 0.95);
        border-color: rgba(255, 255, 255, 0.28);
      }
      .bar-btn:active { transform: scale(0.95); }
      .bar-btn.standby {
        color: #fcd34d;
        border-color: rgba(251, 191, 36, 0.35);
      }
      .bar-btn.quit {
        background: rgba(220, 38, 38, 0.88);
        border-color: rgba(248, 113, 113, 0.5);
        color: #ffffff;
      }
      .bar-btn.quit:hover {
        background: rgba(239, 68, 68, 1);
      }

      /* Large TV-Grade Volume OSD */
      .osd {
        position: fixed;
        left: 50%;
        bottom: 9%;
        transform: translate(-50%, 18px) scale(0.94);
        min-width: 390px;
        max-width: 520px;
        padding: 20px 28px;
        border-radius: 26px;
        background: rgba(9, 12, 20, 0.92);
        backdrop-filter: blur(20px);
        border: 2px solid rgba(255, 255, 255, 0.18);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.75);
        display: flex;
        flex-direction: column;
        gap: 12px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.22s ease, transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.2s ease;
      }
      .osd.visible {
        opacity: 1;
        transform: translate(-50%, 0) scale(1);
      }
      .osd.visible.pop {
        transform: translate(-50%, 0) scale(1.06);
      }
      .osd.visible.low-mode {
        border-color: rgba(245, 158, 11, 0.75);
        box-shadow: 0 24px 60px rgba(245, 158, 11, 0.22);
      }
      .osd.visible.muted-mode {
        border-color: rgba(239, 68, 68, 0.75);
      }
      .osd.visible.zero-mode {
        transform: translate(-50%, 0) scale(1.12);
        border-color: rgba(239, 68, 68, 0.95);
        box-shadow: 0 28px 72px rgba(239, 68, 68, 0.35);
      }
      .osd-row {
        display: flex;
        align-items: center;
        gap: 20px;
      }
      .osd-icon {
        width: 64px;
        height: 64px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #34d399;
        flex-shrink: 0;
        transition: transform 0.2s ease, color 0.2s ease;
      }
      .osd.low-mode .osd-icon { color: #fbbf24; }
      .osd.muted-mode .osd-icon,
      .osd.zero-mode .osd-icon {
        color: #f87171;
        transform: scale(1.08);
      }
      .osd-main {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .osd-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 14px;
      }
      .osd-value {
        font-family: 'Cascadia Mono', 'Consolas', monospace;
        font-size: 44px;
        font-weight: 800;
        line-height: 1;
        letter-spacing: -0.02em;
        color: #ffffff;
      }
      .osd-sub {
        font-size: 14px;
        font-weight: 600;
        color: #94a3b8;
        white-space: nowrap;
      }
      .osd-sub.warn { color: #fbbf24; }
      .osd-sub.danger { color: #f87171; font-weight: 700; }
      .osd-sub.ok { color: #34d399; font-weight: 700; }
      .osd-bar-track {
        width: 100%;
        height: 14px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.14);
        overflow: hidden;
      }
      .osd-bar-fill {
        height: 100%;
        width: 30%;
        border-radius: 999px;
        background: linear-gradient(90deg, #10b981, #34d399);
        transition: width 0.12s ease-out;
      }
      .osd.low-mode .osd-bar-fill {
        background: linear-gradient(90deg, #d97706, #fbbf24);
      }
      .osd.muted-mode .osd-bar-fill,
      .osd.zero-mode .osd-bar-fill {
        background: #ef4444;
      }
      .osd-countdown-track {
        display: none;
        width: 100%;
        height: 6px;
        border-radius: 999px;
        background: rgba(239, 68, 68, 0.2);
        overflow: hidden;
      }
      .osd-countdown-track.active { display: block; }
      .osd-countdown-fill {
        height: 100%;
        width: 100%;
        background: linear-gradient(90deg, #ef4444, #f59e0b);
      }

      /* Modals */
      .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.78);
        backdrop-filter: blur(8px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 20px;
        pointer-events: auto;
      }
      .modal-backdrop.open { display: flex; }
      .modal-card {
        position: relative;
        max-height: calc(100vh - 40px);
        overflow-y: auto;
        width: 100%;
        max-width: 540px;
        background: #0f1422;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 24px;
        padding: 24px;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.85);
        color: #f1f5f9;
        user-select: text;
        -webkit-user-select: text;
      }
      .modal-close {
        position: absolute;
        top: 16px;
        right: 16px;
        width: 32px;
        height: 32px;
        border-radius: 999px;
        border: 0;
        background: #1e293b;
        color: #cbd5e1;
        cursor: pointer;
        font-size: 14px;
      }
      .modal-close:hover { background: #334155; color: #fff; }
      .modal-title {
        margin: 0 0 8px;
        font-size: 17px;
        font-weight: 700;
        color: #fff;
        padding-right: 32px;
      }
      .modal-desc {
        margin: 0 0 16px;
        font-size: 13px;
        line-height: 1.5;
        color: #94a3b8;
      }
      .modal-list { display: flex; flex-direction: column; gap: 10px; }
      .list-item {
        width: 100%;
        padding: 14px 16px;
        border-radius: 16px;
        border: 1px solid #1e293b;
        background: #090d16;
        color: #e2e8f0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        text-align: left;
        cursor: pointer;
      }
      .list-item:hover { background: #161e31; }
      .list-item.selected {
        border-color: #10b981;
        background: rgba(6, 78, 59, 0.35);
      }
      .list-item-title { font-size: 14px; font-weight: 700; }
      .list-item-sub { font-size: 12px; color: #94a3b8; margin-top: 3px; font-family: monospace; }
      .badge {
        padding: 5px 10px;
        border-radius: 10px;
        background: #1e293b;
        font-size: 12px;
        font-weight: 700;
      }
      .badge-active { background: #10b981; color: #022c22; }
      .pair-pin-panel { background:#18263e; border:1px solid #354b6e; border-radius:16px; padding:14px; margin:14px 0; }
      .pair-pin-row { display:flex; gap:10px; align-items:center; justify-content:space-between; font-size:17px; }
      .pair-pin-panel .pair-pin-button { font-size:16px; min-height:46px; min-width:118px; }
      .pair-pin-output { text-align:center; color:#8de8ca; font-size:15px; font-variant-numeric:tabular-nums; }
      .pair-pin-help { color:#c4d2e7; font-size:13px; margin-top:8px; line-height:1.45; }
      .qr-wrap {
        display: flex;
        justify-content: center;
        margin: 12px 0;
      }
      .qr-img {
        width: 210px;
        height: 210px;
        border-radius: 16px;
        background: #fff;
        padding: 10px;
      }
      .url-box {
        background: #090d16;
        border: 1px solid #1e293b;
        border-radius: 12px;
        padding: 10px 12px;
        text-align: center;
        font-family: monospace;
        font-size: 13px;
        color: #34d399;
        user-select: text;
      }
      .tip-box {
        margin-top: 14px;
        padding: 12px 14px;
        border-radius: 14px;
        background: rgba(239, 68, 68, 0.12);
        border: 1px solid rgba(239, 68, 68, 0.32);
      }
      .tip-title { font-size: 12px; font-weight: 700; color: #fca5a5; margin-bottom: 4px; }
      .tip-text { font-size: 12px; color: #cbd5e1; line-height: 1.45; }
      .settings-form { display: flex; flex-direction: column; gap: 14px; }
      .settings-sec {
        padding: 14px;
        border-radius: 16px;
        background: #090d16;
        border: 1px solid #1e293b;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .field-label { font-size: 12px; font-weight: 700; color: #cbd5e1; }
      .input-row { display: flex; gap: 8px; }
      .text-input {
        flex: 1;
        min-width: 0;
        padding: 9px 12px;
        border-radius: 10px;
        border: 1px solid #334155;
        background: #020617;
        color: #fff;
        font-size: 12px;
        font-family: monospace;
        user-select: text;
        -webkit-user-select: text;
        pointer-events: auto;
        cursor: text;
      }
      .chk-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        color: #cbd5e1;
        cursor: pointer;
      }
      .modal-footer {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 18px;
      }
      .btn-primary {
        padding: 9px 16px;
        border-radius: 10px;
        border: 0;
        background: #2563eb;
        color: #fff;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .btn-primary:hover { background: #3b82f6; }
      .btn-primary:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .btn-secondary {
        padding: 9px 14px;
        border-radius: 10px;
        border: 1px solid #334155;
        background: #1e293b;
        color: #e2e8f0;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn-secondary:hover { background: #334155; }
      .btn-secondary:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .update-dot {
        display: none;
        width: 8px;
        height: 8px;
        border-radius: 999px;
        background: #10b981;
        box-shadow: 0 0 8px rgba(16, 185, 129, 0.9);
      }
      .commit-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin-bottom: 12px;
      }
      .commit-box {
        padding: 10px 12px;
        border-radius: 12px;
        background: #090d16;
        border: 1px solid #1e293b;
      }
      .commit-label { font-size: 11px; color: #94a3b8; margin-bottom: 4px; }
      .commit-val { font-family: monospace; font-size: 13px; font-weight: 700; color: #f8fafc; }
      .commit-val.accent { color: #34d399; }
      .warn-box {
        margin-bottom: 12px;
        padding: 12px;
        border-radius: 12px;
        background: rgba(245, 158, 11, 0.14);
        border: 1px solid rgba(245, 158, 11, 0.45);
        color: #fde68a;
      }
      .warn-title { font-size: 12px; font-weight: 700; margin-bottom: 4px; }
      .warn-text { font-size: 12px; line-height: 1.45; margin-bottom: 6px; color: #fef3c7; }
      .changelog-list {
        margin: 0;
        padding-left: 18px;
        font-family: monospace;
        font-size: 11px;
        line-height: 1.55;
        color: #cbd5e1;
      }
      .notice-box {
        margin-bottom: 12px;
        padding: 10px 12px;
        border-radius: 12px;
        background: rgba(16, 185, 129, 0.16);
        border: 1px solid rgba(16, 185, 129, 0.45);
        color: #6ee7b7;
        font-size: 12px;
      }
      .notice-box.err {
        background: rgba(239, 68, 68, 0.16);
        border-color: rgba(239, 68, 68, 0.45);
        color: #fca5a5;
      }
      .empty-note { text-align: center; color: #94a3b8; font-size: 13px; padding: 16px; }
    `;
    return style;
  }

  function mountOverlay() {
    if (mounted || !document.body) return;
    const existing = document.getElementById('yt-tv-receiver-overlay-root');
    if (existing) existing.remove();

    rootHost = document.createElement('div');
    rootHost.id = 'yt-tv-receiver-overlay-root';
    rootHost.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    shadow = rootHost.attachShadow({ mode: 'open' });

    shadow.appendChild(buildStyles());

    const wrap = el('div', 'root-wrap');

    // Floating Top-Right Bar
    const topBar = el('div', 'top-bar');
    topBar.addEventListener('mouseenter', () => {
      isBarHovered = true;
      showTopBar();
    });
    topBar.addEventListener('mouseleave', () => {
      isBarHovered = false;
      showTopBar();
    });

    const displayBtn = el('button', 'bar-btn');
    displayBtn.type = 'button';
    const displayLabel = el('span', '', '🖥️ Màn hình 1');
    displayBtn.appendChild(displayLabel);
    displayBtn.addEventListener('click', () => openModal('display'));

    const qrBtn = el('button', 'bar-btn', '📱 QR Remote');
    qrBtn.type = 'button';
    qrBtn.addEventListener('click', () => openModal('qr'));

    const settingsBtn = el('button', 'bar-btn', '⚙️ Cài đặt');
    settingsBtn.type = 'button';
    settingsBtn.addEventListener('click', () => openModal('settings'));

    const updateBtn = el('button', 'bar-btn');
    updateBtn.type = 'button';
    updateBtn.appendChild(el('span', '', '🔄 Cập nhật'));
    const updateDot = el('span', 'update-dot');
    updateBtn.appendChild(updateDot);
    updateBtn.addEventListener('click', () => {
      openModal('update');
      bridgeSend({ type: 'check_update' });
    });

    const standbyBtn = el('button', 'bar-btn standby', '🌙 Ẩn TV');
    standbyBtn.type = 'button';
    standbyBtn.addEventListener('click', () => {
      bridgeSend({ type: 'standby' });
    });

    const quitBtn = el('button', 'bar-btn quit', '⏻ Tắt TV');
    quitBtn.type = 'button';
    quitBtn.addEventListener('click', () => {
      bridgeSend({ type: 'quit' });
    });

    topBar.appendChild(displayBtn);
    topBar.appendChild(qrBtn);
    const pinBtn = el('button', 'bar-btn pin-shortcut', '🔑 PIN');
    pinBtn.type = 'button';
    pinBtn.addEventListener('click', () => openModal('pin'));
    topBar.appendChild(pinBtn);
    topBar.appendChild(settingsBtn);
    topBar.appendChild(updateBtn);
    topBar.appendChild(standbyBtn);
    topBar.appendChild(quitBtn);

    // Volume OSD
    const osd = el('div', 'osd');
    const osdRow = el('div', 'osd-row');
    const osdIcon = el('div', 'osd-icon');
    const osdMain = el('div', 'osd-main');
    const osdHead = el('div', 'osd-head');
    const osdValue = el('div', 'osd-value', '30%');
    const osdSub = el('div', 'osd-sub', 'Âm lượng TV');
    osdHead.appendChild(osdValue);
    osdHead.appendChild(osdSub);

    const osdBarTrack = el('div', 'osd-bar-track');
    const osdBarFill = el('div', 'osd-bar-fill');
    osdBarTrack.appendChild(osdBarFill);

    osdMain.appendChild(osdHead);
    osdMain.appendChild(osdBarTrack);
    osdRow.appendChild(osdIcon);
    osdRow.appendChild(osdMain);
    osd.appendChild(osdRow);

    const osdCountdownTrack = el('div', 'osd-countdown-track');
    const osdCountdownFill = el('div', 'osd-countdown-fill');
    osdCountdownTrack.appendChild(osdCountdownFill);
    osd.appendChild(osdCountdownTrack);

    // Modal container
    const modalBackdrop = el('div', 'modal-backdrop');
    modalBackdrop.addEventListener('click', (e) => {
      if (e.target === modalBackdrop) closeModal();
    });
    const modalCard = el('div', 'modal-card');
    for (const evtName of ['keydown', 'keyup', 'keypress', 'mousedown']) {
      modalCard.addEventListener(evtName, (e) => {
        e.stopPropagation();
      });
    }
    modalBackdrop.appendChild(modalCard);

    wrap.appendChild(topBar);
    wrap.appendChild(osd);
    wrap.appendChild(modalBackdrop);
    shadow.appendChild(wrap);
    document.body.appendChild(rootHost);

    ui = {
      topBar,
      displayBtnLabel: displayLabel,
      updateDot,
      osd,
      osdIcon,
      osdValue,
      osdSub,
      osdBarFill,
      osdCountdownTrack,
      osdCountdownFill,
      modalBackdrop,
      modalCard
    };

    mounted = true;
    updateTopBarInfo();
    showTopBar();
  }

  function ensureMountedLoop() {
    if (document.body) {
      mountOverlay();
    } else {
      window.addEventListener('DOMContentLoaded', mountOverlay, { once: true });
      setTimeout(ensureMountedLoop, 150);
    }
  }

  function hookMediaPrototypes() {
    try {
      const volDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
      if (volDesc && volDesc.set && volDesc.get) {
        Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
          configurable: true,
          enumerable: volDesc.enumerable,
          get() { return volDesc.get.call(this); },
          set(val) {
            if(!writingAudio && this instanceof HTMLVideoElement)checkTrack();
            if(!writingAudio && this instanceof HTMLVideoElement && Number(val)>safeLevel()/100 && Number(val)<=1){
              val=safeLevel()/100;
            }
            volDesc.set.call(this, val);
            const a = readCurrentAudioState();
            handleObservedVolume(a.volume, a.muted, false);
          }
        });
      }
      const muteDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'muted');
      if (muteDesc && muteDesc.set && muteDesc.get) {
        Object.defineProperty(HTMLMediaElement.prototype, 'muted', {
          configurable: true,
          enumerable: muteDesc.enumerable,
          get() { return muteDesc.get.call(this); },
          set(val) {
            muteDesc.set.call(this, val);
            const a = readCurrentAudioState();
            handleObservedVolume(a.volume, a.muted, false);
          }
        });
      }
    } catch {}

    for(const event of ['loadstart','loadedmetadata','play']){
      document.addEventListener(event,e=>{
        if(e.target instanceof HTMLVideoElement)protectPlayback(e.target);
      },true);
    }
    document.addEventListener('volumechange', e => {
      if(e.target instanceof HTMLVideoElement)limitElement(e.target);
      const a = readCurrentAudioState();
      handleObservedVolume(a.volume, a.muted, false);
    }, true);

    document.addEventListener('playing', e => {
      protectPlayback(e.target);
      const a = readCurrentAudioState();
      if ((state.isHiddenByZeroVol || state.isStandby) && window.location.hash.includes('/watch')) {
        if (a.muted || a.volume <= 0) {
          const restoreVol = state.lastNonZeroVolume > 0 ? state.lastNonZeroVolume : state.automationSettings.defaultVolume;
          applyAudioToPlayer(restoreVol, false);
          state.volume = restoreVol;
          state.muted = false;
        } else {
          state.lastNonZeroVolume = a.volume;
        }
        state.isHiddenByZeroVol = false;
        state.isStandby = false;
        state.pausedByStandby = false;
        state.wakeCooldownUntil = Date.now() + 2000;
        bridgeSend({ type: 'wake', volume: state.volume });
        renderOsd(state.volume, false, true);
      }
      reportVideoMetadata();
    }, true);

    document.addEventListener('pause', reportVideoMetadata, true);
  }

  function visibleClips(){
    const clips=new Map();
    for(const node of document.querySelectorAll('a[href*="watch"],[data-video-id],img[src*="/vi"],[style*="ytimg.com/vi"]')){
      if(!node.getClientRects().length)continue;
      const url=node.href||node.currentSrc||node.src||node.style.backgroundImage||'';
      const id=node.dataset.videoId||url.match(/(?:[?&]v=|\/vi(?:_webp)?\/)([\w-]{11})(?![\w-])/)?.[1];
      if(!id||clips.has(id)||!/^[\w-]{11}$/.test(id))continue;
      const tile=node.closest('ytlr-tile-renderer,ytlr-video-renderer,ytlr-compact-video-renderer,[role="option"],[role="listitem"],[data-video-id],a[href*="watch"]')||node.parentElement;
      const title=tile?.querySelector('[class*="title"],[id="video-title"]')?.textContent||
        tile?.getAttribute('aria-label')||node.alt||tile?.innerText||node.title;
      clips.set(id,{id,title:(title||'').trim().split('\n')[0].slice(0,140)});
      if(clips.size>=24)break;
    }
    return Array.from(clips.values());
  }
  let libraryAt=0;
  function reportVideoMetadata(force = false) {
    const vid = getActiveMedia();
    const mp = getMoviePlayer();
    let videoId = '';
    let title = document.title ? document.title.replace(/ - YouTube$/i, '').trim() : 'YouTube TV';
    let isPlaying = Boolean(vid && !vid.paused);

    try {
      if (mp && typeof mp.getVideoData === 'function') {
        const vd = mp.getVideoData();
        if (vd?.video_id) videoId = vd.video_id;
        if (vd?.title) title = vd.title;
      }
    } catch {}

    if (!videoId) {
      const m = (window.location.hash + window.location.search).match(/[?&]v=([\w-]{11})/);
      if (m && m[1]) videoId = m[1];
    }

    const metaKey = `${videoId}|${title}|${isPlaying}`;
    if(force || metaKey!==lastReportedMetaKey || Date.now()-libraryAt>=3000){
      libraryAt=Date.now();
      const watch=location.hash.includes('/watch')&&!mp?.classList.contains('ad-showing');
      bridgeSend({type:'library',tiles:visibleClips(),search:location.hash.includes('/search'),
        home:!location.hash||/^#\/(?:home|browse)?(?:[?]|$)/.test(location.hash),
        current:watch&&vid?{id:videoId,title,position:vid.currentTime,duration:vid.duration}:null,
        playing:isPlaying,ended:!!vid?.ended});
    }
    if (force || metaKey !== lastReportedMetaKey) {
      lastReportedMetaKey = metaKey;
      bridgeSend({ type: 'video_meta', videoId, title, isPlaying, position:vid?.currentTime });
    }
  }
  document.addEventListener('ended',e=>{if(e.target===getActiveMedia())reportVideoMetadata(true);},true);

  // Fallback poller every 400ms to catch TV JS updates + DOM removal recovery
  setInterval(() => {
    if (document.body && !document.getElementById('yt-tv-receiver-overlay-root')) {
      mounted = false;
      mountOverlay();
    }
    protectPlayback(getActiveMedia());
    reportVideoMetadata();
  }, 400);

  window.addEventListener('mousemove', showTopBar, { passive: true });
  window.addEventListener('mousedown', showTopBar, { passive: true });

  window.__ytTvReceive = (msg) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'stateSync') {
      if (msg.localIp) state.localIp = msg.localIp;
      if (msg.port) state.port = msg.port;
      if (msg.deviceName) state.deviceName = msg.deviceName;
      if (Array.isArray(msg.displays)) state.displays = msg.displays;
      if (msg.selectedDisplay) state.selectedDisplay = msg.selectedDisplay;
      if (msg.automationSettings) {
        const changed=state.automationSettings.defaultVolume!==msg.automationSettings.defaultVolume;
        if(changed)manualLevel=null;
        state.automationSettings = msg.automationSettings;
        state.volumeReady = true;
        if (!state.hasInitializedMediaState) state.lastNonZeroVolume = state.automationSettings.defaultVolume;
        else if(changed)state.lastNonZeroVolume=Math.min(state.lastNonZeroVolume,state.automationSettings.defaultVolume);
      }
      const qrChanged = msg.qrDataUrl && msg.qrDataUrl !== state.qrDataUrl;
      if (msg.qrDataUrl) state.qrDataUrl = msg.qrDataUrl;
      if (msg.remoteUrl) state.remoteUrl = msg.remoteUrl;
      if (msg.updateInfo) state.updateInfo = msg.updateInfo;
      if (typeof msg.isStandby === 'boolean') {
        state.isStandby = msg.isStandby;
        if (!msg.isStandby) state.isHiddenByZeroVol = false;
      }
      if(msg.automationSettings)protectPlayback(getActiveMedia());
      updateTopBarInfo();
      if (state.activeModal && state.activeModal !== 'settings' && state.activeModal !== 'pin' && (state.activeModal !== 'qr' || qrChanged)) renderModal();
      return;
    }

    if (msg.type === 'browse_file_result' && msg.target) {
      if (msg.error && ui.settingsNotice) {
        ui.settingsNotice.textContent = `Lỗi mở hộp thoại chọn file: ${msg.error}`;
        ui.settingsNotice.className = 'notice-box err';
        ui.settingsNotice.style.display = 'block';
        return;
      }
      if (typeof msg.path === 'string' && msg.path) {
        if (ui.settingsInputs && ui.settingsInputs[msg.target]) {
          ui.settingsInputs[msg.target].value = msg.path;
        }
        if (ui.settingsDraft) {
          if (msg.target === 'zero_volume') ui.settingsDraft.onZeroVolume = msg.path;
          if (msg.target === 'wake') ui.settingsDraft.onWake = msg.path;
        }
      }
      return;
    }

    if (msg.type === 'update_status' && msg.updateInfo) {
      state.updateInfo = msg.updateInfo;
      updateTopBarInfo();
      if (state.activeModal === 'update') renderModal();
      return;
    }

    if (msg.type === 'automation_test_result') {
      state.testStatusError = !msg.success;
      state.testStatusText = msg.success
        ? `Chạy thử thành công (${msg.command})`
        : `Lỗi chạy thử: ${msg.error || msg.reason || 'Không rõ'}`;
      if (state.activeModal === 'settings') {
        if (ui.settingsNotice) {
          ui.settingsNotice.textContent = state.testStatusText;
          ui.settingsNotice.className = 'notice-box' + (state.testStatusError ? ' err' : '');
          ui.settingsNotice.style.display = 'block';
        }
      }
      return;
    }

    if (msg.type === 'reload') {
      window.location.reload();
      return;
    }

    if (msg.type === 'control') {
      const vid = getActiveMedia();
      const mp = getMoviePlayer();
      checkTrack();
      const cur = readCurrentAudioState();
      if(cur.volume>safeLevel())cur.volume=safeLevel();

      if(msg.action==='tvSearch' && typeof msg.value==='string' && msg.value.trim()){
        closeModal();
        window.location.hash='#/search?q='+encodeURIComponent(msg.value.trim().slice(0,120));
        return;
      }
      if (msg.action === 'dismissPanels' || msg.action === 'tvHome') {
        closeModal();
        if (msg.action==='tvHome') {
          cancelZeroVolumeHide(false);
          window.location.replace('https://www.youtube.com/tv');
        }
        return;
      }
      if (msg.action === 'pauseForStandby') {
        if (state.automationSettings.pauseOnHide !== false) {
          state.pausedByStandby = true;
          if (mp && typeof mp.pauseVideo === 'function') {
            try { mp.pauseVideo(); } catch {}
          }
          if (vid && !vid.paused) {
            try { vid.pause(); } catch {}
          }
        }
      } else if (msg.action === 'resumeAfterWake') {
        if (cur.muted || cur.volume <= 0) {
          const restoreVol = state.lastNonZeroVolume > 0 ? state.lastNonZeroVolume : state.automationSettings.defaultVolume;
          applyAudioToPlayer(restoreVol, false);
          state.volume = restoreVol;
          state.muted = false;
          renderOsd(restoreVol, false, true);
        }
        state.isHiddenByZeroVol = false;
        state.isStandby = false;
        state.wakeCooldownUntil = Date.now() + 2000;
        if (state.pausedByStandby) {
          state.pausedByStandby = false;
          if (mp && typeof mp.playVideo === 'function') {
            try { mp.playVideo(); } catch {}
          } else if (vid && vid.paused) {
            vid.play().catch(() => {});
          }
        }
      } else if (msg.action === 'setVolume') {
        const nextVol = Math.max(0, Math.min(100, Math.round(Number(msg.value) || 0)));
        manualLevel=nextVol||manualLevel;
        applyAudioToPlayer(nextVol, false);
        handleObservedVolume(nextVol, false, true);
      } else if (msg.action === 'volumeUp') {
        const nextVol = Math.min(100, cur.volume + 10);
        manualLevel=nextVol||manualLevel;
        applyAudioToPlayer(nextVol, false);
        handleObservedVolume(nextVol, false, true);
      } else if (msg.action === 'volumeDown') {
        const nextVol = Math.max(0, cur.volume - 10);
        manualLevel=nextVol||manualLevel;
        applyAudioToPlayer(nextVol, cur.muted);
        handleObservedVolume(nextVol, cur.muted, true);
      } else if (msg.action === 'mute') {
        const level=cur.volume || state.lastNonZeroVolume || state.automationSettings.defaultVolume;
        applyAudioToPlayer(level, true);
        handleObservedVolume(level, true, true);
      } else if (msg.action === 'unMute') {
        const targetVol = cur.volume || state.lastNonZeroVolume || state.automationSettings.defaultVolume;
        applyAudioToPlayer(targetVol, false);
        handleObservedVolume(targetVol, false, true);
      } else if (msg.action === 'toggleMute') {
        const nextMuted = !cur.muted;
        const targetVol = !nextMuted && cur.volume === 0 ? state.automationSettings.defaultVolume : cur.volume;
        applyAudioToPlayer(targetVol, nextMuted);
        handleObservedVolume(targetVol, nextMuted, true);
      } else if (msg.action === 'requestSync') {
        reportVideoMetadata(true);
      } else if (msg.action === 'setQuality') {
        const q = msg.value;
        if (['auto','large','hd720','hd1080','highres'].includes(q)) {
          mp?.setPlaybackQualityRange?.(q,q);
          mp?.setPlaybackQuality?.(q);
        }
      } else if (msg.action === 'setSubtitles') {
        if (msg.enabled) mp?.loadModule?.('captions');
        mp?.setOption?.('captions','track',msg.enabled ? {languageCode:msg.lang} : {});
      } else if (msg.action === 'play') {
        if (vid) vid.play().catch(() => {});
      } else if (msg.action === 'pause') {
        if (vid) vid.pause();
      } else if (msg.action === 'togglePlay') {
        if (vid) {
          if (vid.paused) vid.play().catch(() => {});
          else vid.pause();
        }
      } else if (msg.action === 'seekRelative') {
        const delta = Number(msg.value) || 0;
        if (vid) vid.currentTime = Math.max(0, vid.currentTime + delta);
      } else if (msg.action === 'seekTo') {
        const target = Math.max(0, Number(msg.value) || 0);
        if (vid) vid.currentTime = target;
      } else if (msg.action === 'castVideo' && msg.videoId) {
        window.location.hash = `#/watch?v=${encodeURIComponent(msg.videoId)}`;
      }
    }
  };

  hookMediaPrototypes();
  ensureMountedLoop();
})();
