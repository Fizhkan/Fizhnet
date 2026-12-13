import type {
  DeviceNode,
  DeviceType,
  NetworkInterface,
  NetworkLink,
  NetworkTopology,
} from './types';

function nextIndexForType(devices: DeviceNode[], type: DeviceType): number {
  const count = devices.filter((d) => d.type === type).length;
  return count + 1;
}

function makeMac(seed: number): string {
  const hex = (n: number) => (n & 0xff).toString(16).padStart(2, '0');
  return `02:fa:${hex(seed >> 16)}:${hex(seed >> 8)}:${hex(seed)}:${hex(seed * 7 + 3)}`;
}

function uniqueId(prefix: string, existingIds: Set<string>): string {
  let idx = 1;
  while (existingIds.has(`${prefix}-${idx}`)) {
    idx += 1;
  }
  return `${prefix}-${idx}`;
}

/** Create a clean empty custom topology ready for user-built scenarios. */
export function createBlankTopology(name = 'Custom Sandbox'): NetworkTopology {
  return {
    id: `custom-${Date.now()}`,
    name,
    description: 'User-created topology. Add nodes, connect cables, and test packet flows.',
    devices: [],
    links: [],
  };
}

/** Create a new device node with sensible default interfaces and addressing. */
export function createDeviceNode(
  type: DeviceType,
  existingDevices: DeviceNode[],
  x: number,
  y: number,
): DeviceNode {
  const existingIds = new Set(existingDevices.map((d) => d.id));
  const typeIdx = nextIndexForType(existingDevices, type);
  const macSeed = existingDevices.length * 17 + typeIdx * 13 + 1;

  if (type === 'host') {
    const id = uniqueId('host', existingIds);
    const hostOctet = Math.min(250, 10 + existingDevices.filter((d) => d.type === 'host').length);
    return {
      id,
      name: `Host ${typeIdx}`,
      type: 'host',
      roleLabel: 'HOST',
      x,
      y,
      defaultGateway: '192.168.10.1',
      interfaces: [
        {
          id: `${id}-eth0`,
          name: 'eth0',
          mac: makeMac(macSeed),
          ipCidr: `192.168.10.${hostOctet}/24`,
        },
      ],
      listeningPorts: [{ protocol: 'TCP', port: 80, service: 'HTTP' }],
    };
  }

  if (type === 'l2-switch') {
    const id = uniqueId('sw', existingIds);
    return {
      id,
      name: `Switch ${typeIdx}`,
      type: 'l2-switch',
      roleLabel: '802.1Q SWITCH',
      x,
      y,
      interfaces: [
        {
          id: `${id}-fa01`,
          name: 'fa0/1',
          mac: makeMac(macSeed + 1),
          vlanMode: 'access',
          accessVlan: 10,
        },
        {
          id: `${id}-fa02`,
          name: 'fa0/2',
          mac: makeMac(macSeed + 2),
          vlanMode: 'access',
          accessVlan: 10,
        },
        {
          id: `${id}-gi01`,
          name: 'gi0/1',
          mac: makeMac(macSeed + 3),
          vlanMode: 'trunk',
          allowedVlans: [10, 20],
        },
      ],
    };
  }

  if (type === 'l3-router') {
    const id = uniqueId('rtr', existingIds);
    return {
      id,
      name: `Router ${typeIdx}`,
      type: 'l3-router',
      roleLabel: 'L3 ROUTER',
      x,
      y,
      interfaces: [
        {
          id: `${id}-gi00`,
          name: 'gi0/0',
          mac: makeMac(macSeed + 1),
          ipCidr: '192.168.10.1/24',
        },
        {
          id: `${id}-gi01`,
          name: 'gi0/1',
          mac: makeMac(macSeed + 2),
          ipCidr: '192.168.20.1/24',
        },
      ],
      routes: [],
    };
  }

  const id = uniqueId('fw', existingIds);
  return {
    id,
    name: `Firewall ${typeIdx}`,
    type: 'firewall',
    roleLabel: 'FIREWALL ACL',
    x,
    y,
    defaultPolicy: 'DENY',
    interfaces: [
      {
        id: `${id}-eth0`,
        name: 'eth0',
        mac: makeMac(macSeed + 1),
        ipCidr: '192.168.10.1/24',
      },
      {
        id: `${id}-eth1`,
        name: 'eth1',
        mac: makeMac(macSeed + 2),
        ipCidr: '192.168.20.1/24',
      },
    ],
    routes: [],
    firewallRules: [
      {
        id: `${id}-allow-icmp`,
        priority: 10,
        action: 'ALLOW',
        protocol: 'ICMP',
        srcCidr: '0.0.0.0/0',
        dstCidr: '0.0.0.0/0',
        description: 'Allow ICMP Diagnostics',
      },
    ],
  };
}

