import { analyzeLog } from "./files.js";
self.onmessage = async ({ data }: { data: { file: File; format: string } }) => {
  try {
    const text = await data.file.text();
    self.postMessage({ data: analyzeLog(text, data.format) });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error &&
        /^(Invalid JSON at (?:file|Line \d+)\.|Column count mismatch at line \d+\.|Use up to \d+ (?:records|columns|CSV records)\.)$/.test(
          error.message,
        )
          ? error.message
          : "Cannot parse file. Check format, quoting and size.",
    });
  }
};
