import { ChatMessage, ProviderConfig } from "../types.js";
import { parseJson } from "../utils/json.js";
import { getErrorDetails, Logger } from "../utils/logger.js";
import { resolveProviderUrl } from "../utils/url.js";

interface DeepSeekResponse {
  error?: {
    message?: string;
    type?: string;
  };
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

interface JsonCompletionOptions {
  label: string;
  logger: Logger;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
}

const DEEPSEEK_TIMEOUT_MS = 45_000;

export async function createJsonCompletion<T>(
  config: ProviderConfig,
  options: JsonCompletionOptions,
): Promise<T> {
  const endpoint = resolveProviderUrl(config, "/chat/completions");
  const startedAt = Date.now();

  options.logger.info("DeepSeek request started.", {
    provider: "deepseek",
    label: options.label,
    endpoint,
    model: config.model,
    timeoutMs: DEEPSEEK_TIMEOUT_MS,
    userPromptLength: options.userPrompt.length,
  });

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      signal: AbortSignal.timeout(DEEPSEEK_TIMEOUT_MS),
      body: JSON.stringify({
        model: config.model,
        temperature: options.temperature ?? 0.6,
        response_format: {
          type: "json_object",
        },
        messages: [
          {
            role: "system",
            content: options.systemPrompt,
          },
          {
            role: "user",
            content: options.userPrompt,
          },
        ],
      }),
    });

    const body = (await response.json()) as DeepSeekResponse;

    options.logger.info("DeepSeek request finished.", {
      provider: "deepseek",
      label: options.label,
      status: response.status,
      durationMs: Date.now() - startedAt,
    });

    if (!response.ok) {
      throw new Error(
        body.error?.message ||
          `DeepSeek request failed with status ${response.status}.`,
      );
    }

    const content = body.choices?.[0]?.message?.content;

    if (!content) {
      throw new Error("DeepSeek returned an empty completion.");
    }

    return parseJson<T>(content);
  } catch (error) {
    options.logger.error("DeepSeek request failed.", {
      provider: "deepseek",
      label: options.label,
      endpoint,
      model: config.model,
      durationMs: Date.now() - startedAt,
      ...getErrorDetails(error),
    });
    throw error;
  }
}

export function appendAssistantMessage(
  messages: ChatMessage[],
  content: string,
): ChatMessage[] {
  return [...messages, { role: "assistant", content }];
}
