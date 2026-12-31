import 'reflect-metadata';
import * as x from '@peculiar/x509';
import { X509Certificate, randomBytes, createPrivateKey } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { createSecureContext } from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import type {Express,Request} from 'express';
import QRCode from 'qrcode';

// Safari may request a conventional site icon without a paired session.
export function installAppleIcons(app:Express,assets:string){
  app.get(['/apple-touch-icon.png','/apple-touch-icon-precomposed.png',
    '/apple-touch-icon-180x180.png','/apple-touch-icon-180x180-precomposed.png'],(_req,res)=>{
    res.type('png').set('Cache-Control','public, max-age=3600');
    res.sendFile(path.join(assets,'tvpc-180.png'));
  });
}

// Issue exactly one leaf. The non-exportable CA signing key is never persisted.
export async function credentials(ip:string) {
  if(!isIPv4(ip)||!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))
    throw Error('Hãy kết nối PC với Wi-Fi hoặc mạng LAN riêng rồi thử lại.');
  const algorithm={name:'ECDSA',namedCurve:'P-256'};
  const ca=await crypto.subtle.generateKey(algorithm,false,['sign','verify']) as CryptoKeyPair;
  const leaf=await crypto.subtle.generateKey(algorithm,true,['sign','verify']) as CryptoKeyPair;
  const issuer='CN=TV PC '+randomBytes(5).toString('hex').toUpperCase();
  const base={notBefore:new Date(Date.now()-300000),notAfter:new Date(Date.now()+364*86400000),
    signingAlgorithm:{name:'ECDSA',hash:'SHA-256'}};
  const root=await x.X509CertificateGenerator.createSelfSigned({
    ...base,serialNumber:randomBytes(16).toString('hex'),name:issuer,keys:ca,extensions:[
      new x.BasicConstraintsExtension(true,0,true),
      new x.KeyUsagesExtension(x.KeyUsageFlags.keyCertSign|x.KeyUsageFlags.cRLSign,true),
      await x.SubjectKeyIdentifierExtension.create(ca.publicKey)
    ]});
  const site=await x.X509CertificateGenerator.create({
    ...base,serialNumber:randomBytes(16).toString('hex'),issuer,subject:'CN='+ip,
    publicKey:leaf.publicKey,signingKey:ca.privateKey,extensions:[
      new x.BasicConstraintsExtension(false,undefined,true),
      new x.KeyUsagesExtension(x.KeyUsageFlags.digitalSignature,true),
      new x.ExtendedKeyUsageExtension([x.ExtendedKeyUsage.serverAuth]),
      new x.SubjectAlternativeNameExtension([{type:'ip',value:ip}]),
      await x.SubjectKeyIdentifierExtension.create(leaf.publicKey),
      await x.AuthorityKeyIdentifierExtension.create(ca.publicKey)
    ]});
  const key=createPrivateKey({key:Buffer.from(await crypto.subtle.exportKey('pkcs8',leaf.privateKey)),format:'der',type:'pkcs8'})
    .export({format:'pem',type:'pkcs8'});
  const cert=site.toString('pem');
  createSecureContext({cert,key});
  const anchor=new X509Certificate(Buffer.from(root.rawData));
  const issued=new X509Certificate(cert);
  if(!issued.checkIP(ip)||!issued.verify(anchor.publicKey))throw Error('Không xác minh được chứng chỉ mới.');
  return {cert,key,root:anchor.raw};
}

type Setup={dir:string;html:string;port:number;local:(req:Request)=>boolean;ip:()=>string;
  url:(ip:string)=>string;ready:()=>boolean;custom:boolean;start:()=>Promise<void>};
export function installSetup(app:Express,opts:Setup){
  let busy=false,download='',expires=0;
  const rootFile=path.join(opts.dir,'iphone.cer');
  const certFile=path.join(opts.dir,'cert.pem');
  const keyFile=path.join(opts.dir,'key.pem');
  app.get('/setup-iphone',(req,res)=>{
    if(!opts.local(req))return res.sendStatus(403);
    res.set({'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    res.sendFile(opts.html);
  });
  app.get('/iphone/:ticket/TV-PC.cer',(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!download||req.params.ticket!==download||Date.now()>=expires||!fs.existsSync(rootFile))return res.sendStatus(404);
    res.type('application/x-x509-ca-cert').send(fs.readFileSync(rootFile));
  });
  app.post('/setup-iphone/:action',async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!opts.local(req)||req.get('origin')!==req.protocol+'://'+req.get('host')||
       req.get('X-TV-PC')!=='1'||!req.is('application/json'))return res.sendStatus(403);
    if(busy)return res.status(409).json({error:'Đang thiết lập. Thử lại sau vài giây.'});
    busy=true;
    try{
      const ip=opts.ip();
      if(req.params.action==='enable'&&!opts.ready()){
        if(opts.custom)throw Error('Máy đang dùng cấu hình HTTPS riêng. Kiểm tra chứng chỉ và cổng HTTPS.');
        if(!fs.existsSync(certFile)&&!fs.existsSync(keyFile)&&!fs.existsSync(rootFile)){
          const pair=await credentials(ip);
          fs.mkdirSync(opts.dir,{recursive:true,mode:0o700});
          const written:string[]=[];
          try{
            for(const [file,value] of [[rootFile,pair.root],[keyFile,pair.key],[certFile,pair.cert]] as const){
              fs.writeFileSync(file,value,{flag:'wx',mode:0o600});written.push(file);
            }
          }catch(err){for(const file of written)fs.unlinkSync(file);throw err;}
        }
        await opts.start();
      }
      if(!opts.ready())return res.json({ready:false});
      const url=opts.url(ip);
      const qr=(s:string)=>QRCode.toDataURL(s,{width:248,margin:3});
      const result={ready:true,url,qr:await qr(url)};
      if(opts.custom||!fs.existsSync(rootFile))return res.json(result);
      const root=new X509Certificate(fs.readFileSync(rootFile));
      const cert=new X509Certificate(fs.readFileSync(certFile));
      if(!cert.verify(root.publicKey)||!cert.checkIP(ip)||Date.parse(cert.validTo)<=Date.now())
        throw Error('IP đã đổi hoặc chứng chỉ hết hạn. Kiểm tra địa chỉ mạng của PC trước khi tiếp tục.');
      if(!download||Date.now()>=expires-60000){
        download=randomBytes(24).toString('hex');expires=Date.now()+600000;
      }
      return res.json({...result,rootQR:await qr('http://'+ip+':'+opts.port+'/iphone/'+download+'/TV-PC.cer'),
        name:root.subject.slice(3),fingerprint:root.fingerprint256,validTo:cert.validTo});
    }catch(e){
      const error=e instanceof Error && !('code' in e)?e.message:'Không bật được HTTPS. Kiểm tra quyền ghi và cổng HTTPS trên PC.';
      return res.status(400).json({error});
    }finally{busy=false;}
  });
}
