// Prepare same-origin assets before dev/build. No model host is contacted by the browser.
import { createWriteStream } from "node:fs";
import { mkdir, access, rename, copyFile, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import {
  BG_MODEL_ID,
  BG_MODEL_REVISION,
  MODEL_ID,
  MODEL_REVISION,
  WHISPER_MODEL_ID,
  WHISPER_MODEL_REVISION,
  packageDir,
  publicDir,
  pruneSiblings,
  vendorPaths,
} from "./vendor-paths.mjs";

const paths = vendorPaths();

// Both builds are needed: the runtime picks the asyncify one (WebGPU) on most browsers
// and the plain one on Safari < 26 without WebGPU. Only the chosen one is downloaded.
const onnxOut = publicDir(paths.onnx);
pruneSiblings(onnxOut);
await mkdir(onnxOut, { recursive: true });
const runtime = path.join(packageDir("onnxruntime-web"), "dist");
for (const variant of ["", ".asyncify"]) {
  for (const ext of ["mjs", "wasm"]) {
    const name = "ort-wasm-simd-threaded" + variant + "." + ext;
    await copyFile(path.join(runtime, name), path.join(onnxOut, name));
  }
}

/** Download model files from Hugging Face once; later runs reuse them. */
async function fetchModel(outDir, id, revision, files) {
  const folder = path.join(outDir, id);
  for (const name of files) {
    const target = path.join(folder, name);
    if (
      await access(target).then(
        () => true,
        () => false,
      )
    )
      continue;
    await mkdir(path.dirname(target), { recursive: true });
    const url = `https://huggingface.co/${id}/resolve/${revision}/${name}`;
    // Large models (hundreds of MB) stream to disk with a generous timeout.
    const res = await fetch(url, { signal: AbortSignal.timeout(1_200_000) });
    if (!res.ok || !res.body)
      throw new Error(`Model asset ${name} returned HTTP ${res.status}`);
    const temp = target + "." + process.pid + ".tmp";
    try {
      await pipeline(Readable.fromWeb(res.body), createWriteStream(temp));
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
    await rename(temp, target);
  }
}

const modelsOut = publicDir(paths.models);
pruneSiblings(modelsOut);
await fetchModel(modelsOut, MODEL_ID, MODEL_REVISION, [
  "config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "onnx/model_quantized.onnx",
]);

// Background removal model (Remove background, passport backgrounds). The worker
// loads fp16 on WebGPU with shader-f16, fp32 on other GPUs and the 8-bit model on
// the CPU, so a browser downloads only one of them.
const bgOut = publicDir(paths.bgModels);
pruneSiblings(bgOut);
await fetchModel(bgOut, BG_MODEL_ID, BG_MODEL_REVISION, [
  "config.json",
  "preprocessor_config.json",
  "onnx/model.onnx",
  "onnx/model_fp16.onnx",
  "onnx/model_quantized.onnx",
]);

// Speech to text (Transcribe). transformers.js loads the 8-bit encoder and merged decoder.
const whisperOut = publicDir(paths.whisperModels);
pruneSiblings(whisperOut);
await fetchModel(whisperOut, WHISPER_MODEL_ID, WHISPER_MODEL_REVISION, [
  "config.json",
  "generation_config.json",
  "preprocessor_config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "onnx/encoder_model_quantized.onnx",
  "onnx/decoder_model_merged_quantized.onnx",
]);
