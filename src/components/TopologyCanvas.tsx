import {
  Cable,
  Maximize2,
  Minus,
  Monitor,
  Network,
  Plus,
  Router,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  DeviceNode,
  DeviceType,
  NetworkTopology,
  SimulationResult,
} from '../engine/types';

interface TopologyCanvasProps {
  topology: NetworkTopology;
  selectedDeviceId: string | null;
  activeHopDeviceId?: string | null;
  activeHopLinkId?: string | null;
  simulationResult: SimulationResult | null;
  onSelectDevice: (deviceId: string) => void;
  onMoveDevice: (deviceId: string, x: number, y: number) => void;
  onAddDevice: (type: DeviceType, x: number, y: number) => void;
  onConnectDevices: (aDeviceId: string, bDeviceId: string) => void;
  onDeleteLink: (linkId: string) => void;
  fitTrigger?: number;
}

const NODE_WIDTH = 196;
const NODE_HEIGHT = 82;

function DeviceIcon({ type, className }: { type: DeviceType; className?: string }) {
  switch (type) {
    case 'host':
      return <Monitor className={className} />;
    case 'l2-switch':
      return <Network className={className} />;
    case 'l3-router':
      return <Router className={className} />;
    case 'firewall':
      return <Shield className={className} />;
  }
}

function getDeviceAccent(type: DeviceType): { dot: string; label: string } {
  switch (type) {
    case 'host':
      return { dot: 'bg-sky-400', label: 'HOST' };
    case 'l2-switch':
      return { dot: 'bg-amber-400', label: 'L2 SWITCH' };
    case 'l3-router':
      return { dot: 'bg-violet-400', label: 'L3 ROUTER' };
    case 'firewall':
      return { dot: 'bg-emerald-400', label: 'FIREWALL' };
  }
}

function getPrimaryAddressLabel(device: DeviceNode): string {
  for (const iface of device.interfaces) {
    if (iface.ipCidr) return iface.ipCidr;
    if (iface.vlanSubinterfaces && iface.vlanSubinterfaces.length > 0) {
      return iface.vlanSubinterfaces.map((s) => `v${s.vlanId}`).join(' · ') + ' SVI';
    }
  }
  const trunk = device.interfaces.find((i) => i.vlanMode === 'trunk');
  if (trunk) {
    return `802.1Q [${(trunk.allowedVlans ?? []).join(',')}]`;
  }
  return `${device.interfaces.length} interfaces`;
}

function computeBezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const cx = dx * 0.45;
    return `M ${x1} ${y1} C ${x1 + cx} ${y1}, ${x2 - cx} ${y2}, ${x2} ${y2}`;
  }
  const cy = dy * 0.45;
  return `M ${x1} ${y1} C ${x1} ${y1 + cy}, ${x2} ${y2 - cy}, ${x2} ${y2}`;
}

function computeFitViewport(
  devices: DeviceNode[],
  width: number,
  height: number,
): { x: number; y: number; zoom: number } {
  if (width <= 0 || height <= 0 || devices.length === 0) {
    return { x: 40, y: 60, zoom: 1 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const d of devices) {
    minX = Math.min(minX, d.x);
    minY = Math.min(minY, d.y);
    maxX = Math.max(maxX, d.x + NODE_WIDTH);
    maxY = Math.max(maxY, d.y + NODE_HEIGHT);
  }

  const paddingX = 56;
  const paddingY = 58;
  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);

  const scaleX = (width - paddingX * 2) / contentW;
  const scaleY = (height - paddingY * 2) / contentH;
  const zoom = Math.max(0.45, Math.min(1.1, Math.min(scaleX, scaleY)));

  const scaledW = contentW * zoom;
  const scaledH = contentH * zoom;
  return {
    x: (width - scaledW) / 2 - minX * zoom,
    y: (height - scaledH) / 2 - minY * zoom + 8,
    zoom,
  };
}

