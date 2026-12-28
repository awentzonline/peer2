import { createHmac } from 'node:crypto';
import type { IceServer } from '@peer/rooms/signaling';

const TURN_LIFETIME_SECONDS = 12 * 60 * 60;

/**
 * Servers that help p2p players find each other across the internet. The TURN password is only
 * valid for a while and derived from a secret that stays here (coturn: `use-auth-secret`).
 */
export function createIceServers(
  env: { STUN_URL?: string; TURN_URL?: string; TURN_SECRET?: string },
  nowMs = Date.now(),
): IceServer[] {
  const servers: IceServer[] = [];
  if (env.STUN_URL) servers.push({ urls: env.STUN_URL });
  if (env.TURN_URL && env.TURN_SECRET) {
    const username = String(Math.floor(nowMs / 1000) + TURN_LIFETIME_SECONDS);
    const credential = createHmac('sha1', env.TURN_SECRET).update(username).digest('base64');
    servers.push({ urls: env.TURN_URL, username, credential });
  }
  return servers;
}
