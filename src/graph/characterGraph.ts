import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import {
  AI_PERSONA_PROMPT_SYSTEM_PROMPT,
  ANALYSIS_SYSTEM_PROMPT,
  IMAGE_STYLE_OPTIONS,
  PROFILE_SYSTEM_PROMPT,
  PROMPTS_SYSTEM_PROMPT,
  QUESTION_SYSTEM_PROMPT,
} from "../constants.js";
import { createJsonCompletion } from "../services/deepseek.js";
import { generateSeedreamImage } from "../services/seedream.js";
import {
  CharacterChatRequest,
  CharacterPrompts,
  CharacterProfile,
  CompletionResult,
  ProfileAnalysis,
  QuestionPayload,
} from "../types.js";
import { getErrorDetails, Logger } from "../utils/logger.js";
import { renderConversation } from "../utils/messages.js";
import { normalizeProfile } from "../utils/profile.js";

type GraphStatusStage =
  | "thinking"
  | "asking"
  | "generating_images"
  | "completed";

export interface CharacterGraphState {
  request: CharacterChatRequest;
  analysis?: ProfileAnalysis;
  assistantMessage?: string;
  questionPayload?: QuestionPayload;
  profile?: CharacterProfile;
  aiPersonaPrompt?: string;
  prompts?: CharacterPrompts;
  result?: CompletionResult;
}

interface GraphProgressSink {
  onStatus: (stage: GraphStatusStage, detail: string) => void;
  logger: Logger;
}

interface QuestionGenerationResult {
  assistantMessage: string;
  questionPayload: QuestionPayload;
}

interface AiPersonaPromptResult {
  aiPersonaPrompt: string;
}

const CharacterState = Annotation.Root({
  request: Annotation<CharacterChatRequest>({
    reducer: (_left, right) => right,
  }),
  analysis: Annotation<ProfileAnalysis | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  assistantMessage: Annotation<string | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  questionPayload: Annotation<QuestionPayload | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  profile: Annotation<CharacterProfile | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  aiPersonaPrompt: Annotation<string | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  prompts: Annotation<CharacterPrompts | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
  result: Annotation<CompletionResult | undefined>({
    reducer: (_left, right) => right,
    default: () => undefined,
  }),
});

export function createCharacterGraph(progressSink: GraphProgressSink) {
  const graph = new StateGraph(CharacterState)
    .addNode("analyze_profile_completeness", async (state) =>
      analyzeProfileCompleteness(state, progressSink),
    )
    .addNode("ask_question", async (state) =>
      askQuestion(state, progressSink),
    )
    .addNode("synthesize_character_profile", async (state) =>
      synthesizeCharacterProfile(state, progressSink),
    )
    .addNode("build_ai_persona_prompt", async (state) =>
      buildAiPersonaPrompt(state, progressSink),
    )
    .addNode("build_image_prompts", async (state) =>
      buildImagePrompts(state, progressSink),
    )
    .addNode("generate_images", async (state) =>
      generateImages(state, progressSink),
    )
    .addEdge(START, "analyze_profile_completeness")
    .addConditionalEdges("analyze_profile_completeness", (state) =>
      state.analysis?.enoughInformation ? "synthesize_character_profile" : "ask_question",
    )
    .addEdge("ask_question", END)
    .addEdge("synthesize_character_profile", "build_ai_persona_prompt")
    .addEdge("build_ai_persona_prompt", "build_image_prompts")
    .addEdge("build_image_prompts", "generate_images")
    .addEdge("generate_images", END);

  return graph.compile();
}

async function analyzeProfileCompleteness(
  state: CharacterGraphState,
  progressSink: GraphProgressSink,
): Promise<Partial<CharacterGraphState>> {
  const startedAt = Date.now();
  progressSink.onStatus("thinking", "正在梳理目前已知的人设信息。");
  progressSink.logger.info("Graph node started.", {
    node: "analyze_profile_completeness",
    messageCount: state.request.messages.length,
  });

  try {
    const analysis = await createJsonCompletion<ProfileAnalysis>(
      state.request.aiConfig.deepseek,
      {
        label: "analyze_profile_completeness",
        logger: progressSink.logger,
        systemPrompt: ANALYSIS_SYSTEM_PROMPT,
        userPrompt: [
          "请分析下面的完整对话历史。",
          "",
          renderConversation(state.request.messages),
        ].join("\n"),
        temperature: 0.3,
      },
    );
    const enforcedAnalysis = enforceFinalImageConfirmation(analysis);

    progressSink.logger.info("Graph node finished.", {
      node: "analyze_profile_completeness",
      durationMs: Date.now() - startedAt,
      enoughInformation: enforcedAnalysis.enoughInformation,
      missingFieldCount: enforcedAnalysis.missingFields.length,
    });

    return { analysis: enforcedAnalysis };
  } catch (error) {
    progressSink.logger.error("Graph node failed.", {
      node: "analyze_profile_completeness",
      durationMs: Date.now() - startedAt,
      ...getErrorDetails(error),
    });
    throw error;
  }
}

