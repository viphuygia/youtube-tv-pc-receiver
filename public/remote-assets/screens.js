window.screenView=(()=>{
  const $=id=>document.getElementById(id);
  let call,timer,serial=0,sources=[],index=0,request,lastId,lastAt=0;
  const note=message=>$('shotNote').textContent=message;
  function clear(){
    serial++;
    request?.abort();
    clearTimeout(timer);
    $('shotDialog').close();
    for(const id of ['shot','largeShot'])$(id).removeAttribute('src');
    $('shot').hidden=true;
    $('shotEmpty').hidden=false;
    $('zoomShot').disabled=true;
    $('takeShot').textContent='Chụp ảnh';
    note('');
  }
  function stop(){
    clear();
    call=null;sources=[];index=0;
    $('sources').replaceChildren();
    $('shotEvery').value='0';
    $('takeShot').disabled=$('shotEvery').disabled=true;
    $('shotView').hidden=$('requestShare').hidden=$('screenSettings').hidden=true;
    $('scanSources').hidden=true;
    $('shotOptions').open=false;
  }
  function schedule(){
    clearTimeout(timer);
    const delay=Number($('shotEvery').value);
    if(delay && call && !document.hidden)timer=setTimeout(capture,delay*1000);
  }
  async function capture(){
    if(!call||document.hidden||!sources[index]||$('takeShot').disabled)return;
    clearTimeout(timer);
    const token=++serial;
    const id=sources[index].id;
    $('takeShot').disabled=true;
    const native=sources[index].native===true;
    note(native?'PC đang báo chụp ảnh. Bạn không cần bấm trên PC.':'Đang lấy ảnh từ PC…');
    const wait=lastId===id?1000-(performance.now()-lastAt):0;
    if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
    if(token!==serial||document.hidden)return;
    lastAt=performance.now();lastId=id;
    const controller=request=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    try{
      const frame=await call('snapshot',{id,height:Number($('shotSize').value),native},controller.signal);
      if(token!==serial || document.hidden)return;
      const img=new Image();
      img.src=frame.image;
      await img.decode();
      if(token!==serial || document.hidden)return;
      $('shot').src=frame.image;
      if($('shotDialog').open)$('largeShot').src=frame.image;
      $('shot').hidden=false;
      $('shotEmpty').hidden=true;
      $('takeShot').textContent='Chụp lại';
      $('zoomShot').disabled=false;
      note(new Date(frame.at).toLocaleTimeString('vi-VN')+' · '+img.naturalWidth+' × '+img.naturalHeight+' px');
      schedule();
    }catch(e){
      if(token!==serial)return;
      clear();$('shotEvery').value='0';
      $('takeShot').disabled=false;
      if(e.status===409 && !native){
        if(sources.some(s=>s.native))return scan();
        try{
          const data=await call('screens');
          if(serial===token+1 && !data.sources.length)return scan();
        }catch{}
        if(serial!==token+1)return;
      }
      note(e instanceof TypeError||e.name==='AbortError'?'Mất kết nối với PC.':e.message);
    }finally{clearTimeout(timeout);if(token===serial)$('takeShot').disabled=false;}
  }
  function select(i){
    clear();index=i;
    $('shotView').hidden=false;
    for(const [n,b] of [...$('sources').children].entries())b.setAttribute('aria-pressed',String(n===i));
    $('shotEvery').disabled=$('takeShot').disabled=false;
    capture();
  }
  function scan(){
    const client=call;
    stop();call=client;
    if(!client||document.hidden)return;
    note('Đang kết nối…');
    check(serial);
  }
  async function check(token,until=0){
    if(token!==serial||!call||document.hidden)return;
    try{
      const data=await call('screens');
      if(token!==serial||document.hidden)return;
      if(!data.ready){
        $('requestShare').hidden=true;
        $('screenSettings').hidden=false;
        return note('Dùng HTTPS và mở khóa bằng PIN bảo vệ để xem màn hình.');
      }
      sources=data.sources;
      if(!sources.length){
        const waiting=Date.now()<until;
        $('requestShare').hidden=false;
        $('requestShare').disabled=waiting;
        $('requestShare').textContent=waiting?'Đang chờ xác nhận trên PC…':'Mở chia sẻ trên PC';
        if(waiting){
          note('Trên PC, bấm “Chọn màn hình hoặc cửa sổ”, rồi chọn “Chia sẻ”. Ảnh sẽ tự hiện ở đây.');
          timer=setTimeout(()=>check(token,until),1800);
        }else{
          $('scanSources').hidden=!until;
          note(until?'Chưa thấy màn hình. Bấm Tải lại nếu bạn đã chọn trên PC.':'PC chưa chia sẻ màn hình. Chọn một lần trên PC rồi giữ cửa sổ chia sẻ mở.');
        }
        return;
      }
      $('scanSources').hidden=false;
      $('requestShare').hidden=true;
      $('sources').hidden=sources.length===1 && !sources[0].native;
      $('sources').replaceChildren(...sources.map((s,i)=>{
        const button=document.createElement('button');
        button.textContent=s.label;
        button.onclick=()=>select(i);
        return button;
      }));
      if(sources.some(s=>s.native)){
        note('Chọn màn hình để chụp. PC sẽ hiện thông báo và nút Dừng.');
      }else select(0);
    }catch(e){
      if(token!==serial)return;
      $('scanSources').hidden=false;
      $('requestShare').hidden=true;
      note(e instanceof TypeError?'Không kết nối được PC. Bấm Tải lại.':e.message);
    }
  }
  $('requestShare').onclick=async()=>{
    if(!call||document.hidden)return;
    const token=++serial;
    clearTimeout(timer);
    $('requestShare').disabled=true;
    $('scanSources').hidden=true;
    note('Đang mở cửa sổ trên PC…');
    try{
      await call('open-share');
      await check(token,Date.now()+120000);
    }catch(e){
      if(token!==serial)return;
      $('scanSources').hidden=$('requestShare').disabled=false;
      note(e instanceof TypeError?'Không kết nối được PC. Thử lại.':e.message);
    }
  };
  $('screenSettings').onclick=()=>document.querySelector('[data-page=preferences]').click();
  $('takeShot').onclick=capture;
  $('stopPhotos').onclick=()=>{
    clear();
    $('shotEvery').value='0';
    $('shotView').hidden=true;
    $('sources').hidden=false;
    for(const b of $('sources').children)b.setAttribute('aria-pressed','false');
    note('Đã dừng xem. Chọn nguồn để chụp lại.');
  };
  $('scanSources').onclick=scan;
  $('shotEvery').onchange=schedule;
  $('shotSize').onchange=()=>{if(sources.length)select(index);};
  $('zoomShot').onclick=$('shot').onclick=()=>{
    if($('shot').hidden)return;
    $('largeShot').src=$('shot').src;
    $('shotDialog').showModal();
  };
  $('closeShot').onclick=()=>$('shotDialog').close();
  $('shotDialog').onclose=()=>$('largeShot').removeAttribute('src');
  let touch;
  $('shotBox').ontouchstart=e=>{touch=e.touches.length===1?e.touches[0]:null;};
  $('shotBox').ontouchend=e=>{
    if(!touch||sources.length<2)return;
    const dx=e.changedTouches[0].clientX-touch.clientX,dy=e.changedTouches[0].clientY-touch.clientY;
    if(Math.abs(dx)>55 && Math.abs(dx)>2*Math.abs(dy))select((index+(dx<0?1:-1)+sources.length)%sources.length);
    touch=null;
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  window.addEventListener('pagehide',stop);
  return {stop,start(client){call=client;scan();}};
})();
