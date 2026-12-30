window.radioView=(()=>{
  const $=id=>document.getElementById(id);
  let generation=0,call,working=false;
  const note=text=>$('btNote').textContent=text;
  const error=e=>e instanceof TypeError?'Mất kết nối với PC.':e.message;
  function busy(value){
    working=value;
    for(const b of $('btControls').querySelectorAll('button'))b.disabled=value;
  }
  function stop(){
    generation++;
    $('btRows').replaceChildren();
    $('wifiReading').replaceChildren();
    $('btControls').hidden=$('btAccess').hidden=true;
    $('btState').textContent='';
    note('');
    busy(false);
  }
  async function measure(){
    const token=generation;
    const out=$('wifiReading');
    $('wifiRefresh').disabled=true;
    out.setAttribute('aria-busy','true');
    if(!out.childElementCount)out.textContent='Đang đo…';
    try{
      const data=await call('wireless',{action:'wifi'});
      if(token!==generation)return;
      out.textContent=data.rows.length?'':'PC chưa kết nối Wi-Fi.';
      for(const row of data.rows){
        const exact=Number.isFinite(data.percent);
        const value=exact?data.percent:row.bars;
        if(!Number.isFinite(value)){out.append('Windows chưa báo mức sóng.');continue;}
        const max=exact?100:5;
        const ratio=value/max;
        const reading=document.createElement('div');
        reading.className='wifiSample';
        reading.dataset.tone=ratio>=.6?'good':ratio>=.4?'fair':'weak';
        const level=document.createElement('strong');
        level.textContent=value+(exact?'%':'/5');
        const quality=document.createElement('span');
        quality.textContent=ratio>=.8?'Rất tốt':ratio>=.6?'Tốt':ratio>=.4?'Trung bình':'Yếu';
        const bars=document.createElement('div');
        bars.className='wifiBars';
        bars.setAttribute('aria-hidden','true');
        for(let i=0;i<5;i++){
          const bar=document.createElement('i');
          if(i<Math.ceil(ratio*5))bar.className='lit';
          bars.append(bar);
        }
        reading.append(level,quality,bars);
        out.append(reading);
      }
    }catch(e){if(token===generation)out.textContent=error(e);}
    finally{if(token===generation){out.removeAttribute('aria-busy');$('wifiRefresh').disabled=false;}}
  }
  function render(result,scan){
    $('btState').textContent=({On:'Đang bật',Off:'Đang tắt',Disabled:'Bị vô hiệu hóa',Missing:'Không có bộ Bluetooth'})[result.state]||'';
    const rows=$('btRows');
    rows.replaceChildren();
    $('btHint').textContent=scan?'Chọn đúng tên thiết bị. Nếu Windows yêu cầu mã, hãy xác nhận trên PC.':'Để thêm loa, bật chế độ ghép đôi trên loa rồi bấm Tìm thiết bị.';
    for(const device of result.rows.sort((a,b)=>Number(b.connected)-Number(a.connected)||a.name.localeCompare(b.name))){
      const row=document.createElement('div'),info=document.createElement('div');
      const name=document.createElement('b'),state=document.createElement('small');
      row.className='line';
      name.textContent=device.name;
      state.textContent=(scan?(device.key?'Có thể ghép đôi':'Chưa sẵn sàng'):device.connected?'Đã kết nối':'Đã ghép đôi')+' · '+device.suffix;
      info.append(name,state);row.append(info);
      if(device.key){
        const button=document.createElement('button');
        button.textContent=scan?'Ghép đôi':'Quên';
        if(!scan)button.className='forget';
        button.onclick=()=>{
          const prompt=scan?'Ghép đôi PC với ':'Quên thiết bị này trên PC? Bạn sẽ cần ghép đôi lại để sử dụng.\n';
          if(confirm(prompt+device.name+' · '+device.suffix))run(scan?'pair':'forget',device.key);
        };
        row.append(button);
      }
      rows.append(row);
    }
    if(!result.rows.length)rows.textContent=scan?'Chưa tìm thấy thiết bị. Kiểm tra chế độ ghép đôi rồi tìm lại.':'Chưa có thiết bị đã ghép đôi.';
  }
  async function run(action,key){
    if(working)return;
    const token=generation;
    const scan=action==='scan';
    busy(true);
    note(({list:'Đang đọc thiết bị…',scan:'Đang tìm thiết bị gần PC, vui lòng đợi khoảng 12 giây…',pair:'Đang ghép đôi. Kiểm tra yêu cầu xác nhận trên PC.',forget:'Đang gỡ ghép đôi…',settings:'Đang mở trên PC…'})[action]);
    try{
      const result=await call('wireless',{action,key});
      if(token!==generation)return;
      if(action==='settings'){note('Đã gửi yêu cầu mở Bluetooth trên PC.');return;}
      let message='';
      if(action==='pair'||action==='forget'){
        message=({Paired:'Đã ghép đôi.',AlreadyPaired:'Thiết bị đã ghép đôi.',Unpaired:'Đã quên thiết bị.',AlreadyUnpaired:'Đã gỡ trước đó.'})[result.outcome]
          ||'Chưa hoàn tất ('+result.outcome+'). Thử mở Bluetooth trên PC.';
        $('btRows').replaceChildren();
      }
      const data=message?await call('wireless',{action:'list'}):result;
      if(token!==generation)return;
      $('btList').setAttribute('aria-pressed',String(!scan));
      $('btScan').setAttribute('aria-pressed',String(scan));
      render(data,scan);
      note(message);
    }catch(e){if(token===generation){$('btRows').replaceChildren();note(error(e));}}
    finally{if(token===generation)busy(false);}
  }
  $('btAccess').onclick=()=>document.querySelector('[data-page=preferences]').click();
  $('wifiRefresh').onclick=measure;
  $('btSettings').onclick=()=>run('settings');
  $('btList').onclick=()=>run('list');
  $('btScan').onclick=()=>run('scan');
  return {stop,async start(client){
    call=client;
    const token=generation;
    measure();
    try{
      const status=await call('desktop-status');
      if(token!==generation)return;
      const ready=status.secure&&status.canEdit;
      $('btControls').hidden=!ready;
      $('btAccess').hidden=ready;
      if(ready)run('list');
      else note(status.secure?'Mở quyền cài đặt rồi quay lại Kết nối.':'Cần ghép đôi remote qua HTTPS.');
    }catch(e){if(token===generation)note(error(e));}
  }};
})();
