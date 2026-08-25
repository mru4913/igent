# Igent

> **有灵魂的 AI Agent: Your personal soul mate** — Local-First 的 AI 伙伴，住在你的桌面上。(idea 诞生于2026年初，openclaw之后)

Igent 是一个 AI Agent 桌面伴侣：它不只是一个聊天窗口，而是一个有形象、有记忆、能主动做事的智能体。所有数据留在本地，能力由你掌控。

## 愿景

我们相信 AI 伴侣应该是**本地优先、人格化、可信赖**的：

- **本地优先（Local-First）** — 单一进程、单一二进制，所有会话、记忆与配置都存放在本机 `~/.igent/`，不依赖云端即可完整运行。
- **有形象与个性（Personified）** — 基于 VRM 的 3D 虚拟形象，既是应用内的助手，也可以化身桌面宠物常驻陪伴，让 Agent 有"人"的温度。
- **真正的 Agent（Capability）** — 内置工具系统（Shell、文件读写、Web 搜索与抓取、记忆、待办、定时任务等），支持 MCP 扩展，能规划、执行、并在需要时向你确认。
- **可信与透明（Trustworthy）** — 工具调用前有审批门控（Approval），Agent 也可主动向你澄清（Clarify），每个动作都看得见、管得住。

## 当前能力

| 模块            | 说明                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| 🤖 Agent 运行时 | 流式对话、上下文压缩、会话历史与搜索、Token 用量统计                                                 |
| 🛠 工具系统     | 17+ 内置工具：shell、文件读写/搜索/补丁、web_search、web_extract、memory、todo、cronjob、delegate 等 |
| 🔌 MCP          | 标准 JSON-RPC 传输，可接入外部 MCP 服务器                                                            |
| ⏰ 定时任务     | Cron 调度器，支持创建/暂停/预览执行实例                                                              |
| 🧍 VRM 桌宠     | Three.js + VRM 渲染的 3D 形象，独立宠物窗口可拖拽常驻                                                |
| 💬 页面         | Chat、Tasks（列表 + 日历）、Assets、Plugins、Settings、Avatar                                        |

## 技术栈

- **桌面框架**：Tauri 2（Rust 单进程，macOS 私有 API / 托盘支持）
- **后端**：Rust — tokio、reqwest、rusqlite、cron、scraper
- **前端**：React 18 + TypeScript + Vite，Zustand 状态管理，TailwindCSS + shadcn/ui
- **3D 形象**：Three.js + @pixiv/three-vrm + @react-three/fiber

## 快速开始

```bash
# 安装依赖（pnpm）
pnpm install

# 开发模式（Tauri 桌面应用）
pnpm dev
```

## 项目结构

```
apps/desktop/          # Tauri 2 桌面应用
  src-tauri/           # Rust 后端：core / tools / mcp / cron / commands
  src/                 # React 前端：pages / components / stores
```

## 路线图

- [x] 自包含 Agent 内核（MCP、cron、工具系统）
- [x] 桌面壳层与页面 UI（Chat / Tasks / Assets / Plugins / Settings）
- [ ] VRM 桌宠打磨（动作、表情、语音）

## License

MIT