function isInterfaceConnected(
  links: NetworkLink[],
  deviceId: string,
  ifaceId: string,
): boolean {
  return links.some(
    (l) =>
      (l.aDeviceId === deviceId && l.aInterfaceId === ifaceId) ||
      (l.bDeviceId === deviceId && l.bInterfaceId === ifaceId),
  );
}

/** Pick an available interface on `device` suitable for `peerType`, or append a new one. */
function allocateInterfaceForLink(
  device: DeviceNode,
  peerType: DeviceType,
  links: NetworkLink[],
): { updatedDevice: DeviceNode; iface: NetworkInterface } {
  const freeInterfaces = device.interfaces.filter(
    (iface) => !isInterfaceConnected(links, device.id, iface.id),
  );

  if (device.type === 'l2-switch') {
    const preferTrunk = peerType !== 'host';
    const matchingFree = freeInterfaces.find((iface) =>
      preferTrunk ? iface.vlanMode === 'trunk' : iface.vlanMode !== 'trunk',
    );
    if (matchingFree) {
      return { updatedDevice: device, iface: matchingFree };
    }
    if (freeInterfaces[0]) {
      return { updatedDevice: device, iface: freeInterfaces[0] };
    }
    const nextIdx = device.interfaces.length + 1;
    const newIf: NetworkInterface = {
      id: `${device.id}-p${nextIdx}`,
      name: preferTrunk ? `gi0/${nextIdx}` : `fa0/${nextIdx}`,
      mac: makeMac(device.interfaces.length * 19 + nextIdx),
      vlanMode: preferTrunk ? 'trunk' : 'access',
      ...(preferTrunk ? { allowedVlans: [10, 20] } : { accessVlan: 10 }),
    };
    return {
      updatedDevice: { ...device, interfaces: [...device.interfaces, newIf] },
      iface: newIf,
    };
  }

  if (freeInterfaces[0]) {
    return { updatedDevice: device, iface: freeInterfaces[0] };
  }

  const nextIdx = device.interfaces.length;
  const prefix = device.type === 'l3-router' ? 'gi0/' : 'eth';
  const newIf: NetworkInterface = {
    id: `${device.id}-${prefix.replace('/', '')}${nextIdx}`,
    name: `${prefix}${nextIdx}`,
    mac: makeMac(nextIdx * 23 + 7),
    ipCidr:
      device.type === 'host'
        ? `192.168.${10 + nextIdx}.10/24`
        : `10.0.${nextIdx}.1/24`,
  };
  return {
    updatedDevice: { ...device, interfaces: [...device.interfaces, newIf] },
    iface: newIf,
  };
}

/** Connect two devices on the topology by automatically allocating free ports. */
export function connectDevices(
  topology: NetworkTopology,
  aDeviceId: string,
  bDeviceId: string,
): { topology: NetworkTopology; link: NetworkLink } | { error: string } {
  if (aDeviceId === bDeviceId) {
    return { error: 'Cannot connect a device to itself.' };
  }

  const aDevice = topology.devices.find((d) => d.id === aDeviceId);
  const bDevice = topology.devices.find((d) => d.id === bDeviceId);
  if (!aDevice || !bDevice) {
    return { error: 'Selected device not found.' };
  }

  const alreadyLinked = topology.links.some(
    (l) =>
      (l.aDeviceId === aDeviceId && l.bDeviceId === bDeviceId) ||
      (l.aDeviceId === bDeviceId && l.bDeviceId === aDeviceId),
  );
  if (alreadyLinked) {
    return { error: `${aDevice.name} and ${bDevice.name} are already linked.` };
  }

  const allocA = allocateInterfaceForLink(aDevice, bDevice.type, topology.links);
  const allocB = allocateInterfaceForLink(bDevice, aDevice.type, topology.links);

  const existingLinkIds = new Set(topology.links.map((l) => l.id));
  const link: NetworkLink = {
    id: uniqueId('link', existingLinkIds),
    aDeviceId: aDevice.id,
    aInterfaceId: allocA.iface.id,
    bDeviceId: bDevice.id,
    bInterfaceId: allocB.iface.id,
  };

  return {
    link,
    topology: {
      ...topology,
      devices: topology.devices.map((d) => {
        if (d.id === aDevice.id) return allocA.updatedDevice;
        if (d.id === bDevice.id) return allocB.updatedDevice;
        return d;
      }),
      links: [...topology.links, link],
    },
  };
}

/** Remove a link from the topology. */
export function disconnectLink(
  topology: NetworkTopology,
  linkId: string,
): NetworkTopology {
  return {
    ...topology,
    links: topology.links.filter((l) => l.id !== linkId),
  };
}

/** Remove a device and all links connected to it. */
export function removeDevice(
  topology: NetworkTopology,
  deviceId: string,
): NetworkTopology {
  return {
    ...topology,
    devices: topology.devices.filter((d) => d.id !== deviceId),
    links: topology.links.filter(
      (l) => l.aDeviceId !== deviceId && l.bDeviceId !== deviceId,
    ),
  };
}
