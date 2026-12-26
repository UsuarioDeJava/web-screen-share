require('./shared/i18n'); // __ e __n (textos traduzidos)
const http=require('node:http');
const crypto=require('node:crypto');
const {formats,packet,media,release,createIngressWatch,negotiate,keyframeStart,keyframeRequest,receiverReport,nackedSequences,withPlayoutDelay,PLAYOUT_DELAY_LINE}=require('./obs-rtp');
// Quadro-chave a cada pedido é caro: ele leva a imagem inteira, gasta a banda de vários quadros e a
// qualidade cai por um instante. O servidor de mídia pede um a cada 2 s, com ou sem necessidade; com
// um servidor que avisa quem precisa (info.keys), esse pedido só vale se faz muito que não vem um.
const KEY_GAP=1000,KEY_FALLBACK=60000;
const KEY_GAP_WARN=4000; // quadro-chave mais espaçado que isso: quem entra fica esse tempo no preto
const LOSS_WARN=0.03; // perda média até o servidor, já no ritmo mais suave: falta banda
// Reenvio: o MediaMTX só espera uns 64 pacotes por um que faltou. Mais velho que isso não
// adianta, e reenviar num caminho que já está no limite só aumenta a perda.
const RESEND_KEEP=1024,RESEND_AGE=150;
// A conexão até o servidor caiu (rede oscilou, o servidor reiniciou): publica de novo, com o
// OBS ou a captura ainda ligados no app. Desiste depois de RECONNECT_GIVE_UP sem conseguir.
const RECONNECT_DELAYS=[500,1000,2000,3000,5000,5000,10000];
const RECONNECT_GIVE_UP=180000,RECONNECT_CONNECT=15000;
const {cleanIce}=require('./ice-servers');
const {createSequenceHeaderRepeater}=require('./av1-info');
const {createPacer}=require('./pacer');
const {createRelayMeter}=require('./relay-meter');

