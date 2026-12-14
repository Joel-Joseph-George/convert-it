import * as React from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { categoryLabel } from '@/features/registry/categories';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import {
  generatePassphrase,
  generatePassword,
  passphraseEntropy,
  passwordEntropy,
  poolFor,
  strengthLabel,
  type SetName,
} from './generate';

type Kind = 'password' | 'passphrase';

const SET_LABELS: Record<SetName, string> = {
  lower: 'Lowercase (a–z)',
  upper: 'Uppercase (A–Z)',
  digits: 'Numbers (0–9)',
  symbols: 'Symbols (!@#…)',
};

const SEPARATORS = [
  { value: '-', label: 'Hyphen (-)' },
  { value: ' ', label: 'Space' },
  { value: '.', label: 'Dot (.)' },
  { value: '_', label: 'Underscore (_)' },
  { value: '', label: 'None' },
];

const SELECT =
  'h-9 w-full rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

function Checkbox({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }): React.ReactElement {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-border accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {label}
    </label>
  );
}

function CopyButton({ text, label }: { text: string; label: string }): React.ReactElement {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 shrink-0 gap-1.5 px-2"
      aria-label={`Copy ${label}`}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      <span>{copied ? 'Copied' : 'Copy'}</span>
    </Button>
  );
}

const STRENGTH_COLOR: Record<string, string> = {
  'Very weak': 'bg-destructive',
  Weak: 'bg-destructive',
  Fair: 'bg-warning',
  Strong: 'bg-success',
  'Very strong': 'bg-success',
};

