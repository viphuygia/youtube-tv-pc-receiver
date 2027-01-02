import fs from 'node:fs';

type Clip={id:string;title:string;position:number;duration:number};
type Player={ready:()=>boolean;send:(command:Record<string,unknown>)=>void;hide:()=>Promise<void>};
const valid=(id:unknown):id is string=>typeof id==='string'&&/^[\w-]{11}$/.test(id);
const seconds=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?Math.max(0,Math.min(604800,Math.floor(n))):0;
function clip(item:any):Clip|null{
  if(!item||!valid(item.id))return null;
  return {id:item.id,title:typeof item.title==='string'&&item.title.trim()?item.title.slice(0,160):'Video YouTube',position:seconds(item.position),duration:seconds(item.duration)};
}
function unique(items:any,limit:number){
  const result:Clip[]=[];
  if(Array.isArray(items))for(const raw of items.slice(0,limit)){
    const item=clip(raw);
    if(item&&!result.some(x=>x.id===item.id))result.push(item);
  }
  return result;
}
export function createLibrary(file:string,player:Player){
  let stored:any={};
  try{stored=JSON.parse(fs.readFileSync(file,'utf8'))||{};}catch{}
  let recent=unique(stored.recent,50),stars=unique(stored.stars,100),queue=unique(stored.queue,40);
  let home:Clip[]=[],homeAt=0;
  let autoplay=stored.autoplay!==false,now:Clip|null=null,tiles:Clip[]=[],search=false,stamp=0,lastSave=0;
  let sleepUntil=0,sleep:NodeJS.Timeout|undefined,pending:{id:string;position:number;until:number}|undefined;
  let message='',ignored='',ended='',playing=false;
  function save(){
    try{
      fs.writeFileSync(file+'.tmp',JSON.stringify({recent,stars,queue,autoplay}),{mode:0o600});
      fs.renameSync(file+'.tmp',file);
      lastSave=Date.now();
    }catch{message='Không lưu được thư viện trên PC.';}
  }
  function play(item:Clip,position=0){
    if(!player.ready())throw Error('Bật YouTube TV và đóng trang web khác trước.');
    pending={id:item.id,position,until:Date.now()+20000};
    player.send({action:'castVideo',videoId:item.id});
    if(now?.id===item.id)player.send({action:'play'});
  }
  function report(data:any){
    if(!player.ready())return;
    const item=clip(data.current);
    stamp=Date.now();
    if(Array.isArray(data.tiles)){
      tiles=unique(data.tiles,24);
      search=data.search===true;
      if(!item&&!search&&data.home===true&&tiles.length){home=tiles;homeAt=Date.now();}
    }
    if(!item){now=null;playing=false;return;}
    const changed=now?.id!==item.id;
    now=item;
    playing=data.playing===true;
    if(changed){ignored='';ended='';}
    if(pending&&pending.until<Date.now()){pending=undefined;message='TV chưa xác nhận phát video.';}
    if(pending?.id===item.id && playing && (item.duration||!pending.position)){
      if(pending.position>0 && pending.position<item.duration-5)
        player.send({action:'seekTo',value:pending.position});
      queue=queue.filter(x=>x.id!==item.id);
      pending=undefined;save();
    }
    if(playing && item.id!==ignored){
      recent=[item,...recent.filter(x=>x.id!==item.id)].slice(0,50);
      if(changed||Date.now()-lastSave>15000)save();
    }
    if(data.ended===true && ended!==item.id && item.duration>0 && item.position>=item.duration-3){
      ended=item.id;
      const old=recent.find(x=>x.id===item.id);
      if(old)old.position=0;
      save();
      if(autoplay&&queue.length&&!pending)play(queue[0]);
    }
    if(playing&&item.position<item.duration-5)ended='';
  }
  function request(body:Record<string,unknown>){
    const {op,id,value}=body;
    const live=player.ready()&&Date.now()-stamp<12000;
    const visible=tiles.filter(x=>x.id!==now?.id);
    const fallback=!!now&&!search&&!visible.length&&Date.now()-homeAt<900000;
    const suggestions=fallback?home.filter(x=>x.id!==now?.id):visible;
    const item=[now,...suggestions,...stars,...queue,...recent].find(x=>x&&x.id===id);
    if(op!=='list')message='';
    if(op==='timer'&&typeof value==='number'&&[0,15,30,45,60,90,120].includes(value)){
      clearTimeout(sleep);sleepUntil=value?Date.now()+value*60000:0;
      if(value){
        sleep=setTimeout(()=>{sleepUntil=0;void player.hide().catch(()=>{message='Không ẩn được TV.';});},value*60000);
        sleep.unref();
      }
    }else if(op==='auto'&&typeof value==='boolean'){autoplay=value;save();}
    else if(op==='clear'){recent=[];ignored=now?.id||'';save();}
    else if(op==='next'&&queue.length)play(queue[0]);
    else if(op==='seek'&&live&&now&&id===now.id&&typeof value==='number'&&value>=0&&value<=now.duration){
      player.send({action:'seekTo',value:seconds(value)});
    }else if(item && op==='play')play(item,value===true?recent.find(x=>x.id===id)?.position:0);
    else if(item && op==='favorite'){
      stars=stars.some(x=>x.id===id)?stars.filter(x=>x.id!==id):[item,...stars].slice(0,100);
      save();
    }else if(item && op==='queue'){
      if(queue.length>=40)throw Error('Hàng đợi đã đủ 40 video.');
      if(!queue.some(x=>x.id===id))queue.push(item);
      save();
    }else if(item && op==='remove'){queue=queue.filter(x=>x.id!==id);save();}
    else if(op!=='list')throw Error('Danh sách đã thay đổi. Hãy chọn lại video.');
    return {now:live?now:null,tiles:live?suggestions:[],fallback:live&&fallback,search:live&&search,
      recent,stars,queue,autoplay,sleepUntil,playing:live&&playing,message};
  }
  return {request,report};
}
