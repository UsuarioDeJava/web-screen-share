// The source and both destinations negotiate the same codec and payload type.
// Only transport headers are rebuilt. Timestamps, sequence numbers and payloads
// come from OBS, including H.264, AV1 and Opus packets.
require('./shared/i18n'); // __ e __n (textos traduzidos)
const crypto=require('node:crypto');
function formats(sdp) {
  const rows=[];
  for(const section of sdp.split(/^m=/m).slice(1)){
    const kind=section.split(' ')[0];
    if(!['audio','video'].includes(kind) || rows.some(r=>r.kind===kind)) throw Error(__('Oferta OBS incompatível.'));
    const mid=/^a=mid:([^\s]+)\s*$/m.exec(section)?.[1];
    const maps=[...section.matchAll(/^a=rtpmap:(\d+) (\S+)/gm)];
    const payloads=section.split(/\r?\n/,1)[0].trim().split(/\s+/).slice(3);
    const map=payloads.map(pt=>maps.find(m=>m[1]===pt)).find(m=>{
      if(!m)return false;
      if(kind==='audio')return /^opus\/48000\/2$/i.test(m[2]);
      return /^AV1\/90000$/i.test(m[2]) || (/^H264\/90000$/i.test(m[2]) && /packetization-mode=1/.test(profile(m[1])));
    });
    function profile(pt){return section.split(/\r?\n/).find(l=>l.startsWith('a=fmtp:'+pt+' '))?.split(' ').slice(1).join(' ') || '';}
    if(!mid || !map) throw Error(__('Configure o OBS para AV1 ou H.264 e áudio Opus.'));
    rows.push({kind,mid,codec:map[2].split('/')[0].toUpperCase(),pt:Number(map[1]),profile:profile(map[1]),ssrc:crypto.randomInt(1,0xffffffff)});
  }
  if(!rows.some(r=>r.kind==='video')) throw Error(__('Oferta sem vídeo.'));
  return rows;
}
function packet(bytes,f) {
  if(bytes.length<12 || bytes[0]>>6!==2 || bytes[1]>=192 && bytes[1]<=223 || (bytes[1]&127)!==f.pt) return;
  let start=12+4*(bytes[0]&15);
  if(bytes[0]&16){if(start+4>bytes.length)return; start+=4+4*bytes.readUInt16BE(start+2);}
  const end=bytes.length-(bytes[0]&32?bytes.at(-1):0);
  if(end<=start)return;
  const out=Buffer.allocUnsafe(12+end-start);
  bytes.copy(out,0,0,12);out[0]=128;out.writeUInt32BE(f.ssrc,8);bytes.copy(out,12,start,end);
  return out;
}
// Prévia na mesma máquina: a extensão RTP playout-delay em 0/0 faz o Chromium mostrar o quadro
// assim que decodifica, sem a folga contra variação de rede (que no próprio PC não existe).
const PLAYOUT_DELAY_ID=5;
const PLAYOUT_DELAY_LINE='a=extmap:'+PLAYOUT_DELAY_ID+' http://www.webrtc.org/experiments/rtp-hdrext/playout-delay';
// out: cabeçalho de 12 bytes, sem CSRC nem extensão (ver packet), e a carga.
function withPlayoutDelay(out){
  const next=Buffer.allocUnsafe(out.length+8);
  out.copy(next,0,0,12);next[0]|=0x10;
  next[12]=0xbe;next[13]=0xde;next[14]=0;next[15]=1;next[16]=(PLAYOUT_DELAY_ID<<4)|2;next[17]=0;next[18]=0;next[19]=0;
  out.copy(next,20,12);
  return next;
}
// node-datachannel 0.33.6: a trilha que o coletor de lixo descarta continua na lista interna da
// biblioteca, e o cleanup() da saída do app usa essa memória já liberada: o app trava ou cai ao
// fechar. Toda trilha fica guardada até a saída. release() fecha a trilha e solta os callbacks
// dela (que seguram os pacotes do reenvio), então o que fica guardado é pequeno.
const kept=new Set();
function release(track){try{track?.close();}catch{/* já fechada */}}
function media(rtc,pc,f,outgoing,{lines=[]}={}){
  const desc=new rtc[f.kind==='audio'?'Audio':'Video']( // i18n-ok
f.mid,outgoing?'SendOnly':'RecvOnly');
  if(f.kind==='audio') desc.addOpusCodec(f.pt,f.profile);
  else if(f.codec==='AV1') desc.addVideoCodec(f.pt,'AV1',f.profile);
  else desc.addH264Codec(f.pt,f.profile);
  for(const line of lines)desc.parseSdpLine(line);
  if(outgoing) desc.addSSRC(f.ssrc,'obs','obs',f.kind);
  const track=pc.addTrack(desc);kept.add(track);
  if(!outgoing) track.setMediaHandler(new rtc.RtcpReceivingSession());
  else {
    const clock=f.kind==='audio'?48000:90000;
    const config=new rtc.RtpPacketizationConfig(f.ssrc,'obs',f.pt,clock);
    const reporter=new rtc.RtcpSrReporter(config);
    // Reenvio do que o servidor pedir (NACK): o do vídeo fica no obs-local, no ritmo.
    if(f.kind==='audio')reporter.addToChain(new rtc.RtcpNackResponder(256));
    track.setMediaHandler(reporter);
    return {track,config};
  }
  return {track};
}
function negotiate(pc,type,remote){
  return new Promise((resolve,reject)=>{
    let done=false;
    const finish=(err)=>{if(done)return;done=true;clearTimeout(timer);if(err) reject(err);else resolve(pc.localDescription().sdp);};
    const timer=setTimeout(()=>{if(pc.localDescription()?.sdp?.includes('a=candidate:')) finish();else finish(Error(__('ICE sem candidatos.')));},6500);
    pc.onGatheringStateChange(state=>{if(state==='complete')finish();});
    try {if(remote)pc.setRemoteDescription(remote,'offer');pc.setLocalDescription(type);}catch(e){finish(e);}
  });
}
// O pacote começa um quadro-chave? AV1: o cabeçalho de sequência vem antes de cada um (o
// primeiro OBU de um pacote com Z=0). H.264: IDR (5) ou SPS (7), sozinho, em STAP-A ou no
// primeiro fragmento FU-A. payload: a carga útil RTP (sem o cabeçalho de 12 bytes).
function keyframeStart(payload,codec){
  if(!payload || payload.length<2)return false;
  if(codec==='AV1'){
    if(payload[0]&0x80)return false;
    const count=(payload[0]>>4)&3;let i=1;
    if(count!==1){let n=0;while(i<payload.length && payload[i]&0x80 && n<8){i++;n++;}i++;}
    return i<payload.length && ((payload[i]>>3)&15)===1;
  }
  const type=payload[0]&0x1f;
  if(type===5 || type===7)return true;
  if(type===24)return payload.length>3 && [5,7].includes(payload[3]&0x1f);
  if(type===28)return (payload[1]&0x80)!==0 && [5,7].includes(payload[1]&0x1f);
  return false;
}
// ---- Entrada (OBS, câmera): o que dá para saber do codificador e do caminho até o app ----
const {sliceType}=require('./shared/native-video/h264-slices');
// As unidades H.264 de uma carga RTP: uma sozinha, as de um STAP-A ou o começo de um FU-A
// (o cabeçalho refeito e o pedaço que veio).
function h264Units(payload){
  if(!payload || payload.length<2)return [];
  const type=payload[0]&31;
  if(type>=1 && type<=23)return [payload];
  if(type===24){
    const list=[];
    for(let i=1;i+2<=payload.length;){
      const size=payload.readUInt16BE(i);i+=2;
      if(!size || i+size>payload.length)break;
      list.push(payload.subarray(i,i+size));i+=size;
    }
    return list;
  }
  if(type===28 && payload.length>2 && payload[1]&0x80)return [Buffer.concat([Buffer.from([(payload[0]&0xe0)|(payload[1]&31)]),payload.subarray(2)])];
  return [];
}
// As opções que o x264 grava no começo do vídeo (SEI): { options: { bframes: '3', ... } }.
function x264Options(payload){
  for(const nal of h264Units(payload)){
    if((nal[0]&31)!==6)continue;
    const text=nal.toString('latin1');
    const at=text.indexOf('x264 - core');
    const from=at<0?-1:text.indexOf('options:',at);
    if(from<0)continue;
    const options={};
    for(const pair of text.slice(from+8).split('\0')[0].trim().split(/\s+/)){
      const eq=pair.indexOf('=');
      if(eq>0)options[pair.slice(0,eq)]=pair.slice(eq+1);
    }
    return {options};
  }
  return null;
}
// Quantos quadros o x264 segura antes de soltar o vídeo: B-frames, a análise adiantada
// (rc_lookahead) e as threads de quadro (sem sliced_threads). O Tune zerolatency zera tudo.
function x264Delay(options){
  const n=(key)=>Math.max(0,Number(options[key])||0);
  return n('bframes')+n('rc_lookahead')+(options.sliced_threads==='0'?Math.max(0,n('threads')-1):0);
}
// O tipo do primeiro slice na carga (I, P, B...), ou null.
function sliceKind(payload){
  for(const nal of h264Units(payload)){
    const type=nal[0]&31;
    if(type!==1 && type!==5)continue;
    try{return sliceType(nal);}catch{return null;}
  }
  return null;
}
// Acompanha a entrada de uma publicação: pacotes perdidos e pausas entre a origem e o app, e,
// no H.264, o x264 segurando quadros e B-frames. warn({type,...}) uma vez para cada problema
// do codificador; a cada 10 s, um resumo se houve perda ou pausa longa. encoder: olhar o
// codificador (só o do OBS; os outros são do app ou do navegador).
function createIngressWatch({codec,warn,encoder=true,now=()=>Date.now(),every=10000,pause=500}){
  let seq=null,lastAt=0,lost=0,gap=0,since=now(),x264=false,bframes=false;
  return {
    packet(bytes,payload){
      const at=now();
      const n=bytes.readUInt16BE(2);
      if(seq!==null){
        const diff=(n-seq)&0xffff;
        if(diff>0 && diff<0x8000){if(diff>1)lost+=diff-1;seq=n;}
      }else seq=n;
      if(lastAt)gap=Math.max(gap,at-lastAt);
      lastAt=at;
      if(encoder && codec==='H264'){
        if(!x264){
          const found=x264Options(payload);
          if(found){
            x264=true;
            const frames=x264Delay(found.options);
            if(frames>0){bframes=true;warn({type:'x264',frames,options:found.options});}
          }
        }
        if(!bframes && sliceKind(payload)==='B'){bframes=true;warn({type:'bframes'});}
      }
      if(at-since>=every){
        if(lost>0 || gap>=pause)warn({type:'ingress',lost,gapMs:gap,seconds:Math.round((at-since)/1000)});
        lost=0;gap=0;since=at;
      }
    },
  };
}
// RTCP (talvez composto) com pedido de quadro-chave: PLI (206/1) ou FIR (206/4).
function keyframeRequest(bytes){
  for(let i=0;i+4<=bytes.length;){
    if(bytes[i]>>6!==2)return false;
    if(bytes[i+1]===206 && ((bytes[i]&31)===1 || (bytes[i]&31)===4))return true;
    i+=4*(bytes.readUInt16BE(i+2)+1);
  }
  return false;
}
// O relatório de quem recebe (RTCP RR, ou SR com relatório) pro SSRC dado: a fração perdida desde o
// anterior (0 a 1), os perdidos no total, a variação da chegada (em unidades do relógio do RTP) e os
// tempos para calcular a ida e volta; null se o pacote não traz relatório dele.
function receiverReport(bytes,ssrc){
  for(let i=0;i+4<=bytes.length;){
    if(bytes[i]>>6!==2)return null;
    const count=bytes[i]&31,type=bytes[i+1],end=Math.min(bytes.length,i+4*(bytes.readUInt16BE(i+2)+1));
    const first=type===201?i+8:type===200?i+28:-1;
    if(first>=0)for(let k=0;k<count && first+24*(k+1)<=end;k++){
      const block=first+24*k;
      if(bytes.readUInt32BE(block)===ssrc>>>0)return {fraction:bytes[block+4]/256,lost:bytes.readIntBE(block+5,3),
        jitter:bytes.readUInt32BE(block+12),lsr:bytes.readUInt32BE(block+16),dlsr:bytes.readUInt32BE(block+20)};
    }
    i=end;
  }
  return null;
}
const receiverLoss=(bytes,ssrc)=>receiverReport(bytes,ssrc)?.fraction??null;
// Números de sequência que quem recebe pede de novo (RTCP NACK genérico) pro SSRC dado.
function nackedSequences(bytes,ssrc){
  const list=[];
  for(let i=0;i+4<=bytes.length;){
    if(bytes[i]>>6!==2)break;
    const end=Math.min(bytes.length,i+4*(bytes.readUInt16BE(i+2)+1));
    if(bytes[i+1]===205 && (bytes[i]&31)===1 && i+12<=end && bytes.readUInt32BE(i+8)===ssrc>>>0){
      for(let k=i+12;k+4<=end;k+=4){
        const pid=bytes.readUInt16BE(k),blp=bytes.readUInt16BE(k+2);
        list.push(pid);
        for(let b=0;b<16;b++)if(blp&(1<<b))list.push((pid+b+1)&0xffff);
      }
    }
    i=end;
  }
  return list;
}
// Reenviar o pacote que o servidor pediu? Ele espera 200 ms por um que faltou (docker/mediamtx) e pede
// de novo se o reenvio também se perder; mais velho que isso não adianta. sent: { bytes, at, tries, last }.
// why: o que o monitoramento conta (relay-meter); send: reenviar agora.
const RESEND_AGE=200,RESEND_GAP=35,RESEND_TRIES=3;
function resendCheck(sent,seq,now){
  if(!sent || sent.bytes.readUInt16BE(2)!==seq)return {why:'gone',send:false};
  const why=sent.tries?'twice':now-sent.at>RESEND_AGE?'old':'resent';
  const send=now-sent.at<=RESEND_AGE && sent.tries<RESEND_TRIES && (!sent.tries || now-sent.last>=RESEND_GAP);
  if(send){sent.tries+=1;sent.last=now;}
  return {why,send};
}
module.exports={formats,packet,media,release,h264Units,x264Options,x264Delay,sliceKind,createIngressWatch,negotiate,keyframeStart,keyframeRequest,receiverLoss,receiverReport,nackedSequences,resendCheck,withPlayoutDelay,PLAYOUT_DELAY_LINE};
