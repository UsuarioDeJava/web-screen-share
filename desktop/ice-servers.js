// Servidores ICE da sala (STUN/TURN) no formato do node-datachannel, conferidos.
function cleanIce(value){
  if(!Array.isArray(value)||value.length>8)throw Error('Configuração ICE inválida.');const out=[];
  for(const row of value){const urls=typeof row?.urls==='string'?[row.urls]:row?.urls;if(!Array.isArray(urls)||urls.length>8)throw Error('Servidores ICE inválidos.');
    for(const url of urls){if(typeof url!=='string'||url.length>2048)throw Error('URL ICE inválida.');
      const m=/^(stun|turn|turns):(?:\/\/)?(\[[^\]]+\]|[^:?/]+)(?::(\d+))?(?:\?transport=(udp|tcp))?$/.exec(url);if(!m)throw Error('URL ICE não suportada.');
      if(m[1]==='stun'){out.push(url);continue;}
      if(typeof row.username!=='string'||row.username.length>256||typeof row.credential!=='string'||row.credential.length>512)throw Error('Credencial TURN inválida.');
      const port=Number(m[3]||(m[1]==='turns'?5349:3478));if(port<1||port>65535)throw Error('Porta TURN inválida.');
      out.push({hostname:m[2].replace(/^\[|\]$/g,''),port,username:row.username,password:row.credential,relayType:m[1]==='turns'?'TurnTls':m[4]==='tcp'?'TurnTcp':'TurnUdp'});
    }
  }if(out.length>16)throw Error('Limite de servidores ICE.');return out;
}

module.exports = { cleanIce };
