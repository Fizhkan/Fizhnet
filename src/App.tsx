import {
  Calculator,
  Command,
  CopyPlus,
  Download,
  FilePlus2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CidrCalculator } from './components/CidrCalculator';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { NodeInspector } from './components/NodeInspector';
import { PacketTraceDrawer } from './components/PacketTraceDrawer';
import { TopologyCanvas } from './components/TopologyCanvas';
import {
  connectDevices,
  createBlankTopology,
  createDeviceNode,
  disconnectLink,
  removeDevice,
} from './engine/builder';
import { PRESET_SCENARIOS } from './engine/presets';
import { simulatePacket } from './engine/simulator';
import type {
  DeviceNode,
  DeviceType,
  NetworkTopology,
  PacketProtocol,
  PacketSpec,
  SimulationResult,
} from './engine/types';

type InspectorTab = 'inspector' | 'cidr';

const CUSTOM_STORAGE_KEY = 'fizhnet_custom_labs_v1';

function loadSavedCustomLabs(): NetworkTopology[] {
  try {
    const raw = localStorage.getItem(CUSTOM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function buildInitialPacket(presetIndex: number): PacketSpec {
  const firstTest = PRESET_SCENARIOS[presetIndex].suggestedTests[0];
  return {
    srcDeviceId: firstTest.srcDeviceId,
    dstIp: firstTest.dstIp,
    protocol: firstTest.protocol,
    dstPort: firstTest.dstPort,
  };
}

function buildFallbackPacket(topo: NetworkTopology): PacketSpec {
  const hosts = topo.devices.filter((d) => d.type === 'host');
  const src = hosts[0];
  const dst = hosts[1] ?? hosts[0];
  return {
    srcDeviceId: src?.id ?? '',
    dstIp: dst?.interfaces[0]?.ipCidr?.split('/')[0] ?? '192.168.10.1',
    protocol: 'ICMP',
  };
}

export function App() {
  const [customLabs, setCustomLabs] = useState<NetworkTopology[]>(loadSavedCustomLabs);
  const [activeSource, setActiveSource] = useState<
    { kind: 'preset'; index: number } | { kind: 'custom'; id: string }
  >({ kind: 'preset', index: 0 });

  const [topology, setTopology] = useState<NetworkTopology>(() =>
    structuredClone(PRESET_SCENARIOS[0].topology),
  );
  const [packetSpec, setPacketSpec] = useState<PacketSpec>(() =>
    buildInitialPacket(0),
  );
  const [result, setResult] = useState<SimulationResult | null>(() =>
    simulatePacket(PRESET_SCENARIOS[0].topology, buildInitialPacket(0)),
  );
  const [activeHopIndex, setActiveHopIndex] = useState(() => {
    const initial = simulatePacket(
      PRESET_SCENARIOS[0].topology,
      buildInitialPacket(0),
    );
    return Math.max(0, initial.hops.length - 1);
  });
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(
    PRESET_SCENARIOS[0].topology.devices[0]?.id ?? null,
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('inspector');
  const [traceCollapsed, setTraceCollapsed] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(customLabs));
    } catch {
      // Ignore storage quota errors
    }
  }, [customLabs]);

  const currentSuggestedTests =
    activeSource.kind === 'preset'
      ? PRESET_SCENARIOS[activeSource.index].suggestedTests
      : [];

  const hosts = topology.devices.filter((d) => d.type === 'host');
  const selectedDevice =
    topology.devices.find((d) => d.id === selectedDeviceId) ?? null;

  const activeHop =
    result && result.hops.length > 0
      ? result.hops[Math.min(activeHopIndex, result.hops.length - 1)]
      : null;

  const commitTopologyChange = (
    nextTopology: NetworkTopology,
    nextSpec: PacketSpec = packetSpec,
    autoRun = true,
  ) => {
    setTopology(nextTopology);
    if (activeSource.kind === 'custom') {
      setCustomLabs((prev) =>
        prev.map((lab) => (lab.id === nextTopology.id ? nextTopology : lab)),
      );
    }

    if (!autoRun || !nextSpec.srcDeviceId) {
      if (!nextSpec.srcDeviceId) setResult(null);
      return;
    }

    const srcExists = nextTopology.devices.some(
      (d) => d.id === nextSpec.srcDeviceId,
    );
    if (!srcExists) {
      setResult(null);
      return;
    }
    const simResult = simulatePacket(nextTopology, nextSpec);
    setResult(simResult);
    setActiveHopIndex(Math.max(0, simResult.hops.length - 1));
  };

  const runSimulation = (nextTopology = topology, nextPacket = packetSpec) => {
    if (!nextPacket.srcDeviceId) {
      setBannerNotice('Add at least one Host node before sending a packet.');
      return;
    }
    const simResult = simulatePacket(nextTopology, nextPacket);
    setResult(simResult);
    setActiveHopIndex(Math.max(0, simResult.hops.length - 1));
    setTraceCollapsed(false);
    setBannerNotice(null);
  };

  const handleSelectPreset = (idx: number) => {
    const freshTopology = structuredClone(PRESET_SCENARIOS[idx].topology);
    const nextPacket = buildInitialPacket(idx);
    const simResult = simulatePacket(freshTopology, nextPacket);

    setActiveSource({ kind: 'preset', index: idx });
    setTopology(freshTopology);
    setPacketSpec(nextPacket);
    setResult(simResult);
    setActiveHopIndex(Math.max(0, simResult.hops.length - 1));
    setSelectedDeviceId(freshTopology.devices[0]?.id ?? null);
    setBannerNotice(null);
  };

  const handleSelectCustomLab = (labId: string) => {
    const found = customLabs.find((l) => l.id === labId);
    if (!found) return;
    const cloned = structuredClone(found);
    const nextSpec = buildFallbackPacket(cloned);
    setActiveSource({ kind: 'custom', id: cloned.id });
    setTopology(cloned);
    setPacketSpec(nextSpec);
    setSelectedDeviceId(cloned.devices[0]?.id ?? null);
    setBannerNotice(null);
    if (nextSpec.srcDeviceId) {
      const sim = simulatePacket(cloned, nextSpec);
      setResult(sim);
      setActiveHopIndex(Math.max(0, sim.hops.length - 1));
    } else {
      setResult(null);
    }
  };

  const handleCreateBlankLab = () => {
    const num = customLabs.length + 1;
    const blank = createBlankTopology(`Custom Lab ${num}`);
    setCustomLabs((prev) => [...prev, blank]);
    setActiveSource({ kind: 'custom', id: blank.id });
    setTopology(blank);
    setPacketSpec({ srcDeviceId: '', dstIp: '192.168.10.10', protocol: 'ICMP' });
    setResult(null);
    setSelectedDeviceId(null);
    setInspectorTab('inspector');
    setBannerNotice(null);
  };

  const handleForkAsCustom = () => {
    const copy: NetworkTopology = {
      ...structuredClone(topology),
      id: `custom-${Date.now()}`,
      name: `${topology.name} (Copy)`,
    };
    setCustomLabs((prev) => [...prev, copy]);
    setActiveSource({ kind: 'custom', id: copy.id });
    setTopology(copy);
    setBannerNotice(`Saved "${copy.name}" to your custom labs.`);
  };

  const handleDeleteCustomLab = (labId: string) => {
    setCustomLabs((prev) => prev.filter((l) => l.id !== labId));
    handleSelectPreset(0);
  };

  const handleMoveDevice = (deviceId: string, x: number, y: number) => {
    const nextTopology: NetworkTopology = {
      ...topology,
      devices: topology.devices.map((d) =>
        d.id === deviceId ? { ...d, x, y } : d,
      ),
    };
    commitTopologyChange(nextTopology, packetSpec, false);
  };

  const handleAddDevice = (type: DeviceType, x: number, y: number) => {
    const newNode = createDeviceNode(type, topology.devices, x, y);
    const nextTopology: NetworkTopology = {
      ...topology,
      devices: [...topology.devices, newNode],
    };

    let nextSpec = packetSpec;
    if (type === 'host') {
      const ip = newNode.interfaces[0]?.ipCidr?.split('/')[0];
      if (!packetSpec.srcDeviceId) {
        nextSpec = {
          ...packetSpec,
          srcDeviceId: newNode.id,
          dstIp: ip ?? packetSpec.dstIp,
        };
        setPacketSpec(nextSpec);
      } else if (ip && topology.devices.filter((d) => d.type === 'host').length === 1) {
        nextSpec = { ...packetSpec, dstIp: ip };
        setPacketSpec(nextSpec);
      }
    }

    setSelectedDeviceId(newNode.id);
    setInspectorTab('inspector');
    setBannerNotice(null);
    commitTopologyChange(nextTopology, nextSpec, Boolean(nextSpec.srcDeviceId));
  };

  const handleConnectDevices = (aDeviceId: string, bDeviceId: string) => {
    const outcome = connectDevices(topology, aDeviceId, bDeviceId);
    if ('error' in outcome) {
      setBannerNotice(outcome.error);
      return;
    }
    setBannerNotice(null);
    commitTopologyChange(outcome.topology, packetSpec, Boolean(packetSpec.srcDeviceId));
  };

  const handleDeleteLink = (linkId: string) => {
    const nextTopology = disconnectLink(topology, linkId);
    commitTopologyChange(nextTopology, packetSpec, Boolean(packetSpec.srcDeviceId));
  };

  const handleDeleteDevice = (deviceId: string) => {
    const nextTopology = removeDevice(topology, deviceId);
    const remainingHosts = nextTopology.devices.filter((d) => d.type === 'host');
    let nextSpec = packetSpec;
    if (packetSpec.srcDeviceId === deviceId) {
      nextSpec = {
        ...packetSpec,
        srcDeviceId: remainingHosts[0]?.id ?? '',
      };
      setPacketSpec(nextSpec);
    }
    if (selectedDeviceId === deviceId) {
      setSelectedDeviceId(nextTopology.devices[0]?.id ?? null);
    }
    commitTopologyChange(nextTopology, nextSpec, Boolean(nextSpec.srcDeviceId));
  };

  const handleUpdateDevice = (updated: DeviceNode) => {
    const nextTopology: NetworkTopology = {
      ...topology,
      devices: topology.devices.map((d) => (d.id === updated.id ? updated : d)),
    };
    commitTopologyChange(nextTopology, packetSpec, Boolean(packetSpec.srcDeviceId));
  };

  const handleSelectDevice = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    setInspectorTab('inspector');
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(topology, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${topology.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as NetworkTopology;
      if (!Array.isArray(parsed.devices) || !Array.isArray(parsed.links)) {
        throw new Error('JSON must contain "devices" and "links" arrays.');
      }
      const imported: NetworkTopology = {
        ...parsed,
        id: `custom-${Date.now()}`,
      };
      setCustomLabs((prev) => [...prev, imported]);
      setActiveSource({ kind: 'custom', id: imported.id });
      setTopology(imported);
      setBannerNotice(null);
      setSelectedDeviceId(imported.devices[0]?.id ?? null);

      const nextSpec = buildFallbackPacket(imported);
      setPacketSpec(nextSpec);
      if (nextSpec.srcDeviceId) {
        const sim = simulatePacket(imported, nextSpec);
        setResult(sim);
        setActiveHopIndex(Math.max(0, sim.hops.length - 1));
      } else {
        setResult(null);
      }
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? `Import failed: ${err.message}` : 'Invalid topology JSON.',
      );
    } finally {
      e.target.value = '';
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        e.preventDefault();
        setFitTrigger((n) => n + 1);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (!result || result.hops.length === 0) return;

      if (e.key === 'ArrowLeft') {
        setActiveHopIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === 'ArrowRight') {
        setActiveHopIndex((idx) => Math.min(result.hops.length - 1, idx + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [result]);

  const commandItems: CommandItem[] = useMemo(() => {
    return [
      {
        id: 'action-new-blank',
        group: 'Create',
        label: 'New Blank Custom Scenario',
        run: handleCreateBlankLab,
      },
      {
        id: 'action-fork',
        group: 'Create',
        label: 'Save Copy of Current Canvas',
        run: handleForkAsCustom,
      },
      ...PRESET_SCENARIOS.map((sc, idx) => ({
        id: `preset-${sc.topology.id}`,
        group: 'Lab',
        label: sc.topology.name,
        hint: `Lab ${idx + 1}`,
        run: () => handleSelectPreset(idx),
      })),
      ...customLabs.map((lab) => ({
        id: `custom-${lab.id}`,
        group: 'Custom',
        label: lab.name,
        hint: `${lab.devices.length} nodes`,
        run: () => handleSelectCustomLab(lab.id),
      })),
      ...currentSuggestedTests.map((t, idx) => ({
        id: `test-${idx}`,
        group: 'Run',
        label: t.label,
        hint: `${t.protocol}${t.dstPort ? `/${t.dstPort}` : ''}`,
        run: () => {
          const nextSpec: PacketSpec = {
            srcDeviceId: t.srcDeviceId,
            dstIp: t.dstIp,
            protocol: t.protocol,
            dstPort: t.dstPort,
          };
          setPacketSpec(nextSpec);
          runSimulation(topology, nextSpec);
        },
      })),
      ...topology.devices.map((d) => ({
        id: `node-${d.id}`,
        group: 'Inspect',
        label: d.name,
        hint: d.type,
        run: () => handleSelectDevice(d.id),
      })),
      {
        id: 'action-fit',
        group: 'View',
        label: 'Fit topology to canvas',
        hint: 'Ctrl+0',
        run: () => setFitTrigger((n) => n + 1),
      },
      {
        id: 'action-cidr',
        group: 'Tool',
        label: 'Open IPv4 CIDR Analyzer',
        run: () => setInspectorTab('cidr'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSuggestedTests, customLabs, topology]);

  const targetOptions = topology.devices.flatMap((d) =>
    d.interfaces
      .filter((i) => i.ipCidr)
      .map((i) => ({
        label: `${d.name} (${i.ipCidr!.split('/')[0]})`,
        ip: i.ipCidr!.split('/')[0],
      })),
  );

  const selectValue =
    activeSource.kind === 'preset'
      ? `preset:${activeSource.index}`
      : `custom:${activeSource.id}`;

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100 lg:h-screen lg:overflow-hidden">
      {/* Slim 44px Workbench Header */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0c0c0f] px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded border border-white/[0.12] bg-zinc-900 font-mono text-[11px] font-semibold text-zinc-100">
              FN
            </span>
            <span className="text-xs font-semibold tracking-tight text-zinc-100">
              FizhNet
            </span>
          </div>

          <span className="hidden h-3.5 w-px bg-white/[0.1] sm:inline-block" />

          <select
            aria-label="Select Lab Scenario"
            value={selectValue}
            onChange={(e) => {
              const val = e.target.value;
              if (val.startsWith('preset:')) {
                handleSelectPreset(Number(val.replace('preset:', '')));
              } else if (val.startsWith('custom:')) {
                handleSelectCustomLab(val.replace('custom:', ''));
              }
            }}
            className="max-w-[210px] truncate rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-xs font-medium text-zinc-200 focus:border-zinc-500 focus:outline-none sm:max-w-xs"
          >
            <optgroup label="Built-in Labs">
              {PRESET_SCENARIOS.map((sc, idx) => (
                <option key={sc.topology.id} value={`preset:${idx}`}>
                  Lab {idx + 1} · {sc.topology.name}
                </option>
              ))}
            </optgroup>
            {customLabs.length > 0 && (
              <optgroup label="Custom Scenarios">
                {customLabs.map((lab) => (
                  <option key={lab.id} value={`custom:${lab.id}`}>
                    Custom · {lab.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <button
            type="button"
            onClick={handleCreateBlankLab}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-white/[0.1] bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:border-white/[0.2] hover:text-white"
            title="Start a blank custom scenario"
          >
            <FilePlus2 className="h-3 w-3 text-emerald-400" />
            <span>New Lab</span>
          </button>

          {activeSource.kind === 'custom' && (
            <input
              aria-label="Custom Scenario Name"
              type="text"
              value={topology.name}
              onChange={(e) =>
                commitTopologyChange(
                  { ...topology, name: e.target.value },
                  packetSpec,
                  false,
                )
              }
              className="hidden w-36 rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none xl:inline-block"
            />
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="hidden shrink-0 items-center gap-2 whitespace-nowrap rounded border border-white/[0.08] bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-200 sm:flex"
          >
            <Command className="h-3 w-3 shrink-0" />
            <span>Commands</span>
            <kbd className="whitespace-nowrap rounded bg-zinc-900 px-1 font-mono text-[10px] text-zinc-500">
              Ctrl K
            </kbd>
          </button>

          <button
            type="button"
            onClick={handleForkAsCustom}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-[11px] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-100"
            title="Save a copy of the current canvas to Custom Scenarios"
          >
            <CopyPlus className="h-3 w-3" />
            <span className="hidden md:inline">Save Copy</span>
          </button>

          {activeSource.kind === 'preset' ? (
            <button
              type="button"
              onClick={() => handleSelectPreset(activeSource.index)}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-[11px] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-100"
              title="Reset preset"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden md:inline">Reset</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleDeleteCustomLab(activeSource.id)}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-[11px] text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10"
              title="Delete this custom scenario"
            >
              <Trash2 className="h-3 w-3" />
              <span className="hidden md:inline">Delete</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportJson}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-[11px] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-100"
            title="Export topology JSON"
          >
            <Download className="h-3 w-3" />
            <span className="hidden lg:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-[11px] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-100"
            title="Import topology JSON"
          >
            <Upload className="h-3 w-3" />
            <span className="hidden lg:inline">Import</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportJson}
            className="hidden"
          />
        </div>
      </header>

      {bannerNotice && (
        <div className="flex items-center justify-between border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-200">
          <span>{bannerNotice}</span>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            className="font-mono text-[10px] text-amber-300 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Full-Viewport Split Workbench */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left/Center: Packet Request Strip + Canvas + Wireshark Trace Drawer */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Request Strip */}
          <div className="flex flex-col gap-2 border-b border-white/[0.08] bg-[#0c0c0f] px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Source Host"
                disabled={hosts.length === 0}
                value={packetSpec.srcDeviceId}
                onChange={(e) =>
                  setPacketSpec({ ...packetSpec, srcDeviceId: e.target.value })
                }
                className="rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none disabled:opacity-50"
              >
                {hosts.length === 0 ? (
                  <option value="">Add a Host node first...</option>
                ) : (
                  hosts.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.interfaces[0]?.ipCidr?.split('/')[0] ?? 'no ip'})
                    </option>
                  ))
                )}
              </select>

              <span className="font-mono text-xs text-zinc-500">→</span>

              <input
                aria-label="Destination IP"
                type="text"
                value={packetSpec.dstIp}
                onChange={(e) =>
                  setPacketSpec({ ...packetSpec, dstIp: e.target.value })
                }
                placeholder="Dst IP"
                className="w-32 rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
              />

              <select
                aria-label="Quick Target IP"
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    setPacketSpec({ ...packetSpec, dstIp: e.target.value });
                  }
                }}
                className="hidden max-w-[140px] shrink-0 truncate rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 text-xs text-zinc-400 focus:border-zinc-500 focus:outline-none sm:inline-block"
              >
                <option value="">Target node...</option>
                {targetOptions.map((opt) => (
                  <option key={opt.label} value={opt.ip}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Protocol"
                value={packetSpec.protocol}
                onChange={(e) => {
                  const protocol = e.target.value as PacketProtocol;
                  setPacketSpec({
                    ...packetSpec,
                    protocol,
                    dstPort:
                      protocol === 'ICMP'
                        ? undefined
                        : (packetSpec.dstPort ?? 443),
                  });
                }}
                className="rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none"
              >
                <option value="TCP">TCP</option>
                <option value="UDP">UDP</option>
                <option value="ICMP">ICMP</option>
              </select>

              {packetSpec.protocol !== 'ICMP' && (
                <input
                  aria-label="Destination Port"
                  type="number"
                  value={packetSpec.dstPort ?? 443}
                  onChange={(e) =>
                    setPacketSpec({
                      ...packetSpec,
                      dstPort: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  placeholder="Port"
                  className="w-20 rounded border border-white/[0.08] bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
                />
              )}

              <button
                type="button"
                disabled={hosts.length === 0}
                onClick={() => runSimulation(topology, packetSpec)}
                className="ml-auto flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40"
              >
                <Play className="h-3 w-3 fill-current" />
                Send Packet
              </button>
            </div>

            {currentSuggestedTests.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
                  Scenarios:
                </span>
                {currentSuggestedTests.map((test) => {
                  const isActive =
                    packetSpec.srcDeviceId === test.srcDeviceId &&
                    packetSpec.dstIp === test.dstIp &&
                    packetSpec.protocol === test.protocol &&
                    packetSpec.dstPort === test.dstPort;
                  return (
                    <button
                      key={test.label}
                      type="button"
                      title={test.expectedHint}
                      onClick={() => {
                        const nextSpec: PacketSpec = {
                          srcDeviceId: test.srcDeviceId,
                          dstIp: test.dstIp,
                          protocol: test.protocol,
                          dstPort: test.dstPort,
                        };
                        setPacketSpec(nextSpec);
                        runSimulation(topology, nextSpec);
                      }}
                      className={`rounded border px-2 py-0.5 text-[11px] transition ${
                        isActive
                          ? 'border-zinc-500 bg-zinc-800 text-zinc-100'
                          : 'border-white/[0.07] bg-zinc-950 text-zinc-400 hover:border-white/[0.16] hover:text-zinc-200'
                      }`}
                    >
                      {test.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Interactive Auto-Fit Topology Canvas with Builder Tools */}
          <TopologyCanvas
            topology={topology}
            selectedDeviceId={selectedDeviceId}
            activeHopDeviceId={activeHop?.deviceId ?? null}
            activeHopLinkId={activeHop?.linkId ?? null}
            simulationResult={result}
            onSelectDevice={handleSelectDevice}
            onMoveDevice={handleMoveDevice}
            onAddDevice={handleAddDevice}
            onConnectDevices={handleConnectDevices}
            onDeleteLink={handleDeleteLink}
            fitTrigger={fitTrigger}
          />

          {/* Bottom Wireshark-Style Trace Drawer */}
          <PacketTraceDrawer
            result={result}
            activeHopIndex={activeHopIndex}
            collapsed={traceCollapsed}
            onToggleCollapse={() => setTraceCollapsed((prev) => !prev)}
            onSelectHopIndex={(idx) => {
              setActiveHopIndex(idx);
              const hop = result?.hops[idx];
              if (hop) setSelectedDeviceId(hop.deviceId);
            }}
          />
        </div>

        {/* Right Inspector Rail */}
        <aside className="flex w-full shrink-0 flex-col border-t border-white/[0.08] bg-[#0f0f12] lg:w-[350px] lg:border-t-0 lg:border-l">
          <div className="grid grid-cols-2 border-b border-white/[0.08]">
            <button
              type="button"
              onClick={() => setInspectorTab('inspector')}
              className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-medium transition ${
                inspectorTab === 'inspector'
                  ? 'border-zinc-100 text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Node Inspector
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('cidr')}
              className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-medium transition ${
                inspectorTab === 'cidr'
                  ? 'border-zinc-100 text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <Calculator className="h-3.5 w-3.5" />
              CIDR Lab
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {inspectorTab === 'inspector' ? (
              <NodeInspector
                device={selectedDevice}
                allDevices={topology.devices}
                links={topology.links}
                onUpdateDevice={handleUpdateDevice}
                onDeleteDevice={handleDeleteDevice}
                onDeleteLink={handleDeleteLink}
              />
            ) : (
              <CidrCalculator />
            )}
          </div>
        </aside>
      </div>

      {commandOpen && (
        <CommandPalette
          items={commandItems}
          onClose={() => setCommandOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
