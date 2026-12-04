import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Keyboard, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { restoreFocus, useCommandStore } from './commandStore';
import { SHORTCUTS, keyLabel } from './shortcuts';

/** Lists every keyboard shortcut. Opens with "?" or the footer link. */
export function ShortcutsDialog(): React.ReactElement {
  const open = useCommandStore((s) => s.shortcutsOpen);
  const setOpen = useCommandStore((s) => s.setShortcutsOpen);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content onCloseAutoFocus={restoreFocus} className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-card border border-border bg-card p-5 text-foreground shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 text-primary" />
              <Dialog.Title className="text-sm font-semibold">Keyboard shortcuts</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="iconSm" aria-label="Close">
                <X className="h-4 w-4" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">Keyboard shortcuts you can use anywhere on ConvertIt.</Dialog.Description>
          <dl className="mt-4 divide-y divide-border text-xs">
            {SHORTCUTS.map((shortcut) => (
              <div key={shortcut.description} className="flex items-center justify-between gap-4 py-2">
                <dt className="text-muted-foreground">{shortcut.description}</dt>
                <dd className="flex shrink-0 items-center gap-1">
                  {shortcut.keys.map((key) => (
                    <kbd
                      key={key}
                      className="min-w-[1.5rem] rounded border border-border bg-muted px-1.5 py-0.5 text-center font-mono text-[11px] text-foreground"
                    >
                      {keyLabel(key)}
                    </kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
