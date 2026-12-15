import * as React from 'react';
import { ChevronDown, ImagePlus, Sliders, X } from 'lucide-react';
import { ToolOption } from '@/features/registry/types';
import { cn } from '@/lib/utils';

export interface OptionsPanelProps {
  options: ToolOption[];
  values: Record<string, string | number | boolean>;
  onChange: (optionId: string, value: string | number | boolean) => void;
  className?: string;
  idPrefix?: string;
}

/** The #rrggbb a colour input can show for any CSS colour the browser knows (#abc, rgb(), names); black when it knows none. */
function swatchHex(text: string): string {
  const t = text.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{3}$/.test(t)) return `#${[...t.slice(1)].map((c) => c + c).join('')}`;
  const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!ctx || !t) return '#000000';
  ctx.fillStyle = '#000000';
  ctx.fillStyle = t;
  const out = String(ctx.fillStyle);
  return /^#[0-9a-f]{6}$/.test(out) ? out : '#000000';
}

export const OptionsPanel: React.FC<OptionsPanelProps> = ({
  options,
  values,
  onChange,
  className,
  idPrefix = 'opt',
}) => {
  const [isOpen, setIsOpen] = React.useState(false);

  if (options.length === 0) return null;

  const basicOptions = options.filter((opt) => !opt.advanced);
  const advancedOptions = options.filter((opt) => opt.advanced);

  // Shown when its condition holds and the option it depends on is shown too.
  const shouldRenderOption = (opt: ToolOption, depth = 0): boolean => {
    if (!opt.showWhen) return true;
    const parent = options.find((o) => o.id === opt.showWhen?.optionId);
    const dependValue = values[opt.showWhen.optionId] ?? parent?.default;
    if (dependValue !== opt.showWhen.equals) return false;
    return !parent || depth > 5 || shouldRenderOption(parent, depth + 1);
  };

  const renderControl = (opt: ToolOption): React.ReactElement => {
    const val = values[opt.id] !== undefined ? values[opt.id] : opt.default;

    switch (opt.type) {
      case 'select':
        return (
          <select
            id={`${idPrefix}-${opt.id}`}
            value={String(val)}
            onChange={(e) => onChange(opt.id, e.target.value)}
            className="h-9 w-full rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring [@media(pointer:coarse)]:text-base"
          >
            {opt.choices?.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        );

      case 'slider':
        return (
          <div className="flex items-center gap-3">
            <input
              type="range"
              id={`${idPrefix}-${opt.id}`}
              min={opt.min ?? 0}
              max={opt.max ?? 100}
              step={opt.step ?? 1}
              value={Number(val)}
              onChange={(e) => onChange(opt.id, Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary"
            />
            <span className="w-10 text-right font-mono text-xs text-muted-foreground">
              {Number(val)}%
            </span>
          </div>
        );

      case 'toggle':
        return (
          <label className="relative inline-flex cursor-pointer items-center">
            <input
              type="checkbox"
              id={`${idPrefix}-${opt.id}`}
              checked={Boolean(val)}
              onChange={(e) => onChange(opt.id, e.target.checked)}
              className="peer sr-only"
            />
            <div className="h-5 w-9 rounded-full bg-border peer-checked:bg-primary transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-4 after:w-4 after:rounded-full after:bg-card after:transition-all after:content-[''] peer-checked:after:translate-x-full" />
          </label>
        );

      case 'number':
        return (
          <input
            type="number"
            id={`${idPrefix}-${opt.id}`}
            value={Number(val) || ''}
            onChange={(e) => onChange(opt.id, Number(e.target.value))}
            min={opt.min}
            max={opt.max}
            className="h-9 w-full rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring [@media(pointer:coarse)]:text-base"
          />
        );

      case 'image':
        return <ImageOption id={`${idPrefix}-${opt.id}`} value={String(val)} onChange={(v) => onChange(opt.id, v)} />;

      case 'color': {
        // A swatch that opens the system colour picker, next to a text box for any CSS colour.
        const text = String(val);
        const hex = swatchHex(text);
        return (
          <div className="flex gap-2">
            <input
              type="color"
              aria-label={`Pick ${opt.label.toLowerCase()}`}
              value={hex}
              onChange={(e) => onChange(opt.id, e.target.value)}
              className="h-9 w-10 shrink-0 cursor-pointer rounded-btn border border-border bg-card p-1"
            />
            <input
              type="text"
              id={`${idPrefix}-${opt.id}`}
              value={text}
              spellCheck={false}
              onChange={(e) => onChange(opt.id, e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-btn border border-border bg-card px-2.5 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring [@media(pointer:coarse)]:text-base"
            />
          </div>
        );
      }

      case 'text':
      default:
        return (
          <input
            type={opt.secret ? 'password' : 'text'}
            autoComplete={opt.secret ? 'off' : undefined}
            id={`${idPrefix}-${opt.id}`}
            value={String(val)}
            onChange={(e) => onChange(opt.id, e.target.value)}
            className="h-9 w-full rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring [@media(pointer:coarse)]:text-base"
          />
        );
    }
  };

  return (
    <div className={cn('rounded-card border border-border bg-card divide-y divide-border', className)}>
      {/* Basic Options */}
      {basicOptions.length > 0 && (
        <div className="p-4 space-y-4">
          <div className="flex items-center gap-2 text-xs font-medium text-foreground">
            <Sliders className="h-3.5 w-3.5 text-primary stroke-[1.75]" />
            <span>Options</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
            {basicOptions.filter(shouldRenderOption).map((opt) => (
              <div key={opt.id} className="space-y-1.5">
                <label
                  htmlFor={`${idPrefix}-${opt.id}`}
                  className="block text-xs font-medium text-muted-foreground"
                >
                  {opt.label}
                </label>
                {renderControl(opt)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Advanced Options Accordion */}
      {advancedOptions.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="flex w-full items-center justify-between px-4 py-3 text-xs font-medium text-muted-foreground hover:bg-muted/50 transition-colors"
          >
            <span>Advanced parameters</span>
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 transition-transform duration-200 stroke-[1.75]',
                isOpen && 'rotate-180'
              )}
            />
          </button>

          {isOpen && (
            <div className="p-4 pt-2 border-t border-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4 bg-muted/20">
              {advancedOptions.filter(shouldRenderOption).map((opt) => (
                <div key={opt.id} className="space-y-1.5">
                  <label
                    htmlFor={`${idPrefix}-${opt.id}`}
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    {opt.label}
                  </label>
                  {renderControl(opt)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** Largest picture an image option takes. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Pick a picture (a logo): kept as a data URL, with a small preview and a Remove button. */
function ImageOption({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}): React.ReactElement {
  const [error, setError] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const pick = (file: File | undefined): void => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file (PNG, JPG, WebP or SVG).');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Choose an image under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setError(null);
      onChange(String(reader.result));
    };
    reader.onerror = () => setError("That image couldn't be read.");
    reader.readAsDataURL(file);
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        {value ? (
          <img src={value} alt="Chosen logo" className="h-9 w-9 shrink-0 rounded-btn border border-border bg-muted object-contain p-0.5" />
        ) : null}
        <label
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-btn border border-border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted focus-within:ring-2 focus-within:ring-ring"
        >
          <ImagePlus className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden="true" />
          <span>{value ? 'Change image' : 'Choose image'}</span>
          <input
            ref={inputRef}
            id={id}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
            className="sr-only"
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {value ? (
          <button
            type="button"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
            className="inline-flex h-9 items-center gap-1 rounded-btn px-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Remove image
          </button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
