import * as React from 'react';
import { Link } from '@tanstack/react-router';
import { AppWindow, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useInstallStore } from './installPrompt';

export const INSTALL_HINT_KEY = 'convertit_install_hint_dismissed';

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * A quiet, dismissible note on the home page: installing lets other apps
 * (WhatsApp, Files, the desktop) open files straight in ConvertIt. Shown only
 * where the browser offers to install (Android, desktop Chrome/Edge), never on
 * iPhone/iPad, where web apps can't be picked from the share sheet or Open with.
 */
export function InstallHint(): React.ReactElement | null {
  const mode = useInstallStore((s) => s.mode);
  const install = useInstallStore((s) => s.install);
  const [dismissed, setDismissed] = React.useState(wasDismissed);

  if (mode !== 'prompt' || dismissed) return null;

  const dismiss = (): void => {
    setDismissed(true);
    try {
      localStorage.setItem(INSTALL_HINT_KEY, '1');
    } catch {
      // Private mode: the hint just comes back next visit.
    }
  };

  return (
    <aside
      aria-label="Install ConvertIt"
      className="flex items-start gap-3 rounded-card border border-border bg-card px-4 py-3 text-sm"
    >
      <AppWindow className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-muted-foreground">
        Install ConvertIt to open files straight from WhatsApp and other apps.{' '}
        <Link to="/help/open-files" className="whitespace-nowrap text-foreground underline underline-offset-2">
          How it works
        </Link>
      </p>
      <Button size="sm" variant="secondary" className="shrink-0" onClick={() => void install()}>
        Install
      </Button>
      <Button variant="ghost" size="iconSm" className="shrink-0" aria-label="Hide this tip" onClick={dismiss}>
        <X className="h-4 w-4" />
      </Button>
    </aside>
  );
}
