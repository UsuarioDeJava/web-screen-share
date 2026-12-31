// Processo da captura nativa (ELECTRON_RUN_AS_NODE). Roda o game-capture-worker.exe (jogo pelo
// gancho do OBS, janela ou tela pela WGC + codificador H.264 da placa), empacota em RTP e publica pelo repasse local do OBS
// (obs-local.js), que leva pra sala no ritmo e com reenvio. O som (Opus, já codificado pelo
// app) chega por mensagem; sem som, vai silêncio (o servidor espera as duas trilhas).
// Mensagens do app: initialize, answer, audio, switch, stop. Pro app: offer, connected, live,
// fallback (o gancho não ligou: usar a captura normal), switched, switch-failed, ended, error, stopped.
// Trocar a fonte (switch): o worker novo liga ao lado do antigo e entra no lugar dele no
// primeiro quadro, na mesma publicação; se não ligar, o antigo continua.
// O worker parou no meio (o PC engasgou, a placa reiniciou): liga de novo na mesma publicação, e quem
// assiste fica na última imagem até ela voltar. Só acaba se o jogo ou a janela fechou, ou se não voltar.
const {spawn}=require('node:child_process');
const crypto=require('node:crypto');
const rtc=require('node-datachannel');
const {NativeFrameParser}=require('./shared/native-video/native-frame-protocol.cjs');
const {H264Packetizer}=require('./shared/native-video/rtp-repair.cjs');
const {keyframeFeedback}=require('./shared/native-video/rtcp-keyframe.cjs');
const {createStopEvent}=require('./shared/native-video/stop-event.cjs');
const {negotiate}=require('./obs-rtp');
require('./shared/i18n'); // __k: os erros saem em português e o app traduz (game-capture.js)

const VIDEO_PT=96,AUDIO_PT=111;
const MAX_FRAME=4194304;
const SILENCE=Buffer.from([0xf8,0xff,0xfe]); // 20 ms de silêncio (Opus)
// Pedidos de quadro-chave ao codificador: o motor aceita 4 a cada 10 s, com 500 ms entre eles.
const KEY_WINDOW=10500,KEY_MAX=4,KEY_GAP=700,KEY_IDLE=60000;
const EXIT_HOOK=3,EXIT_RESIZED=4;
// Religar: as esperas entre as tentativas e por quanto tempo insistir sem nenhuma imagem. Voltou e
// ficou RECOVER_STEADY no ar: a conta recomeça.
const RECOVER_DELAYS=[300,1000,2000,3000,5000],RECOVER_FOR=180000,RECOVER_STEADY=20000,RECOVER_MAX=30;
const RESIZE_WINDOW=60000,RESIZE_MAX=20;
const SOURCE=/^(?:(?:game|window):\d+|(?:screen|follow):-?\d+,-?\d+)$/;

