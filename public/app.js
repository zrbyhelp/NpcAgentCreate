const STORAGE_KEY = "persona-foundry-config";

const state = {
  messages: [],
  questionPayload: null,
  isStreaming: false,
  completedResult: null,
};

const elements = {
  openChat: document.getElementById("open-chat"),
  closeChat: document.getElementById("close-chat"),
  resetSession: document.getElementById("reset-session"),
  backdrop: document.getElementById("chat-backdrop"),
  chatLog: document.getElementById("chat-log"),
  statusPill: document.getElementById("status-pill"),
  questionBox: document.getElementById("question-box"),
  questionIntro: document.getElementById("question-intro"),
  questionForm: document.getElementById("question-form"),
  submitAnswers: document.getElementById("submit-answers"),
  freeformForm: document.getElementById("freeform-form"),
  freeformInput: document.getElementById("freeform-input"),
  resultPanel: document.getElementById("result-panel"),
  emptyState: document.getElementById("empty-state"),
  resultShell: document.getElementById("result-shell"),
  profileCard: document.getElementById("profile-card"),
  aiPersonaPrompt: document.getElementById("ai-persona-prompt"),
  designSize: document.getElementById("design-size"),
  designPrompt: document.getElementById("design-prompt"),
  avatarSize: document.getElementById("avatar-size"),
  avatarPrompt: document.getElementById("avatar-prompt"),
  fullbodySize: document.getElementById("fullbody-size"),
  fullbodyPrompt: document.getElementById("fullbody-prompt"),
  designImage: document.getElementById("design-image"),
  avatarImage: document.getElementById("avatar-image"),
  fullbodyImage: document.getElementById("fullbody-image"),
  configInputs: {
    deepseekUrl: document.getElementById("deepseek-url"),
    deepseekKey: document.getElementById("deepseek-key"),
    deepseekModel: document.getElementById("deepseek-model"),
    seedreamUrl: document.getElementById("seedream-url"),
    seedreamKey: document.getElementById("seedream-key"),
    seedreamModel: document.getElementById("seedream-model"),
  },
};

setup();

function setup() {
  hydrateConfig();
  bindConfigPersistence();
  bindEvents();
  renderMessages();
  renderQuestionPayload();
}

function bindEvents() {
  elements.openChat.addEventListener("click", async () => {
    openModal();

    if (state.messages.length === 0 && !state.isStreaming) {
      await requestAssistantTurn();
    }
  });

  elements.closeChat.addEventListener("click", closeModal);

  elements.resetSession.addEventListener("click", () => {
    state.messages = [];
    state.questionPayload = null;
    state.completedResult = null;
    setStatus("待开始");
    renderMessages();
    renderQuestionPayload();
    renderResult();
  });

  elements.submitAnswers.addEventListener("click", async () => {
    if (!state.questionPayload || state.isStreaming) {
      return;
    }

    const content = buildStructuredAnswer();

    if (!content) {
      window.alert("这一轮还有未填写的内容。");
      return;
    }

    state.messages.push({ role: "user", content });
    state.questionPayload = null;
    renderMessages();
    renderQuestionPayload();
    await requestAssistantTurn();
  });

  elements.freeformForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (state.isStreaming) {
      return;
    }

    const content = elements.freeformInput.value.trim();

    if (!content) {
      return;
    }

    elements.freeformInput.value = "";
    state.messages.push({ role: "user", content });
    renderMessages();
    await requestAssistantTurn();
  });

  document.querySelectorAll("[data-copy-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const targetId = button.getAttribute("data-copy-target");
      const target = document.getElementById(targetId);

      if (!target?.textContent) {
        return;
      }

      await navigator.clipboard.writeText(target.textContent);
      button.textContent = "已复制";
      window.setTimeout(() => {
        button.textContent = "复制";
      }, 1200);
    });
  });
}

function openModal() {
  elements.backdrop.classList.remove("hidden");
}

function closeModal() {
  if (state.isStreaming) {
    return;
  }

  elements.backdrop.classList.add("hidden");
}

function forceCloseModal() {
  elements.backdrop.classList.add("hidden");
}

async function requestAssistantTurn() {
  const config = readConfig();

  if (!config.ok) {
    window.alert(config.message);
    return;
  }

  state.isStreaming = true;
  setStatus("处理中");
  hideInputPanels();

  try {
    await streamSse("/api/character/chat/stream", {
      messages: state.messages,
      aiConfig: config.value,
    });
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "请求过程中发生未知错误。";

    appendAssistantMessage(`请求失败：${detail}`);
    setStatus("失败");
  } finally {
    state.isStreaming = false;
  }
}

async function streamSse(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.body) {
    throw new Error("浏览器未返回可读取的流。");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";

    for (const part of parts) {
      handleSseChunk(part);
    }
  }
}

