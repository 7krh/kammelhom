import type { IncomingMessage } from 'node:http';
import { isIPv6 } from 'node:net';
import { config } from '../config.js';

/** One home or phone has a whole /64 network of IPv6 addresses, so all of it counts as one. */
export function networkOf(address: string): string {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (v4) return v4[1];
  if (!isIPv6(address)) return address;
  const [head, tail] = address.split('%')[0].split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? [] : Array<string>(Math.max(0, 8 - start.length - end.length)).fill('0');
  const groups = [...start, ...zeros, ...end].slice(0, 4).map((g) => parseInt(g, 16).toString(16));
  return `${groups.join(':')}::/64`;
}

/** Who a request comes from, for limits. Only the proxies in front of this server are believed. */
export function addressOf(req: IncomingMessage): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((a) => a.trim()).filter(Boolean);
  const hops = [...forwarded, req.socket.remoteAddress ?? 'unknown'].reverse();
  return networkOf(hops[Math.min(config.trustProxy, hops.length - 1)]);
}
