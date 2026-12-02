import { EngineError } from "./types";
import type { BgReply, BgRequest } from "../../workers/bgRemoval.worker";

export interface Cutout {
  width: number;
  height: number;
  /** The input image with the background made transparent. */
  rgba: Uint8ClampedArray;
}

let worker: Worker | undefined;
let nextId = 1;
/** Set once a GPU run fails; later workers go straight to the CPU. */
let cpuOnly = false;

type Attempt =
  | { ok: true; cutout: Cutout }
  | { ok: false; error: string; gpuFailed: boolean };

function attempt(image: Blob, signal?: AbortSignal): Promise<Attempt> {
  worker ??= new Worker(
    new URL("../../workers/bgRemoval.worker.ts", import.meta.url),
    { type: "module" },
  );
  const w = worker;
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener("message", onMessage);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      // Stop the model mid-run; the next call starts a fresh worker.
      w.terminate();
      if (worker === w) worker = undefined;
      reject(new EngineError("CONVERSION_CANCELLED", "Cancelled."));
    };
    const onMessage = ({ data }: MessageEvent<BgReply>) => {
      if (data.id !== id || "progress" in data) return;
      cleanup();
      resolve(
        "error" in data
          ? { ok: false, error: data.error, gpuFailed: Boolean(data.gpuFailed) }
          : { ok: true, cutout: data },
      );
    };
    w.addEventListener("message", onMessage);
    signal?.addEventListener("abort", onAbort, { once: true });
    w.postMessage({ id, image, cpu: cpuOnly } satisfies BgRequest);
  });
}

/** Remove the background of a photo of a person in a shared worker. */
export async function removeBackground(
  image: Blob,
  { signal }: { signal?: AbortSignal } = {},
): Promise<Cutout> {
  let result = await attempt(image, signal);
  if (!result.ok && result.gpuFailed && !cpuOnly) {
    // The GPU couldn't run the model: start over on the CPU in a fresh worker.
    cpuOnly = true;
    worker?.terminate();
    worker = undefined;
    result = await attempt(image, signal);
  }
  if (!result.ok) {
    throw new EngineError(
      "CONVERSION_FAILED",
      `Background removal failed: ${result.error}`,
    );
  }
  return result.cutout;
}
