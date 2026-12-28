(()=>{
  const $=id=>document.getElementById(id);
  let timer;
  async function post(path,body={}){
    const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-TV-PC':'1'},body:JSON.stringify(body)});
    if(!res.headers.get('content-type')?.includes('application/json'))throw Error('Hãy mở SETUP-IPHONE.bat trên máy tính chạy TV PC.');
    const data=await res.json();
    if(!res.ok)throw Error(data.error);
    return data;
  }
  function scope(){
    $('scope').textContent=$('protect').checked?'PIN mở remote, cài đặt và bảo trì trong 15 phút. Cần bật để chia sẻ màn hình.':
      'PIN chỉ mở cài đặt và bảo trì. Điện thoại đã ghép đôi vẫn xem dữ liệu PC, chạy tác vụ và điều khiển TV khi chưa nhập PIN.';
  }
  $('protect').onchange=scope;
  async function setup(action){
    $('activate').disabled=true;
    try{
      const d=await post('/setup-iphone/'+action);
      $('enable').hidden=d.ready;
      if(!d.ready){$('notice').textContent='Chỉ cần thiết lập một lần trên PC và trên từng iPhone.';return;}
      const jobs=await post('/api/pc/agent/jobs');
      $('notice').textContent='HTTPS đã bật. Máy tính đã sẵn sàng.';
      $('steps').hidden=false;
      $('pinForm').hidden=jobs.settingsPin;
      $('change').hidden=!jobs.settingsPin;
      $('existing').textContent=jobs.settingsPin?'Đã đặt PIN cố định. Bạn có thể giữ nguyên PIN.':
        jobs.hasPin?'PIN mới sẽ thay PIN bảo trì cũ.':'Dùng PIN riêng cho TV PC. Không dùng mã mở khóa điện thoại.';
      $('protect').checked=!jobs.settingsPin||jobs.protected;
      scope();
      if(d.rootQR){
        $('trust').hidden=false;
        $('certQR').src=d.rootQR;
        $('certName').textContent=d.name;
        $('fingerprint').textContent='SHA-256 · '+d.fingerprint;
        $('expiry').textContent='Hạn dùng '+new Date(d.validTo).toLocaleDateString('vi-VN');
      }else $('linkTitle').textContent='2. Ghép đôi iPhone';
      $('remoteQR').src=d.qr;
      $('address').textContent=d.url;
    }catch(e){$('notice').textContent=e.message;}
    finally{$('activate').disabled=false;}
  }
  $('activate').onclick=()=>setup('enable');
  $('change').onclick=()=>{
    $('pinForm').hidden=false;
    $('change').hidden=true;
    $('existing').textContent='Đổi PIN sẽ khóa các phiên đang mở và gỡ liên kết passkey.';
    $('pin').focus();
  };
  $('pinForm').onsubmit=async e=>{
    e.preventDefault();
    if($('pin').value!==$('repeat').value){$('pinNote').textContent='Hai PIN chưa khớp.';return;}
    const button=e.target.querySelector('button');
    button.disabled=true;
    try{
      await post('/api/pc/agent/maintenance-pin',{pin:$('pin').value,settings:true,protect:$('protect').checked});
      $('pinForm').reset();
      $('digits').textContent='';
      $('pinNote').textContent='Đã lưu PIN. Bạn có thể dùng lại sau mỗi lần khởi động.';
      await setup('status');
    }catch(err){$('pinNote').textContent=err.message;}
    finally{button.disabled=false;}
  };
  $('pair').onclick=async()=>{
    try{
      const {code}=await post('/api/pc/code');
      $('digits').textContent=code;
      clearTimeout(timer);
      timer=setTimeout(()=>$('digits').textContent='',120000);
    }catch(e){$('notice').textContent=e.message;}
  };
  setup('status');
})();
