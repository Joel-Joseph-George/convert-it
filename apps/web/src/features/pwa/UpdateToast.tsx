import * as React from 'react';
import { RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUpdateStore } from './updatePrompt';

/** "A new version is ready" with Reload and Later. Nothing reloads without the user. */
export function UpdateToast(): React.ReactElement | null {
  const available = useUpdateStore((s) => s.available);
  const dismissed = useUpdateStore((s) => s.dismissed);
  const apply = useUpdateStore((s) => s.apply);
  const dismiss = useUpdateStore((s) => s.dismiss);
  if (!available || dismissed) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 z-50 flex items-center gap-3 rounded-card border border-border bg-card px-4 py-3 text-sm text-foreground shadow-lg sm:left-auto sm:max-w-sm"
    >
      <RefreshCw className="h-4 w-4 shrink-0 text-primary" />
      <span className="flex-1">A new version of ConvertIt is ready.</span>
      <Button size="sm" onClick={apply}>
        Reload
      </Button>
      <Button variant="ghost" size="iconSm" aria-label="Later" onClick={dismiss}>
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
