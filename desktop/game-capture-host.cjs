// Processo da captura nativa (ELECTRON_RUN_AS_NODE). Roda o game-capture-worker.exe (jogo pelo
// gancho do OBS, janela ou tela pela WGC + codificador H.264 da placa), empacota em RTP e publica pelo repasse local do OBS
// (obs-local.js), que leva pra sala no ritmo e com reenvio. O som (Opus, já codificado pelo
// app) chega por mensagem; sem som, vai silêncio (o servidor espera as duas trilhas).
// Mensagens do app: initialize, answer, audio, stop. Pro app: offer, connected, live,
// fallback (o gancho não ligou: usar a captura normal), ended, error, stopped.
const {spawn}=require('node:child_process');
const crypto=require('node:crypto');
const rtc=require('node-datachannel');
const {NativeFrameParser}=require('./shared/native-video/native-frame-protocol.cjs');
const {H264Packetizer}=require('./shared/native-video/rtp-repair.cjs');
const {keyframeFeedback}=require('./shared/native-video/rtcp-keyframe.cjs');
const {createStopEvent}=require('./shared/native-video/stop-event.cjs');
const {negotiate}=require('./obs-rtp');

const VIDEO_PT=96,AUDIO_PT=111;
const MAX_FRAME=4194304;
const SILENCE=Buffer.from([0xf8,0xff,0xfe]); // 20 ms de silêncio (Opus)
// Pedidos de quadro-chave ao codificador: o motor aceita 4 a cada 10 s, com 500 ms entre eles.
const KEY_WINDOW=10500,KEY_MAX=4,KEY_GAP=700,KEY_IDLE=10000;
const EXIT_HOOK=3,EXIT_RESIZED=4;

let config,pc,video,audio,videoConfig,audioConfig,packer,child,parser,stopEvent;
let closing=false,connected=false,frames=0,received=0,restarts=0,lastKeySeen=0,needKey=true,drainSent=false,audioTimer;
const keyTimes=[];let stderr='',lastReport=null;
const post=value=>{if(process.connected)process.send(value);};

function finish(code){
  clearInterval(audioTimer);
  try{pc?.close();}catch{}
  try{stopEvent?.close();}catch{}
  setTimeout(()=>{rtc.cleanup();process.exit(code);},50).unref();
}
function end(){
  if(closing)return;closing=true;
  if(child){try{stopEvent?.signal();}catch{}setTimeout(()=>child?.kill(),5000).unref();}
  else{post({type:'stopped',frames,restarts,report:lastReport});finish(0);}
}
function fatal(error){post({type:'error',error:String(error?.message||error).slice(0,500),report:lastReport});end();}

function peer(){
  const vssrc=crypto.randomInt(1,0xffffffff),assrc=crypto.randomInt(1,0xffffffff);
  pc=new rtc.PeerConnection('game-output',{iceServers:[],bindAddress:'127.0.0.1',disableAutoNegotiation:true,forceMediaTransport:true});
  const v=new rtc.Video('video','SendOnly');
  v.addH264Codec(VIDEO_PT,'level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e02a');
  v.addSSRC(vssrc,'game','game','video');
  video=pc.addTrack(v);
  videoConfig=new rtc.RtpPacketizationConfig(vssrc,'game',VIDEO_PT,90000);
  const vsr=new rtc.RtcpSrReporter(videoConfig);
  // Quadro-chave de 1080p são centenas de pacotes: sai espalhado em poucos ms.
  vsr.addToChain(new rtc.PacingHandler(400e6,2));
  video.setMediaHandler(vsr);
  const a=new rtc.Audio('audio','SendOnly');
  a.addOpusCodec(AUDIO_PT,'minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1');
  a.addSSRC(assrc,'game','game','audio');
  audio=pc.addTrack(a);
  audioConfig=new rtc.RtpPacketizationConfig(assrc,'game',AUDIO_PT,48000);
  audio.setMediaHandler(new rtc.RtcpSrReporter(audioConfig));
  packer=new H264Packetizer(vssrc,crypto.randomInt(0,65536),{aggregate:true,maxBytes:MAX_FRAME,maxPackets:8192});
  video.onMessage(bytes=>{if(Buffer.isBuffer(bytes) && keyframeFeedback(bytes,vssrc))needKey=true;});
  pc.onStateChange(state=>{
    if(closing)return;
    if(state==='connected' && !connected){connected=true;needKey=true;post({type:'connected'});}
    if(state==='failed' || state==='closed')fatal(Error('A conexão com o repasse caiu.'));
  });
  startAudio(assrc);
  setTimeout(()=>{if(!connected && !closing)fatal(Error('O repasse não conectou.'));},15000).unref();
  return negotiate(pc,'offer');
}

