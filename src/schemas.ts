import { z } from "zod";

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1),
});

export const providerConfigSchema = z.object({
  apiKey: z.string().trim().min(1),
  model: z.string().trim().min(1),
  url: z.string().trim().url().optional(),
  baseUrl: z.string().trim().url().optional(),
}).refine((value) => Boolean(value.url || value.baseUrl), {
  message: "url 或 baseUrl 至少提供一个",
  path: ["url"],
});

export const characterChatRequestSchema = z.object({
  messages: z.array(chatMessageSchema),
  aiConfig: z.object({
    deepseek: providerConfigSchema,
    seedream: providerConfigSchema,
  }),
});