// child: o worker que está no ar. pending: o da fonte nova, enquanto não manda o primeiro quadro.
let config,pc,video,audio,videoConfig,audioConfig,packer,child=null,pending=null;
let closing=false,connected=false,frames=0,received=0,restarts=0,lastKeySeen=0,needKey=true,audioTimer;
const keyTimes=[];let lastReport=null;
let recovery=null; // { source, since, tries, timer, steady }: religando a captura que parou no meio
let resizes=[];
const post=value=>{if(process.connected)process.send(value?.report?{...value,reason:reasonOf(value.report)}:value);};
// Por que o worker parou, numa linha curta e sem aspas: o registro que sai pela administração apaga o
// que está entre aspas, e o motivo sumia dentro do relatório. slow: a confirmação de quadro mais lenta.
function reasonOf(report){
  const slow=Math.round(report.pipe?.slowestAckMs||0);
  return [report.stage,report.error,slow>250?`slow ${slow} ms`:null].filter(Boolean).join(' · ').replace(/["“”«»]/g,'').slice(0,300);
}

// Um evento de parar por worker (ele fica marcado depois de usado). Fora do Windows (só nos
// testes, com o worker de mentira): parar = SIGTERM.
function stopEventFor(){
  if(process.platform==='win32')return createStopEvent();
  const stop={name:'Local\\WSS-Native-Stop-test',proc:null,signal(){stop.proc?.kill('SIGTERM');},close(){}};
  return stop;
}
// Para um worker que saiu do ar (trocado ou abandonado); o que ele ainda mandar é descartado.
function retire(proc){
  if(!proc || proc.retired)return;
  proc.retired=true;
  try{proc.stop.signal();}catch{}
  setTimeout(()=>{if(proc.exitCode===null)proc.kill();},5000).unref();
}

function finish(code){
  clearInterval(audioTimer);
  try{pc?.close();}catch{}
  for(const proc of [child,pending])try{proc?.stop.close();}catch{}
  setTimeout(()=>{rtc.cleanup();process.exit(code);},50).unref();
}
function end(){
  if(closing)return;closing=true;
  if(recovery)clearTimeout(recovery.timer);
  if(pending){retire(pending);pending=null;}
  if(child){const proc=child;try{proc.stop.signal();}catch{}setTimeout(()=>{if(proc.exitCode===null)proc.kill();},5000).unref();}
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
    if(state==='failed' || state==='closed')fatal(Error(__k('A conexão com o repasse caiu.')));
  });
  startAudio(assrc);
  setTimeout(()=>{if(!connected && !closing)fatal(Error(__k('O repasse não conectou.')));},15000).unref();
  return negotiate(pc,'offer');
}

