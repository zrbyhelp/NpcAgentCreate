import { ProviderConfig } from "../types.js";

function tryParseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function resolveProviderUrl(
  config: ProviderConfig,
  fallbackPath: string,
): string {
  const raw = config.url ?? config.baseUrl;

  if (!raw) {
    throw new Error("Provider url/baseUrl is required.");
  }

  const parsed = tryParseUrl(raw);

  if (!parsed) {
    throw new Error(`Invalid provider URL: ${raw}`);
  }

  if (
    parsed.pathname.endsWith("/chat/completions") ||
    parsed.pathname.endsWith("/images/generations")
  ) {
    return parsed.toString();
  }

  parsed.pathname = joinUrlPath(parsed.pathname, fallbackPath);

  return parsed.toString();
}

function joinUrlPath(basePath: string, nextPath: string): string {
  const normalizedBase = basePath.endsWith("/")
    ? basePath.slice(0, -1)
    : basePath;
  const normalizedNext = nextPath.startsWith("/") ? nextPath : `/${nextPath}`;

  if (!normalizedBase || normalizedBase === "/") {
    return normalizedNext;
  }

  return `${normalizedBase}${normalizedNext}`;
}
