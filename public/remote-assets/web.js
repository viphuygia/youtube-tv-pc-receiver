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
  function stop(){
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