function handleSseChunk(chunk) {
  const lines = chunk.split("\n");
  let eventName = "message";
  const dataLines = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) {
    return;
  }

  const data = JSON.parse(dataLines.join("\n"));

  switch (eventName) {
    case "status":
      setStatus(data.detail);
      break;
    case "assistant_message":
      appendAssistantMessage(data.content);
      break;
    case "question_payload":
      state.questionPayload = data;
      renderQuestionPayload();
      break;
    case "result":
      state.questionPayload = null;
      state.completedResult = data;
      renderResult();
      forceCloseModal();
      setStatus("已完成");
      break;
    case "error":
      appendAssistantMessage(`系统提示：${data.message}${data.detail ? `\n${data.detail}` : ""}`);
      setStatus("出错");
      break;
    default:
      break;
  }
}

function appendAssistantMessage(content) {
  if (!content) {
    return;
  }

  const lastMessage = state.messages[state.messages.length - 1];

  if (lastMessage && lastMessage.role === "assistant" && lastMessage.content === content) {
    return;
  }

  state.messages.push({ role: "assistant", content });
  renderMessages();
}

function renderMessages() {
  if (state.messages.length === 0) {
    elements.chatLog.innerHTML = `
      <div class="message assistant">
        ${
          state.isStreaming
            ? "正在准备第一轮角色收集，请稍等。"
            : "这里没有单独的开始按钮。请先在页面顶部填写模型配置，然后点击“创建人物”；弹窗打开后系统会自动发起第一轮收集。"
        }
      </div>
    `;
    scrollChatToBottom();
    return;
  }

  elements.chatLog.innerHTML = state.messages
    .map(
      (message) => `
        <article class="message ${message.role}">
          ${escapeHtml(message.content).replace(/\n/g, "<br />")}
        </article>
      `,
    )
    .join("");

  scrollChatToBottom();
}

function renderQuestionPayload() {
  const payload = state.questionPayload;

  if (!payload) {
    elements.questionBox.classList.add("hidden");
    elements.freeformForm.classList.remove("hidden");
    scrollChatToBottom();
    return;
  }

  elements.questionBox.classList.remove("hidden");
  elements.freeformForm.classList.add("hidden");
  elements.questionIntro.textContent = payload.intro;
  elements.questionForm.innerHTML = payload.questions
    .map((question) => renderQuestionItem(question))
    .join("");

  bindQuestionInteractions();
  scrollChatToBottom();
}

function hideInputPanels() {
  elements.questionBox.classList.add("hidden");
  elements.freeformForm.classList.add("hidden");
}

function renderQuestionItem(question) {
  const optionMarkup = (question.options || [])
    .map(
      (option) => `
        <button
          type="button"
          class="option-chip"
          data-question-id="${question.id}"
          data-input-type="${question.inputType}"
          data-option-value="${escapeHtml(option)}"
        >
          ${escapeHtml(option)}
        </button>
      `,
    )
    .join("");

  const textInputMarkup =
    question.inputType === "short_text" || question.inputType === "long_text"
      ? `
        <${question.inputType === "long_text" ? "textarea" : "input"}
          class="answer-input"
          data-question-id="${question.id}"
          ${question.inputType === "short_text" ? 'type="text"' : ""}
          ${question.placeholder ? `placeholder="${escapeHtml(question.placeholder)}"` : ""}
          ${question.inputType === "long_text" ? 'rows="4"' : ""}
        ></${question.inputType === "long_text" ? "textarea" : "input"}>
      `
      : "";

  return `
    <section class="question-item" data-question-item="${question.id}">
      <div class="question-title">${escapeHtml(question.label)}</div>
      <div>${escapeHtml(question.question)}</div>
      ${optionMarkup ? `<div class="option-row">${optionMarkup}</div>` : ""}
      ${textInputMarkup}
    </section>
  `;
}

function bindQuestionInteractions() {
  elements.questionForm.querySelectorAll(".option-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const questionId = chip.getAttribute("data-question-id");
      const inputType = chip.getAttribute("data-input-type");

      if (inputType === "single_choice") {
        elements.questionForm
          .querySelectorAll(`.option-chip[data-question-id="${questionId}"]`)
          .forEach((item) => item.classList.remove("active"));
      }

      chip.classList.toggle("active");
    });
  });
}

function buildStructuredAnswer() {
  const payload = state.questionPayload;

  if (!payload) {
    return "";
  }

  const fragments = [];

  for (const question of payload.questions) {
    let answer = "";

    if (question.inputType === "single_choice" || question.inputType === "multi_choice") {
      const activeOptions = Array.from(
        elements.questionForm.querySelectorAll(
          `.option-chip.active[data-question-id="${question.id}"]`,
        ),
      ).map((node) => node.getAttribute("data-option-value"));

      if (activeOptions.length === 0) {
        return "";
      }

      answer = activeOptions.join("、");
    } else {
      const field = elements.questionForm.querySelector(
        `.answer-input[data-question-id="${question.id}"]`,
      );

      answer = field?.value?.trim?.() || "";

      if (!answer) {
        return "";
      }
    }

    fragments.push(`${question.label}：${answer}`);
  }

  return fragments.join("\n");
}

