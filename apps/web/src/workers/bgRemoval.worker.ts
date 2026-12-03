/// <reference lib="webworker" />
import type { BackgroundRemovalPipeline } from "@huggingface/transformers";
import { pickDevice, configureLocalOnnx } from "@/lib/onnxEnv";

/**
 * Background removal (ORMBG: ISNet trained on people, 1024 px input) off the
 * main thread. Used by Remove background and passport backgrounds.
 */

export type BgRequest = {
  id: number;
  image: Blob;
  /** Skip WebGPU (set after a GPU run failed in an earlier worker). */
  cpu?: boolean;
};
export type BgReply =
  | { id: number; progress: string }
  | { id: number; width: number; height: number; rgba: Uint8ClampedArray }
  | { id: number; error: string; gpuFailed?: boolean };

const MODEL = "onnx-community/ormbg-ONNX";

type Device = "webgpu" | "wasm";
interface Loaded {
  run: BackgroundRemovalPipeline;
  device: Device;
}

let segmenter: Promise<Loaded> | undefined;

async function gpuSupportsF16(): Promise<boolean> {
  if (!("gpu" in navigator)) return false;
  const gpu = (
    navigator as Navigator & {
      gpu: {
        requestAdapter(): Promise<{ features: ReadonlySet<string> } | null>;
      };
    }
  ).gpu;
  const adapter = await gpu.requestAdapter().catch(() => null);
  return adapter?.features.has("shader-f16") ?? false;
}

function load(id: number, cpu: boolean): Promise<Loaded> {
  segmenter ??= (async () => {
    postMessage({
      id,
      progress: "Loading the background removal model…",
    } satisfies BgReply);
    const { env, pipeline } = await import("@huggingface/transformers");
    configureLocalOnnx(env, __VENDOR__.bgModels, "convertit-bg-model");
    const create = async (device: Device): Promise<Loaded> => {
      // 8-bit on the CPU (44 MB); half precision on GPUs that support it (88 MB).
      const dtype =
        device === "wasm" ? "q8" : (await gpuSupportsF16()) ? "fp16" : "fp32";
      const run = (await pipeline("background-removal", MODEL, {
        device,
        dtype,
      })) as BackgroundRemovalPipeline;
      return { run, device };
    };
    const device = cpu ? "wasm" : await pickDevice();
    try {
      return await create(device);
    } catch (error) {
      if (device === "wasm") throw error;
      return create("wasm");
    }
  })();
  segmenter.catch(() => {
    segmenter = undefined;
  });
  return segmenter;
}

self.onmessage = async ({ data }: MessageEvent<BgRequest>) => {
  const { id, image, cpu = false } = data;
  let device: Device | undefined;
  try {
    const ready = await load(id, cpu);
    device = ready.device;
    postMessage({ id, progress: "Finding the subject…" } satisfies BgReply);
    const { RawImage } = await import("@huggingface/transformers");
    const input = await RawImage.fromBlob(image);
    const result = (await ready.run(input)) as InstanceType<typeof RawImage>;
    const rgba = result.channels === 4 ? result : result.rgba();
    const pixels = new Uint8ClampedArray(rgba.data);
    postMessage(
      {
        id,
        width: rgba.width,
        height: rgba.height,
        rgba: pixels,
      } satisfies BgReply,
      {
        transfer: [pixels.buffer],
      },
    );
  } catch (error) {
    postMessage({
      id,
      error: error instanceof Error ? error.message : String(error),
      // Some GPUs load a model but can't run it (e.g. too few storage buffers
      // per shader). ONNX Runtime can't switch back in the same worker, so the
      // caller retries in a fresh worker on the CPU.
      gpuFailed: device === "webgpu",
    } satisfies BgReply);
  }
};
