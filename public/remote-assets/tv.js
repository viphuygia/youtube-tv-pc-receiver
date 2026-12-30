let ws = null;
let isPlaying = true;
let isMuted = false;
let isStandby = null;
let needsLaunch = false;
let pending = false;
let revision = 0;
const byId = id => document.getElementById(id);
const errorBox = byId('actionError');

function updateStandbyUi(standby) {
  revision++;
  if (needsLaunch && standby === false) standby = true;
  isStandby = standby;
  byId('nowPlaying').hidden = standby !== false;
  byId('tvState').textContent = pending ? 'Đang gửi lệnh…' :
    standby === null ? 'Chưa kết nối được TV' : needsLaunch ? 'YouTube TV chưa kết nối' :
    standby ? 'TV đang ẩn' : 'TV đang hiển thị';
  byId('btn-standby').classList.toggle('wake',standby===true);
  for(const b of document.querySelectorAll('[data-tv-key]'))b.disabled=pending || standby!==false;
  byId('btn-standby').disabled = pending || standby === null;
  byId('standby-text').textContent = standby ? 'Bật TV' : 'Ẩn TV';
  if (standby !== false) {
    byId('video-title').textContent = '';
    byId('video-id-display').textContent = standby ? 'Sẵn sàng nhận Cast' : '';
    byId('playing-source').textContent = '';
  }
}

function toggleStandby() { setStandby(!isStandby); }

async function setStandby(next) {
  if (pending || isStandby === null || next === isStandby) return;
  pending = true;
  errorBox.textContent = '';
  updateStandbyUi(isStandby);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    // One request only. The server broadcasts the result over WebSocket.
    const response = await fetch(next ? '/api/hide' : '/api/wake', {
      method: 'POST', signal: controller.signal
    });
    const data = await response.json();
    if (!response.ok || !data.success || data.isStandby !== next) throw Error();
    isStandby = next;
    if (!next) setTimeout(syncStatus, 3500);
  } catch {
    errorBox.textContent = 'Chưa xác nhận được lệnh. Hãy kiểm tra TV và Wi-Fi.';
    isStandby = null;
  } finally {
    clearTimeout(timeout);
    pending = false;
    updateStandbyUi(isStandby);
    syncStatus();
  }
}

