(()=>{
  const $=id=>document.getElementById(id);
  const active=new Set();
  const note=text=>$('hint').textContent=text;
  let serial=0;
  fetch('/api/pc/agent/screens',{method:'POST',headers:{'X-TV-PC':'1','Content-Type':'application/json'},body:'{}'})
    .then(r=>r.json()).then(d=>{
      if(!d.local||!d.ready)return note('Bật HTTPS và PIN bảo vệ trong TV PC rồi tải lại trang này.');
      if(!navigator.mediaDevices?.getDisplayMedia)return note('Mở trang trên Chrome hoặc Edge bằng localhost.');
      $('choose').disabled=false;
      note('Chưa chia sẻ. Mỗi lần chọn thêm một nguồn, tối đa 4 nguồn.');
    }).catch(()=>note('Không kết nối được TV PC.'));
  function stopAll(){for(const stop of active)stop();}
  $('end').onclick=stopAll;
  window.addEventListener('pagehide',stopAll);
  $('choose').onclick=async()=>{
    $('choose').disabled=true;
    let stream,events;
    const video=document.createElement('video');
    const row=document.createElement('section');
    function stop(){
      active.delete(stop);
      events?.close();
      stream?.getTracks().forEach(t=>t.stop());
      video.srcObject=null;
      row.remove();
      $('end').hidden=!active.size;
      $('choose').disabled=active.size>=4;
      note(active.size?'Đang chia sẻ '+active.size+' nguồn.':'Đã dừng chia sẻ.');
    }
    try{
      stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:2,max:5}},audio:false});
      active.add(stop);
      const track=stream.getVideoTracks()[0];
      track.onended=stop;
      video.muted=true;video.srcObject=stream;
      await video.play();
      if(!active.has(stop))return;
      const name=$('label').value.trim()||'Màn hình '+(++serial);
      $('label').value='';
      const label=document.createElement('strong'),status=document.createElement('small'),button=document.createElement('button');
      label.textContent=name;status.textContent='Đang kết nối…';
      button.textContent='Dừng';button.onclick=stop;
      row.append(label,button,status);$('publishing').append(row);
      $('end').hidden=false;
      events=new EventSource('/share/events?label='+encodeURIComponent(name));
      events.onerror=()=>{stop();note('Đã ngắt chia sẻ. Kiểm tra kết nối, PIN và giới hạn 4 nguồn.');};
      let id;
      events.onmessage=async e=>{
        const msg=JSON.parse(e.data);
        if(msg.id){id=msg.id;status.textContent='Đang chia sẻ · Chờ yêu cầu từ remote';note('Đang chia sẻ '+active.size+' nguồn.');return;}
        if(!active.has(stop)||track.muted||track.readyState!=='live'||video.readyState<2)return;
        try{
          const canvas=document.createElement('canvas');
          const scale=Math.min(1,msg.height/video.videoHeight,msg.height*16/9/video.videoWidth);
          canvas.width=Math.round(video.videoWidth*scale);
          canvas.height=Math.round(video.videoHeight*scale);
          canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
          const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.8));
          canvas.width=0;
          if(!blob||!active.has(stop)||track.muted||track.readyState!=='live')return;
          const res=await fetch('/share/frame',{method:'POST',headers:{'X-TV-Source':id,'X-TV-Frame':msg.token},body:blob});
          if(!res.ok)throw Error();
          status.textContent='Vừa gửi ảnh lúc '+new Date().toLocaleTimeString('vi-VN');
        }catch{status.textContent='Chưa gửi được ảnh. Kiểm tra kết nối.';}
      };
    }catch(e){stop();note(e.name==='NotAllowedError'?'Đã bỏ qua lựa chọn.':'Không thể chia sẻ nguồn này.');}
    finally{$('choose').disabled=active.size>=4;}
  };
})();