// Som: um pacote a cada 20 ms, do que chegou (Opus do app) ou silêncio. O relógio é o tempo
// real (o timer do Windows anda em passos de ~15 ms).
let audioQueue=[],audioSeq=crypto.randomInt(0,65536),audioTs=crypto.randomInt(0,0xffffffff),audioSent=0,audioStart=0;
function startAudio(ssrc){
  audioStart=performance.now();
  // Depois de uma parada, o som que chegou nela ainda não foi lido: os timers rodam antes das
  // mensagens. Se for faltar som, lê as mensagens primeiro (setImmediate) e só então completa.
  const pump=(read)=>{
    if(!connected || closing || !audio.isOpen())return;
    const due=Math.floor((performance.now()-audioStart)/20);
    // Ficou parado: não manda o atraso todo de uma vez, mas o relógio do som conta o tempo parado.
    if(due-audioSent>25){audioTs=(audioTs+960*(due-1-audioSent))>>>0;audioSent=due-1;}
    if(!read && due-audioSent>audioQueue.length){setImmediate(pump,true);return;}
    // Fila longa: corta o atraso. O que vai agora não conta.
    const late=audioQueue.length-Math.max(0,due-audioSent);
    if(late>8)audioQueue.splice(0,late-3);
    while(audioSent<due){
      const payload=audioQueue.shift()||SILENCE;
      const p=Buffer.alloc(12+payload.length);
      p[0]=0x80;p[1]=AUDIO_PT;p.writeUInt16BE(audioSeq,2);p.writeUInt32BE(audioTs>>>0,4);p.writeUInt32BE(ssrc,8);payload.copy(p,12);
      audioConfig.timestamp=audioTs>>>0;
      try{audio.sendMessageBinary(p);}catch{}
      audioSeq=(audioSeq+1)&65535;audioTs=(audioTs+960)>>>0;audioSent++;
    }
  };
  audioTimer=setInterval(pump,5);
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

// Liga de novo a fonte que estava no ar. Devolve false quando já insistiu demais.
function recover(source,report){
  const now=performance.now();
  if(recovery?.steady && now-recovery.steady>=RECOVER_STEADY)recovery=null;
  if(!recovery)recovery={since:now,tries:0,timer:null,steady:0};
  recovery.source=source;
  if(!recovery.steady && now-recovery.since>=(config.recoverFor||RECOVER_FOR) || recovery.tries>=RECOVER_MAX)return false;
  const wait=RECOVER_DELAYS[Math.min(recovery.tries,RECOVER_DELAYS.length-1)];
  if(recovery.steady){recovery.steady=0;recovery.since=now;}
  recovery.tries++;restarts++;needKey=true;
  post({type:'restarting',recover:recovery.tries,error:report?.error||null,report});
  recovery.timer=setTimeout(()=>{if(!closing && !child && !pending)worker(source,stopEventFor(),false,true);},wait);
  return true;
}

// resume: a transmissão já estava no ar (com o jogo travado, o worker espera ele voltar).
function worker(source,stop=stopEventFor(),next=false,resume=false){
  const args=['--run',source,String(process.pid),config.hookDir,String(config.fps),String(config.maxWidth),String(config.maxHeight),String(config.bitrate)];
  const proc=spawn(config.executable,args,{windowsHide:true,env:{...process.env,WSS_NATIVE_STOP_EVENT:stop.name,WSS_NATIVE_RESUME:resume?'1':''},stdio:['pipe','pipe','pipe']});
  stop.proc=proc;
  Object.assign(proc,{source,stop,parser:new NativeFrameParser({version:4,maxPayload:MAX_FRAME}),stderrText:'',got:0,drainSent:false,retired:false,failure:null});
  if(next)pending=proc;else child=proc;
  // Avisos do worker no meio do caminho (uma linha de JSON): a captura "Ativa" foi pra outra tela, ou
  // o gancho não pegou no jogo e a imagem vem da janela.
  let pendingLine='';
  proc.stderr.on('data',bytes=>{
    const text=bytes.toString();proc.stderrText=(proc.stderrText+text).slice(-262144);
    pendingLine=(pendingLine+text).slice(-4096);
    let at;
    while((at=pendingLine.indexOf('\n'))>=0){
      const line=pendingLine.slice(0,at).trim();pendingLine=pendingLine.slice(at+1);
      if(line.startsWith('{"event":"hook-failed"')){
        try{const e=JSON.parse(line);post({type:'hook-failed',source:proc.source,stage:String(e.stage||''),error:String(e.error||'')});}catch{}
        continue;
      }
      if(!line.startsWith('{"event":"monitor"'))continue;
      try{
        const e=JSON.parse(line);const n=[e.left,e.top,e.right,e.bottom];
        if(!n.every(Number.isSafeInteger) || e.right<=e.left || e.bottom<=e.top)continue;
        proc.monitor={x:e.left,y:e.top,width:e.right-e.left,height:e.bottom-e.top};
        if(child===proc)post({type:'monitor',rect:proc.monitor});
      }catch{}
    }
  });
  proc.stdin.on('error',()=>{});
  proc.on('error',error=>{
    if(proc===pending){proc.failure=String(error?.message||error);return;}
    if(proc===child)fatal(error);
  });
  const ack=(frame,key,drain)=>{
    const b=Buffer.alloc(12);
    b.writeUInt32LE(frame.sequence,0);b.writeUInt32LE((key?1:0)|(drain?4:0),4);b.writeUInt32LE(0,8);
    proc.stdin.write(b);
  };
  proc.stdout.on('data',bytes=>{
    try{
      const list=proc.parser.push(bytes);
      if(!list.length)return;
      if(list.length!==1)throw Error(__k('Quadros demais de uma vez.'));
      const frame=list[0];
      // Fora do ar: só confirma (pedindo pra parar) até ele sair.
      if(proc.retired || (proc!==child && proc!==pending)){ack(frame,false,true);return;}
      proc.got++;
      if(recovery && !recovery.steady && proc===child)recovery.steady=performance.now();
      // Primeiro quadro da fonte nova: ela entra no lugar da antiga, na mesma publicação.
      if(proc===pending){
        const old=child;
        child=proc;pending=null;needKey=true;restarts=0;
        retire(old);
        post({type:'switched'});
        if(proc.monitor)post({type:'monitor',rect:proc.monitor});
      }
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
      const drain=closing && !proc.drainSent;if(drain)proc.drainSent=true;
      ack(frame,key,drain);
    }catch(error){
      if(proc===pending){proc.failure=String(error?.message||error);retire(proc);}
      else if(proc===child)fatal(error);
    }
  });
  proc.on('exit',code=>{
    let report=null;
    try{report=JSON.parse(proc.stderrText.trim().split('\n').at(-1));}catch{}
    // A fonte nova não ligou: a antiga continua no ar.
    if(proc===pending){
      pending=null;
      try{proc.stop.close();}catch{}
      post({type:'switch-failed',error:proc.failure||report?.error||__k('A fonte nova não iniciou.'),stage:report?.stage||null,report});
      // Trocou enquanto a antiga religava: volta a insistir nela.
      if(!child && !closing && recovery && !recover(recovery.source,lastReport)){post({type:'error',error:lastReport?.error||__k('A captura parou.'),report:lastReport});closing=true;finish(1);}
      return;
    }
    // A fonte antiga, depois de uma troca: o relatório dela vai pro registro.
    if(child!==proc){try{proc.stop.close();}catch{}if(report)post({type:'replaced',report});return;}
    child=null;
    lastReport=report;
    // Mudou de tamanho (o jogo, de tela cheia pra janela; a janela): liga de novo, mesma publicação.
    if(!closing && code===EXIT_RESIZED){
      const now=performance.now();
      resizes=[...resizes.filter(t=>now-t<RESIZE_WINDOW),now];
      if(resizes.length<=RESIZE_MAX){restarts++;needKey=true;post({type:'restarting',report});worker(proc.source,proc.stop,false,received>0);return;}
    }
    try{proc.stop.close();}catch{}
    if(closing){post({type:'stopped',frames,restarts,report});finish(0);return;}
    // A fonte antiga acabou (o jogo fechou) no meio da troca: a nova assume quando mandar imagem.
    if(pending){child=pending;pending=null;needKey=true;post({type:'switched'});return;}
    // Nunca saiu imagem: não deu pra capturar (ou não tem codificador da placa).
    if(received===0 && code!==0){post({type:'fallback',error:report?.error||__k('A captura não ligou.'),stage:report?.stage||null,report});closing=true;finish(0);return;}
    // O jogo ou a janela fechou: na hora ("exit"), ou ao tentar religar ("window").
    if(code===0 && report?.stage==='exit' || code===EXIT_HOOK && report?.stage==='window'){post({type:'ended',report});closing=true;finish(0);return;}
    if(recover(proc.source,report))return;
    post({type:'error',error:report?.error||__k('A captura parou.'),report});closing=true;finish(1);
  });
  return proc;
}

function initialize(value){
  if(config)throw Error(__k('Já iniciou.'));
  if(!SOURCE.test(String(value.source||'')))throw Error(__k('Fonte inválida.'));
  config=value;
  worker(config.source);
}

// Outra fonte na mesma publicação. Uma troca no meio de outra fica com a mais nova.
function switchSource(value){
  if(!config || closing)return;
  const source=String(value.source||'');
  if(!SOURCE.test(source)){post({type:'switch-failed',error:__k('Fonte inválida.')});return;}
  if(pending){const old=pending;pending=null;retire(old);}
  config={...config,source};
  if(recovery)clearTimeout(recovery.timer);
  if(!child && !received){worker(source);return;}
  worker(source,stopEventFor(),true);
}

process.on('message',value=>{
  try{
    if(!value || typeof value!=='object')return;
    if(value.type==='initialize')initialize(value);
    else if(value.type==='answer' && pc && !closing)pc.setRemoteDescription(String(value.sdp),'answer');
    else if(value.type==='audio' && Array.isArray(value.packets)){
      for(const p of value.packets)if(p && p.length>0 && p.length<=1500)audioQueue.push(Buffer.from(p));
    }else if(value.type==='switch')switchSource(value);
    else if(value.type==='stop')end();
  }catch(error){fatal(error);}
});
process.on('disconnect',end);
process.on('uncaughtException',fatal);