function connectWs() {
  if (document.hidden || window.pairNeeded) return;
  if (ws && ws.readyState <= WebSocket.OPEN) return;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws`;

  try {
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      window.dispatchEvent(new Event('tvpc-camera'));
      document.getElementById('conn-dot').className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
      document.getElementById('conn-text').textContent = 'Đã kết nối máy tính';
      document.getElementById('conn-text').className = 'text-emerald-400 font-medium';
    };

    ws.onclose = () => {
      if (!byId('guard').hidden || window.pairNeeded) return;
      document.getElementById('conn-dot').className = 'w-2 h-2 rounded-full bg-amber-400';
      document.getElementById('conn-text').textContent = 'Đang kết nối lại...';
      document.getElementById('conn-text').className = 'text-amber-400 font-medium';
      if (window.pairNeeded) return;
      setTimeout(syncStatus, 3000);
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if(data.type==='navigationError'){(byId('pc').hidden?errorBox:byId('notice')).textContent=data.error;return;}
        if (data.type === 'standby_state') {
          updateStandbyUi(Boolean(data.isStandby));
          if (data.video) updatePlayingInfo(data.video);
          return;
        }
        if (data.type === 'control') {
          if (data.action === 'preferencesChanged') window.dispatchEvent(new Event('tvpc-preferences'));
          if (data.action === 'cameraChanged') window.dispatchEvent(new Event('tvpc-camera'));
          if (data.action === 'standby') updateStandbyUi(true);
          if (data.action === 'wake') updateStandbyUi(false);
        }
        if (data.isStandby !== undefined) {
          updateStandbyUi(Boolean(data.isStandby));
        }
        if (data.type === 'cast_video' && data.video && !data.isStandby) {
          updateStandbyUi(false);
          updatePlayingInfo(data.video);
        }
        if (data.preferredQuality || data.action==='setQuality') {
          const q=data.preferredQuality||data.value;
          byId('quality-display').textContent=({highres:'4K',hd1080:'1080p',hd720:'720p',large:'480p',auto:'Auto'})[q]||q;
        }
        if (typeof data.subtitlesEnabled==='boolean' || data.action==='setSubtitles')
          showSubtitles(data.subtitlesEnabled??data.enabled, data.subtitlesLang||data.lang||'vi');
        syncAudio(data);
      } catch {}
    };
  } catch {
    setTimeout(connectWs, 3000);
  }
}

function updatePlayingInfo(video) {
  if (video.title) document.getElementById('video-title').textContent = video.title;
  if (video.videoId) {
    document.getElementById('video-id-display').textContent = 'ID: ' + video.videoId;
  }
  if (video.source) document.getElementById('playing-source').textContent = video.source;
  if (typeof video.isPlaying === 'boolean') {
    isPlaying = video.isPlaying;
    updatePlayIcons();
  }
}

function updatePlayIcons() {
  if (isPlaying) {
    document.getElementById('icon-pause').classList.remove('hidden');
    document.getElementById('icon-play').classList.add('hidden');
  } else {
    document.getElementById('icon-pause').classList.add('hidden');
    document.getElementById('icon-play').classList.remove('hidden');
  }
}

function sendControl(action, value) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    (byId('pc').hidden?errorBox:byId('notice')).textContent='Remote mất kết nối. Hãy thử lại sau khi kết nối.';
    syncStatus();
    return;
  }
  byId('actionError').textContent='';
  if(!byId('pc').hidden)byId('notice').textContent='';
  ws.send(JSON.stringify({ type:'control', action, value, offset:value }));
  if (navigator.vibrate) navigator.vibrate(25);
}

function setQuality(q, label) {
  const el = document.getElementById('quality-display');
  if (el) el.textContent = label;
  sendControl('setQuality', q);
}

function showSubtitles(enabled, lang) {
  const el = document.getElementById('subtitles-display');
  if (el) {
    el.textContent = enabled ? ('Bật (' + lang.toUpperCase() + ')') : 'Đã tắt';
    el.className = enabled ? 'font-mono text-emerald-400 font-bold text-[11px]' : 'font-mono text-red-400 font-bold text-[11px]';
  }
}
function setSubtitles(enabled,lang) {
  showSubtitles(enabled,lang);
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'control', action: 'setSubtitles', enabled, lang }));
  }
  if (navigator.vibrate) navigator.vibrate(25);
}

let currentVolume = 30;
let lastVolume=30, audioChangedAt=0, volumeTimer;
function syncAudio(data) {
  if(Number.isInteger(data.defaultVolume))byId('savedLevel').textContent=data.defaultVolume+'%';
  if (performance.now()-audioChangedAt<250 && audioChangedAt) return;
  if(Number.isFinite(data.volume)){
    currentVolume=data.isMuted && !data.volume?lastVolume:data.volume;
    if(currentVolume>0)lastVolume=currentVolume;
    byId('volume-slider').value=currentVolume;
    byId('volume-display').textContent=currentVolume+'%';
  }
  if(typeof data.isMuted==='boolean'){isMuted=data.isMuted;updateMuteUi();}
}

function updateMuteUi() {
  const iconOn = document.getElementById('icon-volume-on');
  const iconOff = document.getElementById('icon-volume-off');
  const muteText = document.getElementById('mute-text');
  if (isMuted) {
    iconOn.classList.add('hidden');
    iconOff.classList.remove('hidden');
    muteText.textContent = 'Bật tiếng';
    muteText.className = 'text-red-400 font-semibold';
  } else {
    iconOn.classList.remove('hidden');
    iconOff.classList.add('hidden');
    muteText.textContent = 'Tắt tiếng';
    muteText.className = 'text-slate-200';
  }
}

function toggleMute() {
  clearTimeout(volumeTimer);
  audioChangedAt=performance.now();
  if(currentVolume>0)lastVolume=currentVolume;
  else {
    currentVolume=lastVolume;
    byId('volume-slider').value=currentVolume;
    byId('volume-display').textContent=currentVolume+'%';
  }
  isMuted = !isMuted;
  updateMuteUi();
  sendControl(isMuted ? 'mute' : 'unMute');
}

function changeVolume(delta) {
  clearTimeout(volumeTimer);
  audioChangedAt=performance.now();
  currentVolume = Math.max(0, Math.min(100, currentVolume + delta));
  document.getElementById('volume-slider').value = currentVolume;
  document.getElementById('volume-display').textContent = currentVolume + '%';
  if (isMuted) {
    isMuted = false;
    updateMuteUi();
  }
  sendControl('setVolume', currentVolume);
}

function onVolumeSliderChange(val) {
  audioChangedAt=performance.now();
  currentVolume = Number(val);
  document.getElementById('volume-display').textContent = currentVolume + '%';
  if (isMuted) {
    isMuted = false;
    updateMuteUi();
  }
  clearTimeout(volumeTimer);
  volumeTimer=setTimeout(()=>sendControl('setVolume', currentVolume),65);
}

function togglePlayPause() {
  isPlaying = !isPlaying;
  updatePlayIcons();
  sendControl(isPlaying ? 'play' : 'pause');
}

function toggleFullscreen() {
  sendControl('toggleFullscreen');
}

async function castVideo(videoId, title) {
  errorBox.textContent='';
  try {
    const response=await fetch('/api/cast', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({videoId,title}), signal:AbortSignal.timeout(15000)
    });
    if (!response.ok || !(await response.json()).success) throw Error();
    if (navigator.vibrate) navigator.vibrate(40);
    return true;
  } catch {
    errorBox.textContent='PC chưa xác nhận phát video. Kiểm tra kết nối rồi thử lại.';
    return false;
  }
}

function extractVideoId(input) {
  const match = input.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/)|youtu\.be\/|^)([\w-]{11})/);
  return match ? match[1] : (input.length === 11 ? input : null);
}

async function castInputVideo() {
  const input = document.getElementById('url-input').value.trim();
  if (!input) return;

  const vid = extractVideoId(input);
  if (vid) {
    if (await castVideo(vid, 'Cast từ iPhone Remote') && byId('url-input').value.trim()===input)
      byId('url-input').value = '';
  } else {
    alert('Vui lòng dán link video YouTube hợp lệ hoặc ID 11 ký tự!');
  }
}

async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      document.getElementById('url-input').value = text;
      castInputVideo();
    }
  } catch {
    const input = prompt('Dán link video YouTube vào đây:');
    if (input) {
      document.getElementById('url-input').value = input;
      castInputVideo();
    }
  }
}

// Continuous status sync with PC (polling every 2s as backup for WebSocket)
let syncing = false;
async function syncStatus() {
  if (syncing || pending || document.hidden || !byId('guard').hidden) return;
  syncing = true;
  const start = revision;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const r = await fetch('/api/status', { cache: 'no-store', signal: controller.signal });
      if (r.status === 401) {
        window.pairNeeded = true;
        window.dispatchEvent(new Event('tvpc-lock'));
        return;
      }
    const d = await r.json();
    if (d.locked) { window.dispatchEvent(new Event('tvpc-guard')); return; }
    if (!r.ok || typeof d.isStandby !== 'boolean') {
      if (d.error) errorBox.textContent=d.error;
      throw Error();
    }
    if(!byId('guard').hidden)return;
    syncAudio(d);
    window.panel?.notify(d.lastPair);
    byId('lockNow').hidden=!d.protected;
      connectWs();
    if (start !== revision) return;
      needsLaunch = d.mode === 'official-tv' && !d.cdpConnected && !d.isStandby;
    updateStandbyUi(d.isStandby);
    if (d.currentVideo && !d.isStandby) updatePlayingInfo(d.currentVideo);
  } catch {
    if (start === revision) updateStandbyUi(null);
  } finally {
    clearTimeout(timeout);
    syncing = false;
  }
}

if (window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/remote-sw.js', { scope: '/remote' }).catch(console.warn);
}
if (navigator.standalone) byId('install').hidden = true;
byId('btn-standby').disabled = true;
const shortcutHide = location.hash === '#hide';
window.addEventListener('DOMContentLoaded', async () => {
  await syncStatus();
  if (shortcutHide && isStandby === false && confirm('Ẩn TV trên PC?')) setStandby(true);
});
setInterval(() => { if (!window.pairNeeded) syncStatus(); }, 15000);

// Sync immediately when user unlocks iPhone or switches back to Safari
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    syncStatus();
  }
});

function bind(key,handler,event='click') {
  for(const el of document.querySelectorAll('[data-remote="'+key+'"]')) el.addEventListener(event,handler);
}
bind('installPWA', ()=>{ document.getElementById('instructions').showModal(); });
bind('toggleFullscreen', ()=>{ toggleFullscreen(); });
bind('pasteFromClipboard', ()=>{ pasteFromClipboard(); });
bind('clearVideoUrl', ()=>{ document.getElementById('url-input').value = ''; });
bind('castInputVideo', ()=>{ castInputVideo(); });
bind('seekRelativeMinus30', ()=>{ sendControl('seekRelative', -30); });
bind('seekRelativeMinus10', ()=>{ sendControl('seekRelative', -10); });
bind('togglePlayPause', ()=>{ togglePlayPause(); });
bind('seekRelative10', ()=>{ sendControl('seekRelative', 10); });
bind('seekRelative30', ()=>{ sendControl('seekRelative', 30); });
bind('changeVolumeMinus10', ()=>{ changeVolume(-10); });
bind('onVolumeSliderChange', function(){ onVolumeSliderChange(this.value); }, 'input');
bind('changeVolume10', ()=>{ changeVolume(10); });
bind('toggleMute', ()=>{ toggleMute(); });
bind('dismissPanels', ()=>sendControl('dismissPanels'));
bind('tvHome', ()=>sendControl('tvHome'));
let stopRepeat=()=>{};
for(const button of document.querySelectorAll('[data-tv-key]')){
  const key=button.dataset.tvKey;
  const press=()=>sendControl('tvKey',key);
  let repeated=false;
  button.onclick=e=>{if(!repeated || !e.detail)press();repeated=false;};
  if(!key.startsWith('Arrow'))continue;
  button.oncontextmenu=e=>e.preventDefault();
  button.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0)return;
    stopRepeat();
    repeated=false;
    button.setPointerCapture(e.pointerId);
    let timer;
    const repeat=()=>{
      if(button.disabled||document.hidden||!button.getClientRects().length||ws?.readyState!==1)return;
      repeated=true;press();timer=setTimeout(repeat,170);
    };
    timer=setTimeout(repeat,380);
    stopRepeat=()=>clearTimeout(timer);
  };
  button.onlostpointercapture=button.onpointerup=button.onpointercancel=()=>stopRepeat();
}
window.addEventListener('blur',()=>stopRepeat());
document.addEventListener('visibilitychange',()=>stopRepeat());
bind('resync', ()=>{ sendControl('resync'); });
bind('toggleStandby', ()=>{ toggleStandby(); });
bind('setQualityhighres4K', ()=>{ setQuality('highres', '4K'); });
bind('setQualityhd10801080p', ()=>{ setQuality('hd1080', '1080p'); });
bind('setQualityhd720720p', ()=>{ setQuality('hd720', '720p'); });
bind('setQualitylarge480p', ()=>{ setQuality('large', '480p'); });
bind('setQualityautoAuto', ()=>{ setQuality('auto', 'Auto'); });
bind('setSubtitlesfalsevi', ()=>{ setSubtitles(false, 'vi'); });
bind('setSubtitlestruevi', ()=>{ setSubtitles(true, 'vi'); });
bind('setSubtitlestrueen', ()=>{ setSubtitles(true, 'en'); });

// Only send the reviewed text. The browser handles speech recognition.
(()=>{
  const form=byId('tvSearch'),input=byId('searchText'),mic=byId('voice');
  const note=text=>byId('voiceNote').textContent=text;
  const fallback='Nhập từ khóa hoặc bấm mic trên bàn phím iPhone.';
  let active=null;
  const review='Kiểm tra từ khóa rồi bấm Tìm.';
  function reset(s){
    if(active!==s)return;
    clearTimeout(s.timer);
    active=null;
    mic.disabled=false;
    mic.setAttribute('aria-pressed','false');
    mic.setAttribute('aria-label','Tìm bằng giọng nói');
  }
  function releaseStalled(s){
    reset(s);
    if(!s.audioEnded&&!s.aborted){
      try{s.rec.abort();}catch{}
    }
  }
  function later(s,ms,fn){
    clearTimeout(s.timer);
    s.timer=setTimeout(()=>{if(active===s)fn();},ms);
  }
  // WebKit 321436: cutting a successful session can silence subsequent ones.
  // Keep the recognizer until its own end event, even after the user searches.
  function finishing(s,message){
    if(active!==s||s.closing)return;
    s.closing=true;
    note(message);
    mic.disabled=true;
    mic.setAttribute('aria-pressed','false');
    mic.setAttribute('aria-label','Đang kết thúc nhận dạng');
    later(s,1600,()=>releaseStalled(s));
  }
  function cancel(message=''){
    const s=active;
    if(!s||s.closing)return;
    if(!s.rec){
      reset(s);
      note(message);
      if(s.cue)window.speechSynthesis.cancel();
      return;
    }
    finishing(s,message);
    s.aborted=true;
    try{s.rec.abort();}catch{reset(s);}
  }
  function start(s,Speech){
    if(active!==s||s.rec||s.closing)return;
    s.cue=null;
    clearTimeout(s.timer);
    if(document.hidden||byId('remoteTV').hidden){reset(s);return;}
    try{
      const rec=s.rec=new Speech();
      const live=()=>active===s&&!s.closing;
      rec.lang='vi-VN';
      rec.interimResults=true;
      rec.continuous=false;
      const timeout=()=>cancel('Mic chưa phản hồi. Thử lại hoặc dùng mic trên bàn phím iPhone.');
      rec.onaudiostart=()=>{
        if(!live()||s.heard)return;
        note('Đang nghe… Bấm mic để hủy.');
        later(s,6500,timeout);
      };
      rec.onaudioend=()=>{s.audioEnded=true;};
      rec.onspeechstart=()=>{
        if(!live())return;
        s.heard=true;
        later(s,15000,timeout);
      };
      rec.onresult=e=>{
        if(!live())return;
        const results=Array.from(e.results);
        const text=results.map(r=>r[0]?.transcript||'').join(' ').trim();
        if(!text)return;
        s.heard=true;
        s.transcript=true;
        input.value=text.slice(0,input.maxLength);
        if(results.every(r=>r.isFinal!==false))finishing(s,review);
        else{
          note('Đang nghe…');
          later(s,6500,()=>cancel(review));
        }
      };
      rec.onerror=e=>{
        if(!live())return;
        const denied=['not-allowed','service-not-allowed'].includes(e.error);
        finishing(s,(denied?'Chưa được cấp quyền mic. ':'Chưa nhận được giọng nói. ')+fallback);
      };
      rec.onend=()=>{
        if(active!==s)return;
        if(!s.closing)note(s.transcript?review:fallback);
        reset(s);
      };
      later(s,10000,timeout);
      rec.start();
    }catch{
      reset(s);
      note('Không mở được mic. Thử lại hoặc dùng mic trên bàn phím iPhone.');
    }
  }
  mic.onclick=()=>{
    if(active){cancel();return;}
    const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(location.protocol!=='https:'||!Speech){
      input.focus();
      note((location.protocol!=='https:'?'Mic trực tiếp cần HTTPS. ':'Trình duyệt chưa hỗ trợ mic trực tiếp. ')+fallback);
      return;
    }
    input.blur();
    const s=active={};
    mic.setAttribute('aria-pressed','true');
    mic.setAttribute('aria-label','Hủy tìm bằng giọng nói');
    note('Đang mở mic…');
    // A brief spoken cue before listening reactivates the iOS audio session.
    const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||
      (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
    const synth=window.speechSynthesis;
    if(ios && synth && !synth.speaking && !synth.pending && !synth.paused && window.SpeechSynthesisUtterance){
      try{
        const cue=s.cue=new SpeechSynthesisUtterance('Nói');
        cue.lang='vi-VN';
        cue.rate=1.4;
        cue.volume=.2;
        cue.onend=cue.onerror=()=>start(s,Speech);
        later(s,1800,()=>{
          synth.cancel();
          start(s,Speech);
        });
        synth.speak(cue);
        return;
      }catch{}
    }
    start(s,Speech);
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const value=input.value.trim();
    if(!value){cancel();input.focus();note('Nhập hoặc đọc từ khóa để tìm.');return;}
    if(active&&!active.closing){
      if(!active.transcript){note('Chưa nhận được câu mới. Bấm mic để hủy.');return;}
      finishing(active,'');
    }
    if(isStandby!==false){note('Bật TV trước khi tìm.');return;}
    input.blur();
    note('');
    sendControl('tvSearch',value);
  };
  input.oninput=()=>{cancel();note('');};
  function leave(){
    cancel();
    if(active)releaseStalled(active);
    note('');
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)leave();});
  window.addEventListener('pagehide',leave);
  new MutationObserver(()=>{if(byId('remoteTV').hidden)leave();}).observe(byId('remoteTV'),{attributes:true,attributeFilter:['hidden']});
})();
