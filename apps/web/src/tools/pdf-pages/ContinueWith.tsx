import * as React from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { handPdfTo, PDF_TARGETS, type PdfTarget } from './openPdfIn';

/**
 * After a PDF tool saves its result: open that PDF in the next tool people
 * usually want (compress, OCR, sign, protect…), without picking the file again.
 */
export function ContinueWith({
  file,
  from,
  row = false,
}: {
  file: File;
  from: string;
  /** Lay the tools out in a wrapping row, for wide bars. */
  row?: boolean;
}): React.ReactElement {
  const navigate = useNavigate();
  const go = (target: PdfTarget): void => {
    handPdfTo(target, file);
    void navigate({ to: '/tools/$toolId', params: { toolId: target.id } });
  };
  return (
    <nav aria-label="Continue with" className={row ? 'space-y-2' : 'space-y-1.5 border-t border-border pt-3'}>
      <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Continue with</h3>
      <ul className={row ? 'flex flex-wrap gap-1.5' : 'space-y-0.5'}>
        {PDF_TARGETS.filter((t) => t.id !== from).map((target) => (
          <li key={target.id}>
            <button
              type="button"
              onClick={() => go(target)}
              className={
                row
                  ? 'group flex items-center gap-1.5 rounded-btn border border-border px-2.5 py-1.5 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                  : 'group flex w-full items-center justify-between gap-2 rounded-btn px-2 py-1.5 text-left text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              }
            >
              {target.label}
              <ArrowRight
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