export default function PasswordGeneratorPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [kind, setKind] = React.useState<Kind>('password');
  const [length, setLength] = React.useState(20);
  const [sets, setSets] = React.useState<Record<SetName, boolean>>({ lower: true, upper: true, digits: true, symbols: true });
  const [avoidLookAlikes, setAvoidLookAlikes] = React.useState(false);
  const [words, setWords] = React.useState(5);
  const [separator, setSeparator] = React.useState('-');
  const [capitalize, setCapitalize] = React.useState(false);
  const [addNumber, setAddNumber] = React.useState(false);
  const [count, setCount] = React.useState(1);
  const [wordlist, setWordlist] = React.useState<readonly string[] | null>(null);
  const [results, setResults] = React.useState<string[]>([]);
  const [round, setRound] = React.useState(0);

  // The 2,048-word list (BIP-39 English) loads only when passphrases are picked.
  React.useEffect(() => {
    if (kind !== 'passphrase' || wordlist) return;
    let live = true;
    void import('@scure/bip39/wordlists/english.js').then((m) => live && setWordlist(m.wordlist));
    return () => {
      live = false;
    };
  }, [kind, wordlist]);

  const chosenSets = (Object.keys(sets) as SetName[]).filter((s) => sets[s]);
  const pool = poolFor({ sets: chosenSets, avoidLookAlikes });

  React.useEffect(() => {
    if (kind === 'passphrase' && !wordlist) return;
    const make = (): string =>
      kind === 'password'
        ? generatePassword({ length, sets: chosenSets, avoidLookAlikes })
        : generatePassphrase(wordlist ?? [], { words, separator, capitalize, addNumber });
    setResults(Array.from({ length: count }, make));
    // chosenSets is derived from sets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, length, sets, avoidLookAlikes, words, separator, capitalize, addNumber, count, wordlist, round]);

  const bits = kind === 'password' ? passwordEntropy(length, pool.length) : passphraseEntropy(words, wordlist?.length ?? 2048, addNumber);
  const label = strengthLabel(bits);

  return (
    <div className="mx-auto max-w-content space-y-6">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} category={tool.category} categoryLabel={categoryLabel(tool.category)} />

      <section aria-label="Generated" className="space-y-3 rounded-card border border-border bg-card p-4">
        <ul className="space-y-2" aria-live="polite">
          {results.map((r, i) => (
            <li key={`${round}-${i}`} className="flex items-center gap-2 rounded-btn border border-border bg-muted/40 px-3 py-2">
              <output aria-label={`${kind === 'password' ? 'Password' : 'Passphrase'} ${i + 1}`} className="min-w-0 flex-1 break-all font-mono text-sm text-foreground">
                {r}
              </output>
              <CopyButton text={r} label={`${kind} ${i + 1}`} />
            </li>
          ))}
          {results.length === 0 && <li className="text-xs text-muted-foreground">Loading the word list…</li>}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-[12rem] flex-1 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Strength</span>
              <span className="font-medium text-foreground">
                {label} · about {Math.floor(bits)} bits
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-border" aria-hidden>
              <div className={cn('h-full rounded-full transition-all', STRENGTH_COLOR[label])} style={{ width: `${Math.min(100, (bits / 128) * 100)}%` }} />
            </div>
          </div>
          <Button variant="secondary" size="sm" className="gap-1.5" onClick={() => setRound((r) => r + 1)}>
            <RefreshCw className="h-3.5 w-3.5" />
            Generate again
          </Button>
        </div>
      </section>

      <section aria-label="Options" className="space-y-4 rounded-card border border-border bg-card p-4">
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-muted-foreground">Make a</legend>
          <div className="flex gap-2">
            {(['password', 'passphrase'] as const).map((k) => (
              <label
                key={k}
                className={cn(
                  'flex cursor-pointer items-center rounded-btn border px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-ring',
                  kind === k ? 'border-primary bg-primary/5 text-foreground' : 'border-border text-muted-foreground hover:bg-muted',
                )}
              >
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                {k === 'password' ? 'Password' : 'Passphrase'}
              </label>
            ))}
          </div>
        </fieldset>

        {kind === 'password' ? (
          <>
            <div className="space-y-1.5">
              <label htmlFor="pw-length" className="flex justify-between text-xs font-medium text-muted-foreground">
                <span>Length</span>
                <span className="font-mono text-foreground">{length}</span>
              </label>
              <input
                id="pw-length"
                type="range"
                min={8}
                max={128}
                value={length}
                onChange={(e) => setLength(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-2 text-xs font-medium text-muted-foreground">Characters</legend>
              {(Object.keys(SET_LABELS) as SetName[]).map((s) => (
                <Checkbox
                  key={s}
                  id={`pw-set-${s}`}
                  label={SET_LABELS[s]}
                  checked={sets[s]}
                  onChange={(v) => setSets((prev) => (!v && chosenSets.length === 1 ? prev : { ...prev, [s]: v }))}
                />
              ))}
            </fieldset>
            <Checkbox id="pw-lookalikes" label="Avoid look-alikes (I, l, 1, O, 0, o)" checked={avoidLookAlikes} onChange={setAvoidLookAlikes} />
          </>
        ) : (
          <>
            <div className="space-y-1.5">
              <label htmlFor="pw-words" className="flex justify-between text-xs font-medium text-muted-foreground">
                <span>Words</span>
                <span className="font-mono text-foreground">{words}</span>
              </label>
              <input
                id="pw-words"
                type="range"
                min={3}
                max={12}
                value={words}
                onChange={(e) => setWords(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pw-separator" className="block text-xs font-medium text-muted-foreground">
                Between words
              </label>
              <select id="pw-separator" value={separator} onChange={(e) => setSeparator(e.target.value)} className={SELECT}>
                {SEPARATORS.map((s) => (
                  <option key={s.label} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Checkbox id="pw-capitalize" label="Capitalise words" checked={capitalize} onChange={setCapitalize} />
              <Checkbox id="pw-number" label="Add a number" checked={addNumber} onChange={setAddNumber} />
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <label htmlFor="pw-count" className="block text-xs font-medium text-muted-foreground">
            How many
          </label>
          <select id="pw-count" value={count} onChange={(e) => setCount(Number(e.target.value))} className={SELECT}>
            {[1, 5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      </section>

      <p className="text-xs text-muted-foreground">
        Made in your browser with its cryptographic random generator (crypto.getRandomValues); nothing is sent or stored. Strength is the
        entropy of how it was generated: every bit doubles the guesses an attacker needs. Passphrases use the 2,048-word BIP-39 English list.
      </p>
    </div>
  );
}
