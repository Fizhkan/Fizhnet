export interface CidrInfo {
  ip: string;
  ipInt: number;
  prefix: number;
  maskInt: number;
  maskIp: string;
  networkInt: number;
  networkIp: string;
  broadcastInt: number;
  broadcastIp: string;
  firstHostIp: string;
  lastHostIp: string;
  hostCount: number;
  cidr: string;
}

/** Parse a dotted-quad IPv4 string into an unsigned 32-bit integer, or null if invalid. */
export function parseIpv4(ip: string): number | null {
  const trimmed = ip.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return null;

  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = ((result << 8) | octet) >>> 0;
  }
  return result;
}

/** Format an unsigned 32-bit integer into dotted-quad IPv4 notation. */
export function formatIpv4(ipInt: number): string {
  const unsigned = ipInt >>> 0;
  return [
    (unsigned >>> 24) & 0xff,
    (unsigned >>> 16) & 0xff,
    (unsigned >>> 8) & 0xff,
    unsigned & 0xff,
  ].join('.');
}

/** Compute subnet mask as an unsigned 32-bit integer for a /0..32 prefix length. */
export function prefixToMaskInt(prefix: number): number {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new RangeError(`Invalid CIDR prefix: ${prefix}`);
  }
  if (prefix === 0) return 0;
  return (~0 << (32 - prefix)) >>> 0;
}

/** Parse an IPv4 CIDR string (e.g. "192.168.10.5/24") into full subnet metadata. */
export function parseCidr(cidr: string): CidrInfo | null {
  const trimmed = cidr.trim();
  const slashIdx = trimmed.indexOf('/');
  if (slashIdx === -1) return null;

  const ipPart = trimmed.slice(0, slashIdx);
  const prefixPart = trimmed.slice(slashIdx + 1);
  if (!/^\d{1,2}$/.test(prefixPart)) return null;

  const prefix = Number(prefixPart);
  if (prefix < 0 || prefix > 32) return null;

  const ipInt = parseIpv4(ipPart);
  if (ipInt === null) return null;

  const maskInt = prefixToMaskInt(prefix);
  const networkInt = (ipInt & maskInt) >>> 0;
  const hostMask = (~maskInt) >>> 0;
  const broadcastInt = (networkInt | hostMask) >>> 0;

  const totalAddresses = 2 ** (32 - prefix);
  const hostCount = prefix >= 31 ? totalAddresses : Math.max(0, totalAddresses - 2);
  const firstHostIp =
    prefix >= 31 ? formatIpv4(networkInt) : formatIpv4((networkInt + 1) >>> 0);
  const lastHostIp =
    prefix >= 31 ? formatIpv4(broadcastInt) : formatIpv4((broadcastInt - 1) >>> 0);

  return {
    ip: ipPart,
    ipInt,
    prefix,
    maskInt,
    maskIp: formatIpv4(maskInt),
    networkInt,
    networkIp: formatIpv4(networkInt),
    broadcastInt,
    broadcastIp: formatIpv4(broadcastInt),
    firstHostIp,
    lastHostIp,
    hostCount,
    cidr: `${formatIpv4(networkInt)}/${prefix}`,
  };
}

/** Return true when `ip` falls within the network range of `cidr`. */
export function isIpInCidr(ip: string, cidr: string): boolean {
  const ipInt = parseIpv4(ip);
  const parsed = parseCidr(cidr);
  if (ipInt === null || parsed === null) return false;
  return ((ipInt & parsed.maskInt) >>> 0) === parsed.networkInt;
}

export interface RoutableCandidate<T = unknown> {
  destinationCidr: string;
  metric: number;
  payload: T;
}

/** Select the best matching route using Longest-Prefix Match, then lowest metric. */
export function longestPrefixMatch<T>(
  dstIp: string,
  candidates: RoutableCandidate<T>[],
): RoutableCandidate<T> | null {
  let best: { candidate: RoutableCandidate<T>; prefix: number } | null = null;

  for (const candidate of candidates) {
    const parsed = parseCidr(candidate.destinationCidr);
    if (!parsed) continue;
    if (!isIpInCidr(dstIp, candidate.destinationCidr)) continue;

    if (
      best === null ||
      parsed.prefix > best.prefix ||
      (parsed.prefix === best.prefix && candidate.metric < best.candidate.metric)
    ) {
      best = { candidate, prefix: parsed.prefix };
    }
  }

  return best?.candidate ?? null;
}
