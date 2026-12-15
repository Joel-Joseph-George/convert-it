import * as React from 'react';
import { Camera, CameraOff, Check, Copy, ExternalLink } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { categoryLabel } from '@/features/registry/categories';
import { DropZone } from '@/components/tool/DropZone';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';
import { usePasteFiles } from '@/lib/usePasteFiles';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import { classify, scanFile, scanSource, type ClassifiedQr } from './scan';

/** How often a camera frame is checked for a QR code. */
const SCAN_EVERY_MS = 200;

const KIND_LABEL: Record<ClassifiedQr['kind'], string> = {
  link: 'Link',
  wifi: 'Wi-Fi network',
  email: 'Email address',
  phone: 'Phone number',
  text: 'Text',
};

function cameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access was blocked. Allow the camera for this site in your browser, or scan a picture instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. Scan a picture instead.';
  if (name === 'NotReadableError') return 'The camera is in use by another app.';
  return 'The camera could not be started. Scan a picture instead.';
}

function CopyButton({ text }: { text: string }): React.ReactElement {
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
      className="h-7 gap-1.5 px-2"
      aria-label="Copy the scanned text"
      onClick={() => void copyText(text).then(setCopied)}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      <span>{copied ? 'Copied' : 'Copy'}</span>
    </Button>
  );
}

function ResultCard({ result }: { result: ClassifiedQr }): React.ReactElement {
  return (
    <section aria-label={`Scanned ${KIND_LABEL[result.kind].toLowerCase()}`} className="rounded-card border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <h2 className="text-xs font-medium text-foreground">{KIND_LABEL[result.kind]}</h2>
        <CopyButton text={result.text} />
      </div>
      <div className="space-y-3 px-3 py-3">
        <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all font-mono text-sm text-foreground">{result.text}</pre>
        {result.url && (
          <div className="space-y-2 rounded-btn border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <p>
              This code points to <strong className="font-semibold text-foreground">{result.url.hostname}</strong>. Check the address before you open it:
              QR codes are a common way to send people to fake sites.
            </p>
            <a
              href={result.url.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Open link
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        )}
        {result.wifi && (
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-xs">
            <dt className="text-muted-foreground">Network</dt>
            <dd className="break-all font-mono text-foreground">{result.wifi.ssid}</dd>
            <dt className="text-muted-foreground">Security</dt>
            <dd className="font-mono text-foreground">{result.wifi.security}</dd>
            {result.wifi.password && (
              <>
                <dt className="text-muted-foreground">Password</dt>
                <dd className="break-all font-mono text-foreground">{result.wifi.password}</dd>
              </>
            )}
            {result.wifi.hidden && (
              <>
                <dt className="text-muted-foreground">Hidden</dt>
                <dd className="text-foreground">Yes</dd>
              </>
            )}
          </dl>
        )}
      </div>
    </section>
  );
}

export default function QrScannerPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [results, setResults] = React.useState<ClassifiedQr[]>([]);
  const [status, setStatus] = React.useState('');
  const [error, setError] = React.useState('');
  const [cameraOn, setCameraOn] = React.useState(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);

  // Bumped by every start and stop, so a camera that opens after the user moved on (or left the page) is shut at once.
  const cameraRequest = React.useRef(0);
  const [starting, setStarting] = React.useState(false);

  const stopCamera = React.useCallback(() => {
    cameraRequest.current++;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
    setStarting(false);
  }, []);

  React.useEffect(() => stopCamera, [stopCamera]);

  const scanPicture = React.useCallback(
    async (files: File[]) => {
      const file = files[0];
      if (!file) return;
      stopCamera();
      setError('');
      setResults([]);
      if (file.size > tool.limits.maxFileSizeMB * 1024 * 1024) {
        setError(`"${file.name}" is larger than ${tool.limits.maxFileSizeMB} MB.`);
        return;
      }
      setStatus(`Looking for QR codes in ${file.name}…`);
      try {
        const hits = await scanFile(file);
        setResults(hits.map((h) => classify(h.text)));
        setStatus(hits.length ? `Found ${hits.length} QR ${hits.length === 1 ? 'code' : 'codes'} in ${file.name}.` : '');
        if (!hits.length) setError(`No QR code found in ${file.name}. Try a sharper or closer picture.`);
      } catch (err) {
        setStatus('');
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [stopCamera, tool.limits.maxFileSizeMB],
  );

  usePasteFiles((files) => void scanPicture(files));

  const startCamera = async (): Promise<void> => {
    setError('');
    setResults([]);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot use a camera here. Scan a picture instead.');
      return;
    }
    const request = ++cameraRequest.current;
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (request !== cameraRequest.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      setCameraOn(true);
      setStatus('Point the camera at a QR code.');
    } catch (err) {
      if (request === cameraRequest.current) setError(cameraError(err));
    } finally {
      if (request === cameraRequest.current) setStarting(false);
    }
  };

  // Attach the stream once the <video> exists, then check frames until a code is found.
  React.useEffect(() => {
    if (!cameraOn) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
    let busy = false;
    let done = false;
    const timer = window.setInterval(() => {
      if (busy || done || video.readyState < 2) return;
      busy = true;
      scanSource(video)
        .then((hits) => {
          if (done || hits.length === 0) return;
          done = true;
          setResults(hits.map((h) => classify(h.text)));
          setStatus(`Found ${hits.length === 1 ? 'a QR code' : `${hits.length} QR codes`}. The camera has stopped.`);
          stopCamera();
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    }, SCAN_EVERY_MS);
    return () => {
      done = true;
      window.clearInterval(timer);
    };
  }, [cameraOn, stopCamera]);

  return (
    <div className="mx-auto max-w-content space-y-6">
      <ToolPageHeader toolId={tool.id} title={tool.name} description={tool.description} category={tool.category} categoryLabel={categoryLabel(tool.category)} />

      <div className="grid gap-4 sm:grid-cols-[1fr,auto] sm:items-stretch">
        <DropZone
          onFilesAdded={(f) => void scanPicture(f)}
          acceptedExtensions={tool.inputs.extensions}
          maxFileSizeMB={tool.limits.maxFileSizeMB}
          compact
          categoryName="pictures of QR codes"
        />
        {cameraOn ? (
          <Button variant="secondary" className="h-auto gap-2 py-3" onClick={stopCamera}>
            <CameraOff className="h-4 w-4" />
            Stop camera
          </Button>
        ) : (
          <Button variant="secondary" className="h-auto gap-2 py-3" onClick={() => void startCamera()} disabled={starting}>
            <Camera className="h-4 w-4" />
            {results.length ? 'Scan another with the camera' : 'Scan with camera'}
          </Button>
        )}
      </div>

      {cameraOn && (
        <div className="overflow-hidden rounded-card border border-border bg-black">
          <video ref={videoRef} muted playsInline aria-label="Camera view" className="mx-auto max-h-[60vh] w-full object-contain" />
        </div>
      )}

      <p role="status" className="text-xs text-muted-foreground">
        {status}
      </p>
      {error && <ErrorBanner message={error} />}

      <div className="space-y-3">
        {results.map((r, i) => (
          <ResultCard key={`${i}-${r.text}`} result={r} />
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Scanning happens on your device: camera frames and pictures are never uploaded. Links are shown for you to check and are never opened
        automatically.
      </p>
    </div>
  );
}
