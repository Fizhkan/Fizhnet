import type { NetworkTopology } from './types';

export interface PresetScenario {
  topology: NetworkTopology;
  suggestedTests: {
    label: string;
    srcDeviceId: string;
    dstIp: string;
    protocol: 'ICMP' | 'TCP' | 'UDP';
    dstPort?: number;
    expectedHint: string;
  }[];
}

export const PRESET_SCENARIOS: PresetScenario[] = [
  {
    topology: {
      id: 'multi-vlan-homelab',
      name: 'Multi-VLAN Homelab & Firewall',
      description:
        '802.1Q VLAN segmentation (IT / HR / Finance) routed through a Router-on-a-Stick Arch Linux Firewall enforcing zero-trust ACLs.',
      devices: [
        {
          id: 'it-pc',
          name: 'IT Admin PC',
          type: 'host',
          roleLabel: 'VLAN 10 // IT',
          x: 110,
          y: 100,
          defaultGateway: '10.10.10.1',
          interfaces: [
            {
              id: 'it-eth0',
              name: 'eth0',
              mac: '02:10:00:00:00:10',
              ipCidr: '10.10.10.10/24',
            },
          ],
          listeningPorts: [{ protocol: 'TCP', port: 22, service: 'OpenSSH' }],
        },
        {
          id: 'hr-pc',
          name: 'HR Workstation',
          type: 'host',
          roleLabel: 'VLAN 20 // HR',
          x: 110,
          y: 255,
          defaultGateway: '10.10.20.1',
          interfaces: [
            {
              id: 'hr-eth0',
              name: 'eth0',
              mac: '02:20:00:00:00:15',
              ipCidr: '10.10.20.15/24',
            },
          ],
          listeningPorts: [],
        },
        {
          id: 'fin-srv',
          name: 'Finance Core App',
          type: 'host',
          roleLabel: 'VLAN 30 // FINANCE',
          x: 110,
          y: 410,
          defaultGateway: '10.10.30.1',
          interfaces: [
            {
              id: 'fin-eth0',
              name: 'eth0',
              mac: '02:30:00:00:00:50',
              ipCidr: '10.10.30.50/24',
            },
          ],
          listeningPorts: [
            { protocol: 'TCP', port: 443, service: 'nginx TLS' },
            { protocol: 'TCP', port: 22, service: 'OpenSSH' },
          ],
        },
        {
          id: 'core-sw',
          name: 'Core L2 Switch',
          type: 'l2-switch',
          roleLabel: '802.1Q ACCESS + TRUNK',
          x: 410,
          y: 255,
          interfaces: [
            {
              id: 'sw-fa01',
              name: 'fa0/1',
              mac: '02:aa:00:00:00:01',
              vlanMode: 'access',
              accessVlan: 10,
            },
            {
              id: 'sw-fa02',
              name: 'fa0/2',
              mac: '02:aa:00:00:00:02',
              vlanMode: 'access',
              accessVlan: 20,
            },
            {
              id: 'sw-fa03',
              name: 'fa0/3',
              mac: '02:aa:00:00:00:03',
              vlanMode: 'access',
              accessVlan: 30,
            },
            {
              id: 'sw-gi01',
              name: 'gi0/1',
              mac: '02:aa:00:00:00:10',
              vlanMode: 'trunk',
              allowedVlans: [10, 20, 30],
            },
          ],
        },
        {
          id: 'arch-fw',
          name: 'Arch Linux Firewall',
          type: 'firewall',
          roleLabel: 'ROAS + NFTABLES ACL',
          x: 710,
          y: 255,
          defaultPolicy: 'DENY',
          interfaces: [
            {
              id: 'fw-eth0',
              name: 'eth0',
              mac: '02:ff:00:00:00:01',
              vlanSubinterfaces: [
                { vlanId: 10, ipCidr: '10.10.10.1/24' },
                { vlanId: 20, ipCidr: '10.10.20.1/24' },
                { vlanId: 30, ipCidr: '10.10.30.1/24' },
              ],
            },
          ],
          firewallRules: [
            {
              id: 'r1',
              priority: 10,
              action: 'ALLOW',
              protocol: 'TCP',
              srcCidr: '10.10.10.0/24',
              dstCidr: '10.10.30.0/24',
              dstPort: 443,
              description: 'IT Admin → Finance HTTPS',
            },
            {
              id: 'r2',
              priority: 20,
              action: 'ALLOW',
              protocol: 'TCP',
              srcCidr: '10.10.10.0/24',
              dstCidr: '10.10.30.0/24',
              dstPort: 22,
              description: 'IT Admin → Finance SSH',
            },
            {
              id: 'r3',
              priority: 30,
              action: 'DENY',
              protocol: 'ANY',
              srcCidr: '10.10.20.0/24',
              dstCidr: '10.10.30.0/24',
              description: 'Isolate HR from Finance VLAN',
            },
            {
              id: 'r4',
              priority: 40,
              action: 'ALLOW',
              protocol: 'ICMP',
              srcCidr: '10.10.10.0/24',
              dstCidr: '10.10.0.0/16',
              description: 'IT Diagnostics ICMP Ping',
            },
          ],
        },
      ],
      links: [
        {
          id: 'l-it-sw',
          aDeviceId: 'it-pc',
          aInterfaceId: 'it-eth0',
          bDeviceId: 'core-sw',
          bInterfaceId: 'sw-fa01',
        },
        {
          id: 'l-hr-sw',
          aDeviceId: 'hr-pc',
          aInterfaceId: 'hr-eth0',
          bDeviceId: 'core-sw',
          bInterfaceId: 'sw-fa02',
        },
        {
          id: 'l-fin-sw',
          aDeviceId: 'fin-srv',
          aInterfaceId: 'fin-eth0',
          bDeviceId: 'core-sw',
          bInterfaceId: 'sw-fa03',
        },
        {
          id: 'l-sw-fw',
          aDeviceId: 'core-sw',
          aInterfaceId: 'sw-gi01',
          bDeviceId: 'arch-fw',
          bInterfaceId: 'fw-eth0',
        },
      ],
    },
    suggestedTests: [
      {
        label: 'IT → Finance HTTPS (Allowed)',
        srcDeviceId: 'it-pc',
        dstIp: '10.10.30.50',
        protocol: 'TCP',
        dstPort: 443,
        expectedHint: 'Permitted by Rule #10 & delivered to nginx TLS',
      },
      {
        label: 'HR → Finance HTTPS (Blocked)',
        srcDeviceId: 'hr-pc',
        dstIp: '10.10.30.50',
        protocol: 'TCP',
        dstPort: 443,
        expectedHint: 'Dropped by Rule #30 HR isolation policy',
      },
      {
        label: 'IT → Finance Plaintext HTTP (Default Deny)',
        srcDeviceId: 'it-pc',
        dstIp: '10.10.30.50',
        protocol: 'TCP',
        dstPort: 80,
        expectedHint: 'Dropped by implicit zero-trust DENY',
      },
    ],
  },
  {
    topology: {
      id: 'dmz-perimeter',
      name: 'DMZ Perimeter & Internal DB',
      description:
        'Multi-hop edge firewall + internal router separating public internet traffic from a DMZ web server and protected internal database.',
      devices: [
        {
          id: 'ext-client',
          name: 'External Client',
          type: 'host',
          roleLabel: 'PUBLIC WAN',
          x: 90,
          y: 245,
          defaultGateway: '203.0.113.1',
          interfaces: [
            {
              id: 'ext-eth0',
              name: 'eth0',
              mac: '02:01:00:00:00:25',
              ipCidr: '203.0.113.25/24',
            },
          ],
        },
        {
          id: 'edge-fw',
          name: 'Edge Firewall',
          type: 'firewall',
          roleLabel: 'PERIMETER ACL',
          x: 320,
          y: 245,
          defaultPolicy: 'DENY',
          interfaces: [
            {
              id: 'efw-wan',
              name: 'wan0',
              mac: '02:02:00:00:00:01',
              ipCidr: '203.0.113.1/24',
            },
            {
              id: 'efw-dmz',
              name: 'dmz0',
              mac: '02:02:00:00:00:02',
              ipCidr: '172.16.10.1/24',
            },
            {
              id: 'efw-core',
              name: 'core0',
              mac: '02:02:00:00:00:03',
              ipCidr: '10.0.0.1/30',
            },
          ],
          routes: [
            {
              id: 'rt-db',
              destinationCidr: '192.168.100.0/24',
              nextHopIp: '10.0.0.2',
              outInterfaceId: 'efw-core',
              metric: 10,
            },
          ],
          firewallRules: [
            {
              id: 'dmz-https',
              priority: 10,
              action: 'ALLOW',
              protocol: 'TCP',
              srcCidr: '0.0.0.0/0',
              dstCidr: '172.16.10.10/32',
              dstPort: 443,
              description: 'Public HTTPS to DMZ Web',
            },
            {
              id: 'block-wan-db',
              priority: 20,
              action: 'DENY',
              protocol: 'ANY',
              srcCidr: '203.0.113.0/24',
              dstCidr: '192.168.100.0/24',
              description: 'Block WAN → Internal DB Zone',
            },
            {
              id: 'dmz-to-db',
              priority: 30,
              action: 'ALLOW',
              protocol: 'TCP',
              srcCidr: '172.16.10.10/32',
              dstCidr: '192.168.100.10/32',
              dstPort: 5432,
              description: 'DMZ Web → PostgreSQL DB',
            },
          ],
        },
        {
          id: 'dmz-web',
          name: 'DMZ Web Server',
          type: 'host',
          roleLabel: 'DMZ // 172.16.10.0/24',
          x: 560,
          y: 110,
          defaultGateway: '172.16.10.1',
          interfaces: [
            {
              id: 'web-eth0',
              name: 'eth0',
              mac: '02:03:00:00:00:10',
              ipCidr: '172.16.10.10/24',
            },
          ],
          listeningPorts: [
            { protocol: 'TCP', port: 443, service: 'Caddy HTTPS' },
            { protocol: 'TCP', port: 22, service: 'OpenSSH' },
          ],
        },
        {
          id: 'core-rtr',
          name: 'Internal Router',
          type: 'l3-router',
          roleLabel: 'LAN GATEWAY',
          x: 560,
          y: 375,
          interfaces: [
            {
              id: 'cr-uplink',
              name: 'gi0/0',
              mac: '02:04:00:00:00:02',
              ipCidr: '10.0.0.2/30',
            },
            {
              id: 'cr-lan',
              name: 'gi0/1',
              mac: '02:04:00:00:00:01',
              ipCidr: '192.168.100.1/24',
            },
          ],
          routes: [
            {
              id: 'cr-default',
              destinationCidr: '0.0.0.0/0',
              nextHopIp: '10.0.0.1',
              outInterfaceId: 'cr-uplink',
              metric: 10,
            },
          ],
        },
        {
          id: 'int-db',
          name: 'Internal PostgreSQL',
          type: 'host',
          roleLabel: 'INTERNAL // DB',
          x: 780,
          y: 375,
          defaultGateway: '192.168.100.1',
          interfaces: [
            {
              id: 'db-eth0',
              name: 'eth0',
              mac: '02:05:00:00:00:10',
              ipCidr: '192.168.100.10/24',
            },
          ],
          listeningPorts: [{ protocol: 'TCP', port: 5432, service: 'PostgreSQL' }],
        },
      ],
      links: [
        {
          id: 'l-wan-fw',
          aDeviceId: 'ext-client',
          aInterfaceId: 'ext-eth0',
          bDeviceId: 'edge-fw',
          bInterfaceId: 'efw-wan',
        },
        {
          id: 'l-fw-dmz',
          aDeviceId: 'edge-fw',
          aInterfaceId: 'efw-dmz',
          bDeviceId: 'dmz-web',
          bInterfaceId: 'web-eth0',
        },
        {
          id: 'l-fw-core',
          aDeviceId: 'edge-fw',
          aInterfaceId: 'efw-core',
          bDeviceId: 'core-rtr',
          bInterfaceId: 'cr-uplink',
        },
        {
          id: 'l-core-db',
          aDeviceId: 'core-rtr',
          aInterfaceId: 'cr-lan',
          bDeviceId: 'int-db',
          bInterfaceId: 'db-eth0',
        },
      ],
    },
    suggestedTests: [
      {
        label: 'External → DMZ Web HTTPS (Allowed)',
        srcDeviceId: 'ext-client',
        dstIp: '172.16.10.10',
        protocol: 'TCP',
        dstPort: 443,
        expectedHint: 'Allowed by Rule #10 & served by Caddy HTTPS',
      },
      {
        label: 'External → Internal DB 5432 (Blocked)',
        srcDeviceId: 'ext-client',
        dstIp: '192.168.100.10',
        protocol: 'TCP',
        dstPort: 5432,
        expectedHint: 'Blocked at Edge Firewall by Rule #20',
      },
      {
        label: 'DMZ Web → Internal DB 5432 (Multi-hop)',
        srcDeviceId: 'dmz-web',
        dstIp: '192.168.100.10',
        protocol: 'TCP',
        dstPort: 5432,
        expectedHint: 'Multi-hop through Edge FW → Internal Router → PostgreSQL',
      },
    ],
  },
  {
    topology: {
      id: 'troubleshoot-vlan',
      name: 'Debug Lab: Trunk VLAN Pruned',
      description:
        'Troubleshooting exercise: Trunk gi0/1 only allows VLAN [10] instead of [10, 30]. Inspect the L2 trace and add VLAN 30 to fix connectivity!',
      devices: [
        {
          id: 'dev-host',
          name: 'Dev Laptop',
          type: 'host',
          roleLabel: 'VLAN 10',
          x: 130,
          y: 145,
          defaultGateway: '10.20.10.1',
          interfaces: [
            {
              id: 'dev-eth0',
              name: 'eth0',
              mac: '02:70:00:00:00:10',
              ipCidr: '10.20.10.10/24',
            },
          ],
        },
        {
          id: 'buggy-sw',
          name: 'Access Switch',
          type: 'l2-switch',
          roleLabel: 'MISCONFIGURED TRUNK',
          x: 410,
          y: 250,
          interfaces: [
            {
              id: 'bsw-p1',
              name: 'fa0/1',
              mac: '02:71:00:00:00:01',
              vlanMode: 'access',
              accessVlan: 10,
            },
            {
              id: 'bsw-p2',
              name: 'fa0/2',
              mac: '02:71:00:00:00:02',
              vlanMode: 'access',
              accessVlan: 30,
            },
            {
              id: 'bsw-tr',
              name: 'gi0/1',
              mac: '02:71:00:00:00:10',
              vlanMode: 'trunk',
              allowedVlans: [10],
            },
          ],
        },
        {
          id: 'lab-srv',
          name: 'Target Server',
          type: 'host',
          roleLabel: 'VLAN 30',
          x: 130,
          y: 355,
          defaultGateway: '10.20.30.1',
          interfaces: [
            {
              id: 'ls-eth0',
              name: 'eth0',
              mac: '02:72:00:00:00:30',
              ipCidr: '10.20.30.30/24',
            },
          ],
          listeningPorts: [{ protocol: 'TCP', port: 80, service: 'HTTP Test' }],
        },
        {
          id: 'lab-rtr',
          name: 'Gateway Router',
          type: 'l3-router',
          roleLabel: 'ROAS',
          x: 690,
          y: 250,
          interfaces: [
            {
              id: 'lr-eth0',
              name: 'gi0/0',
              mac: '02:73:00:00:00:01',
              vlanSubinterfaces: [
                { vlanId: 10, ipCidr: '10.20.10.1/24' },
                { vlanId: 30, ipCidr: '10.20.30.1/24' },
              ],
            },
          ],
        },
      ],
      links: [
        {
          id: 'tl-1',
          aDeviceId: 'dev-host',
          aInterfaceId: 'dev-eth0',
          bDeviceId: 'buggy-sw',
          bInterfaceId: 'bsw-p1',
        },
        {
          id: 'tl-2',
          aDeviceId: 'lab-srv',
          aInterfaceId: 'ls-eth0',
          bDeviceId: 'buggy-sw',
          bInterfaceId: 'bsw-p2',
        },
        {
          id: 'tl-3',
          aDeviceId: 'buggy-sw',
          aInterfaceId: 'bsw-tr',
          bDeviceId: 'lab-rtr',
          bInterfaceId: 'lr-eth0',
        },
      ],
    },
    suggestedTests: [
      {
        label: 'Dev → Target Server (Fails until VLAN 30 added)',
        srcDeviceId: 'dev-host',
        dstIp: '10.20.30.30',
        protocol: 'TCP',
        dstPort: 80,
        expectedHint: 'Fails on Trunk gi0/1 (select Access Switch & add VLAN 30 to fix!)',
      },
    ],
  },
];
