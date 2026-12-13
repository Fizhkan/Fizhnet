import { describe, expect, it } from 'vitest';
import {
  connectDevices,
  createBlankTopology,
  createDeviceNode,
  disconnectLink,
  removeDevice,
} from '../builder';
import { simulatePacket } from '../simulator';

describe('Custom Topology Builder', () => {
  it('builds a custom host -> router -> host network from blank canvas and delivers ICMP', () => {
    let topo = createBlankTopology('My Custom Lab');

    const hostA = createDeviceNode('host', topo.devices, 80, 120);
    topo = { ...topo, devices: [...topo.devices, hostA] };

    const router = createDeviceNode('l3-router', topo.devices, 320, 120);
    topo = { ...topo, devices: [...topo.devices, router] };

    const hostB = createDeviceNode('host', topo.devices, 560, 120);
    // Put hostB in router's second subnet (192.168.20.0/24)
    hostB.defaultGateway = '192.168.20.1';
    hostB.interfaces[0].ipCidr = '192.168.20.20/24';
    topo = { ...topo, devices: [...topo.devices, hostB] };

    const link1 = connectDevices(topo, hostA.id, router.id);
    expect('topology' in link1).toBe(true);
    if (!('topology' in link1)) return;
    topo = link1.topology;

    const link2 = connectDevices(topo, router.id, hostB.id);
    expect('topology' in link2).toBe(true);
    if (!('topology' in link2)) return;
    topo = link2.topology;

    const sim = simulatePacket(topo, {
      srcDeviceId: hostA.id,
      dstIp: '192.168.20.20',
      protocol: 'ICMP',
    });
    expect(sim.status).toBe('DELIVERED');
    expect(sim.finalDeviceId).toBe(hostB.id);
  });

  it('allocates trunk port when linking switch to router and removes orphaned links on delete', () => {
    let topo = createBlankTopology();
    const host = createDeviceNode('host', topo.devices, 50, 50);
    const sw = createDeviceNode('l2-switch', [host], 200, 50);
    const fw = createDeviceNode('firewall', [host, sw], 400, 50);
    topo = { ...topo, devices: [host, sw, fw] };

    const c1 = connectDevices(topo, host.id, sw.id);
    expect('topology' in c1).toBe(true);
    if (!('topology' in c1)) return;
    expect(c1.link.bInterfaceId).toBe('sw-1-fa01');
    topo = c1.topology;

    const c2 = connectDevices(topo, sw.id, fw.id);
    expect('topology' in c2).toBe(true);
    if (!('topology' in c2)) return;
    expect(c2.link.aInterfaceId).toBe('sw-1-gi01');
    topo = c2.topology;

    const afterUnlink = disconnectLink(topo, c1.link.id);
    expect(afterUnlink.links).toHaveLength(1);

    const afterDelete = removeDevice(topo, sw.id);
    expect(afterDelete.devices).toHaveLength(2);
    expect(afterDelete.links).toHaveLength(0);
  });
});