export function TopologyCanvas({
  topology,
  selectedDeviceId,
  activeHopDeviceId,
  activeHopLinkId,
  simulationResult,
  onSelectDevice,
  onMoveDevice,
  onAddDevice,
  onConnectDevices,
  onDeleteLink,
  fitTrigger = 0,
}: TopologyCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const currentKey = `${topology.id}:${fitTrigger}`;
  const [manualViewport, setManualViewport] = useState<{
    key: string;
    x: number;
    y: number;
    zoom: number;
  } | null>(null);

  const [connectMode, setConnectMode] = useState(false);
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);
  const [pointerWorld, setPointerWorld] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);

  const viewport =
    manualViewport && manualViewport.key === currentKey
      ? manualViewport
      : computeFitViewport(
          topology.devices,
          containerSize.width,
          containerSize.height,
        );

  const [dragState, setDragState] = useState<
    | {
        mode: 'node';
        deviceId: string;
        startClientX: number;
        startClientY: number;
        startNodeX: number;
        startNodeY: number;
        moved: boolean;
      }
    | {
        mode: 'pan';
        startClientX: number;
        startClientY: number;
        startPanX: number;
        startPanY: number;
      }
    | null
  >(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setContainerSize({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConnectMode(false);
        setConnectSourceId(null);
        setSelectedLinkId(null);
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedLinkId) {
        e.preventDefault();
        onDeleteLink(selectedLinkId);
        setSelectedLinkId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDeleteLink, selectedLinkId]);

  const handleManualFit = () => {
    setManualViewport(null);
  };

  const adjustZoom = (delta: number) => {
    setManualViewport((prev) => {
      const base = prev && prev.key === currentKey ? prev : viewport;
      const nextZoom = Math.max(
        0.4,
        Math.min(1.8, Number((base.zoom + delta).toFixed(2))),
      );
      const cx = containerSize.width / 2;
      const cy = containerSize.height / 2;
      const ratio = nextZoom / base.zoom;
      return {
        key: currentKey,
        zoom: nextZoom,
        x: cx - (cx - base.x) * ratio,
        y: cy - (cy - base.y) * ratio,
      };
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;
    const zoomFactor = e.deltaY < 0 ? 1.08 : 0.92;

    setManualViewport((prev) => {
      const base = prev && prev.key === currentKey ? prev : viewport;
      const nextZoom = Math.max(0.4, Math.min(1.8, base.zoom * zoomFactor));
      const ratio = nextZoom / base.zoom;
      return {
        key: currentKey,
        zoom: nextZoom,
        x: cursorX - (cursorX - base.x) * ratio,
        y: cursorY - (cursorY - base.y) * ratio,
      };
    });
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setSelectedLinkId(null);
    if (connectMode) {
      setConnectSourceId(null);
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({
      mode: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: viewport.x,
      startPanY: viewport.y,
    });
  };

  const handleNodePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    device: DeviceNode,
  ) => {
    e.stopPropagation();
    setSelectedLinkId(null);

    if (connectMode) {
      if (!connectSourceId) {
        setConnectSourceId(device.id);
      } else if (connectSourceId === device.id) {
        setConnectSourceId(null);
      } else {
        onConnectDevices(connectSourceId, device.id);
        setConnectSourceId(null);
        setConnectMode(false);
      }
      return;
    }

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragState({
      mode: 'node',
      deviceId: device.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startNodeX: device.x,
      startNodeY: device.y,
      moved: false,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (connectMode && connectSourceId && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setPointerWorld({
        x: (e.clientX - rect.left - viewport.x) / viewport.zoom,
        y: (e.clientY - rect.top - viewport.y) / viewport.zoom,
      });
    }

    if (!dragState) return;
    const dx = e.clientX - dragState.startClientX;
    const dy = e.clientY - dragState.startClientY;

    if (dragState.mode === 'pan') {
      setManualViewport({
        key: currentKey,
        zoom: viewport.zoom,
        x: dragState.startPanX + dx,
        y: dragState.startPanY + dy,
      });
      return;
    }

    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      setDragState((prev) =>
        prev && prev.mode === 'node' ? { ...prev, moved: true } : prev,
      );
    }
    const nextX = Math.round(dragState.startNodeX + dx / viewport.zoom);
    const nextY = Math.round(dragState.startNodeY + dy / viewport.zoom);
    onMoveDevice(dragState.deviceId, nextX, nextY);
  };

  const handleNodePointerUp = (
    e: React.PointerEvent<HTMLDivElement>,
    deviceId: string,
  ) => {
    e.stopPropagation();
    if (connectMode) return;
    if (dragState?.mode === 'node' && !dragState.moved) {
      onSelectDevice(deviceId);
    }
    setDragState(null);
  };

  const handleSpawnNode = (type: DeviceType) => {
    const centerWorldX =
      containerSize.width > 0
        ? (containerSize.width / 2 - viewport.x) / viewport.zoom - NODE_WIDTH / 2
        : 220;
    const centerWorldY =
      containerSize.height > 0
        ? (containerSize.height / 2 - viewport.y) / viewport.zoom - NODE_HEIGHT / 2
        : 180;
    const slot = topology.devices.length % 6;
    const col = slot % 3;
    const row = Math.floor(slot / 3);
    const offsetX = (col - 1) * (NODE_WIDTH + 32);
    const offsetY = (row - 0.5) * (NODE_HEIGHT + 34);
    // Lock current viewport before adding node so existing layout doesn't jump
    setManualViewport({
      key: currentKey,
      x: viewport.x,
      y: viewport.y,
      zoom: viewport.zoom,
    });
    onAddDevice(
      type,
      Math.round(centerWorldX + offsetX),
      Math.round(centerWorldY + offsetY),
    );
  };

  const visitedLinks = new Set(simulationResult?.visitedLinkIds ?? []);
  const connectSourceDevice = connectSourceId
    ? topology.devices.find((d) => d.id === connectSourceId) ?? null
    : null;
  const selectedLink = selectedLinkId
    ? topology.links.find((l) => l.id === selectedLinkId) ?? null
    : null;

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={() => setDragState(null)}
      className={`workbench-dots relative h-full min-h-[380px] w-full flex-1 overflow-hidden select-none ${
        connectMode
          ? 'cursor-crosshair'
          : dragState?.mode === 'pan'
            ? 'cursor-grabbing'
            : 'cursor-grab'
      }`}
    >
      {/* Top-Left Topology Meta Pill */}
      <div className="pointer-events-none absolute top-3 left-3 z-20 hidden items-center gap-2 rounded-md border border-white/[0.08] bg-[#0f0f12]/90 px-2.5 py-1 text-[11px] backdrop-blur-sm md:flex">
        <span className="font-medium text-zinc-200">{topology.name}</span>
        <span className="text-zinc-600">·</span>
        <span className="font-mono text-[10px] text-zinc-400">
          {topology.devices.length} nodes / {topology.links.length} links
        </span>
      </div>

      {/* Top-Right Floating Builder Toolbar (Figma-style) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-3 right-3 z-20 flex flex-wrap items-center gap-1 rounded-md border border-white/[0.09] bg-[#0f0f12]/95 p-1 backdrop-blur-sm"
      >
        <button
          type="button"
          onClick={() => handleSpawnNode('host')}
          className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
          title="Add Host node"
        >
          <Plus className="h-3 w-3 text-sky-400" />
          Host
        </button>
        <button
          type="button"
          onClick={() => handleSpawnNode('l2-switch')}
          className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
          title="Add L2 Switch node"
        >
          <Plus className="h-3 w-3 text-amber-400" />
          Switch
        </button>
        <button
          type="button"
          onClick={() => handleSpawnNode('l3-router')}
          className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
          title="Add L3 Router node"
        >
          <Plus className="h-3 w-3 text-violet-400" />
          Router
        </button>
        <button
          type="button"
          onClick={() => handleSpawnNode('firewall')}
          className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
          title="Add Firewall node"
        >
          <Plus className="h-3 w-3 text-emerald-400" />
          Firewall
        </button>

        <span className="mx-0.5 h-4 w-px bg-white/[0.1]" />

        <button
          type="button"
          onClick={() => {
            setConnectMode((prev) => !prev);
            setConnectSourceId(null);
            setSelectedLinkId(null);
          }}
          className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition ${
            connectMode
              ? 'bg-emerald-500 text-zinc-950'
              : 'text-zinc-200 hover:bg-zinc-800 hover:text-white'
          }`}
          title="Connect two nodes with a cable"
        >
          <Cable className="h-3.5 w-3.5" />
          {connectMode ? 'Connecting...' : 'Connect'}
        </button>
      </div>

      {/* Contextual Connect Hint Banner */}
      {connectMode && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-md border border-emerald-500/40 bg-[#0f0f12]/95 px-3 py-1.5 text-xs text-zinc-200 shadow-lg"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          {connectSourceDevice ? (
            <span>
              Click target node to connect from{' '}
              <strong className="text-white">{connectSourceDevice.name}</strong>
            </span>
          ) : (
            <span>Click first node to start cable link</span>
          )}
          <button
            type="button"
            onClick={() => {
              setConnectMode(false);
              setConnectSourceId(null);
            }}
            className="ml-1 rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Selected Link Action Pill */}
      {selectedLink && !connectMode && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-md border border-white/[0.12] bg-[#0f0f12]/95 px-3 py-1.5 text-xs text-zinc-200 shadow-lg"
        >
          <span className="font-mono text-[11px] text-zinc-400">
            Link selected ({selectedLink.id})
          </span>
          <button
            type="button"
            onClick={() => {
              onDeleteLink(selectedLink.id);
              setSelectedLinkId(null);
            }}
            className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/25"
          >
            <Trash2 className="h-3 w-3" />
            Disconnect
          </button>
        </div>
      )}

      {/* Blank Canvas Empty State */}
      {topology.devices.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="max-w-sm rounded-lg border border-dashed border-white/[0.12] bg-[#0f0f12]/80 px-5 py-4 text-center">
            <div className="text-xs font-medium text-zinc-200">
              Empty Custom Canvas
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
              Use <span className="text-zinc-300">+ Host</span>,{' '}
              <span className="text-zinc-300">+ Switch</span>,{' '}
              <span className="text-zinc-300">+ Router</span>, or{' '}
              <span className="text-zinc-300">+ Firewall</span> above to place
              devices, then click <span className="text-zinc-300">Connect</span> to
              wire cables.
            </p>
          </div>
        </div>
      )}

      {/* Transformed Infinite Canvas Layer */}
      <div
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          transformOrigin: '0 0',
        }}
        className="pointer-events-none absolute top-0 left-0 h-[2000px] w-[2000px]"
      >
        {/* Edges Layer */}
        <svg className="absolute inset-0 h-full w-full overflow-visible">
          {topology.links.map((link) => {
            const a = topology.devices.find((d) => d.id === link.aDeviceId);
            const b = topology.devices.find((d) => d.id === link.bDeviceId);
            if (!a || !b) return null;

            const aIf = a.interfaces.find((i) => i.id === link.aInterfaceId);
            const bIf = b.interfaces.find((i) => i.id === link.bInterfaceId);

            const x1 = a.x + NODE_WIDTH / 2;
            const y1 = a.y + NODE_HEIGHT / 2;
            const x2 = b.x + NODE_WIDTH / 2;
            const y2 = b.y + NODE_HEIGHT / 2;
            const dPath = computeBezierPath(x1, y1, x2, y2);

            const isSelectedLink = selectedLinkId === link.id;
            const isVisited = visitedLinks.has(link.id);
            const isCurrentHopLink = activeHopLinkId === link.id;
            const isBlocked =
              simulationResult?.status === 'DROPPED' ||
              simulationResult?.status === 'UNREACHABLE' ||
              simulationResult?.status === 'REFUSED';

            let stroke = '#27272a';
            let strokeWidth = 1.75;
            let animated = false;

            if (isSelectedLink) {
              stroke = '#f43f5e';
              strokeWidth = 2.75;
            } else if (isCurrentHopLink) {
              stroke = '#38bdf8';
              strokeWidth = 2.5;
              animated = true;
            } else if (isVisited) {
              stroke = isBlocked ? '#f59e0b' : '#10b981';
              strokeWidth = 2.25;
              animated = true;
            }

            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2;

            const vlanTag =
              aIf?.vlanMode === 'trunk' || bIf?.vlanMode === 'trunk'
                ? 'TRUNK'
                : aIf?.accessVlan
                  ? `VLAN ${aIf.accessVlan}`
                  : bIf?.accessVlan
                    ? `VLAN ${bIf.accessVlan}`
                    : null;

            return (
              <g key={link.id}>
                {/* Wide clickable hit area */}
                <path
                  d={dPath}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className="pointer-events-auto cursor-pointer"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedLinkId(link.id);
                  }}
                />
                <path
                  d={dPath}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  className={animated ? 'animate-packet-line' : ''}
                />
                {vlanTag && (
                  <g transform={`translate(${midX}, ${midY})`}>
                    <rect
                      x={-28}
                      y={-9}
                      width={56}
                      height={18}
                      rx={4}
                      fill="#09090b"
                      stroke={isVisited || isSelectedLink ? stroke : '#27272a'}
                      strokeWidth={1}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="fill-zinc-400 font-mono text-[9px] font-medium"
                    >
                      {vlanTag}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Connect mode live preview cable */}
          {connectMode && connectSourceDevice && pointerWorld && (
            <line
              x1={connectSourceDevice.x + NODE_WIDTH / 2}
              y1={connectSourceDevice.y + NODE_HEIGHT / 2}
              x2={pointerWorld.x}
              y2={pointerWorld.y}
              stroke="#10b981"
              strokeWidth={2}
              strokeDasharray="4 4"
            />
          )}
        </svg>

        {/* Nodes Layer */}
        {topology.devices.map((device) => {
          const isSelected = device.id === selectedDeviceId;
          const isConnectSrc = device.id === connectSourceId;
          const isActiveHop = device.id === activeHopDeviceId;
          const isProblemFinal =
            simulationResult &&
            simulationResult.finalDeviceId === device.id &&
            simulationResult.status !== 'DELIVERED';
          const isSuccessFinal =
            simulationResult &&
            simulationResult.finalDeviceId === device.id &&
            simulationResult.status === 'DELIVERED';

          const accent = getDeviceAccent(device.type);

          let ringClass = 'border-white/[0.1] hover:border-white/[0.22]';
          if (isConnectSrc) {
            ringClass = 'border-emerald-400 ring-2 ring-emerald-400/25';
          } else if (isActiveHop) {
            ringClass = 'border-sky-400/90 ring-2 ring-sky-400/20';
          } else if (isProblemFinal) {
            ringClass = 'border-rose-500/80 ring-2 ring-rose-500/15';
          } else if (isSuccessFinal) {
            ringClass = 'border-emerald-500/80 ring-2 ring-emerald-500/15';
          } else if (isSelected) {
            ringClass = 'border-zinc-400/80 ring-1 ring-white/20';
          }

          return (
            <div
              key={device.id}
              style={{
                left: device.x,
                top: device.y,
                width: NODE_WIDTH,
                height: NODE_HEIGHT,
              }}
              onPointerDown={(e) => handleNodePointerDown(e, device)}
              onPointerUp={(e) => handleNodePointerUp(e, device.id)}
              className={`pointer-events-auto absolute flex flex-col justify-between rounded-lg border bg-[#111114] px-3 py-2.5 transition-colors ${
                connectMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
              } ${ringClass}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className={`h-1.5 w-1.5 rounded-full ${accent.dot}`} />
                  <span className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
                    {device.roleLabel ?? accent.label}
                  </span>
                </div>
                <DeviceIcon type={device.type} className="h-3.5 w-3.5 text-zinc-500" />
              </div>

              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium tracking-tight text-zinc-100">
                  {device.name}
                </div>
                <div className="truncate font-mono text-[11px] text-zinc-400">
                  {getPrimaryAddressLabel(device)}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom-Left Subtle Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 hidden items-center gap-2.5 rounded-md border border-white/[0.08] bg-[#0f0f12]/90 px-2.5 py-1 text-[10px] text-zinc-500 backdrop-blur-sm sm:flex">
        <span>Drag canvas to pan</span>
        <span>·</span>
        <span>Scroll to zoom</span>
        <span>·</span>
        <span>Click cable to disconnect</span>
      </div>

      {/* Bottom-Right Figma-style Zoom HUD */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute right-3 bottom-3 z-20 flex items-center divide-x divide-white/[0.08] rounded-md border border-white/[0.08] bg-[#0f0f12]/95 text-zinc-300 backdrop-blur-sm"
      >
        <button
          type="button"
          onClick={() => adjustZoom(-0.15)}
          className="px-2 py-1.5 hover:bg-zinc-800/80 hover:text-white"
          title="Zoom out"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="min-w-[46px] px-2 text-center font-mono text-[11px] text-zinc-400">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => adjustZoom(0.15)}
          className="px-2 py-1.5 hover:bg-zinc-800/80 hover:text-white"
          title="Zoom in"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleManualFit}
          className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium hover:bg-zinc-800/80 hover:text-white"
          title="Fit topology to view (Ctrl+0)"
        >
          <Maximize2 className="h-3 w-3" />
          Fit
        </button>
      </div>
    </div>
  );
}
