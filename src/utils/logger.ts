type LogLevel = "INFO" | "WARN" | "ERROR";

type LogMeta = Record<string, unknown>;

export interface Logger {
  info: (message: string, meta?: LogMeta) => void;
  warn: (message: string, meta?: LogMeta) => void;
  error: (message: string, meta?: LogMeta) => void;
  child: (meta: LogMeta) => Logger;
}

export function createLogger(baseMeta: LogMeta = {}): Logger {
  return {
    info(message, meta) {
      writeLog("INFO", message, mergeMeta(baseMeta, meta));
    },
    warn(message, meta) {
      writeLog("WARN", message, mergeMeta(baseMeta, meta));
    },
    error(message, meta) {
      writeLog("ERROR", message, mergeMeta(baseMeta, meta));
    },
    child(meta) {
      return createLogger(mergeMeta(baseMeta, meta));
    },
  };
}

export function createRequestId(): string {
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getErrorDetails(error: unknown): LogMeta {
  if (error instanceof Error) {
    return {
      errorName: error.name,
      errorMessage: error.message,
      stack: error.stack,
    };
  }

  return {
    errorMessage: String(error),
  };
}

function writeLog(level: LogLevel, message: string, meta: LogMeta): void {
  const timestamp = new Date().toISOString();
  const payload = Object.keys(meta).length > 0 ? ` ${safeStringify(meta)}` : "";
  const line = `[${timestamp}] ${level} ${message}${payload}`;

  if (level === "ERROR") {
    console.error(line);
    return;
  }

  if (level === "WARN") {
    console.warn(line);
    return;
  }

  console.log(line);
}

function mergeMeta(left: LogMeta, right?: LogMeta): LogMeta {
  return right ? { ...left, ...right } : { ...left };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return '{"log":"meta stringify failed"}';
  }
}
