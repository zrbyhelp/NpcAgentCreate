# Persona Foundry

基于 `Node + Express + TypeScript + LangGraph` 的角色创建示例工程。

## 演示

![测试页演示](image/ys.png)

## 功能

- 通过多轮对话逐步收集角色信息
- 每轮优先收集 1 到 3 个点
- 尽量用选择题和情境题推导性格、语气、说话方式
- 在真正开始出图前，固定追加最后一轮确认：
  - 图片风格
  - 头像特殊要求
  - 全身照片特殊要求
  - 还有没有补充信息
- 信息足够后自动生成：
  - 角色设定图
  - 结构化角色卡
  - 可直接喂给 AI 的拟人提示词
  - 图片生成提示词
  - 角色头像
  - 角色全身像

## 启动

```bash
npm install
npm run dev
```

默认地址：`http://localhost:3000`

## 对话接口

`POST /api/character/chat/stream`

请求体：

```json
{
  "messages": [
    { "role": "user", "content": "我想做一个女性角色，二十岁出头。" }
  ],
  "aiConfig": {
    "deepseek": {
      "url": "https://api.deepseek.com/v1",
      "apiKey": "YOUR_DEEPSEEK_KEY",
      "model": "deepseek-chat"
    },
    "seedream": {
      "url": "https://ark.cn-beijing.volces.com/api/v3/images/generations",
      "apiKey": "YOUR_SEEDREAM_KEY",
      "model": "doubao-seedream-4.0"
    }
  }
}
```

返回方式：`SSE`

事件类型：

- `status`
- `assistant_message`
- `question_payload`
- `result`
- `error`

## 说明

- 前端测试页是原生 HTML/JS，由 Express 直接托管。
- 服务端不保存会话；前端每次请求回传完整历史。
- 图像链路改为：
  1. 先生成角色设定图
  2. 再把设定图作为豆包 `image` 字段的参考图，分别生成头像和全身像
- 最终结果会同时返回：
  - 结构化角色卡
  - AI 拟人提示词
  - 设定图 / 头像 / 全身像三组图片提示词
  - 角色设定图、头像、全身像三张图
- 当前测试页会直接展示 AI 拟人提示词、三组图片提示词和三张图片。
- 设定图会按“标准人物设定图 / character design sheet”思路生成，优先强调多视角、头部细节、表情、服装与配饰信息。
- 前端测试页当前仍使用主页面内的模型配置区，不是弹窗设置。
- 三张图的固定尺寸：
  - 设定图：`size: "2848x1600"`
  - 头像：`size: "2048x2048"`
  - 全身像：`size: "1600x2848"`
- 头像和全身像提示词会显式要求严格依据参考图 1 中的同一角色生成。