// Som: um pacote a cada 20 ms, do que chegou (Opus do app) ou silêncio. O relógio é o tempo
// real (o timer do Windows anda em passos de ~15 ms).
let audioQueue=[],audioSeq=crypto.randomInt(0,65536),audioTs=crypto.randomInt(0,0xffffffff),audioSent=0,audioStart=0;
function startAudio(ssrc){
  audioStart=performance.now();
  audioTimer=setInterval(()=>{
    if(!connected || !audio.isOpen())return;
    const due=Math.floor((performance.now()-audioStart)/20);
    // Ficou parado: não manda o atraso todo de uma vez, mas o relógio do som conta o tempo parado.
    if(due-audioSent>25){audioTs=(audioTs+960*(due-1-audioSent))>>>0;audioSent=due-1;}
    if(audioQueue.length>8)audioQueue.splice(0,audioQueue.length-3); // fila longa: corta o atraso
    while(audioSent<due){
      const payload=audioQueue.shift()||SILENCE;
      const p=Buffer.alloc(12+payload.length);
      p[0]=0x80;p[1]=AUDIO_PT;p.writeUInt16BE(audioSeq,2);p.writeUInt32BE(audioTs>>>0,4);p.writeUInt32BE(ssrc,8);payload.copy(p,12);
      audioConfig.timestamp=audioTs>>>0;
      try{audio.sendMessageBinary(p);}catch{}
      audioSeq=(audioSeq+1)&65535;audioTs=(audioTs+960)>>>0;audioSent++;
    }
  },5);
}

// Relógio do vídeo: cada worker conta a partir do primeiro quadro dele, e um worker novo (o jogo
// mudou de tamanho) recomeça do mesmo ponto. Cada worker fica preso ao tempo real, como o som,
// para o vídeo não voltar no tempo: o servidor descartava o vídeo da gravação do replay.
let videoClock=null;
function videoTimestamp(frame,proc){
  const ticks=frame.sampleTimeTicks*0.009;
  if(!videoClock || videoClock.proc!==proc)videoClock={proc,offset:performance.now()*90-ticks};
  return Math.round(videoClock.offset+ticks)>>>0;
}

function keyAllowed(now){
  while(keyTimes.length && now-keyTimes[0]>=KEY_WINDOW)keyTimes.shift();
  return keyTimes.length<KEY_MAX && (!keyTimes.length || now-keyTimes.at(-1)>=KEY_GAP);
}