function renderResult() {
  const result = state.completedResult;

  if (!result) {
    elements.emptyState.classList.remove("hidden");
    elements.resultShell.classList.add("hidden");
    return;
  }

  const designPromptSpec = result.prompts?.designSheet ?? {
    size: "未返回",
    prompt: "后端未返回设定图提示词",
  };
  const avatarPromptSpec = result.prompts?.avatar ?? {
    size: "未返回",
    prompt: "后端未返回头像提示词",
  };
  const fullBodyPromptSpec = result.prompts?.fullBody ?? {
    size: "未返回",
    prompt: "后端未返回全身像提示词",
  };

  elements.emptyState.classList.add("hidden");
  elements.resultShell.classList.remove("hidden");
  elements.aiPersonaPrompt.textContent =
    result.aiPersonaPrompt || "后端未返回 AI 拟人提示词";
  elements.designSize.textContent = renderSize(designPromptSpec.size);
  elements.designPrompt.textContent = designPromptSpec.prompt;
  elements.avatarSize.textContent = renderSize(avatarPromptSpec.size);
  elements.avatarPrompt.textContent = avatarPromptSpec.prompt;
  elements.fullbodySize.textContent = renderSize(fullBodyPromptSpec.size);
  elements.fullbodyPrompt.textContent = fullBodyPromptSpec.prompt;
  elements.designImage.src = result.images?.designSheet || "";
  elements.avatarImage.src = result.images?.avatar || "";
  elements.fullbodyImage.src = result.images?.fullBody || "";
  elements.profileCard.innerHTML = renderProfile(result.profile);
}

function renderProfile(profile) {
  if (!profile) {
    return "<h3>未返回角色卡</h3>";
  }

  return `
    <h3>${escapeHtml(profile.name)}</h3>
    <p class="profile-meta">${escapeHtml(profile.genderExpression)} / ${escapeHtml(profile.ageRange)} / ${escapeHtml(profile.occupationOrIdentity)}</p>
    <div class="tag-row">
      ${profile.personalityTraits.map((trait) => `<span class="tag">${escapeHtml(trait)}</span>`).join("")}
    </div>
    <div class="tag-row">
      ${profile.speechStyle.map((style) => `<span class="tag">${escapeHtml(style)}</span>`).join("")}
    </div>
    <dl>
      <dt>外观</dt>
      <dd>${escapeHtml([
        profile.appearance.hair,
        profile.appearance.build,
        profile.appearance.outfit,
        profile.appearance.palette,
        profile.appearance.notableFeatures,
      ].join("；"))}</dd>
      <dt>背景故事</dt>
      <dd>${escapeHtml(profile.backstory)}</dd>
      <dt>记忆点</dt>
      <dd>${escapeHtml(profile.hooks.join("；"))}</dd>
      <dt>图片风格</dt>
      <dd>${escapeHtml(profile.imageRequirements.style)}</dd>
      <dt>头像要求</dt>
      <dd>${escapeHtml(profile.imageRequirements.avatar)}</dd>
      <dt>全身照要求</dt>
      <dd>${escapeHtml(profile.imageRequirements.fullBody)}</dd>
      <dt>补充信息</dt>
      <dd>${escapeHtml(profile.imageRequirements.additionalNotes)}</dd>
    </dl>
  `;
}

function setStatus(text) {
  elements.statusPill.textContent = text;
}

function renderSize(size) {
  return `size: ${size}`;
}

function scrollChatToBottom() {
  requestAnimationFrame(() => {
    elements.chatLog.scrollTop = elements.chatLog.scrollHeight;
  });
}

function readConfig() {
  const value = {
    deepseek: {
      url: elements.configInputs.deepseekUrl.value.trim(),
      apiKey: elements.configInputs.deepseekKey.value.trim(),
      model: elements.configInputs.deepseekModel.value.trim(),
    },
    seedream: {
      url: elements.configInputs.seedreamUrl.value.trim(),
      apiKey: elements.configInputs.seedreamKey.value.trim(),
      model: elements.configInputs.seedreamModel.value.trim(),
    },
  };

  if (!value.deepseek.url || !value.deepseek.apiKey || !value.deepseek.model) {
    return { ok: false, message: "请先填写完整的 DeepSeek 配置。" };
  }

  if (!value.seedream.url || !value.seedream.apiKey || !value.seedream.model) {
    return { ok: false, message: "请先填写完整的 Seedream 配置。" };
  }

  return { ok: true, value };
}

function bindConfigPersistence() {
  Object.values(elements.configInputs).forEach((input) => {
    input.addEventListener("input", persistConfig);
  });
}

function persistConfig() {
  const snapshot = Object.fromEntries(
    Object.entries(elements.configInputs).map(([key, input]) => [key, input.value]),
  );

  localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
}

function hydrateConfig() {
  const raw = localStorage.getItem(STORAGE_KEY);

  if (!raw) {
    elements.configInputs.deepseekUrl.value = "https://api.deepseek.com/v1";
    elements.configInputs.deepseekModel.value = "deepseek-chat";
    elements.configInputs.seedreamUrl.value =
      "https://ark.cn-beijing.volces.com/api/v3/images/generations";
    elements.configInputs.seedreamModel.value = "doubao-seedream-4.0";
    return;
  }

  try {
    const data = JSON.parse(raw);

    for (const [key, input] of Object.entries(elements.configInputs)) {
      if (typeof data[key] === "string") {
        input.value = data[key];
      }
    }
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