function enforceFinalImageConfirmation(
  analysis: ProfileAnalysis,
): ProfileAnalysis {
  if (!analysis.enoughInformation) {
    return analysis;
  }

  const imageRequirements = analysis.profileDraft.imageRequirements;
  const hasStyle = Boolean(imageRequirements?.style?.trim());
  const hasAvatar = Boolean(imageRequirements?.avatar?.trim());
  const hasFullBody = Boolean(imageRequirements?.fullBody?.trim());
  const hasAdditionalNotes = Boolean(imageRequirements?.additionalNotes?.trim());

  if (hasStyle && hasAvatar && hasFullBody && hasAdditionalNotes) {
    return analysis;
  }

  return {
    ...analysis,
    enoughInformation: false,
    missingFields: uniqueStrings([
      ...analysis.missingFields,
      "imageRequirements.style",
      "imageRequirements.avatar",
      "imageRequirements.fullBody",
      "imageRequirements.additionalNotes",
    ]),
    questionGoals: uniqueStrings([
      "final_image_confirmation",
      ...analysis.questionGoals,
    ]),
    summary: analysis.summary
      ? `${analysis.summary}；仍需完成最后一轮生图特殊要求确认。`
      : "仍需完成最后一轮生图特殊要求确认。",
  };
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

async function askQuestion(
  state: CharacterGraphState,
  progressSink: GraphProgressSink,
): Promise<Partial<CharacterGraphState>> {
  const startedAt = Date.now();
  progressSink.onStatus("asking", "还缺少关键细节，开始组织下一轮问题。");
  progressSink.logger.info("Graph node started.", {
    node: "ask_question",
    missingFields: state.analysis?.missingFields ?? [],
  });

  try {
    const identityQuestionPayload = maybeBuildIdentityQuestionPayload(state);

    if (identityQuestionPayload) {
      progressSink.logger.info("Using fixed identity question payload.", {
        node: "ask_question",
      });

      return {
        assistantMessage: "先把角色的基础身份定下来，后面我再继续帮你把人格和形象补实。",
        questionPayload: identityQuestionPayload,
      };
    }

    const finalConfirmationPayload = maybeBuildFinalConfirmationPayload(state);

    if (finalConfirmationPayload) {
      progressSink.logger.info("Using fixed final confirmation payload.", {
        node: "ask_question",
      });

      return {
        assistantMessage:
          "正式生成图片前，我还需要你最后确认一下图片风格和特殊要求。",
        questionPayload: finalConfirmationPayload,
      };
    }

    const generation = await createJsonCompletion<QuestionGenerationResult>(
      state.request.aiConfig.deepseek,
      {
        label: "ask_question",
        logger: progressSink.logger,
        systemPrompt: QUESTION_SYSTEM_PROMPT,
        userPrompt: [
          "已知角色草稿：",
          JSON.stringify(state.analysis?.profileDraft ?? {}, null, 2),
          "",
          "仍需补齐的内容：",
          JSON.stringify(state.analysis?.missingFields ?? [], null, 2),
          "",
          "本轮优先收集目标：",
          JSON.stringify(state.analysis?.questionGoals ?? [], null, 2),
          "",
          "完整对话历史：",
          renderConversation(state.request.messages),
        ].join("\n"),
        temperature: 0.8,
      },
    );

    progressSink.logger.info("Graph node finished.", {
      node: "ask_question",
      durationMs: Date.now() - startedAt,
      questionCount: generation.questionPayload.questions.length,
    });

    return {
      assistantMessage: generation.assistantMessage,
      questionPayload: generation.questionPayload,
    };
  } catch (error) {
    progressSink.logger.error("Graph node failed.", {
      node: "ask_question",
      durationMs: Date.now() - startedAt,
      ...getErrorDetails(error),
    });
    throw error;
  }
}

function maybeBuildIdentityQuestionPayload(
  state: CharacterGraphState,
): QuestionPayload | null {
  const draft = state.analysis?.profileDraft ?? {};
  const missingFields = state.analysis?.missingFields ?? [];
  const needsName = !draft.name || missingFields.includes("name");
  const needsGender =
    !draft.genderExpression || missingFields.includes("genderExpression");
  const needsAge = !draft.ageRange || missingFields.includes("ageRange");

  if (!needsName && !needsGender && !needsAge) {
    return null;
  }

  return {
    intro: "先确定角色的基础身份信息。",
    questions: [
      {
        id: "character-name",
        label: "角色姓名",
        question: "这个角色叫什么名字？如果暂时没想好，也可以填一个代号。",
        inputType: "short_text",
        targetFields: ["name"],
        placeholder: "例如：林雾、沈砚、A-17",
      },
      {
        id: "gender-expression",
        label: "性别表达",
        question: "这个角色更偏向怎样的性别表达？",
        inputType: "single_choice",
        options: ["男性化", "女性化", "中性", "非二元/流动", "其他自定义"],
        targetFields: ["genderExpression"],
        minSelections: 1,
        maxSelections: 1,
      },
      {
        id: "age-range",
        label: "年龄",
        question: "请直接填写角色年龄或大致年龄感，不用从选项里选。",
        inputType: "short_text",
        targetFields: ["ageRange"],
        placeholder: "例如：22岁 / 28岁 / 看起来约30岁",
      },
    ],
  };
}

function maybeBuildFinalConfirmationPayload(
  state: CharacterGraphState,
): QuestionPayload | null {
  const questionGoals = state.analysis?.questionGoals ?? [];

  if (!questionGoals.includes("final_image_confirmation")) {
    return null;
  }

  return {
    intro: "最后确认后我就开始出图。",
    questions: [
      {
        id: "image-style",
        label: "图片风格",
        question: "这组三张图希望采用哪种主风格？",
        inputType: "single_choice",
        options: IMAGE_STYLE_OPTIONS,
        targetFields: ["imageRequirements.style"],
        minSelections: 1,
        maxSelections: 1,
      },
      {
        id: "avatar-special",
        label: "头像特殊要求",
        question: "头像如果有特殊要求请写出来，没有就写“无”。",
        inputType: "short_text",
        targetFields: ["imageRequirements.avatar"],
        placeholder: "例如：微笑、侧脸、冷色灯光；没有就写无",
      },
      {
        id: "fullbody-special",
        label: "全身照特殊要求",
        question: "全身照如果有特殊要求请写出来，没有就写“无”。",
        inputType: "short_text",
        targetFields: ["imageRequirements.fullBody"],
        placeholder: "例如：站姿、动作、场景、镜头感；没有就写无",
      },
      {
        id: "additional-notes",
        label: "补充信息",
        question: "还有什么补充信息吗？没有就写“无”。",
        inputType: "short_text",
        targetFields: ["imageRequirements.additionalNotes"],
        placeholder: "例如：希望氛围偏冷、避免某些元素；没有就写无",
      },
    ],
  };
}

async function synthesizeCharacterProfile(
  state: CharacterGraphState,
  progressSink: GraphProgressSink,
): Promise<Partial<CharacterGraphState>> {
  const startedAt = Date.now();
  progressSink.onStatus("thinking", "信息已经足够，正在汇总统一角色卡。");
  progressSink.logger.info("Graph node started.", {
    node: "synthesize_character_profile",
  });

  try {
    const profile = await createJsonCompletion<CharacterProfile>(
      state.request.aiConfig.deepseek,
      {
        label: "synthesize_character_profile",
        logger: progressSink.logger,
        systemPrompt: PROFILE_SYSTEM_PROMPT,
        userPrompt: [
          "请根据下面的完整对话和分析结果整理最终角色卡。",
          "",
          "分析结果：",
          JSON.stringify(state.analysis ?? {}, null, 2),
          "",
          "对话历史：",
          renderConversation(state.request.messages),
        ].join("\n"),
        temperature: 0.5,
      },
    );

    progressSink.logger.info("Graph node finished.", {
      node: "synthesize_character_profile",
      durationMs: Date.now() - startedAt,
      profileName: profile.name,
    });

    return {
      profile: normalizeProfile(profile),
      assistantMessage: "信息收集完成，正在生成角色提示词和人物图片。",
    };
  } catch (error) {
    progressSink.logger.error("Graph node failed.", {
      node: "synthesize_character_profile",
      durationMs: Date.now() - startedAt,
      ...getErrorDetails(error),
    });
    throw error;
  }
}

async function buildAiPersonaPrompt(
  state: CharacterGraphState,
  progressSink: GraphProgressSink,
): Promise<Partial<CharacterGraphState>> {
  const startedAt = Date.now();
  progressSink.onStatus("thinking", "正在整理适合直接喂给 AI 的拟人提示词。");
  progressSink.logger.info("Graph node started.", {
    node: "build_ai_persona_prompt",
  });

  try {
    const result = await createJsonCompletion<AiPersonaPromptResult>(
      state.request.aiConfig.deepseek,
      {
        label: "build_ai_persona_prompt",
        logger: progressSink.logger,
        systemPrompt: AI_PERSONA_PROMPT_SYSTEM_PROMPT,
        userPrompt: [
          "结构化角色卡：",
          JSON.stringify(state.profile ?? {}, null, 2),
        ].join("\n"),
        temperature: 0.6,
      },
    );

    progressSink.logger.info("Graph node finished.", {
      node: "build_ai_persona_prompt",
      durationMs: Date.now() - startedAt,
      promptLength: result.aiPersonaPrompt.length,
    });

    return {
      aiPersonaPrompt: result.aiPersonaPrompt,
    };
  } catch (error) {
    progressSink.logger.error("Graph node failed.", {
      node: "build_ai_persona_prompt",
      durationMs: Date.now() - startedAt,
      ...getErrorDetails(error),
    });
    throw error;
  }
}

async function buildImagePrompts(
  state: CharacterGraphState,
  progressSink: GraphProgressSink,
): Promise<Partial<CharacterGraphState>> {
  const startedAt = Date.now();
  progressSink.onStatus("thinking", "正在拆分设定图、头像和全身像的视觉提示词。");
  progressSink.logger.info("Graph node started.", {
    node: "build_image_prompts",
  });

  try {
    const prompts = await createJsonCompletion<CharacterPrompts>(
      state.request.aiConfig.deepseek,
      {
        label: "build_image_prompts",
        logger: progressSink.logger,
        systemPrompt: PROMPTS_SYSTEM_PROMPT,
        userPrompt: [
          "结构化角色卡：",
          JSON.stringify(state.profile ?? {}, null, 2),
        ].join("\n"),
        temperature: 0.7,
      },
    );

    progressSink.logger.info("Graph node finished.", {
      node: "build_image_prompts",
      durationMs: Date.now() - startedAt,
      designSheetPromptLength: prompts.designSheet.prompt.length,
      avatarPromptLength: prompts.avatar.prompt.length,
      fullBodyPromptLength: prompts.fullBody.prompt.length,
    });

    return { prompts };
  } catch (error) {
    progressSink.logger.error("Graph node failed.", {
      node: "build_image_prompts",
      durationMs: Date.now() - startedAt,
      ...getErrorDetails(error),
    });
    throw error;
  }
}

async function generateImages(
  state: CharacterGraphState,
  progressSink: GraphProgressSink,
): Promise<Partial<CharacterGraphState>> {
  const startedAt = Date.now();
  if (!state.aiPersonaPrompt) {
    throw new Error("Missing AI persona prompt before final result assembly.");
  }

  if (!state.profile || !state.prompts) {
    throw new Error("Missing profile or prompts before image generation.");
  }

  progressSink.logger.info("Graph node started.", {
    node: "generate_images",
  });
  progressSink.onStatus("generating_images", "正在生成角色设定图。");

  try {
    const designSheet = await generateSeedreamImage(
      state.request.aiConfig.seedream,
      state.prompts.designSheet.prompt,
      state.prompts.designSheet.size,
      progressSink.logger.child({
        imageStage: "design_sheet",
      }),
    );

    progressSink.onStatus("generating_images", "正在根据角色设定图生成头像和全身像。");

    const [avatar, fullBody] = await Promise.all([
      generateSeedreamImage(
        state.request.aiConfig.seedream,
        state.prompts.avatar.prompt,
        state.prompts.avatar.size,
        progressSink.logger.child({
          imageStage: "avatar",
        }),
        [designSheet],
      ),
      generateSeedreamImage(
        state.request.aiConfig.seedream,
        state.prompts.fullBody.prompt,
        state.prompts.fullBody.size,
        progressSink.logger.child({
          imageStage: "full_body",
        }),
        [designSheet],
      ),
    ]);

    const result: CompletionResult = {
      profile: state.profile,
      aiPersonaPrompt: state.aiPersonaPrompt,
      prompts: state.prompts,
      images: {
        designSheet,
        avatar,
        fullBody,
      },
    };

    progressSink.logger.info("Graph node finished.", {
      node: "generate_images",
      durationMs: Date.now() - startedAt,
    });

    progressSink.onStatus("completed", "角色卡与图片生成完成。");

    return {
      result,
      assistantMessage: "收集完成，角色设定图、头像、全身像和提示词已经准备好了。",
    };
  } catch (error) {
    progressSink.logger.error("Graph node failed.", {
      node: "generate_images",
      durationMs: Date.now() - startedAt,
      ...getErrorDetails(error),
    });
    throw error;
  }
}
