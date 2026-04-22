import { ChatMessage } from "../types.js";

export function renderConversation(messages: ChatMessage[]): string {
  if (messages.length === 0) {
    return "暂无对话，准备开始第一轮角色收集。";
  }

  return messages
    .map(
      (message, index) =>
        `${index + 1}. ${message.role === "user" ? "用户" : "助手"}：${message.content}`,
    )
    .join("\n");
}
