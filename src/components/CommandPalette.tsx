import { CornerDownLeft, Search } from 'lucide-react';
import { useState } from 'react';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
}

interface CommandPaletteProps {
  items: CommandItem[];
  onClose: () => void;
}

export function CommandPalette({ items, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = items.filter((item) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      item.label.toLowerCase().includes(q) ||
      item.group.toLowerCase().includes(q) ||
      (item.hint?.toLowerCase().includes(q) ?? false)
    );
  });

  const clampedIdx = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length === 0 ? 0 : (prev + 1) % filtered.length,
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length === 0
          ? 0
          : (prev - 1 + filtered.length) % filtered.length,
      );
    } else if (e.key === 'Enter' && filtered[clampedIdx]) {
      e.preventDefault();
      filtered[clampedIdx].run();
      onClose();
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[14vh] backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-lg overflow-hidden rounded-lg border border-white/[0.12] bg-[#111114] shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-3.5 py-2.5">
          <Search className="h-4 w-4 text-zinc-500" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Switch lab, run quick test, inspect node..."
            className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="rounded border border-white/[0.1] bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-zinc-500">
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === clampedIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-xs transition-colors ${
                    isSelected ? 'bg-zinc-800 text-white' : 'text-zinc-300'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-16 shrink-0 font-mono text-[10px] text-zinc-500 uppercase">
                      {item.group}
                    </span>
                    <span className="truncate font-medium">{item.label}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {item.hint && (
                      <span className="font-mono text-[10px] text-zinc-500">
                        {item.hint}
                      </span>
                    )}
                    {isSelected && (
                      <CornerDownLeft className="h-3 w-3 text-zinc-400" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