// onWarning: o vídeo que chega não vai aparecer pra quem assiste (ex.: AV1 de 10 bits).
function createObsLocal({fetch,renew,port=47981,rtc:injected,onWarning=()=>{},reconnectDelays=RECONNECT_DELAYS,giveUpMs=RECONNECT_GIVE_UP}) {
  let listener,opening,current,settings;
  let meter=null; // o medidor do monitoramento (relay-meter.js); desligado, ninguém conta nada
  const rtc=()=>injected || require('node-datachannel');
  function drop(row,key) {
    const dest=row.outputs.get(key);
    if(dest){row.outputs.delete(key);dest.pacer?.close();dest.pc.close();for(const t of dest.tracks.values())release(t.track);}
  }
  function end(row) {
    if(!row || current!==row)return;
    current=null;
    clearTimeout(row.retryTimer);clearTimeout(row.keyTimer);
    for(const key of row.outputs.keys())drop(row,key);
    row.pc.close();
    for(const track of row.inputs)release(track);
    if(row.location) removeRemote(row);
  }
  function removeRemote(row) {
    Promise.resolve().then(()=>fetch(row.location,{method:'DELETE',headers:{Authorization:'Bearer '+row.info.token},redirect:'error',signal:AbortSignal.timeout(5000)})).catch(()=>{});
  }
  // local: a prévia neste PC. Sai sem espaçar (não tem rede no meio) e com playout-delay 0/0.
  function destination(row,key,ice,{local=false}={}) {
    drop(row,key);
    const pc=new (rtc().PeerConnection)('obs-output',{iceServers:ice,disableAutoNegotiation:true,forceMediaTransport:true});
    // O vídeo sai no ritmo (pacer.js): o quadro-chave inteiro de uma vez se perde no caminho.
    const dest={pc,tracks:new Map(),pacer:local?null:createPacer(),local};row.outputs.set(key,dest);
    dest.send=(size,deliver,options)=>{if(dest.pacer)dest.pacer.push(size,deliver,options);else deliver();};
    pc.onStateChange(state=>{
      if(row.outputs.get(key)!==dest)return;
      if(state==='connected' && row.videoSeen && row.video?.isOpen()) row.video.requestKeyframe();
      if(key==='server' && state==='connected'){row.serverSeen=true;if(row.reconnecting)reconnected(row);}
      // Fecha fora do callback do WebRTC nativo (fechar a conexão de dentro dele é frágil). A do
      // servidor publica de novo; as outras (prévia, rota direta) só fecham.
      if(state==='failed' || state==='closed')setImmediate(()=>{if(row.outputs.get(key)!==dest)return;if(key==='server') lost(row,state);else drop(row,key);});
    });
    for(const f of row.formats){
      const out=media(rtc(),pc,f,true,local && f.kind==='video'?{lines:[PLAYOUT_DELAY_LINE]}:undefined);dest.tracks.set(f.mid,out);
      if(f.kind==='video')out.sent=new Array(RESEND_KEEP);
      // Quem assiste pede quadro-chave (o MediaMTX repassa): leva até a origem. A câmera do
      // celular (WebRTC) só manda quadro-chave quando pedem; o OBS manda no intervalo dele.
      if(f.kind==='video')out.track.onMessage(bytes=>{
        if(current!==row || row.outputs.get(key)!==dest || !Buffer.isBuffer(bytes))return;
        // Relatório de quem recebe: com perda, o ritmo fica mais suave. Até o servidor,
        // perda que continua no mais suave é banda curta: avisa pra baixar o bitrate.
        const report=dest.pacer?receiverReport(bytes,f.ssrc):null;
        const measured=key==='server'?meter:null;
        if(report){
          const lost=report.fraction;
          measured?.report(report);
          const gentlest=dest.pacer.gentlest();
          dest.pacer.report(lost);
          if(key==='server' && !row.lossWarned){
            dest.losses=gentlest?[...(dest.losses||[]),lost].slice(-5):[];
            const mean=dest.losses.reduce((a,b)=>a+b,0)/dest.losses.length;
            if(dest.pacer.gentlest() && dest.losses.length===5 && mean>LOSS_WARN){row.lossWarned=true;onWarning({type:'loss',source:row.source,percent:Math.round(mean*100)});}
          }
        }
        const nacked=nackedSequences(bytes,f.ssrc);
        if(nacked.length && dest.pacer?.gentlest())measured?.nack('held',nacked.length);
        else if(nacked.length){
          const now=Date.now();
          for(const seq of nacked.slice(0,128)){
            const sent=out.sent[seq%RESEND_KEEP];
            const why=!sent || sent.bytes.readUInt16BE(2)!==seq?'gone':sent.resent?'twice':now-sent.at>RESEND_AGE?'old':'resent';
            measured?.nack(why);
            if(why!=='resent')continue;
            sent.resent=true;
            dest.send(sent.bytes.length,()=>{if(out.track.isOpen()){try{out.track.sendMessageBinary(sent.bytes);}catch{/* fechou */}}},{resend:true});
          }
        }
        if(!keyframeRequest(bytes))return;
        measured?.pli();
        if(key==='server' && row.info.keys && row.source!=='obs' && Date.now()-(row.keyAt||0)<KEY_FALLBACK)return;
        askKey(row);
      });
    }
    return dest;
  }
  // Pede um quadro-chave à origem, no máximo um por segundo. Um pedido em cima do outro espera a vez,
  // e cai se nesse meio tempo já veio um.
  function askKey(row){
    if(current!==row || !row.video?.isOpen())return;
    const now=Date.now(),wait=KEY_GAP-(now-(row.keyAskedAt||0));
    if(wait>0){
      if(!row.keyTimer){row.keyTimer=setTimeout(()=>{row.keyTimer=null;if((row.keyAt||0)<now)askKey(row);},wait);row.keyTimer.unref?.();}
      return;
    }
    row.keyAskedAt=now;row.keyPending=row.keyPending||now;
    meter?.keyRequest();
    row.video.requestKeyframe();
  }
  // A conexão até o servidor caiu: a publicação antiga sai e o app tenta de novo, com espera
  // crescente. O OBS (ou a captura) continua ligado no app enquanto isso.
  function lost(row,state){
    if(current!==row)return;
    // Nunca chegou a conectar (UDP do TURN bloqueado, por exemplo): não adianta insistir.
    if(!row.serverSeen && !row.reconnecting){end(row);return;}
    if(!row.reconnecting){
      row.reconnecting={since:Date.now(),tries:0};
      onWarning({type:'server-lost',source:row.source,state});
    }
    const old=row.outputs.get('server');
    if(old){drop(row,'server');}
    if(row.location){removeRemote(row);row.location=null;}
    schedule(row);
  }
  function schedule(row){
    if(current!==row || !row.reconnecting)return;
    clearTimeout(row.retryTimer);
    if(Date.now()-row.reconnecting.since>=giveUpMs){
      onWarning({type:'server-gave-up',source:row.source,seconds:Math.round((Date.now()-row.reconnecting.since)/1000)});
      end(row);
      return;
    }
    const wait=reconnectDelays[Math.min(row.reconnecting.tries,reconnectDelays.length-1)];
    row.retryTimer=setTimeout(()=>attempt(row),wait);
    row.retryTimer.unref?.();
  }
  async function attempt(row){
    if(current!==row || !row.reconnecting)return;
    row.reconnecting.tries+=1;
    try{
      await publish(row);
      if(current!==row)return;
      // Publicou: espera conectar; se não conectar, tenta de novo.
      const dest=row.outputs.get('server');
      row.retryTimer=setTimeout(()=>{if(current===row && row.reconnecting && row.outputs.get('server')===dest)lost(row,'timeout');},RECONNECT_CONNECT);
      row.retryTimer.unref?.();
    }catch(e){
      if(current!==row)return;
      row.reconnecting.error=e.message;
      if(row.outputs.get('server'))drop(row,'server');
      // Credencial recusada (o servidor reiniciou): a sala pede uma nova ao voltar e o
      // configure() troca; até lá (ou até desistir), continua tentando.
      schedule(row);
    }
  }
  function reconnected(row){
    const info=row.reconnecting;
    row.reconnecting=null;
    clearTimeout(row.retryTimer);
    onWarning({type:'server-back',source:row.source,seconds:Math.round((Date.now()-info.since)/1000),tries:info.tries});
    // Quem assiste começa do zero: pede logo um quadro-chave na origem.
    if(row.video?.isOpen()){row.keyAskedAt=Date.now();row.keyPending=row.keyPending||Date.now();row.video.requestKeyframe();}
  }
  async function publish(row){
    const {url,token}=row.info;
    // A credencial da publicação: o servidor com ICE_REQUIRE_LOGIN só dá o TURN a quem tem uma.
    const iceHeaders=row.info.path?{Authorization:'Bearer '+token,'X-WSS-Publication':row.info.path}:{};
    const iceResponse=await fetch(new URL('/ice-servers',url).href,{headers:iceHeaders,redirect:'error',signal:AbortSignal.timeout(6000)});
    if(!iceResponse.ok || current!==row)throw Error(__('Sem servidores ICE.'));
    const ice=cleanIce(await iceResponse.json());
    if(current!==row)throw Error(__('Publicação encerrada.'));
    const dest=destination(row,'server',ice);
    const sdp=await negotiate(dest.pc,'offer');
    if(current!==row)throw Error(__('Publicação encerrada.'));
    // De onde vem (a sala mostra "Jogo", "Câmera" ou nada no lugar de "OBS"); o OBS não manda.
    const headers={Authorization:'Bearer '+token,'Content-Type':'application/sdp'};
    if(row.source!=='obs')headers['X-WSS-Source']=row.source;
    // O nome do que vai na transmissão (o jogo, o programa ou a tela): a sala não mostra, é o
    // nome dos clipes de quem assiste.
    if(row.title)headers['X-WSS-Title']=encodeURIComponent(row.title);
    const res=await fetch(url,{method:'POST',headers,body:sdp,redirect:'error',signal:AbortSignal.timeout(15000)});
    if(res.status!==201)throw Object.assign(Error(__('O servidor recusou a publicação do OBS: HTTP {status}.',{status:res.status})),{status:res.status});
    const location=new URL(res.headers.get('location'),url);
    if(location.origin!==new URL(url).origin || !location.pathname.startsWith('/mtx/'+row.info.path+'/whip/'))throw Error(__('Sessão WHIP inválida.'));
    row.location=location.href;
    if(current!==row){removeRemote(row);throw Error(__('Publicação encerrada.'));}
    const answer=await res.text();
    if(current!==row)throw Error(__('Publicação encerrada.'));
    dest.pc.setRemoteDescription(answer,'answer');
  }
  async function request(req,res){
    const reply=(code,text='')=>{if(!res.destroyed)res.writeHead(code).end(text);};
    if(!settings || req.headers.origin || req.headers.host!==listener?.address()?.address+':'+listener?.address()?.port)return reply(403);
    if(req.method==='OPTIONS' && req.url==='/whip')return reply(204);
    if(req.headers.authorization!=='Bearer '+settings.localToken)return reply(401);
    let row=current;
    if(req.url==='/whip' && req.method==='POST'){
      if(row)return reply(409);
      if(!/^application\/sdp\b/i.test(req.headers['content-type']||''))return reply(415);
    }else if(!row || req.url!=='/session/'+row.id)return reply(404);
    else if(req.method==='DELETE'){end(row);return reply(200);}
    else if(req.method!=='PATCH')return reply(405);
    const info=settings;
    let body='';
    for await(const chunk of req){body+=chunk;if(body.length>65536)return reply(413);}
    if(info!==settings)return reply(409);
    if(req.method==='PATCH'){
      if(current!==row)return reply(404);
      for(const section of body.split(/^m=/m).slice(1)){
        const mid=/^a=mid:(\S+)/m.exec(section)?.[1];
        if(mid)for(const c of section.matchAll(/^a=(candidate:[^\r\n]+)/gm))row.pc.addRemoteCandidate(c[1],mid);
      }
      return reply(204);
    }
    const started=await start(body,{bindAddress:'127.0.0.1'},info);
    if(!started)return reply(409);
    if(res.destroyed){end(started.row);return;}
    res.writeHead(201,{'Content-Type':'application/sdp',Location:'/session/'+started.row.id,ETag:'"'+started.row.id+'"','Accept-Patch':'application/trickle-ice-sdpfrag'}).end(started.answer);
  }
  // Recebe a oferta (do OBS ou da câmera do celular) e republica na sala. Uma publicação por
  // vez: com outra no ar, devolve null. input: opções da conexão de entrada (endereço/portas).
  async function start(body,input,info=settings,source='obs',title=''){
    if(current || !info)return null;
    if(renew && Date.now()+30000>=info.expiresAt) {
      const fresh=await renew();
      if(info!==settings || current || !fresh)return null;
      Object.assign(info,fresh);
    }
    const tracks=formats(body);
    const pc=new (rtc().PeerConnection)(source+'-input',{iceServers:[],disableAutoNegotiation:true,forceMediaTransport:true,...input});
    if(meter)meter=createRelayMeter(); // outra origem: a contagem começa do zero
    const row=current={pc,info,id:crypto.randomUUID(),source,title:String(title||'').slice(0,80),formats:tracks,inputs:[],outputs:new Map()};
    try {
      pc.onStateChange(state=>{if(state==='failed' || state==='closed')setImmediate(()=>end(row));});
      for(const f of tracks){
        const {track}=media(rtc(),pc,f,false);
        row.inputs.push(track);if(f.kind==='video')row.video=track;
        // Entre a origem e o app: perda, pausas e o codificador segurando quadros (vai pro log).
        const watch=f.kind==='video'?createIngressWatch({codec:f.codec,encoder:source==='obs',warn:(w)=>{if(current===row)onWarning({...w,source:row.source});}}):null;

        track.onMessage(bytes=>{
          if(current!==row || !Buffer.isBuffer(bytes))return;
          let out=packet(bytes,f);
          if(!out)return;
          if(watch)watch.packet(out,out.subarray(12));
          if(f.kind==='video')row.videoSeen=true;
          // AV1: o primeiro cabeçalho de sequência diz a profundidade de cor. O navegador só
          // decodifica 8 bits (perfil 0): 10 bits (NVENC com o OBS em P010/HDR) fica preto.
          if(f.codec==='AV1'){
            // Quadro-chave sem o cabeçalho de sequência (a NVENC do OBS manda só no começo):
            // o app coloca de volta, senão quem entra depois não decodifica nada.
            const fixer=row.av1Fix||(row.av1Fix=createSequenceHeaderRepeater());
            out=fixer.packet(out);
            const info=fixer.info();
            if(info && !row.av1){row.av1=info;if(info.bitDepth!==8 || info.profile!==0)onWarning({type:'av1',source:row.source,...info});}
            if(!row.av1Repeated && fixer.injected()){row.av1Repeated=true;onWarning({type:'av1-sequence',source:row.source});}
          }
          // O OBS não atende pedido de quadro-chave: quem entra espera o próximo. Intervalo
          // longo (ou o "0 = automático" de alguns codificadores) vira tela preta longa.
          if(f.kind==='video'){
            const now=Date.now();
            const key=keyframeStart(out.subarray(12),f.codec);
            // Pediu e veio logo: a origem atende pedido (a câmera atende; o OBS, em geral, não).
            if(key && row.keyPending){if(now-row.keyPending<2000)row.keyHonored=true;row.keyPending=0;}
            if(!row.keyWarned && !row.keyHonored && row.source==='obs'){
              if(key){
                if(row.keyAt && now-row.keyAt>300 && now-row.keyAt>KEY_GAP_WARN){row.keyWarned=true;onWarning({type:'keyframe',source:row.source,seconds:Math.round((now-row.keyAt)/1000)});}
              }else if(row.keyAt && now-row.keyAt>10000){row.keyWarned=true;onWarning({type:'keyframe',source:row.source,seconds:null});}
            }
            if(key && (!row.keyAt || now-row.keyAt>300))row.keyAt=now;
            meter?.input(out,key);
          }
          for(const [name,dest] of row.outputs){
            const t=dest.tracks.get(f.mid);
            if(!t)continue;
            const bytes=dest.local && f.kind==='video'?withPlayoutDelay(out):out;
            const measured=name==='server' && f.kind==='video'?meter:null,since=measured?.now();
            const deliver=()=>{
              if(!t.track.isOpen())return;
              t.config.timestamp=bytes.readUInt32BE(4);
              if(t.sent)t.sent[bytes.readUInt16BE(2)%RESEND_KEEP]={bytes,at:Date.now(),resent:false};
              let ok=false;
              try{ok=t.track.sendMessageBinary(bytes)!==false;}catch{/* A conexão pode fechar com um pacote em trânsito. */}
              measured?.output(bytes.length,since,ok);
            };
            if(f.kind==='video')dest.send(bytes.length,deliver);else deliver();
          }
        });
      }
      const answer=await negotiate(pc,'answer',body);
      await publish(row);
      if(current!==row)throw Error(__('Publicação cancelada.'));
      const timer=setTimeout(()=>{if(current===row && pc.state()!=='connected')end(row);},30000);timer.unref();
      return {row,answer};
    }catch(e){end(row);throw e;}
  }
  async function configure(info){
    // Credencial nova com a transmissão no ar (o servidor reiniciou, ou a sala ficou fora por
    // mais de 2 min): a transmissão continua, publicada no caminho novo.
    if(settings && settings.path!==info.path && current && current.serverSeen){
      const row=current;
      if(row.location){removeRemote(row);row.location=null;}
      settings=info;row.info=info;
      if(row.reconnecting)row.reconnecting.tries=0;
      lost(row,'moved');
    }else if(settings && settings.path!==info.path)end(current);
    if(settings?.path===info.path && settings.localToken===info.localToken) Object.assign(settings,info);
    else settings=info;
    if(!listener){
      rtc();
      const server=listener=http.createServer({requestTimeout:15000},(req,res)=>request(req,res).catch(()=>{if(!res.headersSent && !res.destroyed)res.writeHead(400).end(__('Falha ao negociar o vídeo (AV1 ou H.264) e o áudio Opus com a sala.'));}));
      opening=new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
      try{await opening;}catch(e){if(listener===server)listener=null;throw e;}
    }else await opening;
    if(!listener?.address())throw Error(__('Entrada OBS indisponível.'));
    return {url:'http://127.0.0.1:'+listener.address().port+'/whip',token:info.localToken};
  }
  async function direct(msg){
    const row=current,key=msg.session;
    if(!row || !row.location || typeof key!=='string' || !/^[a-f0-9-]{36}$/i.test(key))return;
    if(msg.type==='close'){drop(row,key);return;}
    if(msg.type==='answer'){
      if(typeof msg.sdp==='string' && msg.sdp.length<=65536)row.outputs.get(key)?.pc.setRemoteDescription(msg.sdp,'answer');
      return;
    }
    if(msg.type!=='offer' || row.outputs.size>=6)return;
    const ice=cleanIce(msg.iceServers).filter(s=>typeof s==='string' && s.startsWith('stun:'));
    // A prévia neste PC (a sala marca local); a rota direta até um jogador passa pela rede.
    const dest=destination(row,key,ice,{local:msg.local===true});
    try{
      const offer=await negotiate(dest.pc,'offer');
      if(current===row && row.outputs.get(key)===dest)return offer;
    }catch(e){if(row.outputs.get(key)===dest)drop(row,key);throw e;}
  }
  function stop(){end(current);settings=null;listener?.close();listener?.closeAllConnections();listener=null;}
  // Alguém precisa de um quadro-chave desta publicação (o servidor avisa pela sala).
  function keyframe(path){
    if(!current || current.info.path!==path)return false;
    askKey(current);
    return true;
  }
  // Monitoramento (monitor.js): liga e desliga o medidor e lê o último segundo do repasse no ar.
  function measure(on){meter=on?createRelayMeter():null;}
  function measured(){
    if(!meter || !current)return null;
    const dest=current.outputs.get('server');
    let pair=null;
    try{pair=dest?.pc.getSelectedCandidatePair?.()||null;}catch{/* fechando */}
    return {source:current.source,codec:current.formats.find(f=>f.kind==='video')?.codec||null,state:current.reconnecting?'reconnecting':dest?.pc.state?.()||null,
      // Só o tipo do caminho (host, srflx, relay), nunca o endereço.
      route:pair?[pair.local?.type,pair.remote?.type,pair.local?.transportType].map(v=>String(v||'')).join('/'):null,
      row:meter.take({factor:dest?.pacer?.factor(),queued:dest?.pacer?.queued()})};
  }
  return {measure,measured,configure,direct,stop,keyframe,active:()=>Boolean(current?.location),
    // Câmera (a do PC ou a do celular pelo WSS Mobile): a sala manda a oferta; publica com a etiqueta Câmera.
    ready:()=>Boolean(settings),
    start:(body,input)=>start(body,input,settings,'camera'),
    // Captura nativa (game-capture.js): o mesmo caminho, vindo do próprio app. kind: game (jogo)
    // ou screen/window (vai como "app"). title: o nome do que vai na transmissão.
    game:(body,kind='game',title='')=>start(body,{bindAddress:'127.0.0.1'},settings,kind==='game'?'game':'app',title),
    session:()=>current?{id:current.id,source:current.source}:null,
    endSession:(id)=>{if(current && current.id===id){end(current);return true;}return false;}};
}
module.exports={createObsLocal};
