import { Response } from "express";
import { SseEventPayloadMap } from "../types.js";

export function initSse(response: Response): void {
  response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  response.setHeader("Cache-Control", "no-cache, no-transform");
  response.setHeader("Connection", "keep-alive");
  response.setHeader("X-Accel-Buffering", "no");
  response.flushHeaders();
}

export function sendSseEvent<K extends keyof SseEventPayloadMap>(
  response: Response,
  event: K,
  data: SseEventPayloadMap[K],
): void {
  response.write(`event: ${event}\n`);
  response.write(`data: ${JSON.stringify(data)}\n\n`);
}
