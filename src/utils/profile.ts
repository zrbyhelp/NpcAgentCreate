import { CharacterProfile } from "../types.js";

export function normalizeProfile(profile: CharacterProfile): CharacterProfile {
  return {
    name: profile.name || "未命名角色",
    genderExpression: profile.genderExpression || "中性",
    ageRange: profile.ageRange || "20-25 岁",
    personalityTraits: compactStringArray(profile.personalityTraits, [
      "有主见",
      "观察力强",
      "情绪稳定",
    ]),
    speechStyle: compactStringArray(profile.speechStyle, [
      "简洁",
      "带一点温度",
      "有自己的节奏",
    ]),
    occupationOrIdentity: profile.occupationOrIdentity || "自由行动者",
    appearance: {
      hair: profile.appearance?.hair || "利落发型",
      build: profile.appearance?.build || "匀称修长",
      outfit: profile.appearance?.outfit || "带辨识度的日常服装",
      palette: profile.appearance?.palette || "低饱和主色点缀亮色",
      notableFeatures: profile.appearance?.notableFeatures || "一眼能记住的细节配饰",
    },
    backstory:
      profile.backstory ||
      "成长经历让他/她学会了用独特方式理解世界，也因此形成了稳定而鲜明的处事风格。",
    hooks: compactStringArray(profile.hooks, [
      "第一眼就能记住的轮廓",
      "有辨识度的说话方式",
      "行动逻辑自洽",
    ]),
    imageRequirements: {
      style:
        profile.imageRequirements?.style?.trim() || "写实风格",
      avatar:
        profile.imageRequirements?.avatar?.trim() || "无特殊要求",
      fullBody:
        profile.imageRequirements?.fullBody?.trim() || "无特殊要求",
      additionalNotes:
        profile.imageRequirements?.additionalNotes?.trim() || "无补充",
    },
  };
}

function compactStringArray(
  values: string[] | undefined,
  fallback: string[],
): string[] {
  const normalized =
    values
      ?.map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 5) ?? [];

  return normalized.length > 0 ? normalized : fallback;
}
