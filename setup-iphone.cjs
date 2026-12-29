const http=require('node:http');
const {spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const path=require('node:path');

function probe(port){
  return new Promise(resolve=>{
    const req=http.get({host:'127.0.0.1',port,path:'/setup-iphone',agent:false,signal:AbortSignal.timeout(2000)},res=>{
      let body='';
      res.setEncoding('utf8');
      res.on('data',chunk=>{
        body+=chunk;
        if(body.length>256000)res.destroy();
      });
      res.on('end',()=>resolve(res.statusCode===200 && body.includes('/remote-assets/setup-iphone.js')?'ready':'other'));
      res.on('close',()=>resolve('timeout'));
    });
    req.on('error',e=>resolve(e.code==='ECONNREFUSED'?'offline':'timeout'));
  });
}
function launch(){
  return new Promise((resolve,reject)=>{
    const app=spawn(path.join(__dirname,'YouTubeTV.exe'),['--remote-only'],{
      cwd:__dirname,detached:true,windowsHide:true,stdio:'ignore'
    });
    app.once('error',reject);
    app.once('spawn',()=>{app.unref();resolve();});
  });
}
async function setup(port,start){
  let started=false;
  const end=Date.now()+35000;
  while(Date.now()<end){
    const state=await probe(port);
    if(state==='ready')return;
    if(state==='other')throw Error('Cong '+port+' dang chay ung dung khac hoac TV PC cu. Hay dong ban cu va mo lai TV PC da cap nhat.');
    if(state==='offline'&&!started){await start();started=true;}
    console.log('Dang cho TV PC tren cong '+port+'... '+Math.max(0,Math.ceil((end-Date.now())/1000))+'s');
    await delay(1000);
  }
  throw Error('TV PC khong phan hoi. Kiem tra cong '+port+' va mo lai ung dung.');
}
module.exports={setup};
if(require.main===module)setup(8547,launch).catch(e=>{console.error(e.message);process.exitCode=1;});
