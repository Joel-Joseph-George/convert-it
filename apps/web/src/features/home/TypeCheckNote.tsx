import * as React from 'react';
import { Link } from '@tanstack/react-router';
import { TriangleAlert } from 'lucide-react';
import { checkFile, type FileCheck } from '@/lib/fileSignature';

/** Files checked at most, so a drop of hundreds of files stays quick. */
const MAX_CHECKED = 20;

/** Dropped files whose bytes say they are something other than their extension. */
function useTypeMismatches(files: File[]): FileCheck[] {
  const [mismatches, setMismatches] = React.useState<FileCheck[]>([]);
  React.useEffect(() => {
    let live = true;
    Promise.all(files.slice(0, MAX_CHECKED).map((f) => checkFile(f).catch(() => null))).then((checks) => {
      if (live) setMismatches(checks.filter((c): c is FileCheck => c?.verdict === 'mismatch'));
    });
    return () => {
      live = false;
    };
  }, [files]);
  return mismatches;
}

function describe(check: FileCheck): string {
  const real = check.detected?.label ?? 'another kind of file';
  const usual = check.detected?.extensions.find(Boolean);
  const fix = usual ? ` Renaming it to .${usual} lets the right tools open it.` : '';
  return check.extension
    ? `${check.name} looks like a ${real}, not a .${check.extension} file.${fix}`
    : `${check.name} has no extension; it looks like a ${real}.${fix}`;
}

/** A quiet note on the home page when a dropped file's extension doesn't match its contents. */
export function TypeCheckNote({ files }: { files: File[] }): React.ReactElement | null {
  const mismatches = useTypeMismatches(files);
  if (mismatches.length === 0) return null;
  const encrypted = mismatches.some((m) => m.detected?.extensions.includes('cvte'));
  return (
    <div role="note" className="flex gap-2.5 border-b border-border bg-warning/10 px-4 py-3 text-xs text-foreground sm:px-5">
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
      <div className="space-y-1">
        {mismatches.slice(0, 3).map((m) => (
          <p key={m.name}>{describe(m)}</p>
        ))}
        {mismatches.length > 3 && <p>…and {mismatches.length - 3} more.</p>}
        <p>
          {encrypted ? (
            <Link to="/tools/$toolId" params={{ toolId: 'encrypt-file' }} className="font-medium text-primary underline-offset-4 hover:underline">
              Decrypt it with Encrypt &amp; Decrypt Files
            </Link>
          ) : (
            <Link to="/tools/$toolId" params={{ toolId: 'file-type' }} className="font-medium text-primary underline-offset-4 hover:underline">
              Check with the File Type Detector
            </Link>
          )}
        </p>
      </div>
    </div>
  );
}
