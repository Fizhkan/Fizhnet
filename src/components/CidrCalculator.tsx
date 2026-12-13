import { useState } from 'react';
import { parseCidr } from '../engine/ip';

const QUICK_PREFIXES = [
  '10.10.10.10/24',
  '172.16.10.42/27',
  '10.0.0.1/30',
  '192.168.100.0/22',
];

export function CidrCalculator() {
  const [input, setInput] = useState('10.10.10.10/24');
  const parsed = parseCidr(input);

  const rows = parsed
    ? [
        { label: 'Network ID', value: parsed.cidr, tone: 'text-zinc-100' },
        { label: 'Subnet Mask', value: parsed.maskIp, tone: 'text-zinc-300' },
        { label: 'First Usable Host', value: parsed.firstHostIp, tone: 'text-emerald-400' },
        { label: 'Last Usable Host', value: parsed.lastHostIp, tone: 'text-emerald-400' },
        { label: 'Broadcast Address', value: parsed.broadcastIp, tone: 'text-amber-300' },
        { label: 'Usable Hosts', value: parsed.hostCount.toLocaleString(), tone: 'text-zinc-100' },
      ]
    : [];

  return (
    <div className="divide-y divide-white/[0.06] text-xs">
      <div className="px-4 py-3.5">
        <div className="font-mono text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
          IPv4 CIDR Analyzer
        </div>
        <p className="mt-1 text-xs text-zinc-400">
          Inspect subnet boundaries, host ranges, and broadcast addresses.
        </p>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="192.168.10.5/24"
          className="mt-3 w-full rounded border border-white/[0.08] bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-zinc-500 focus:outline-none"
        />

        <div className="mt-2 flex flex-wrap gap-1.5">
          {QUICK_PREFIXES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setInput(sample)}
              className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                input === sample
                  ? 'border-zinc-500 bg-zinc-800 text-zinc-100'
                  : 'border-white/[0.07] bg-zinc-950 text-zinc-400 hover:border-white/[0.15] hover:text-zinc-200'
              }`}
            >
              {sample}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-3.5">
        {parsed ? (
          <div className="divide-y divide-white/[0.05] rounded-md border border-white/[0.07] bg-zinc-950/60">
            {rows.map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between px-3 py-2"
              >
                <span className="text-[11px] text-zinc-500">{row.label}</span>
                <span className={`font-mono text-xs font-medium ${row.tone}`}>
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            Enter a valid IPv4 CIDR (e.g.{' '}
            <span className="font-mono">10.10.10.10/24</span>).
          </div>
        )}
      </div>
    </div>
  );
}
