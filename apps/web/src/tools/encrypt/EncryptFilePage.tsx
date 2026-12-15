import * as React from 'react';
import { Download, Eye, EyeOff, Lock, LockOpen, TriangleAlert, X } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { categoryLabel } from '@/features/registry/categories';
import { DropZone } from '@/components/tool/DropZone';
import { Button } from '@/components/ui/button';
import { downloadBlob } from '@/lib/download';
import { cn } from '@/lib/utils';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { formatBytes } from '@/tools/instant/types';
import { strengthLabel, typedPasswordBits } from '@/tools/password/generate';
import { decryptBytes, ENCRYPTED_EXTENSION, encryptBytes, isEncryptedFile } from './fileCrypto';

type Mode = 'encrypt' | 'decrypt';

const INPUT =
  'h-10 w-full rounded-btn border border-border bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

/** Name for the decrypted file when it doesn't carry one: "report.pdf.cvte" → "report.pdf". */
function withoutEncryptedExtension(name: string): string {
  return name.toLowerCase().endsWith(`.${ENCRYPTED_EXTENSION}`) ? name.slice(0, -(ENCRYPTED_EXTENSION.length + 1)) : name;
}

export default function EncryptFilePage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const [mode, setMode] = React.useState<Mode>('encrypt');
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [result, setResult] = React.useState<{ blob: Blob; filename: string } | null>(null);

  // The file on screen, so a run that finishes after the user picked another file doesn't show its result.
  const current = React.useRef<File | null>(null);
  current.current = file;

  const reset = (): void => {
    setResult(null);
    setError('');
  };

  const addFiles = async (files: File[]): Promise<void> => {
    const next = files[0];
    if (!next) return;
    reset();
    if (next.size > tool.limits.maxFileSizeMB * 1024 * 1024) {
      setError(`"${next.name}" is larger than ${tool.limits.maxFileSizeMB} MB.`);
      return;
    }
    setFile(next);
    // An encrypted file opens straight into Decrypt.
    const head = new Uint8Array(await next.slice(0, 8).arrayBuffer());
    setMode(isEncryptedFile(head) ? 'decrypt' : 'encrypt');
  };

  const bits = typedPasswordBits(password);
  const mismatch = mode === 'encrypt' && confirm !== '' && confirm !== password;
  const canRun = !!file && !!password && !busy && (mode === 'decrypt' || confirm === password);

  const run = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!file || !canRun) return;
    setBusy(true);
    reset();
    const stillShown = (): boolean => current.current === file;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (mode === 'encrypt') {
        const out = await encryptBytes(bytes, file.name, password);
        if (stillShown()) setResult({ blob: new Blob([out as BlobPart], { type: 'application/octet-stream' }), filename: `${file.name}.${ENCRYPTED_EXTENSION}` });
      } else {
        const out = await decryptBytes(bytes, password);
        const filename = out.fileName === 'decrypted-file' ? withoutEncryptedExtension(file.name) : out.fileName;
        if (stillShown()) setResult({ blob: new Blob([out.data as BlobPart]), filename });
      }
    } catch (err) {
      if (stillShown()) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-content space-y-6">
      <ToolPageHeader
        toolId={tool.id}
        title={tool.name}
        description={tool.description}
        category={tool.category}
        categoryLabel={categoryLabel(tool.category)}
      />

      <div role="note" className="flex gap-3 rounded-card border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
        <p>
          <strong className="font-semibold">A lost password can’t be recovered.</strong> There is no reset and no back door: without the
          password, nobody (including us) can open the encrypted file. Keep the password somewhere safe.
        </p>
      </div>

      {!file ? (
        <DropZone onFilesAdded={(f) => void addFiles(f)} acceptedExtensions={[]} maxFileSizeMB={tool.limits.maxFileSizeMB} categoryName="a file" />
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-card border border-border bg-card px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{file.name}</p>
            <p className="text-xs text-muted-foreground">{formatBytes(file.size)}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              setFile(null);
              setPassword('');
              setConfirm('');
              reset();
            }}
          >
            <X className="h-3.5 w-3.5" />
            Choose another file
          </Button>
        </div>
      )}

      <form onSubmit={(e) => void run(e)} className="space-y-4 rounded-card border border-border bg-card p-4">
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-muted-foreground">Action</legend>
          <div className="flex gap-2">
            {(['encrypt', 'decrypt'] as const).map((m) => (
              <label
                key={m}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-btn border px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-ring',
                  mode === m ? 'border-primary bg-primary/5 text-foreground' : 'border-border text-muted-foreground hover:bg-muted',
                )}
              >
                <input
                  type="radio"
                  name="mode"
                  value={m}
                  checked={mode === m}
                  onChange={() => {
                    setMode(m);
                    reset();
                  }}
                  className="sr-only"
                />
                {m === 'encrypt' ? <Lock className="h-4 w-4" aria-hidden /> : <LockOpen className="h-4 w-4" aria-hidden />}
                {m === 'encrypt' ? 'Encrypt' : 'Decrypt'}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-1.5">
          <label htmlFor="encrypt-password" className="block text-xs font-medium text-muted-foreground">
            Password
          </label>
          <div className="flex gap-2">
            <input
              id="encrypt-password"
              type={show ? 'text' : 'password'}
              autoComplete={mode === 'encrypt' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                reset();
              }}
              className={INPUT}
            />
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={show ? 'Hide password' : 'Show password'}
              aria-pressed={show}
              onClick={() => setShow((s) => !s)}
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
          {mode === 'encrypt' && password && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              Strength: <span className={cn('font-medium', bits < 40 ? 'text-destructive' : bits < 60 ? 'text-foreground' : 'text-success')}>{strengthLabel(bits)}</span>
              {bits < 60 && ' · Longer is stronger: try four or more random words.'}
            </p>
          )}
        </div>

        {mode === 'encrypt' && (
          <div className="space-y-1.5">
            <label htmlFor="encrypt-confirm" className="block text-xs font-medium text-muted-foreground">
              Type the password again
            </label>
            <input
              id="encrypt-confirm"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => {
                setConfirm(e.target.value);
                reset();
              }}
              aria-invalid={mismatch}
              aria-describedby={mismatch ? 'encrypt-mismatch' : undefined}
              className={INPUT}
            />
            {mismatch && (
              <p id="encrypt-mismatch" className="text-xs text-destructive">
                The passwords don’t match.
              </p>
            )}
          </div>
        )}

        <Button type="submit" disabled={!canRun} className="w-full gap-2 sm:w-auto">
          {mode === 'encrypt' ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
          {busy ? (mode === 'encrypt' ? 'Encrypting…' : 'Decrypting…') : mode === 'encrypt' ? 'Encrypt file' : 'Decrypt file'}
        </Button>
        {!file && <p className="text-xs text-muted-foreground">Choose a file first.</p>}
      </form>

      {error && <ErrorBanner message={error} />}

      {result && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-card border border-success/30 bg-success/5 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{result.filename}</p>
            <p className="text-xs text-muted-foreground">
              {mode === 'encrypt' ? 'Encrypted with AES-256-GCM' : 'Decrypted and checked'} · {formatBytes(result.blob.size)}
            </p>
          </div>
          <Button size="sm" className="shrink-0 gap-1.5" onClick={() => downloadBlob(result.blob, result.filename)} aria-label={`Download ${result.filename}`}>
            <Download className="h-3.5 w-3.5" />
            Download
          </Button>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        How it works: your password is stretched with PBKDF2-SHA-256 (600,000 rounds, a random salt per file) into a 256-bit key, and the file
        is encrypted with AES-256-GCM, which also detects a wrong password or any change to the encrypted file. The original file name is
        stored inside the encryption. Everything happens in this browser tab.
      </p>
    </div>
  );
}
