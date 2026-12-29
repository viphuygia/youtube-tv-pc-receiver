window.panel=(()=>{
  const $=id=>document.getElementById(id);
  const tools=['processes','files','restart'];
  const supportsKey=!!(window.PublicKeyCredential?.parseCreationOptionsFromJSON &&
    window.PublicKeyCredential?.parseRequestOptionsFromJSON && PublicKeyCredential.prototype.toJSON);
  let call, timer, deadline=0, ticket, revision=0, busy=false, available=false, generation=0;
  const message=e=>e instanceof TypeError?'Chưa xác nhận được trạng thái. Kiểm tra kết nối PC.':e.message;
  const buttons=()=>tools.forEach(id=>$(id).disabled=busy||!available);
  function tick(){
    const seconds=Math.ceil((deadline-Date.now())/1000);
    $('powerTime').textContent=seconds>0?'Khởi động lại sau '+seconds+' giây':'Đang kiểm tra Windows…';
    if(seconds<=0){clearInterval(timer);refresh();}
  }
  function display(d){
    clearInterval(timer);
    const hours=Math.floor(d.uptime/3600);
    $('uptime').textContent='Đã chạy '+(hours>=24?Math.floor(hours/24)+' ngày ':'')+hours%24+' giờ '+Math.floor(d.uptime/60)%60+' phút';
    $('desktopAccess').hidden=d.secure && d.canEdit;
    $('desktopTools').hidden=!d.secure||!d.canEdit;
    $('desktopAccess').textContent=d.secure?'Mở quyền điều khiển Windows':'Thiết lập HTTPS để điều khiển Windows';
    $('desktopNote').textContent=d.note;
    $('powerPending').hidden=!d.remaining;
    available=d.secure && d.canEdit && !d.remaining && !d.running;
    buttons();
    if(d.remaining){
      deadline=Date.now()+d.remaining;
      timer=setInterval(tick,250);
      tick();
    }else if(d.running) timer=setTimeout(refresh,1800);
  }
  async function refresh(){
    if(!call || busy || document.hidden) return;
    const id=++revision;
    try{const state=await call('desktop-status');if(id===revision)display(state);}
    catch(e){if(id===revision){available=false;buttons();$('desktopNote').textContent=message(e);}}
  }
  async function send(action){
    if(!call||busy)return;
    const id=++revision;
    busy=true;buttons();
    try{
      const data=await call('desktop',action==='restart'?{action,key:ticket}:{action});
      if(id!==revision)return;
      if(action==='prepare'){
        ticket=data.key;
        $('restartPC').textContent=$('health').textContent;
        $('restartDialog').showModal();
      }else display(data);
    }catch(e){
      if(id===revision){
        $('desktopNote').textContent=message(e);
        if(!$('powerPending').hidden)$('powerTime').textContent=message(e);
      }
    }finally{if(id===revision){busy=false;buttons();}}
  }
  $('desktopAccess').onclick=()=>document.querySelector('[data-page="preferences"]').click();
  for(const id of tools) $(id).onclick=()=>send(id==='restart'?'prepare':id);
  $('backPower').onclick=()=>$('restartDialog').close();
  $('startPower').onclick=()=>{send('restart');$('restartDialog').close();};
  $('cancelPower').onclick=()=>send('cancel');
  function stop(){
    clearInterval(timer);
    generation++;revision++;call=null;ticket=null;available=busy=false;
    buttons();$('restartDialog').close();$('powerPending').hidden=true;
    $('deviceList').replaceChildren();
    for(const id of ['restartPC','deviceNote','desktopNote','uptime'])$(id).textContent='';
  }
  async function devices(id,remove){
    try{
      const result=await call(remove?'disconnect':'devices',remove?{id:remove}:{});
      if(id!==generation)return;
      $('deviceList').replaceChildren(...result.devices.map(d=>{
        const row=document.createElement('div'),label=document.createElement('div');
        row.className='line';
        label.textContent=d.label+' · '+(d.secure?'HTTPS':'HTTP')+(d.current?' · Máy này':'');
        const date=document.createElement('small');
        date.textContent='Ghép '+new Date(d.pairedAt).toLocaleString('vi-VN');
        label.append(date);row.append(label);
        if(!d.current){
          const button=document.createElement('button');button.textContent='Ngắt';
          button.onclick=()=>{if(confirm('Ngắt '+d.label+' ghép lúc '+date.textContent.slice(5)+'?'))devices(id,d.id);};
          row.append(button);
        }
        return row;
      }));
      if(!result.devices.length)$('deviceList').textContent='Chưa ghép thiết bị.';
    }catch(e){if(id===generation)$('deviceNote').textContent=message(e);}
  }
  function security(d,local){
    $('backgroundOption').hidden=local||!d.protected;
    const ready=d.canEdit && supportsKey && d.passkeyReady;
    $('saveKey').hidden=!ready||d.registered;
    $('removeKey').hidden=!d.canEdit||!d.registered;
    $('keyHelp').textContent=local?'Đăng ký passkey trên iPhone.':
      !d.canEdit?'Mở quyền cài đặt để quản lý thiết bị.':
      !d.passkeyReady?'Passkey cần PIN bảo vệ và tên miền HTTPS thay cho IP.':
      !supportsKey?'Trình duyệt chưa hỗ trợ passkey cho TV PC.':
      d.registered?'Đã liên kết passkey. Đổi PIN sẽ gỡ liên kết.':'Dùng Face ID hoặc xác thực của thiết bị để mở remote.';
    const id=++generation;
    $('deviceList').replaceChildren();
    if(d.canEdit)devices(id);
  }
  async function keyFlow(client,login){
    const opts=await client(login?'passkey-login':'passkey-create');
    const key=login?await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(opts)}):
      await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(opts)});
    await client(login?'passkey-verify':'passkey-save',key.toJSON());
  }
  for(const id of ['saveKey','removeKey'])$(id).onclick=async()=>{
    $(id).disabled=true;
    try{
      if(id==='saveKey')await keyFlow(call,false);
      else if(confirm('Gỡ liên kết passkey của thiết bị này?'))await call('passkey-remove');
      else return;
      $('deviceNote').textContent=id==='saveKey'?'Đã đăng ký passkey.':'Đã gỡ liên kết.';
      security(await call('jobs'),false);
    }catch(e){$('deviceNote').textContent=message(e);}
    finally{$(id).disabled=false;}
  };
  try{$('backgroundLock').checked=localStorage.getItem('tvpc.autoLock')==='1';}catch{}
  $('backgroundLock').onchange=()=>{
    try{localStorage.setItem('tvpc.autoLock',$('backgroundLock').checked?'1':'0');}
    catch{$('deviceNote').textContent='Không thể lưu lựa chọn trên trình duyệt này.';}
  };
  $('dismissDevice').onclick=()=>$('newDevice').hidden=true;
  function notify(time){
    if(!time)return;
    try{
      const old=Number(localStorage.getItem('tvpc.lastPair'));
      if(old && old<time)$('newDevice').hidden=false;
      localStorage.setItem('tvpc.lastPair',String(time));
    }catch{}
  }
  return {start(client){call=client;},stop,refresh,security,notify,keyFlow,supportsKey};
})();
