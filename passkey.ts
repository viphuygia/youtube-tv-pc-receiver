import { generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';

export type Passkey={id:string;publicKey:string;counter:number;origin:string};
export function passkeys(){
  const pending=new Map<string,{register:boolean;challenge:string;origin:string;until:number}>();
  const reset=(owner?:string)=>owner?pending.delete(owner):pending.clear();
  async function begin(owner:string,origin:string,credential?:Passkey){
    const rpID=new URL(origin).hostname;
    const opts=credential ? await generateAuthenticationOptions({rpID,timeout:60000,
      allowCredentials:[{id:credential.id}],userVerification:'required'}) :
      await generateRegistrationOptions({rpID,rpName:'TV PC',userName:'Remote '+owner.slice(0,6),
        timeout:60000,authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'preferred'}});
    pending.set(owner,{register:!credential,challenge:opts.challenge,origin,until:Date.now()+60000});
    return opts;
  }
  async function finish(owner:string,origin:string,response:any,credential?:Passkey):Promise<Passkey>{
    const ticket=pending.get(owner);
    reset(owner);
    if(!ticket || ticket.origin!==origin || ticket.until<=Date.now() || ticket.register!==!credential) throw Error();
    const opts={response,expectedOrigin:origin,expectedRPID:new URL(origin).hostname,
      expectedChallenge:ticket.challenge,requireUserVerification:true};
    if(credential){
      if(response.id!==credential.id || credential.origin!==origin) throw Error();
      const result=await verifyAuthenticationResponse({...opts,credential:{...credential,publicKey:Buffer.from(credential.publicKey,'base64url')}});
      if(!result.verified) throw Error();
      return {...credential,counter:result.authenticationInfo.newCounter};
    }
    const result=await verifyRegistrationResponse(opts);
    if(!result.verified || !result.registrationInfo) throw Error();
    const {id,publicKey,counter}=result.registrationInfo.credential;
    return {id,publicKey:Buffer.from(publicKey).toString('base64url'),counter,origin};
  }
  return {begin,finish,reset};
}
