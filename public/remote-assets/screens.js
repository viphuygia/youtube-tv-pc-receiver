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
    $('shareLink').hidden=true;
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
    note('Đang lấy ảnh từ PC…');
    const wait=lastId===id?1000-(performance.now()-lastAt):0;
    if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
    if(token!==serial||document.hidden)return;
    lastAt=performance.now();lastId=id;
    const controller=request=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),12000);
    try{
      const frame=await call('snapshot',{id,height:Number($('shotSize').value)},controller.signal);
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
      note(e instanceof TypeError||e.name==='AbortError'?'Mất kết nối với PC.':e.message);
    }finally{clearTimeout(timeout);if(token===serial)$('takeShot').disabled=false;}
  }
  function select(i){
    clear();index=i;
    for(const [n,b] of [...$('sources').children].entries())b.setAttribute('aria-pressed',String(n===i));
    $('shotEvery').disabled=$('takeShot').disabled=false;
    capture();
  }
  async function scan(){
    const client=call;
    stop();call=client;
    if(!client || document.hidden)return;
    const token=serial;
    note('Đang tìm nguồn chia sẻ…');
    try{
      const d=await client('screens');
      if(token!==serial)return;
      $('shareLink').hidden=!d.local;
      if(!d.ready)return note('Bật HTTPS và PIN bảo vệ trong Cài đặt trước khi xem.');
      sources=d.sources;
      if(!sources.length)return note('PC chưa chia sẻ màn hình. Chọn nguồn trên PC rồi bấm Tải lại.');
      $('sources').replaceChildren(...sources.map((s,i)=>{
        const button=document.createElement('button');
        button.textContent=s.label;
        button.onclick=()=>select(i);
        return button;
      }));
      select(0);
    }catch(e){if(token===serial)note(e.message);}
  }
  $('takeShot').onclick=capture;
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
