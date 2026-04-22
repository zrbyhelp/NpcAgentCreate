import { ProviderConfig, SeedreamSize } from "../types.js";
import { getErrorDetails, Logger } from "../utils/logger.js";
import { resolveProviderUrl } from "../utils/url.js";

interface SeedreamResponse {
  error?: {
    message?: string;
  };
  data?: unknown;
  images?: unknown;
  output?: unknown;
}

const SEEDREAM_TIMEOUT_MS = 120_000;

export async function generateSeedreamImage(
  config: ProviderConfig,
  prompt: string,
  size: SeedreamSize,
  logger: Logger,
  referenceImages: string[] = [],
): Promise<string> {
  const endpoint = resolveProviderUrl(config, "/images/generations");
  const startedAt = Date.now();
  const imageField = buildImageField(referenceImages);

  logger.info("Seedream request started.", {
    provider: "seedream",
    endpoint,
    model: config.model,
    timeoutMs: SEEDREAM_TIMEOUT_MS,
    promptLength: prompt.length,
    size,
    referenceImageCount: referenceImages.length,
    imageFieldType: Array.isArray(imageField)
      ? "array"
      : typeof imageField === "string"
        ? "string"
        : "none",
  });

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      signal: AbortSignal.timeout(SEEDREAM_TIMEOUT_MS),
      body: JSON.stringify({
        model: config.model,
        prompt,
        image: imageField,
        size,
        watermark: false,
      }),
    });

    const body = (await response.json()) as SeedreamResponse;

    logger.info("Seedream request finished.", {
      provider: "seedream",
      status: response.status,
      durationMs: Date.now() - startedAt,
      size,
      referenceImageCount: referenceImages.length,
      imageFieldType: Array.isArray(imageField)
        ? "array"
        : typeof imageField === "string"
          ? "string"
          : "none",
    });

    if (!response.ok) {
      throw new Error(
        body.error?.message ||
          `Seedream request failed with status ${response.status}.`,
      );
    }

    const image = extractImageSource(body);

    if (!image) {
      throw new Error("Seedream response did not contain an image.");
    }

    return image;
  } catch (error) {
    logger.error("Seedream request failed.", {
      provider: "seedream",
      endpoint,
      model: config.model,
      durationMs: Date.now() - startedAt,
      size,
      referenceImageCount: referenceImages.length,
      imageFieldType: Array.isArray(imageField)
        ? "array"
        : typeof imageField === "string"
          ? "string"
          : "none",
      ...getErrorDetails(error),
    });
    throw error;
  }
}

function extractImageSource(body: SeedreamResponse): string | null {
  const dataArray = Array.isArray(body.data) ? body.data : null;
  const outputObject =
    typeof body.output === "object" && body.output !== null
      ? (body.output as Record<string, unknown>)
      : null;
  const dataObject =
    typeof body.data === "object" && body.data !== null && !Array.isArray(body.data)
      ? (body.data as Record<string, unknown>)
      : null;

  const candidates = [
    readString(dataArray?.[0]),
    readString(readObject(dataArray?.[0])?.url),
    readString(readObject(dataArray?.[0])?.b64_json),
    readString(readStringArray(dataObject?.images)?.[0]),
    readString((body.images as string[])?.[0]),
    readString(readStringArray(outputObject?.images)?.[0]),
    readString(readStringArray(outputObject?.image_urls)?.[0]),
  ];

  const hit = candidates.find(Boolean);

  if (!hit) {
    return null;
  }

  if (hit.startsWith("http")) {
    return hit;
  }

  return `data:image/png;base64,${hit}`;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function readStringArray(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : null;
}

function readObject(
  value: unknown,
): { url?: string; b64_json?: string } | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  return value as { url?: string; b64_json?: string };
}

function buildImageField(referenceImages: string[]): string | string[] | undefined {
  if (referenceImages.length === 0) {
    return undefined;
  }

  if (referenceImages.length === 1) {
    return referenceImages[0];
  }

  return referenceImages;
}
