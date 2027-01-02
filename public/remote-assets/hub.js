(()=>{
  const $=id=>document.getElementById(id);
  const node=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
  function button(label,fn,aria){
    const b=node('button',label);
    b.type='button';b.onclick=fn;
    if(aria)b.setAttribute('aria-label',aria);
    return b;
  }
  const thumb=id=>'https://i.ytimg.com/vi/'+id+'/mqdefault.jpg';
  const clock=n=>[Math.floor(n/3600)||null,Math.floor(n/60)%60,Math.floor(n)%60].filter(x=>x!==null).map((x,i)=>i?String(x).padStart(2,'0'):x).join(':');
  const error=e=>e instanceof TypeError?'Mất kết nối với PC.':e.message;
  function media(){
    let api,epoch=0,timer,view='pad',model,signature='',dragging=false,requestId=0,waiting=0;
    function choose(name){
      view=name;
      signature='';
      $('directionPad').hidden=name!=='pad';
      $('browse').hidden=name==='pad';
      if(name!=='pad')$('collection').value=name;
      for(const b of document.querySelectorAll('[data-view]'))
        b.setAttribute('aria-pressed',String(b.dataset.view===(['recent','stars'].includes(name)?'tiles':name)));
      if(model)render(model);
    }
    function render(d){
      model=d;
      $('mediaHub').hidden=false;
      const v=d.now,seek=$('scrub');
      $('clipInfo').hidden=!v;
      if(v){
        if($('cover').src!==thumb(v.id))$('cover').src=thumb(v.id);
        $('clipName').textContent=v.title;
        $('love').textContent=d.stars.some(x=>x.id===v.id)?'★':'☆';
        $('seekLine').hidden=!v.duration;
        if(!dragging){
          seek.max=v.duration;seek.value=v.position;
          seek.dataset.video=v.id;
          $('elapsed').textContent=clock(v.position);
          $('duration').textContent=clock(v.duration);
        }
      }
      $('timerNote').textContent=d.sleepUntil?'TV sẽ ẩn lúc '+new Date(d.sleepUntil).toLocaleTimeString('vi-VN'):'';
      if(!d.sleepUntil)$('sleepTV').value='0';
      else if($('sleepTV').value==='0'){
        const until=new Option('Đang hẹn','active',true,true);
        $('sleepTV').querySelector('[value=active]')?.remove();
        $('sleepTV').add(until);$('sleepTV').value='active';
      }
      document.querySelector('[data-view=queue]').textContent='Hàng đợi'+(d.queue.length?' · '+d.queue.length:'');
      if(d.message)$('mediaNote').textContent=d.message;
      if(view==='pad')return;
      $('collection').options[0].textContent=d.search?'Kết quả trên TV':d.fallback?'Từ trang chủ TV':'Gợi ý trên TV';
      $('queueTools').hidden=view!=='queue';
      $('playNext').disabled=!d.queue.length;
      $('autoNext').checked=d.autoplay;
      $('clearRecent').hidden=view!=='recent'||!d.recent.length;
      const clips=view==='tiles'&&waiting>Date.now()&&!d.search?[]:d[view];
      const key=JSON.stringify([view,clips.map(x=>[x.id,x.title]),d.stars.map(x=>x.id),d.queue.map(x=>x.id),waiting>Date.now()]);
      if(key===signature)return;
      signature=key;
      const rows=$('clipRows');rows.replaceChildren();
      if(!clips.length)rows.textContent=view==='tiles'?(waiting>Date.now()?'Đang tìm trên TV…':'Chưa thấy video. Mở Trang chủ hoặc tìm trên TV rồi tải lại.'):'Danh sách trống.';
      for(const x of clips){
        const row=node('div'),img=node('img');
        img.alt='';img.referrerPolicy='no-referrer';img.loading='lazy';img.src=thumb(x.id);
        const resume=view==='recent'&&x.position>5&&x.position<x.duration-5;
        const play=button('',()=>act('play',x.id,resume));
        const desc=node('span',x.title);
        desc.append(node('small',resume?'Xem tiếp · '+clock(x.position):x.duration?clock(x.duration):'Phát trên TV'));
        play.append(img,desc);
        const queued=d.queue.some(c=>c.id===x.id),starred=d.stars.some(c=>c.id===x.id);
        row.append(play,button(starred?'★':'☆',()=>act('favorite',x.id),starred?'Bỏ yêu thích':'Yêu thích'),
          button(queued?'−':'+',()=>act(queued?'remove':'queue',x.id),queued?'Bỏ khỏi hàng đợi':'Thêm vào hàng đợi'));
        rows.append(row);
      }
    }
    async function act(op,id,value){
      if(!api||document.hidden)return;
      const rev=++requestId;
      try{
        if(op!=='list')$('mediaNote').textContent='';
        const data=await api('agent/library',{op,id,value},AbortSignal.timeout?.(7000));
        if(rev!==requestId||!api)return;
        render(data);
        if(op==='play'||op==='next')$('mediaNote').textContent='Đã yêu cầu phát trên TV.';
        return true;
      }catch(e){
        if(rev!==requestId)return;
        if(op!=='list'||model)$('mediaNote').textContent=error(e);
        if(e.status===403||e.status===503)clearInterval(timer);
      }
    }
    for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>choose(b.dataset.view);
    $('collection').onchange=e=>choose(e.target.value);
    $('love').onclick=()=>act('favorite',model.now.id);
    $('scrub').oninput=e=>{dragging=true;$('elapsed').textContent=clock(+e.target.value);};
    $('scrub').onchange=e=>{dragging=false;act('seek',e.target.dataset.video,+e.target.value);};
    $('scrub').onpointercancel=()=>{dragging=false;};
    $('videoRefresh').onclick=()=>act('list');
    $('autoNext').onchange=e=>act('auto',null,e.target.checked);
    $('playNext').onclick=()=>act('next');
    $('clearRecent').onclick=()=>{if(confirm('Xóa lịch sử TV PC cho tất cả remote?'))act('clear');};
    $('sleepTV').onchange=e=>{if(e.target.value!=='active')act('timer',null,+e.target.value);};
    $('nightMode').onclick=async()=>{
      if(!confirm('Giảm âm lượng xuống tối đa 10% và ẩn TV sau 30 phút?'))return;
      if(!isMuted&&currentVolume>10)sendControl('setVolume',10);
      if(await act('timer',null,30))$('sleepTV').value='30';
    };
    $('showMode').onclick=async()=>{
      const level=parseInt($('savedLevel').textContent,10);
      if(!level||!confirm('Mở YouTube TV ở mức '+level+'% và hủy hẹn giờ?'))return;
      if(isStandby)await setStandby(false);
      if(isStandby===false){sendControl('tvHome');sendControl('setVolume',level);await act('timer',null,0);}
    };
    function stop(){
      epoch++;requestId++;clearInterval(timer);api=model=null;dragging=false;waiting=0;
      $('mediaHub').hidden=true;
      $('clipRows').replaceChildren();$('cover').removeAttribute('src');
      $('clipName').textContent=$('timerNote').textContent=$('mediaNote').textContent='';
      choose('pad');
    }
    return {stop,start(client){
      api=client;act('list');timer=setInterval(()=>act('list'),4000);
    },search(){
      if(!api)return;
      const token=epoch;
      waiting=Date.now()+6500;choose('tiles');
      for(const ms of [1200,3400,6800])setTimeout(()=>{if(token===epoch)act('list');},ms);
    }};
  }
  window.mediaHub=media();
  function apps(){
    let call,data,epoch=0,timer,busy=false;
    const note=s=>$('launchNote').textContent=s;
    function draw(){
      if(!data)return;
      const grid=$('appGrid'),list=$('appResults');
      const expanded=new Set([...list.querySelectorAll('details[open]')].map(el=>el.dataset.app));
      grid.replaceChildren();list.replaceChildren();
      const query=$('appFilter').value.trim().toLowerCase();
      for(const app of data.rows){
        const icon=app.icon?node('img'):node('span',app.name.slice(0,1));
        if(app.icon){icon.alt='';icon.src='data:image/png;base64,'+app.icon;}
        const state=app.running?'Đang chạy':'Đã tắt';
        if(app.pin||app.camera){
          const tile=button('',()=>run(app,'open'));
          tile.append(icon,node('b',app.name),node('small',state));
          tile.dataset.live=String(app.running);grid.append(tile);
        }
        if(!app.name.toLowerCase().includes(query))continue;
        const group=node('details'),title=node('summary',app.name+' · '+state+(app.pin?' ★':''));
        group.dataset.app=app.id;group.open=expanded.has(app.id);group.append(title);
        const tools=node('div');tools.className='appTools';
        tools.append(button(app.running?'Hiện cửa sổ':'Mở',()=>run(app,'open')),button(app.pin?'Bỏ ghim':'Ghim',()=>run(app,'pin',!app.pin)));
        if(app.camera){
          tools.append(button('Chế độ camera',()=>run(app,'camera')),button(app.recover?'Tắt tự khôi phục':'Tự khôi phục',()=>run(app,'recover',!app.recover)));
        }
        if(app.window){
          for(const [op,label] of [['min','Thu nhỏ'],['max','Phóng to'],['restart','Mở lại'],['close','Đóng']])
            tools.append(button(label,()=>run(app,op)));
        }
        if(app.running)tools.append(button('Xem tiến trình',()=>document.querySelector('[data-page=openWindows]').click()));
        if(data.screens.length>1){
          const select=node('select');select.setAttribute('aria-label','Màn hình cho '+app.name);
          select.add(new Option('Chọn màn hình',''));
          for(const s of data.screens)select.add(new Option('Màn hình '+s.number+(s.primary?' · Chính':''),s.number));
          select.value=app.screen||'';
          select.onchange=()=>{if(select.value)run(app,'move',undefined,+select.value);};
          tools.append(select);
        }
        group.append(tools,node('small',app.note||''));list.append(group);
      }
      if(!grid.childElementCount){
        const hint=node('small','Ghim ứng dụng bên dưới để mở nhanh.');
        grid.append(hint);
      }
      if(!list.childElementCount)list.textContent='Không tìm thấy ứng dụng phù hợp.';
    }
    async function load(){
      const rev=epoch;
      try{
        const result=await call('launcher',{op:'list'});
        if(rev===epoch){data=result;draw();}
      }catch(e){if(rev===epoch){$('appGrid').textContent=error(e);note('');}}
    }
    async function run(app,op,value,screen){
      if(busy||!call)return;
      const prompt={close:'Đóng cửa sổ? Có thể ngắt hình hoặc ghi hình.',restart:'Đóng rồi mở lại? Hình có thể gián đoạn.',
        recover:value?'Mở lại khi ứng dụng thoát do lỗi, tối đa 3 lần trong 10 phút?':'Dừng tự khôi phục?',
        camera:'Mở ứng dụng và ẩn TV? Tác vụ khi ẩn TV cũng sẽ chạy.'}[op];
      if(prompt&&!confirm(app.name+' · '+prompt))return;
      const rev=epoch;
      busy=true;note('Đang xử lý…');
      try{
        await call('launcher',{id:app.id,op:op==='camera'?'open':op,value,screen,confirm:!!prompt});
        if(rev!==epoch)return;
        if(op==='camera'&&isStandby===false)await setStandby(true);
        if(rev!==epoch)return;
        note(app.name+' · '+(op==='pin'||op==='recover'?'Đã lưu':'Đã gửi yêu cầu tới Windows.'));
        clearTimeout(timer);timer=setTimeout(load,800);
      }catch(e){if(rev===epoch)note(error(e));}
      finally{if(rev===epoch)busy=false;}
    }
    $('launchRefresh').onclick=()=>{note('');load();};
    $('appFilter').oninput=draw;
    $('checkNetwork').onclick=async()=>{
      const rev=epoch;
      $('quickNetwork').textContent='Đang đo…';
      const [wifi,bt]=await Promise.all([call('wireless',{action:'wifi'}).catch(()=>null),call('wireless',{action:'list'}).catch(()=>null)]);
      if(rev!==epoch)return;
      const signal=wifi?.rows[0];
      $('quickNetwork').textContent='Wi-Fi '+(signal?(wifi.percent!=null?wifi.percent+'%':signal.bars+'/5'):'—')+' · Bluetooth '+(bt?.rows.filter(r=>r.connected).map(r=>r.name).join(', ')||'—');
    };
    function stop(){
      epoch++;clearTimeout(timer);call=data=null;busy=false;
      $('allApps').open=false;$('appFilter').value='';
      for(const id of ['quickNetwork','quickHealth','appGrid','appResults','launchNote'])$(id).replaceChildren();
    }
    return {stop,start(fn){call=fn;load();}};
  }
  window.appHub=apps();
})();
