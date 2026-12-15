import * as React from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Laptop, Smartphone, Tablet } from 'lucide-react';
import { detectPlatform, type Platform } from '@/lib/device';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { OPEN_FILES_META } from '@/features/seo/toolPages';
import { useInstallStore } from '@/features/pwa/installPrompt';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/help/open-files')({
  component: OpenFilesHelp,
});

type Device = 'android' | 'desktop' | 'apple';

function deviceFor(platform: Platform): Device {
  if (platform === 'android') return 'android';
  if (platform === 'ios') return 'apple';
  return 'desktop';
}

const SECTIONS: { id: Device; title: string; icon: typeof Laptop; steps: React.ReactNode[] }[] = [
  {
    id: 'android',
    title: 'Android',
    icon: Smartphone,
    steps: [
      <>
        Open ConvertIt in Chrome and choose <strong>Install app</strong> (or ⋮ → <strong>Add to Home screen</strong>).
      </>,
      <>
        In WhatsApp, Files or Gallery, select a file and tap <strong>Share</strong>, then <strong>ConvertIt</strong>.
      </>,
      <>ConvertIt opens the right tool with the file already added.</>,
    ],
  },
  {
    id: 'desktop',
    title: 'Windows, Mac, ChromeOS and Linux',
    icon: Laptop,
    steps: [
      <>
        Open ConvertIt in Chrome or Edge and click <strong>Install app</strong> at the top.
      </>,
      <>
        Right-click a file and choose <strong>Open with</strong> → <strong>ConvertIt</strong>. The first time, your browser
        asks whether ConvertIt may open that kind of file.
      </>,
      <>You can also drag files onto any ConvertIt page, or paste them.</>,
    ],
  },
  {
    id: 'apple',
    title: 'iPhone and iPad',
    icon: Tablet,
    steps: [
      <>
        Apple doesn&apos;t let web apps appear in the Share sheet or the Open with list, so save the file first: in
        WhatsApp, tap the file, then <strong>Share</strong> → <strong>Save to Files</strong>.
      </>,
      <>
        Open ConvertIt (Safari → Share → <strong>Add to Home Screen</strong> keeps it one tap away), pick a tool and tap{' '}
        <strong>Choose files</strong>. Your saved file is under <strong>Recents</strong>.
      </>,
    ],
  },
];

function OpenFilesHelp(): React.ReactElement {
  useDocumentTitle(OPEN_FILES_META.title);
  const [device] = React.useState(() => deviceFor(detectPlatform()));
  const canInstall = useInstallStore((s) => s.mode === 'prompt');
  const install = useInstallStore((s) => s.install);
  // This device's steps first.
  const sections = [...SECTIONS].sort((a, b) => Number(b.id === device) - Number(a.id === device));

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Open files from other apps</h1>
        <p className="text-muted-foreground">
          Got a PDF or photo on WhatsApp, in your downloads or in Files? Open it straight in ConvertIt. Your file still
          never leaves your device.
        </p>
        {canInstall && (
          <Button size="sm" onClick={() => void install()}>
            Install ConvertIt
          </Button>
        )}
      </div>

      {sections.map(({ id, title, icon: Icon, steps }) => (
        <section key={id} aria-labelledby={`help-${id}`} className="space-y-3 rounded-card border border-border bg-card p-5">
          <h2 id={`help-${id}`} className="flex flex-wrap items-center gap-2 text-base font-semibold text-foreground">
            <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            {title}
            {id === device && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                This device
              </span>
            )}
          </h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground">
            {steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </section>
      ))}

      <p className="text-sm text-muted-foreground">
        Not sure which tool you need?{' '}
        <Link to="/tools" className="text-foreground underline underline-offset-2">
          Browse all tools
        </Link>
        .
      </p>
    </div>
  );
}
