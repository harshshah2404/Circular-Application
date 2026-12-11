import type { ReaderOptions } from "zxing-wasm/reader";

const BARCODE_FORMATS: ReaderOptions["formats"] = ["QRCode", "Code128", "EAN-13"];
const MAX_IMAGE_DIMENSION = 1800;

type BarcodeDetectorResult = { rawValue: string };
type BarcodeDetectorInstance = {
  detect(source: CanvasImageSource): Promise<BarcodeDetectorResult[]>;
};
type BarcodeDetectorWindow = Window & {
  BarcodeDetector?: new (options: { formats: string[] }) => BarcodeDetectorInstance;
};

function normalizeCodes(values: readonly string[], maximum: number): string[] {
  const seen = new Set<string>();
  const codes: string[] = [];

  for (const value of values) {
    const code = value.trim().toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
    if (codes.length >= maximum) break;
  }

  return codes;
}

function canvasForImage(image: HTMLImageElement): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The browser could not prepare the image for scanning.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The selected image could not be opened."));
    image.src = url;
  });
}

async function decodeWithBarcodeDetector(canvas: HTMLCanvasElement): Promise<string[] | null> {
  const Detector = (window as BarcodeDetectorWindow).BarcodeDetector;
  if (!Detector) return null;

  const detector = new Detector({ formats: ["qr_code", "code_128", "ean_13"] });
  const results = await detector.detect(canvas);
  return results.map((result) => result.rawValue);
}

async function decodeQrTiles(
  image: HTMLImageElement,
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
): Promise<string[]> {
  const { default: jsQR } = await import("jsqr");
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const regions: Array<[number, number, number, number, number]> = [
    [0, 0, width, height, 1400],
    [0, 0, width, height, 900],
    [0, 0, Math.round(width * 0.6), Math.round(height * 0.6), 900],
    [Math.round(width * 0.4), 0, Math.round(width * 0.6), Math.round(height * 0.6), 900],
    [0, Math.round(height * 0.4), Math.round(width * 0.6), Math.round(height * 0.6), 900],
    [Math.round(width * 0.4), Math.round(height * 0.4), Math.round(width * 0.6), Math.round(height * 0.6), 900],
    [0, 0, Math.round(width * 0.58), height, 1000],
    [Math.round(width * 0.42), 0, Math.round(width * 0.58), height, 1000],
    [0, 0, width, Math.round(height * 0.58), 1000],
    [0, Math.round(height * 0.42), width, Math.round(height * 0.58), 1000],
    [Math.round(width * 0.15), Math.round(height * 0.15), Math.round(width * 0.7), Math.round(height * 0.7), 1000],
  ];
  const found: string[] = [];

  for (const [x, y, regionWidth, regionHeight, maxDimension] of regions) {
    const scale = Math.min(1, maxDimension / Math.max(regionWidth, regionHeight));
    canvas.width = Math.max(1, Math.round(regionWidth * scale));
    canvas.height = Math.max(1, Math.round(regionHeight * scale));
    context.drawImage(image, x, y, regionWidth, regionHeight, 0, 0, canvas.width, canvas.height);
    const result = jsQR(
      context.getImageData(0, 0, canvas.width, canvas.height).data,
      canvas.width,
      canvas.height,
      { inversionAttempts: "attemptBoth" },
    );
    if (result?.data) found.push(result.data);
  }

  return found;
}

export async function decodeQrPhoto(file: File, maxNumberOfSymbols: 4 | 12): Promise<string[]> {
  const options: ReaderOptions = {
    formats: BARCODE_FORMATS,
    maxNumberOfSymbols,
    tryHarder: true,
    tryRotate: true,
    tryInvert: true,
    tryDownscale: true,
  };
  const errors: string[] = [];
  let readBarcodes: typeof import("zxing-wasm/reader").readBarcodes | undefined;
  let decoderSucceeded = false;

  try {
    ({ readBarcodes } = await import("zxing-wasm/reader"));
  } catch (error) {
    errors.push(error instanceof Error ? error.message : "The ZXing photo decoder could not be loaded.");
  }

  if (readBarcodes) {
    try {
      const results = await readBarcodes(file, options);
      decoderSucceeded = true;
      const codes = normalizeCodes(results.map((result) => result.text), maxNumberOfSymbols);
      if (codes.length) return codes;
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "The photo barcode decoder failed.");
    }
  }

  const imageUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(imageUrl);
    const { canvas, context } = canvasForImage(image);
    if (readBarcodes) {
      try {
        const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
        const imageResults = await readBarcodes(imageData, options);
        decoderSucceeded = true;
        const imageCodes = normalizeCodes(imageResults.map((result) => result.text), maxNumberOfSymbols);
        if (imageCodes.length) return imageCodes;
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "The image barcode decoder failed.");
      }
    }

    try {
      const browserResults = await decodeWithBarcodeDetector(canvas);
      if (browserResults) {
        decoderSucceeded = true;
        const detected = normalizeCodes(browserResults, maxNumberOfSymbols);
        if (detected.length) return detected;
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "The browser barcode detector failed.");
    }

    try {
      const tileResults = await decodeQrTiles(image, canvas, context);
      decoderSucceeded = true;
      return normalizeCodes(tileResults, maxNumberOfSymbols);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "The QR image fallback failed.");
    }
  } finally {
    URL.revokeObjectURL(imageUrl);
  }

  if (!decoderSucceeded && errors.length) {
    throw new Error("The photo decoders could not run. Try another image or use live scanning.");
  }

  return [];
}
