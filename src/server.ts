import path from "node:path";
import express from "express";
import { DEFAULT_PORT } from "./constants.js";
import { createCharacterGraph } from "./graph/characterGraph.js";
import { characterChatRequestSchema } from "./schemas.js";
import {
  createLogger,
  createRequestId,
  getErrorDetails,
} from "./utils/logger.js";
import { sendSseEvent, initSse } from "./utils/sse.js";

const app = express();
const port = Number(process.env.PORT || DEFAULT_PORT);
const publicDir = path.resolve(process.cwd(), "public");

app.use(express.json({ limit: "2mb" }));
app.use(express.static(publicDir));

app.get("/api/health", (_request, response) => {
  response.json({ ok: true });
});

app.post("/api/character/chat/stream", async (request, response) => {
  const requestId = createRequestId();
  const startedAt = Date.now();
  const logger = createLogger({
    requestId,
    route: "/api/character/chat/stream",
  });

  initSse(response);
  logger.info("Incoming character stream request.", {
    messageCount: Array.isArray(request.body?.messages)
      ? request.body.messages.length
      : 0,
  });

  const parsed = characterChatRequestSchema.safeParse(request.body);

  if (!parsed.success) {
    logger.warn("Request validation failed.", {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
    sendSseEvent(response, "error", {
      message: "请求参数不完整或格式错误。",
      detail: parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
    });
    response.end();
    return;
  }

  let connectionClosed = false;
  let responseFinished = false;

  request.on("aborted", () => {
    connectionClosed = true;
    logger.warn("Client request aborted.", {
      durationMs: Date.now() - startedAt,
    });
  });

  response.on("finish", () => {
    responseFinished = true;
    logger.info("SSE response finished.", {
      durationMs: Date.now() - startedAt,
    });
  });

  response.on("close", () => {
    if (responseFinished) {
      return;
    }

    connectionClosed = true;
    logger.warn("Client connection closed before response finished.", {
      durationMs: Date.now() - startedAt,
    });
  });

  try {
    const graph = createCharacterGraph({
      logger,
      onStatus(stage, detail) {
        if (connectionClosed) {
          logger.warn("Skipping status push because connection is closed.", {
            stage,
          });
          return;
        }

        logger.info("SSE status pushed.", {
          stage,
          detail,
        });
        sendSseEvent(response, "status", { stage, detail });
      },
    });

    logger.info("Invoking character graph.");
    const finalState = await graph.invoke({
      request: parsed.data,
    });
    logger.info("Character graph completed.", {
      durationMs: Date.now() - startedAt,
      hasQuestionPayload: Boolean(finalState.questionPayload),
      hasResult: Boolean(finalState.result),
    });

    if (connectionClosed) {
      logger.warn("Graph completed after client disconnect.");
      return;
    }

    if (finalState.assistantMessage) {
      logger.info("Sending assistant message.", {
        contentLength: finalState.assistantMessage.length,
      });
      sendSseEvent(response, "assistant_message", {
        content: finalState.assistantMessage,
      });
    }

    if (finalState.questionPayload) {
      logger.info("Sending question payload.", {
        questionCount: finalState.questionPayload.questions.length,
      });
      sendSseEvent(response, "question_payload", finalState.questionPayload);
    }

    if (finalState.result) {
      logger.info("Sending final result payload.");
      sendSseEvent(response, "result", finalState.result);
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unexpected server error.";

    logger.error("Character stream request failed.", {
      durationMs: Date.now() - startedAt,
      ...getErrorDetails(error),
    });
    sendSseEvent(response, "error", {
      message: "处理角色创建请求时失败。",
      detail: message,
    });
  } finally {
    logger.info("Closing SSE response.", {
      durationMs: Date.now() - startedAt,
    });
    response.end();
  }
});

app.get("*", (_request, response) => {
  response.sendFile(path.join(publicDir, "index.html"));
});

app.listen(port, () => {
  console.log(`Persona Foundry is running at http://localhost:${port}`);
});
