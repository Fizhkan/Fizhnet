import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  StepBack,
  StepForward,
  XCircle,
} from 'lucide-react';
import type { SimulationResult, TraceHop } from '../engine/types';

interface PacketTraceDrawerProps {
  result: SimulationResult | null;
  activeHopIndex: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectHopIndex: (index: number) => void;
}

function getStatusBadge(status: SimulationResult['status']) {
  switch (status) {
    case 'DELIVERED':
      return {
        label: 'DELIVERED',
        text: 'text-emerald-400',
        dot: 'bg-emerald-400',
        Icon: CheckCircle2,
      };
    case 'DROPPED':
      return {
        label: 'DROPPED',
        text: 'text-rose-400',
        dot: 'bg-rose-400',
        Icon: ShieldAlert,
      };
    case 'REFUSED':
      return {
        label: 'REFUSED',
        text: 'text-orange-400',
        dot: 'bg-orange-400',
        Icon: XCircle,
      };
    case 'UNREACHABLE':
      return {
        label: 'UNREACHABLE',
        text: 'text-amber-400',
        dot: 'bg-amber-400',
        Icon: AlertTriangle,
      };
  }
}

function getActionTone(action: TraceHop['action']): string {
  switch (action) {
    case 'DELIVER':
    case 'ACL_PERMIT':
      return 'text-emerald-400';
    case 'ACL_DENY':
    case 'DROP':
      return 'text-rose-400';
    case 'TAG_VLAN':
    case 'UNTAG_VLAN':
    case 'SWITCH_FORWARD':
      return 'text-amber-300';
    case 'ROUTE_LOOKUP':
      return 'text-sky-300';
    default:
      return 'text-zinc-300';
  }
}

export function PacketTraceDrawer({
  result,
  activeHopIndex,
  collapsed,
  onToggleCollapse,
  onSelectHopIndex,
}: PacketTraceDrawerProps) {
  const statusMeta = result ? getStatusBadge(result.status) : null;

  return (
    <section className="flex flex-col border-t border-white/[0.08] bg-[#0c0c0f]">
      {/* Drawer Header / Outcome Summary Strip */}
      <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100"
            title={collapsed ? 'Expand packet trace' : 'Collapse packet trace'}
          >
            {collapsed ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            <span className="font-mono uppercase">Trace</span>
          </button>

          {result && statusMeta ? (
            <>
              <span className="h-3 w-px bg-white/[0.1]" />
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-semibold ${statusMeta.text}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                {statusMeta.label}
              </span>
              <span className="truncate text-xs text-zinc-300">
                {result.summary}
              </span>
            </>
          ) : (
            <span className="text-xs text-zinc-500">
              Send a packet from the top bar to inspect hop-by-hop forwarding.
            </span>
          )}
        </div>

        {result && result.hops.length > 0 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={activeHopIndex <= 0}
              onClick={() => onSelectHopIndex(Math.max(0, activeHopIndex - 1))}
              className="rounded border border-white/[0.08] p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
              title="Previous hop"
            >
              <StepBack className="h-3 w-3" />
            </button>
            <span className="min-w-[42px] text-center font-mono text-[11px] text-zinc-400">
              {activeHopIndex + 1}/{result.hops.length}
            </span>
            <button
              type="button"
              disabled={activeHopIndex >= result.hops.length - 1}
              onClick={() =>
                onSelectHopIndex(
                  Math.min(result.hops.length - 1, activeHopIndex + 1),
                )
              }
              className="rounded border border-white/[0.08] p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
              title="Next hop"
            >
              <StepForward className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {/* Dense Wireshark-style Hop Table */}
      {!collapsed && result && (
        <div className="max-h-[210px] overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-white/[0.06] bg-[#111115] font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
              <tr>
                <th className="w-10 px-3 py-1.5 font-medium">#</th>
                <th className="w-40 px-2 py-1.5 font-medium">Node</th>
                <th className="w-16 px-2 py-1.5 font-medium">Layer</th>
                <th className="w-32 px-2 py-1.5 font-medium">Action</th>
                <th className="w-20 px-2 py-1.5 font-medium">VLAN</th>
                <th className="w-14 px-2 py-1.5 font-medium">TTL</th>
                <th className="px-3 py-1.5 font-medium">Inspection Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {result.hops.map((hop, idx) => {
                const isActive = idx === activeHopIndex;
                return (
                  <tr
                    key={hop.step}
                    onClick={() => onSelectHopIndex(idx)}
                    className={`cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-zinc-800/75 text-zinc-100'
                        : 'text-zinc-300 hover:bg-zinc-900/80'
                    }`}
                  >
                    <td className="px-3 py-1.5 font-mono text-[11px] text-zinc-500">
                      {hop.step}
                    </td>
                    <td className="px-2 py-1.5 font-medium text-zinc-100">
                      {hop.deviceName}
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[10px] text-zinc-400">
                      {hop.layer}
                    </td>
                    <td
                      className={`px-2 py-1.5 font-mono text-[11px] font-medium ${getActionTone(hop.action)}`}
                    >
                      {hop.action}
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[11px] text-zinc-400">
                      {hop.vlanId !== undefined ? `v${hop.vlanId}` : '—'}
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[11px] text-zinc-500">
                      {hop.ttl}
                    </td>
                    <td className="px-3 py-1.5 text-[11px] text-zinc-300">
                      {hop.detail}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
