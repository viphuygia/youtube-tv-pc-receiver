import express, {type Express, type Request, type Response} from 'express';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

type Source={
  stream:Response; label:string; last:number;
  pending?:{token:string;finish:(frame?:Buffer)=>void};
};

// Only the local browser with an active picker grant can publish. No frame cache.
export function installScreenShare(app:Express, enabled:()=>boolean) {
  const sources=new Map<string,Source>();
  const local=(req:Request)=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress||'') &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.get('host')||'');
  app.use('/share',(req,res,next)=>{
    res.set({'Cache-Control':'no-store','X-Frame-Options':'DENY','Permissions-Policy':'display-capture=(self)',
      'Content-Security-Policy':"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    if(!local(req))return res.sendStatus(403);
    next();
  });
  app.get('/share',(_req,res)=>res.sendFile(path.join(path.dirname(fileURLToPath(import.meta.url)),'public','share.html')));
  app.get('/share/events',(req,res)=>{
    if(req.get('sec-fetch-site')!=='same-origin' || !enabled())return res.sendStatus(403);
    if(sources.size>=4)return res.sendStatus(429);
    const id=randomUUID();
    const label=String(req.query.label||'Màn hình').trim().slice(0,36);
    res.set({'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
    res.flushHeaders();
    const source:Source={stream:res,label,last:0};
    sources.set(id,source);
    res.write('data: '+JSON.stringify({id})+'\n\n');
    const heartbeat=setInterval(()=>res.write(': active\n\n'),15000);
    res.on('close',()=>{
      clearInterval(heartbeat);
      source.pending?.finish();
      sources.delete(id);
    });
  });
  app.post('/share/frame',(req,res,next)=>{
    if(req.get('origin')!==req.protocol+'://'+req.get('host') || !req.is('image/jpeg') ||
       !req.get('X-TV-Frame') || !enabled())return res.sendStatus(403);
    next();
  },express.raw({type:'image/jpeg',limit:'3mb',inflate:false}),(req,res)=>{
    const source=sources.get(req.get('X-TV-Source')||'');
    const pending=source?.pending;
    if(!pending || pending.token!==req.get('X-TV-Frame'))return res.sendStatus(409);
    const data=req.body;
    if(!Buffer.isBuffer(data)||data.length<4||data.readUInt16BE(0)!==0xffd8||data.readUInt16BE(data.length-2)!==0xffd9)
      return res.sendStatus(400);
    pending.finish(data);
    res.sendStatus(204);
  });
  function capture(id:string,height:number,viewer:Response):Promise<Buffer|undefined>{
    const source=sources.get(id);
    if(!source || source.pending || Date.now()-source.last<900)return Promise.resolve(undefined);
    source.last=Date.now();
    return new Promise(resolve=>{
      const token=randomUUID();
      const closed=()=>finish();
      const timer=setTimeout(closed,7000);
      function finish(frame?:Buffer){
        clearTimeout(timer);
        viewer.off('close',closed);
        source!.pending=undefined;
        resolve(frame);
      }
      viewer.once('close',closed);
      source.pending={token,finish};
      source.stream.write('data: '+JSON.stringify({token,height})+'\n\n');
    });
  }
  function stop(){
    for(const source of sources.values()){source.pending?.finish();source.stream.end();}
    sources.clear();
  }
  return {capture,stop,list:()=>Array.from(sources,([id,s])=>({id,label:s.label}))};
}
