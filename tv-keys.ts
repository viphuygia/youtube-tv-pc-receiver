const codes = {ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Enter:13,Escape:27} as const;
export function tvKey(key:unknown):key is keyof typeof codes {
  return typeof key==='string' && Object.hasOwn(codes,key);
}
export function onTvPage(url:string){
  try{
    const parsed=new URL(url);
    return parsed.origin==='https://www.youtube.com' && /^\/tv(?:\/|$)/.test(parsed.pathname);
  }catch{return false;}
}
export function pressTvKey(key:unknown,send:(method:string,params:Record<string,unknown>)=>unknown){
  if(!tvKey(key))return;
  const params={key,code:key,windowsVirtualKeyCode:codes[key],nativeVirtualKeyCode:codes[key]};
  send('Input.dispatchKeyEvent',{type:'rawKeyDown',...params});
  send('Input.dispatchKeyEvent',{type:'keyUp',...params});
}
