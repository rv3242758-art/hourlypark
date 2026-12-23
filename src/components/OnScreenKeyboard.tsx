import { useState } from 'react';
import { Delete, Space, X } from 'lucide-react';

interface OnScreenKeyboardProps {
  activeLabel: string;
  mode?: 'text' | 'numeric';
  onInput: (char: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onClose: () => void;
}

const LETTER_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const SYMBOL_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['@', '.', '-', '_', '/', ':', '?', '=', '&'],
  ['+', ',', '#', '(', ')', '!', '*'],
];

export function OnScreenKeyboard({
  activeLabel,
  mode = 'text',
  onInput,
  onBackspace,
  onClear,
  onClose,
}: OnScreenKeyboardProps) {
  const [uppercase, setUppercase] = useState(true);
  const [layout, setLayout] = useState<'alpha' | 'symbols' | 'numeric'>(
    mode === 'numeric' ? 'numeric' : 'alpha'
  );

  const effectiveLayout = mode === 'numeric' ? 'numeric' : layout;

  return (
    <div
      className="rounded-2xl border-2 border-blue-200 bg-slate-100 p-2.5 shadow-sm"
      role="group"
      aria-label={`On-screen keypad for ${activeLabel}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <span className="truncate text-xs font-bold text-slate-800">
          Typing in: <span className="text-blue-700">{activeLabel}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onClear}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide keypad"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {effectiveLayout === 'numeric' ? (
        <div className="grid grid-cols-3 gap-1.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => onInput(digit)}
              className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white font-mono text-lg font-bold text-slate-900 shadow-2xs active:bg-blue-50 cursor-pointer"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={onClear}
            className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 active:bg-slate-200 cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => onInput('0')}
            className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white font-mono text-lg font-bold text-slate-900 shadow-2xs active:bg-blue-50 cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            onClick={onBackspace}
            aria-label="Backspace"
            className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 active:bg-red-50 active:text-red-700 cursor-pointer"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          {(effectiveLayout === 'alpha' ? LETTER_ROWS : SYMBOL_ROWS).map((row, rowIdx) => (
            <div key={rowIdx} className="flex justify-center gap-1">
              {rowIdx === 2 && effectiveLayout === 'alpha' && (
                <button
                  type="button"
                  onClick={() => setUppercase((u) => !u)}
                  className={`flex h-10 min-w-[42px] items-center justify-center rounded-lg border text-xs font-bold cursor-pointer ${
                    uppercase
                      ? 'border-blue-600 bg-blue-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {uppercase ? 'ABC' : 'abc'}
                </button>
              )}

              {row.map((key) => {
                const char =
                  effectiveLayout === 'alpha' && uppercase ? key.toUpperCase() : key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onInput(char)}
                    className="flex h-10 flex-1 max-w-[38px] min-w-[24px] items-center justify-center rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-900 shadow-2xs active:bg-blue-100 cursor-pointer"
                  >
                    {char}
                  </button>
                );
              })}

              {rowIdx === 2 && (
                <button
                  type="button"
                  onClick={onBackspace}
                  aria-label="Backspace"
                  className="flex h-10 min-w-[42px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 active:bg-red-50 active:text-red-700 cursor-pointer"
                >
                  <Delete className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}

          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => setLayout((l) => (l === 'alpha' ? 'symbols' : 'alpha'))}
              className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 active:bg-slate-200 cursor-pointer"
            >
              {effectiveLayout === 'alpha' ? '?123' : 'ABC'}
            </button>
            <button
              type="button"
              onClick={() => onInput(' ')}
              aria-label="Space"
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 active:bg-blue-50 cursor-pointer"
            >
              <Space className="h-4 w-4" />
              <span>Space</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-xs font-bold text-white hover:bg-blue-800 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
