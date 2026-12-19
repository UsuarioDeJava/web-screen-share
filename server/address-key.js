// O endereço que conta para cotas e limites: IPv4 inteiro; IPv6, o /64 (um provedor entrega o
// /64 inteiro para cada casa, então trocar de endereço dentro dele não pode zerar a cota).
const net = require('node:net');

function addressKey(address) {
  const ip = String(address || '?').replace(/^::ffff:/, '');
  if (!net.isIPv6(ip)) return ip;
  const [head, tail = ''] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${full.slice(0, 4).map((part) => part.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

module.exports = { addressKey };
