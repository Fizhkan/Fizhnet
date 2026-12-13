export type DeviceType = 'host' | 'l2-switch' | 'l3-router' | 'firewall';

export type SwitchPortMode = 'access' | 'trunk';

export type PacketProtocol = 'ICMP' | 'TCP' | 'UDP';

export interface VlanSubinterface {
  vlanId: number;
  ipCidr: string;
}

export interface NetworkInterface {
  id: string;
  name: string;
  mac: string;
  ipCidr?: string;
  vlanMode?: SwitchPortMode;
  accessVlan?: number;
  allowedVlans?: number[];
  vlanSubinterfaces?: VlanSubinterface[];
}

export interface RouteEntry {
  id: string;
  destinationCidr: string;
  nextHopIp?: string;
  outInterfaceId: string;
  metric: number;
}

export interface FirewallRule {
  id: string;
  priority: number;
  action: 'ALLOW' | 'DENY';
  protocol: 'ANY' | PacketProtocol;
  srcCidr: string;
  dstCidr: string;
  dstPort?: number;
  description: string;
}

export interface ListeningPort {
  protocol: 'TCP' | 'UDP';
  port: number;
  service: string;
}

export interface DeviceNode {
  id: string;
  name: string;
  type: DeviceType;
  x: number;
  y: number;
  roleLabel?: string;
  interfaces: NetworkInterface[];
  defaultGateway?: string;
  routes?: RouteEntry[];
  firewallRules?: FirewallRule[];
  defaultPolicy?: 'ALLOW' | 'DENY';
  listeningPorts?: ListeningPort[];
}

export interface NetworkLink {
  id: string;
  aDeviceId: string;
  aInterfaceId: string;
  bDeviceId: string;
  bInterfaceId: string;
}

export interface NetworkTopology {
  id: string;
  name: string;
  description: string;
  devices: DeviceNode[];
  links: NetworkLink[];
}

export interface PacketSpec {
  srcDeviceId: string;
  dstIp: string;
  protocol: PacketProtocol;
  dstPort?: number;
  ttl?: number;
}

export type TraceLayer = 'HOST' | 'L2' | 'L3' | 'ACL';

export type TraceAction =
  | 'ORIGINATE'
  | 'ARP'
  | 'TAG_VLAN'
  | 'UNTAG_VLAN'
  | 'SWITCH_FORWARD'
  | 'ROUTE_LOOKUP'
  | 'ACL_PERMIT'
  | 'ACL_DENY'
  | 'DELIVER'
  | 'DROP';

export interface TraceHop {
  step: number;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  layer: TraceLayer;
  action: TraceAction;
  linkId?: string;
  ingressInterface?: string;
  egressInterface?: string;
  vlanId?: number;
  ttl: number;
  detail: string;
}

export type SimulationStatus = 'DELIVERED' | 'DROPPED' | 'UNREACHABLE' | 'REFUSED';

export interface SimulationResult {
  status: SimulationStatus;
  summary: string;
  srcIp?: string;
  dstIp: string;
  protocol: PacketProtocol;
  dstPort?: number;
  hops: TraceHop[];
  visitedLinkIds: string[];
  finalDeviceId?: string;
}
