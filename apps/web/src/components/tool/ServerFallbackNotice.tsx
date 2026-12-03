import * as React from 'react';
import { AlertTriangle } from 'lucide-react';

export interface ServerFallbackNoticeProps {
  /** Old formats in the queue that go to the server, e.g. ['doc']. */
  extensions: string[];
  /** The browser-native formats that stay on the device, e.g. ['docx']. */
  localExtensions: string[];
  /** The server says it can't convert these right now. */
  unavailable?: boolean;
}

const list = (exts: string[]): string => exts.map((e) => `.${e}`).join(' and ');

/**
 * Shown when the queue holds an old Office file (.doc, .ppt) that the browser
 * can't read. Those files alone are uploaded to our server.
 */
export const ServerFallbackNotice: React.FC<ServerFallbackNoticeProps> = ({ extensions, localExtensions, unavailable }) => (
  <div
    role="status"
    className="flex items-start gap-2.5 rounded-btn border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs text-foreground"
  >
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
    <p className="leading-relaxed">
      {unavailable ? (
        <>
          <span className="font-medium">Older {list(extensions)} files can't be converted right now.</span>{' '}
          Save them as {list(localExtensions)} and try again.
        </>
      ) : (
        <>
          <span className="font-medium">Older {list(extensions)} files are converted on our server.</span>{' '}
          They're uploaded, converted and deleted right after. This can take a while, up to a minute if the server is
          waking up. {list(localExtensions)} files stay on your device.
        </>
      )}
    </p>
  </div>
);
