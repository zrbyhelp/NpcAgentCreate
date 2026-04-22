export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ProviderConfig {
  apiKey: string;
  model: string;
  url?: string;
  baseUrl?: string;
}

export interface CharacterChatRequest {
  messages: ChatMessage[];
  aiConfig: {
    deepseek: ProviderConfig;
    seedream: ProviderConfig;
  };
}

export interface AppearanceProfile {
  hair: string;
  build: string;
  outfit: string;
  palette: string;
  notableFeatures: string;
}

export interface ImageRequirements {
  style: string;
  avatar: string;
  fullBody: string;
  additionalNotes: string;
}

export interface CharacterProfile {
  name: string;
  genderExpression: string;
  ageRange: string;
  personalityTraits: string[];
  speechStyle: string[];
  occupationOrIdentity: string;
  appearance: AppearanceProfile;
  backstory: string;
  hooks: string[];
  imageRequirements: ImageRequirements;
}

export type QuestionInputType =
  | "single_choice"
  | "multi_choice"
  | "short_text"
  | "long_text";

export interface QuestionItem {
  id: string;
  label: string;
  question: string;
  inputType: QuestionInputType;
  options?: string[];
  targetFields: string[];
  minSelections?: number;
  maxSelections?: number;
  placeholder?: string;
}

export interface QuestionPayload {
  intro: string;
  questions: QuestionItem[];
}

export type SeedreamSize = string;

export interface ImagePromptSpec {
  prompt: string;
  size: SeedreamSize;
}

export interface CharacterPrompts {
  designSheet: ImagePromptSpec;
  avatar: ImagePromptSpec;
  fullBody: ImagePromptSpec;
}

export interface CharacterImages {
  designSheet: string;
  avatar: string;
  fullBody: string;
}

export interface CompletionResult {
  profile: CharacterProfile;
  aiPersonaPrompt: string;
  prompts: CharacterPrompts;
  images: CharacterImages;
}

export interface ProfileAnalysis {
  profileDraft: Partial<CharacterProfile>;
  missingFields: string[];
  enoughInformation: boolean;
  summary: string;
  questionGoals: string[];
}

export interface SseEventPayloadMap {
  status: {
    stage: "thinking" | "asking" | "generating_images" | "completed";
    detail: string;
  };
  assistant_message: {
    content: string;
  };
  question_payload: QuestionPayload;
  result: CompletionResult;
  error: {
    message: string;
    detail?: string;
  };
}