function worker(){
  parser=new NativeFrameParser({version:4,maxPayload:MAX_FRAME});
  stderr='';drainSent=false;
  const args=['--run',config.source,String(process.pid),config.hookDir,String(config.fps),String(config.maxWidth),String(config.maxHeight),String(config.bitrate)];
  const proc=child=spawn(config.executable,args,{windowsHide:true,env:{...process.env,WSS_NATIVE_STOP_EVENT:stopEvent.name},stdio:['pipe','pipe','pipe']});
  // Avisos do worker no meio do caminho (uma linha de JSON): a captura "Ativa" foi pra outra tela.
  let pendingLine='';
  proc.stderr.on('data',bytes=>{
    const text=bytes.toString();stderr=(stderr+text).slice(-262144);
    pendingLine=(pendingLine+text).slice(-4096);
    let at;
    while((at=pendingLine.indexOf('\n'))>=0){
      const line=pendingLine.slice(0,at).trim();pendingLine=pendingLine.slice(at+1);
      if(!line.startsWith('{"event":"monitor"'))continue;
      try{const e=JSON.parse(line);const n=[e.left,e.top,e.right,e.bottom];if(child===proc&&n.every(Number.isSafeInteger)&&e.right>e.left&&e.bottom>e.top)post({type:'monitor',rect:{x:e.left,y:e.top,width:e.right-e.left,height:e.bottom-e.top}});}catch{}
    }
  });
  proc.stdin.on('error',()=>{});
  proc.on('error',fatal);
  proc.stdout.on('data',bytes=>{
    if(child!==proc)return;
    try{
      const list=parser.push(bytes);
      if(!list.length)return;
      if(list.length!==1)throw Error('Quadros demais de uma vez.');
      const frame=list[0];
      // Primeira imagem do jogo: só agora publica (o servidor derruba quem fica 2 s sem mandar nada).
      if(received++===0 && !pc && !closing)peer().then(sdp=>{if(!closing)post({type:'offer',sdp});},fatal);
      if(connected && !closing){
        const ts=videoTimestamp(frame,proc);
        const packets=packer.pack(frame.payload,ts);
        if(packer.lastIsKey){lastKeySeen=performance.now();needKey=false;}
        if(video.isOpen()){
          videoConfig.timestamp=ts;
          for(const p of packets){try{video.sendMessageBinary(p);}catch{break;}}
        }
        if(frames===0)post({type:'live'});
        frames++;
      }
      const now=performance.now();
      let key=false;
      if(connected && !closing && (needKey || now-lastKeySeen>KEY_IDLE) && keyAllowed(now)){key=true;keyTimes.push(now);needKey=false;if(now-lastKeySeen>KEY_IDLE)lastKeySeen=now;}
      const drain=closing && !drainSent;if(drain)drainSent=true;
      const ack=Buffer.alloc(12);
      ack.writeUInt32LE(frame.sequence,0);ack.writeUInt32LE((key?1:0)|(drain?4:0),4);ack.writeUInt32LE(0,8);
      proc.stdin.write(ack);
    }catch(error){fatal(error);}
  });
  proc.on('exit',code=>{
    if(child!==proc)return;
    child=null;
    let report=null;
    try{report=JSON.parse(stderr.trim().split('\n').at(-1));}catch{}
    lastReport=report;
    if(closing){post({type:'stopped',frames,restarts,report});finish(0);return;}
    // Mudou de tamanho (o jogo, de tela cheia pra janela; a janela): liga de novo, mesma publicação.
    if(code===EXIT_RESIZED && restarts<20){restarts++;needKey=true;post({type:'restarting',report});worker();return;}
    // Nunca saiu imagem: não deu pra capturar (ou não tem codificador da placa).
    if(received===0 && code!==0){post({type:'fallback',error:report?.error||'A captura não ligou.',stage:report?.stage||null,report});closing=true;finish(0);return;}
    if(code===0){post({type:'ended',report});closing=true;finish(0);return;}
    post({type:'error',error:report?.error||'A captura parou.',report});closing=true;finish(1);
  });
}

function initialize(value){
  if(config)throw Error('Já iniciou.');
  if(!/^(?:(?:game|window):\d+|(?:screen|follow):-?\d+,-?\d+)$/.test(String(value.source||'')))throw Error('Fonte inválida.');
  config=value;
  // Fora do Windows (só nos testes, com o worker de mentira): parar = SIGTERM.
  stopEvent=process.platform==='win32'?createStopEvent():{name:'Local\\WSS-Native-Stop-test',signal(){child?.kill('SIGTERM');},close(){}};
  worker();
}

process.on('message',value=>{
  try{
    if(!value || typeof value!=='object')return;
    if(value.type==='initialize')initialize(value);
    else if(value.type==='answer' && pc && !closing)pc.setRemoteDescription(String(value.sdp),'answer');
    else if(value.type==='audio' && Array.isArray(value.packets)){
      for(const p of value.packets)if(p && p.length>0 && p.length<=1500)audioQueue.push(Buffer.from(p));
    }else if(value.type==='stop')end();
  }catch(error){fatal(error);}
});
process.on('disconnect',end);
process.on('uncaughtException',fatal);
