window.webView=(()=>{
  const $=id=>document.getElementById(id);
  const note=s=>$('webNote').textContent=s;
  const key='tvpc.web.favorites';
  let generation=0,client,active='',busy=false,touch;
  function button(label,action,title){
    const el=document.createElement('button');
    el.textContent=label;
    if(title)el.setAttribute('aria-label',title);
    el.onclick=action;
    return el;
  }
  function row(first,second){
    const div=document.createElement('div');
    div.className='webLine';
    div.append(first,second);
    return div;
  }
  function saved(){
    try{
      const values=JSON.parse(localStorage.getItem(key)||'[]');
      return values.slice(0,20).filter(s=>typeof s==='string'&&/^https?:\/\//i.test(s)&&URL.canParse(s));
    }catch{return [];}
  }
  function favorites(){
    const links=saved();
    $('webSaved').hidden=!links.length;
    $('webLinks').replaceChildren(...links.map(url=>row(
      button(url.replace(/^https?:\/\//,''),()=>{$('webUrl').value=url;request('open',{url});}),
      button('×',()=>save(links.filter(l=>l!==url)),'Bỏ lưu '+new URL(url).hostname)
    )));
  }
  function save(links){
    try{localStorage.setItem(key,JSON.stringify(links));favorites();return true;}
    catch{note('iPhone chưa cho phép lưu liên kết.');return false;}
  }
  function render(data){
    active=data.active;
    $('webSession').hidden=!active;
    $('webPages').replaceChildren(...data.tabs.map(({id,host},i)=>{
      const label=data.tabs.filter(t=>t.host===host).length>1?(i+1)+'. '+host:host;
      const select=button(label,()=>request('select',{id}));
      select.setAttribute('aria-pressed',String(id===active));
      return row(select,button('Đóng',()=>request('close',{id}),'Đóng '+host));
    }));
  }
  async function request(op,extra={}){
    if(!client||busy)return;
    const token=generation;
    busy=true;
    $('webPanel').setAttribute('aria-busy','true');
    $('webOpen').disabled=true;
    note(op==='open'?'Đang mở trên TV…':op==='select'?'Đang đưa trang lên TV…':'');
    try{
      const data=await client('agent/web',{op,id:active,...extra});
      if(token!==generation)return;
      render(data);
      if('screen' in data)note(data.screen?'Đang hiển thị trên '+data.screen+'.':'Trang đã tải nhưng chưa xác nhận được hiển thị. Bấm Hiện trên TV để thử lại.');
      if(op==='list')favorites();
      if(op==='open')$('webUrl').value='';
      if(op==='type')$('webText').value='';
      if(!active)note(op==='close'?'Đã đóng trang web và trở về YouTube TV.':'Trang mở trong cửa sổ YouTube TV và dùng chung hồ sơ đăng nhập của TV.');
    }catch(e){
      if(token!==generation)return;
      if(e.status===403)render({active:'',tabs:[]});
      note(e instanceof TypeError?'Mất kết nối với PC.':e.message);
    }finally{
      if(token===generation){
        busy=false;
        $('webOpen').disabled=false;
        $('webPanel').removeAttribute('aria-busy');
      }
    }
  }
  $('webRefresh').onclick=()=>request('list');
  $('webShow').onclick=()=>request('select');
  $('webForm').onsubmit=e=>{e.preventDefault();request('open',{url:$('webUrl').value.trim()});};
  $('webKeys').onsubmit=e=>{e.preventDefault();request('type',{text:$('webText').value});};
  $('webPaste').onclick=async()=>{
    const token=generation;
    try{
      const value=await navigator.clipboard.readText();
      if(token===generation)$('webUrl').value=value.trim();
    }catch{if(token===generation){$('webUrl').focus();note('Nhấn giữ ô liên kết rồi chọn Dán.');}}
  };
  $('webSave').onclick=()=>{
    const url=$('webUrl').value.trim();
    if(!/^https?:\/\//i.test(url)||!URL.canParse(url)||new URL(url).username||new URL(url).password)
      return note('Nhập liên kết http hoặc https để lưu.');
    const links=saved().filter(l=>l!==url);
    if(links.length>=20)return note('Đã lưu 20 liên kết. Hãy bỏ bớt một liên kết.');
    if(save([url,...links]))note('Đã lưu trên thiết bị này.');
  };
  document.querySelectorAll('[data-web]').forEach(b=>b.onclick=()=>request(b.dataset.web));
  const pad=$('webPad');
  pad.onpointerdown=e=>{
    if(!e.isPrimary)return;
    pad.setPointerCapture(e.pointerId);
    touch={x:e.clientX,y:e.clientY,id:active};
  };
  pad.onpointercancel=()=>{touch=null;};
  pad.onpointerup=e=>{
    if(!e.isPrimary||!touch||active!==touch.id)return;
    const dy=e.clientY-touch.y,dx=e.clientX-touch.x;
    touch=null;
    if(Math.abs(dy)>20)return request('scroll',{delta:dy>0?-500:500});
    if(Math.abs(dx)>20)return;
    const rect=pad.getBoundingClientRect();
    request('tap',{x:(e.clientX-rect.left)/rect.width,y:(e.clientY-rect.top)/rect.height});
  };
  const toggle=$('mouseToggle'),surface=$('mousePad');
  const pointerNote=text=>$('mouseNote').textContent=text;
  let mouse,gesture,starting=false;
  let mouseEpoch=0;
  const keyboard=$('keyboardToggle'),draft=$('pcText'),keyNote=$('keyboardNote');
  function showKeyboard(open){
    keyboard.setAttribute('aria-expanded',String(open));
    keyboard.textContent=open?'Thu gọn':'Bàn phím';
    $('keyboardForm').hidden=!open;
    if(open)draft.focus();
    else draft.blur();
  }
  keyboard.onclick=()=>showKeyboard($('keyboardForm').hidden);
  document.querySelectorAll('[data-pckey]').forEach(b=>b.onclick=()=>pushMouse('key',0,0,{key:b.dataset.pckey}));
  $('keyboardForm').onsubmit=e=>{
    e.preventDefault();
    if(!mouse||!draft.value||draft.readOnly||document.hidden)return;
    if(mouse.pending){keyNote.textContent='PC đang bận. Hãy bấm Gửi lại.';return;}
    draft.readOnly=true;
    keyNote.textContent='Đang gửi…';
    pushMouse('text',0,0,{text:draft.value});
  };
  function endMouse(message=''){
    mouseEpoch++;
    starting=toggle.disabled=false;
    const old=mouse;
    mouse=gesture=null;
    if(old){
      clearTimeout(old.idle);
      clearInterval(old.poll);
      old.send('agent/pointer',{op:'stop',id:old.id}).catch(()=>{});
    }
    toggle.setAttribute('aria-pressed','false');
    toggle.textContent='Bật';
    showKeyboard(false);
    draft.readOnly=false;
    draft.value=keyNote.textContent='';
    $('mouseTools').hidden=true;
    pointerNote(message);
  }
  function resetIdle(m){
    clearTimeout(m.idle);
    m.idle=setTimeout(()=>endMouse('Đã dừng sau 60 giây không dùng.'),60000);
  }
  toggle.onclick=async()=>{
    if(mouse)return endMouse();
    if(!client||starting||!confirm('Điều khiển chuột và bàn phím trên toàn bộ PC? Nhấn Esc trên PC hoặc Dừng trên iPhone để kết thúc.'))return;
    const send=client,token=mouseEpoch;
    starting=toggle.disabled=true;
    pointerNote('Đang bật chuột…');
    try{
      const {id}=await send('agent/pointer',{op:'start',confirm:true,keyboard:true});
      if(token!==mouseEpoch||document.hidden){
        await send('agent/pointer',{op:'stop',id});return;
      }
      mouse={id,send,queue:[],pending:false};
      mouse.poll=setInterval(async()=>{
        if(mouse?.id!==id||mouse.pending)return;
        try{await send('agent/pointer',{op:'status',id});}
        catch(e){if(mouse?.id===id)endMouse(e instanceof TypeError?'Mất kết nối với PC. Bật lại chuột để tiếp tục.':e.message);}
      },3000);
      resetIdle(mouse);
      toggle.setAttribute('aria-pressed','true');
      toggle.textContent='Dừng';
      $('mouseTools').hidden=false;
      pointerNote('Đang điều khiển Windows · Esc để dừng');
    }catch(e){if(token===mouseEpoch)pointerNote(e.message);}
    finally{if(token===mouseEpoch)starting=toggle.disabled=false;}
  };
  async function pushMouse(op,x=0,y=0,extra={}){
    const m=mouse;
    if(!m||document.hidden)return;
    const last=m.queue.at(-1);
    const bound=n=>Math.max(-1600,Math.min(1600,n));
    if(op==='move'&&last?.op==='move'){
      last.x=bound(last.x+x);last.y=bound(last.y+y);
    }else if(m.queue.length<6){
      m.queue.push(op==='move'?{op,x:bound(x),y:bound(y),at:performance.now()}:{op,...extra,at:performance.now()});
    }else if(op==='key')keyNote.textContent='PC đang bận. Hãy bấm lại.';
    if(m.pending)return;
    m.pending=true;
    try{
      while(mouse===m&&m.queue.length){
        const {at,...event}=m.queue.shift();
        if(performance.now()-at>500){
          if(event.op==='key')keyNote.textContent='Phím đã bỏ qua vì kết nối chậm.';
          continue;
        }
        resetIdle(m);
        const result=await m.send('agent/pointer',{id:m.id,...event});
        if(mouse!==m)return;
        if(event.op==='text'){
          draft.readOnly=false;
          if(!result.notice)draft.value='';
          keyNote.textContent=result.notice||'Đã gửi tới Windows.';
        }else if(event.op==='key')keyNote.textContent=result.notice||'';
      }
    }catch(e){if(mouse===m)endMouse(e.message);}
    finally{m.pending=false;}
  }
  document.querySelectorAll('[data-mouse]').forEach(b=>b.onclick=()=>pushMouse(b.dataset.mouse));
  surface.oncontextmenu=e=>e.preventDefault();
  surface.onpointerdown=e=>{
    if(!mouse||!e.isPrimary)return;
    surface.setPointerCapture(e.pointerId);
    gesture={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,start:performance.now()};
  };
  surface.onpointermove=e=>{
    const g=gesture;
    if(!g||g.id!==e.pointerId)return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    const distance=Math.hypot(dx,dy);
    if(!distance||(!g.moved&&distance<4))return;
    g.moved=true;g.x=e.clientX;g.y=e.clientY;
    const scale=Math.min(6,1.6+distance/3);
    pushMouse('move',Math.round(dx*scale),Math.round(dy*scale));
  };
  surface.onpointerup=e=>{
    if(gesture?.id!==e.pointerId)return;
    if(!gesture.moved && performance.now()-gesture.start<450)pushMouse('left');
    gesture=null;
  };
  surface.onpointercancel=()=>{gesture=null;};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)endMouse();});
  window.addEventListener('pagehide',()=>endMouse());
  window.addEventListener('tvpc-resume',()=>{
    if(!client||$('webPanel').hidden)return;
    generation++;busy=false;touch=null;
    request('list');
  });
  function stop(){
    endMouse();
    generation++;client=null;busy=false;touch=null;
    $('webPanel').hidden=true;
    $('webUrl').value=$('webText').value='';
    $('webLinks').replaceChildren();
    $('webSaved').hidden=true;
    $('webTools').open=false;
    render({active:'',tabs:[]});
    note('');
  }
  return {stop,start(api){
    stop();client=api;$('webPanel').hidden=false;
    request('list');
  }};
})();
