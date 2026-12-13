import { describe, expect, it } from 'vitest';
import {
  formatIpv4,
  isIpInCidr,
  longestPrefixMatch,
  parseCidr,
  parseIpv4,
} from '../ip';
import { PRESET_SCENARIOS } from '../presets';
import { simulatePacket } from '../simulator';

describe('IPv4 & CIDR math', () => {
  it('parses and formats IPv4 addresses accurately', () => {
    const val = parseIpv4('192.168.10.25');
    expect(val).not.toBeNull();
    expect(formatIpv4(val!)).toBe('192.168.10.25');

    expect(parseIpv4('256.0.0.1')).toBeNull();
    expect(parseIpv4('10.0.0')).toBeNull();
    expect(parseIpv4('10.01.0.1')).toBeNull();
  });

  it('computes CIDR network, broadcast, and host range including /0 and /30', () => {
    const slash24 = parseCidr('10.10.30.50/24');
    expect(slash24).not.toBeNull();
    expect(slash24?.networkIp).toBe('10.10.30.0');
    expect(slash24?.broadcastIp).toBe('10.10.30.255');
    expect(slash24?.firstHostIp).toBe('10.10.30.1');
    expect(slash24?.lastHostIp).toBe('10.10.30.254');
    expect(slash24?.hostCount).toBe(254);

    const slash30 = parseCidr('10.0.0.2/30');
    expect(slash30?.networkIp).toBe('10.0.0.0');
    expect(slash30?.broadcastIp).toBe('10.0.0.3');
    expect(slash30?.hostCount).toBe(2);

    expect(isIpInCidr('8.8.8.8', '0.0.0.0/0')).toBe(true);
    expect(isIpInCidr('10.10.30.99', '10.10.30.0/24')).toBe(true);
    expect(isIpInCidr('10.10.31.1', '10.10.30.0/24')).toBe(false);
  });

  it('selects longest prefix match over broader default route', () => {
    const match = longestPrefixMatch('192.168.100.10', [
      { destinationCidr: '0.0.0.0/0', metric: 1, payload: 'default' },
      { destinationCidr: '192.168.0.0/16', metric: 5, payload: 'agg' },
      { destinationCidr: '192.168.100.0/24', metric: 20, payload: 'specific' },
    ]);
    expect(match?.payload).toBe('specific');
  });
});

describe('Packet Simulator Engine', () => {
  const multiVlan = PRESET_SCENARIOS[0].topology;
  const dmz = PRESET_SCENARIOS[1].topology;
  const brokenTrunk = PRESET_SCENARIOS[2].topology;

  it('delivers IT Admin HTTPS traffic across VLAN 10 → Trunk → Firewall → VLAN 30', () => {
    const result = simulatePacket(multiVlan, {
      srcDeviceId: 'it-pc',
      dstIp: '10.10.30.50',
      protocol: 'TCP',
      dstPort: 443,
    });
    expect(result.status).toBe('DELIVERED');
    expect(result.hops.some((h) => h.action === 'TAG_VLAN' && h.vlanId === 10)).toBe(true);
    expect(result.hops.some((h) => h.action === 'ACL_PERMIT')).toBe(true);
    expect(result.hops.some((h) => h.action === 'DELIVER')).toBe(true);
  });

  it('blocks HR Workstation from reaching Finance HTTPS via ACL Rule #30', () => {
    const result = simulatePacket(multiVlan, {
      srcDeviceId: 'hr-pc',
      dstIp: '10.10.30.50',
      protocol: 'TCP',
      dstPort: 443,
    });
    expect(result.status).toBe('DROPPED');
    expect(result.hops.at(-1)?.action).toBe('ACL_DENY');
    expect(result.summary).toContain('Rule #30');
  });

  it('blocks unpermitted plaintext HTTP via zero-trust default deny', () => {
    const result = simulatePacket(multiVlan, {
      srcDeviceId: 'it-pc',
      dstIp: '10.10.30.50',
      protocol: 'TCP',
      dstPort: 80,
    });
    expect(result.status).toBe('DROPPED');
    expect(result.summary).toContain('default policy');
  });

  it('reports REFUSED when packet passes firewall but destination port is closed', () => {
    const cloned = structuredClone(multiVlan);
    const fw = cloned.devices.find((d) => d.id === 'arch-fw')!;
    fw.firewallRules!.unshift({
      id: 'allow-8080',
      priority: 5,
      action: 'ALLOW',
      protocol: 'TCP',
      srcCidr: '10.10.10.0/24',
      dstCidr: '10.10.30.0/24',
      dstPort: 8080,
      description: 'Allow 8080',
    });

    const result = simulatePacket(cloned, {
      srcDeviceId: 'it-pc',
      dstIp: '10.10.30.50',
      protocol: 'TCP',
      dstPort: 8080,
    });
    expect(result.status).toBe('REFUSED');
  });

  it('routes multi-hop DMZ Web → Edge Firewall → Internal Router → PostgreSQL', () => {
    const result = simulatePacket(dmz, {
      srcDeviceId: 'dmz-web',
      dstIp: '192.168.100.10',
      protocol: 'TCP',
      dstPort: 5432,
    });
    expect(result.status).toBe('DELIVERED');
    expect(result.finalDeviceId).toBe('int-db');
  });

  it('blocks External Client from reaching Internal DB on DMZ scenario', () => {
    const result = simulatePacket(dmz, {
      srcDeviceId: 'ext-client',
      dstIp: '192.168.100.10',
      protocol: 'TCP',
      dstPort: 5432,
    });
    expect(result.status).toBe('DROPPED');
    expect(result.finalDeviceId).toBe('edge-fw');
  });

  it('diagnoses pruned VLAN 30 on trunk port and succeeds once VLAN 30 is added', () => {
    const brokenResult = simulatePacket(brokenTrunk, {
      srcDeviceId: 'dev-host',
      dstIp: '10.20.30.30',
      protocol: 'TCP',
      dstPort: 80,
    });
    expect(brokenResult.status).toBe('UNREACHABLE');
    expect(brokenResult.summary).toContain('VLAN 30');

    const fixed = structuredClone(brokenTrunk);
    const sw = fixed.devices.find((d) => d.id === 'buggy-sw')!;
    const trunkIf = sw.interfaces.find((i) => i.id === 'bsw-tr')!;
    trunkIf.allowedVlans = [10, 30];

    const fixedResult = simulatePacket(fixed, {
      srcDeviceId: 'dev-host',
      dstIp: '10.20.30.30',
      protocol: 'TCP',
      dstPort: 80,
    });
    expect(fixedResult.status).toBe('DELIVERED');
  });
});
