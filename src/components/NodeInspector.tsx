import { Plus, Trash2, Unlink } from 'lucide-react';
import { useState } from 'react';
import type {
  DeviceNode,
  FirewallRule,
  NetworkInterface,
  NetworkLink,
  PacketProtocol,
  RouteEntry,
} from '../engine/types';

interface NodeInspectorProps {
  device: DeviceNode | null;
  allDevices: DeviceNode[];
  links: NetworkLink[];
  onUpdateDevice: (updated: DeviceNode) => void;
  onDeleteDevice: (deviceId: string) => void;
  onDeleteLink: (linkId: string) => void;
}

export function NodeInspector({
  device,
  allDevices,
  links,
  onUpdateDevice,
  onDeleteDevice,
  onDeleteLink,
}: NodeInspectorProps) {
  const [newRuleDesc, setNewRuleDesc] = useState('Custom ACL Rule');
  const [newRuleAction, setNewRuleAction] = useState<'ALLOW' | 'DENY'>('ALLOW');
  const [newRuleProto, setNewRuleProto] = useState<'ANY' | PacketProtocol>('TCP');
  const [newRuleSrc, setNewRuleSrc] = useState('0.0.0.0/0');
  const [newRuleDst, setNewRuleDst] = useState('0.0.0.0/0');
  const [newRulePort, setNewRulePort] = useState('443');

  const [newPortProto, setNewPortProto] = useState<'TCP' | 'UDP'>('TCP');
  const [newPortNum, setNewPortNum] = useState('443');
  const [newPortService, setNewPortService] = useState('HTTPS');

  const [newRouteDst, setNewRouteDst] = useState('10.20.0.0/24');
  const [newRouteNextHop, setNewRouteNextHop] = useState('');
  const [newRouteIfaceId, setNewRouteIfaceId] = useState('');

  const [subVlanInput, setSubVlanInput] = useState<Record<string, string>>({});
  const [subCidrInput, setSubCidrInput] = useState<Record<string, string>>({});

  if (!device) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-xs text-zinc-500">
        Select a node on the topology canvas to inspect or edit interfaces, VLANs,
        routes, or firewall rules.
      </div>
    );
  }

  const findLinkForInterface = (ifaceId: string) => {
    for (const l of links) {
      if (l.aDeviceId === device.id && l.aInterfaceId === ifaceId) {
        const peer = allDevices.find((d) => d.id === l.bDeviceId);
        const peerIf = peer?.interfaces.find((i) => i.id === l.bInterfaceId);
        return { link: l, peerName: peer?.name ?? l.bDeviceId, peerIfName: peerIf?.name ?? '' };
      }
      if (l.bDeviceId === device.id && l.bInterfaceId === ifaceId) {
        const peer = allDevices.find((d) => d.id === l.aDeviceId);
        const peerIf = peer?.interfaces.find((i) => i.id === l.aInterfaceId);
        return { link: l, peerName: peer?.name ?? l.aDeviceId, peerIfName: peerIf?.name ?? '' };
      }
    }
    return null;
  };

  const handleAddInterface = () => {
    const idx = device.interfaces.length + 1;
    let newIf: NetworkInterface;
    if (device.type === 'l2-switch') {
      newIf = {
        id: `${device.id}-p${Date.now().toString().slice(-4)}`,
        name: `fa0/${idx}`,
        mac: `02:fa:00:00:00:${idx.toString(16).padStart(2, '0')}`,
        vlanMode: 'access',
        accessVlan: 10,
      };
    } else {
      const prefix = device.type === 'l3-router' ? 'gi0/' : 'eth';
      newIf = {
        id: `${device.id}-if${Date.now().toString().slice(-4)}`,
        name: `${prefix}${idx - 1}`,
        mac: `02:fb:00:00:00:${idx.toString(16).padStart(2, '0')}`,
        ipCidr: `10.0.${idx}.1/24`,
      };
    }
    onUpdateDevice({
      ...device,
      interfaces: [...device.interfaces, newIf],
    });
  };

  const handleAddSubinterface = (ifaceId: string) => {
    const vlanId = Number(subVlanInput[ifaceId] ?? 10);
    const ipCidr = (subCidrInput[ifaceId] ?? `10.10.${vlanId}.1/24`).trim();
    if (!Number.isInteger(vlanId) || vlanId < 1 || vlanId > 4094 || !ipCidr) return;

    onUpdateDevice({
      ...device,
      interfaces: device.interfaces.map((item) => {
        if (item.id !== ifaceId) return item;
        const existing = item.vlanSubinterfaces ?? [];
        if (existing.some((s) => s.vlanId === vlanId)) return item;
        return {
          ...item,
          vlanSubinterfaces: [...existing, { vlanId, ipCidr }],
        };
      }),
    });
  };

  const handleAddListeningPort = () => {
    const port = Number(newPortNum);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return;
    const existing = device.listeningPorts ?? [];
    if (existing.some((p) => p.protocol === newPortProto && p.port === port)) return;
    onUpdateDevice({
      ...device,
      listeningPorts: [
        ...existing,
        {
          protocol: newPortProto,
          port,
          service: newPortService.trim() || `${newPortProto}/${port}`,
        },
      ],
    });
  };

  const handleAddRoute = () => {
    const outIfId = newRouteIfaceId || device.interfaces[0]?.id;
    if (!outIfId || !newRouteDst.trim()) return;
    const entry: RouteEntry = {
      id: `rt-${Date.now()}`,
      destinationCidr: newRouteDst.trim(),
      nextHopIp: newRouteNextHop.trim() || undefined,
      outInterfaceId: outIfId,
      metric: 10,
    };
    onUpdateDevice({
      ...device,
      routes: [...(device.routes ?? []), entry],
    });
  };

  const handleAddRule = () => {
    const existing = device.firewallRules ?? [];
    const maxPriority = existing.reduce((m, r) => Math.max(m, r.priority), 0);
    const parsedPort =
      newRuleProto === 'TCP' || newRuleProto === 'UDP'
        ? newRulePort.trim()
          ? Number(newRulePort)
          : undefined
        : undefined;

    const rule: FirewallRule = {
      id: `rule-${Date.now()}`,
      priority: maxPriority + 10,
      action: newRuleAction,
      protocol: newRuleProto,
      srcCidr: newRuleSrc.trim() || '0.0.0.0/0',
      dstCidr: newRuleDst.trim() || '0.0.0.0/0',
      dstPort: parsedPort,
      description: newRuleDesc.trim() || 'Custom Rule',
    };
    onUpdateDevice({
      ...device,
      firewallRules: [...existing, rule],
    });
  };

  return (
    <div className="divide-y divide-white/[0.06] text-xs">
      {/* Identity Section */}
      <div className="px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
            {device.type} · {device.id}
          </span>
          <div className="flex items-center gap-1.5">
            {device.type === 'firewall' && (
              <button
                type="button"
                onClick={() =>
                  onUpdateDevice({
                    ...device,
                    defaultPolicy:
                      (device.defaultPolicy ?? 'DENY') === 'DENY'
                        ? 'ALLOW'
                        : 'DENY',
                  })
                }
                title="Toggle implicit default firewall policy"
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition ${
                  (device.defaultPolicy ?? 'DENY') === 'DENY'
                    ? 'border-rose-500/35 bg-rose-500/10 text-rose-400'
                    : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
                }`}
              >
                default: {device.defaultPolicy ?? 'DENY'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDeleteDevice(device.id)}
              className="rounded border border-white/[0.08] p-1 text-zinc-500 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
              title="Delete node from topology"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-zinc-500">Device Name</span>
            <input
              type="text"
              value={device.name}
              onChange={(e) =>
                onUpdateDevice({ ...device, name: e.target.value })
              }
              className="rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-xs font-medium text-zinc-100 focus:border-zinc-500 focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10px] text-zinc-500">Role Label</span>
            <input
              type="text"
              value={device.roleLabel ?? ''}
              onChange={(e) =>
                onUpdateDevice({ ...device, roleLabel: e.target.value })
              }
              placeholder="VLAN 10 // IT"
              className="rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-zinc-500 focus:outline-none"
            />
          </label>
        </div>

        {device.type === 'host' && (
          <div className="mt-2.5 flex items-center justify-between gap-3">
            <span className="text-[11px] text-zinc-400">Default Gateway</span>
            <input
              type="text"
              value={device.defaultGateway ?? ''}
              onChange={(e) =>
                onUpdateDevice({ ...device, defaultGateway: e.target.value })
              }
              className="w-40 rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Interfaces Section */}
      <div className="px-4 py-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="font-mono text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
            Interfaces ({device.interfaces.length})
          </span>
          <button
            type="button"
            onClick={handleAddInterface}
            className="flex items-center gap-1 rounded border border-white/[0.08] bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-white/[0.16] hover:text-white"
          >
            <Plus className="h-3 w-3" />
            Add Port
          </button>
        </div>

        <div className="divide-y divide-white/[0.05] rounded-md border border-white/[0.07] bg-zinc-950/60">
          {device.interfaces.map((iface) => {
            const conn = findLinkForInterface(iface.id);
            return (
              <div key={iface.id} className="px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-medium text-zinc-100">
                    {iface.name}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {iface.mac}
                  </span>
                </div>

                {conn && (
                  <div className="mt-1.5 flex items-center justify-between rounded bg-zinc-900/70 px-2 py-1 text-[10px]">
                    <span className="truncate text-zinc-400">
                      → {conn.peerName}:{conn.peerIfName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteLink(conn.link.id)}
                      className="ml-2 flex shrink-0 items-center gap-1 text-rose-400 hover:text-rose-300"
                      title="Disconnect cable"
                    >
                      <Unlink className="h-3 w-3" />
                      Unlink
                    </button>
                  </div>
                )}

                {device.type !== 'l2-switch' && (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-500">IPv4 / CIDR</span>
                    <input
                      type="text"
                      value={iface.ipCidr ?? ''}
                      placeholder="unassigned (ROAS)"
                      onChange={(e) =>
                        onUpdateDevice({
                          ...device,
                          interfaces: device.interfaces.map((item) =>
                            item.id === iface.id
                              ? {
                                  ...item,
                                  ipCidr: e.target.value.trim() || undefined,
                                }
                              : item,
                          ),
                        })
                      }
                      className="w-40 rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
                    />
                  </div>
                )}

                {(device.type === 'l3-router' || device.type === 'firewall') && (
                  <div className="mt-2 space-y-1.5 border-t border-white/[0.05] pt-2">
                    <div className="text-[10px] text-zinc-500">
                      802.1Q VLAN Subinterfaces
                    </div>
                    {(iface.vlanSubinterfaces ?? []).map((sub) => (
                      <div
                        key={sub.vlanId}
                        className="flex items-center justify-between gap-2 font-mono text-[11px]"
                      >
                        <span className="text-zinc-400">
                          {iface.name}.{sub.vlanId}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-zinc-200">{sub.ipCidr}</span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateDevice({
                                ...device,
                                interfaces: device.interfaces.map((item) =>
                                  item.id === iface.id
                                    ? {
                                        ...item,
                                        vlanSubinterfaces: (
                                          item.vlanSubinterfaces ?? []
                                        ).filter((s) => s.vlanId !== sub.vlanId),
                                      }
                                    : item,
                                ),
                              })
                            }
                            className="text-zinc-600 hover:text-rose-400"
                            title="Remove subinterface"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                    <div className="flex items-center gap-1 pt-0.5">
                      <input
                        type="number"
                        min={1}
                        max={4094}
                        value={subVlanInput[iface.id] ?? '10'}
                        onChange={(e) =>
                          setSubVlanInput((prev) => ({
                            ...prev,
                            [iface.id]: e.target.value,
                          }))
                        }
                        placeholder="VLAN"
                        className="w-14 rounded border border-white/[0.08] bg-[#09090b] px-1.5 py-0.5 font-mono text-[10px] text-zinc-200"
                      />
                      <input
                        type="text"
                        value={subCidrInput[iface.id] ?? '10.10.10.1/24'}
                        onChange={(e) =>
                          setSubCidrInput((prev) => ({
                            ...prev,
                            [iface.id]: e.target.value,
                          }))
                        }
                        placeholder="10.10.10.1/24"
                        className="min-w-0 flex-1 rounded border border-white/[0.08] bg-[#09090b] px-1.5 py-0.5 font-mono text-[10px] text-zinc-200"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddSubinterface(iface.id)}
                        className="rounded border border-white/[0.08] bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:text-white"
                      >
                        +SVI
                      </button>
                    </div>
                  </div>
                )}

                {device.type === 'l2-switch' && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] text-zinc-500">Mode</span>
                      <select
                        value={iface.vlanMode ?? 'access'}
                        onChange={(e) => {
                          const mode = e.target.value as 'access' | 'trunk';
                          onUpdateDevice({
                            ...device,
                            interfaces: device.interfaces.map((item) =>
                              item.id === iface.id
                                ? {
                                    ...item,
                                    vlanMode: mode,
                                    accessVlan: item.accessVlan ?? 10,
                                    allowedVlans: item.allowedVlans ?? [10, 20, 30],
                                  }
                                : item,
                            ),
                          });
                        }}
                        className="rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-zinc-500 focus:outline-none"
                      >
                        <option value="access">access</option>
                        <option value="trunk">trunk</option>
                      </select>
                    </label>

                    {(iface.vlanMode ?? 'access') === 'access' ? (
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-zinc-500">
                          Access VLAN
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={4094}
                          value={iface.accessVlan ?? 1}
                          onChange={(e) =>
                            onUpdateDevice({
                              ...device,
                              interfaces: device.interfaces.map((item) =>
                                item.id === iface.id
                                  ? {
                                      ...item,
                                      accessVlan: Number(e.target.value) || 1,
                                    }
                                  : item,
                              ),
                            })
                          }
                          className="rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-zinc-500 focus:outline-none"
                        />
                      </label>
                    ) : (
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-zinc-500">
                          Allowed VLANs
                        </span>
                        <input
                          type="text"
                          value={(iface.allowedVlans ?? []).join(', ')}
                          onChange={(e) => {
                            const parsed = e.target.value
                              .split(',')
                              .map((s) => Number(s.trim()))
                              .filter(
                                (n) =>
                                  Number.isInteger(n) && n >= 1 && n <= 4094,
                              );
                            onUpdateDevice({
                              ...device,
                              interfaces: device.interfaces.map((item) =>
                                item.id === iface.id
                                  ? { ...item, allowedVlans: parsed }
                                  : item,
                              ),
                            });
                          }}
                          placeholder="10, 20, 30"
                          className="rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-zinc-500 focus:outline-none"
                        />
                      </label>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Host Listening Ports */}
      {device.type === 'host' && (
        <div className="px-4 py-3.5">
          <div className="mb-2 font-mono text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
            Listening Services
          </div>
          {(device.listeningPorts ?? []).length > 0 && (
            <div className="mb-2 divide-y divide-white/[0.05] rounded-md border border-white/[0.07] bg-zinc-950/60">
              {(device.listeningPorts ?? []).map((lp) => (
                <div
                  key={`${lp.protocol}-${lp.port}`}
                  className="flex items-center justify-between px-3 py-1.5 font-mono text-[11px]"
                >
                  <span className="text-emerald-400">
                    {lp.protocol}/{lp.port}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-300">{lp.service}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDevice({
                          ...device,
                          listeningPorts: (device.listeningPorts ?? []).filter(
                            (item) =>
                              !(
                                item.protocol === lp.protocol &&
                                item.port === lp.port
                              ),
                          ),
                        })
                      }
                      className="text-zinc-600 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <select
              value={newPortProto}
              onChange={(e) => setNewPortProto(e.target.value as 'TCP' | 'UDP')}
              className="rounded border border-white/[0.08] bg-zinc-950 px-1.5 py-1 font-mono text-[11px] text-zinc-200"
            >
              <option value="TCP">TCP</option>
              <option value="UDP">UDP</option>
            </select>
            <input
              type="number"
              value={newPortNum}
              onChange={(e) => setNewPortNum(e.target.value)}
              placeholder="Port"
              className="w-16 rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200"
            />
            <input
              type="text"
              value={newPortService}
              onChange={(e) => setNewPortService(e.target.value)}
              placeholder="Service"
              className="min-w-0 flex-1 rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200"
            />
            <button
              type="button"
              onClick={handleAddListeningPort}
              className="rounded border border-white/[0.1] bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
            >
              +Port
            </button>
          </div>
        </div>
      )}

      {/* Static Routing Table (Router & Firewall) */}
      {(device.type === 'l3-router' || device.type === 'firewall') && (
        <div className="px-4 py-3.5">
          <div className="mb-2 font-mono text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
            Static Routes ({(device.routes ?? []).length})
          </div>
          {(device.routes ?? []).length > 0 && (
            <div className="mb-2 divide-y divide-white/[0.05] rounded-md border border-white/[0.07] bg-zinc-950/60">
              {(device.routes ?? []).map((rt) => (
                <div
                  key={rt.id}
                  className="flex items-center justify-between px-3 py-1.5 font-mono text-[11px]"
                >
                  <span className="text-zinc-200">{rt.destinationCidr}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-500">
                      → {rt.nextHopIp ?? 'connected'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDevice({
                          ...device,
                          routes: (device.routes ?? []).filter(
                            (r) => r.id !== rt.id,
                          ),
                        })
                      }
                      className="text-zinc-600 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={newRouteDst}
              onChange={(e) => setNewRouteDst(e.target.value)}
              placeholder="Dst CIDR (0.0.0.0/0)"
              className="rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200"
            />
            <input
              type="text"
              value={newRouteNextHop}
              onChange={(e) => setNewRouteNextHop(e.target.value)}
              placeholder="Next-hop IP"
              className="rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200"
            />
          </div>
          <div className="mt-1.5 flex gap-1.5">
            <select
              value={newRouteIfaceId || device.interfaces[0]?.id || ''}
              onChange={(e) => setNewRouteIfaceId(e.target.value)}
              className="min-w-0 flex-1 rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200"
            >
              {device.interfaces.map((i) => (
                <option key={i.id} value={i.id}>
                  out: {i.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAddRoute}
              className="rounded border border-white/[0.1] bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
            >
              +Route
            </button>
          </div>
        </div>
      )}

      {/* Firewall ACL Rules */}
      {device.type === 'firewall' && (
        <div className="px-4 py-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="font-mono text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
              Firewall ACL Policy
            </span>
            <span className="font-mono text-[10px] text-zinc-600">
              {(device.firewallRules ?? []).length} rules
            </span>
          </div>

          <div className="divide-y divide-white/[0.05] rounded-md border border-white/[0.07] bg-zinc-950/60">
            {(device.firewallRules ?? [])
              .slice()
              .sort((a, b) => a.priority - b.priority)
              .map((rule) => (
                <div
                  key={rule.id}
                  className="flex items-start justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] text-zinc-500">
                        #{rule.priority}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateDevice({
                            ...device,
                            firewallRules: (device.firewallRules ?? []).map(
                              (r) =>
                                r.id === rule.id
                                  ? {
                                      ...r,
                                      action:
                                        r.action === 'ALLOW' ? 'DENY' : 'ALLOW',
                                    }
                                  : r,
                            ),
                          })
                        }
                        title="Click to toggle ALLOW / DENY"
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          rule.action === 'ALLOW'
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
                            : 'border-rose-500/35 bg-rose-500/10 text-rose-400'
                        }`}
                      >
                        {rule.action}
                      </button>
                      <span className="font-mono text-[10px] text-zinc-300">
                        {rule.protocol}
                        {rule.dstPort ? `/${rule.dstPort}` : ''}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-200">
                      {rule.description}
                    </div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      {rule.srcCidr} → {rule.dstCidr}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDevice({
                        ...device,
                        firewallRules: (device.firewallRules ?? []).filter(
                          (r) => r.id !== rule.id,
                        ),
                      })
                    }
                    className="rounded p-1 text-zinc-600 hover:bg-zinc-800 hover:text-rose-400"
                    title="Delete rule"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
          </div>

          <div className="mt-3 space-y-1.5 rounded-md border border-dashed border-white/[0.1] bg-zinc-950/40 p-2.5">
            <div className="font-mono text-[10px] text-zinc-400 uppercase">
              New Rule
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <select
                value={newRuleAction}
                onChange={(e) =>
                  setNewRuleAction(e.target.value as 'ALLOW' | 'DENY')
                }
                className="rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200"
              >
                <option value="ALLOW">ALLOW</option>
                <option value="DENY">DENY</option>
              </select>
              <select
                value={newRuleProto}
                onChange={(e) =>
                  setNewRuleProto(e.target.value as 'ANY' | PacketProtocol)
                }
                className="rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200"
              >
                <option value="TCP">TCP</option>
                <option value="UDP">UDP</option>
                <option value="ICMP">ICMP</option>
                <option value="ANY">ANY</option>
              </select>
              <input
                type="number"
                disabled={newRuleProto !== 'TCP' && newRuleProto !== 'UDP'}
                value={newRulePort}
                onChange={(e) => setNewRulePort(e.target.value)}
                placeholder="Port"
                className="rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200 disabled:opacity-40"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={newRuleSrc}
                onChange={(e) => setNewRuleSrc(e.target.value)}
                placeholder="Src CIDR"
                className="rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200"
              />
              <input
                type="text"
                value={newRuleDst}
                onChange={(e) => setNewRuleDst(e.target.value)}
                placeholder="Dst CIDR"
                className="rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 font-mono text-[11px] text-zinc-200"
              />
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newRuleDesc}
                onChange={(e) => setNewRuleDesc(e.target.value)}
                placeholder="Rule description"
                className="min-w-0 flex-1 rounded border border-white/[0.08] bg-[#09090b] px-2 py-1 text-[11px] text-zinc-200"
              />
              <button
                type="button"
                onClick={handleAddRule}
                className="flex items-center gap-1 rounded bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-950 hover:bg-white"
              >
                <Plus className="h-3 w-3" />
                Add
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
