# NovelBox Android · 全题材 AI 长篇小说导演书稿台

> **协议声明（开源但禁止私自商用）**：本项目采用 **`PolyForm Noncommercial License 1.0.0`**（源码 100% 公开、个人永久免费学习/使用/非商用二次开发，**严禁未经书面授权的商业用途、套壳收费、广告变现或商业托管**）。详见 [LICENSE](./LICENSE) 与中文简明说明 [LICENSE-ZH.md](./LICENSE-ZH.md)。

> **AI 主导开发透明声明**：本项目（包括系统架构策划、多智能体交叉红队评审、8 大核心叙事/指令/导出引擎、移动端导演书稿台前端 UI、Android Kotlin 原生插件及 SQLCipher 加密库集成、单元测试与工程文档）**绝大部分由 Google 的 Gemini 大模型主导开发与协作实现**，由人类作者提出产品需求、方向拍板、合规审定与发布维护。

---

## 项目简介

**NovelBox** 是一款专为长篇小说与全题材（含悬疑暗黑、权谋历史、情感/成人向 NSFW 文学）创作者打造的 **Android 专属本地优先（Local-First）BYOK 大模型创作工作台**。

告别通用聊天软件的 IM 对话气泡，以 **「基础大纲提示词 + 分多次输入剧情引导 + `【】` 确定性元指令」** 的导演—执笔人范式为核心，并内置 3 款开源中文文学字体、8 套阅读创作主题、SQLCipher 硬件级 AES-256 加密私密书库与 FTS5 全文搜索，提供开箱即用的旗舰级移动长篇创作体验。

---

## 核心特性

1. **导演书稿台（全面超越通用聊天客户端）**
   - 出版级零气泡书稿流排版，作者剧情引导与 `【】` 指令折叠为 24px 轻量导演批注条；支持「书稿流 / 调试透视流 / 纯读 Zen 模式」三态瞬切。
   - 段落点击原地切换原生自增高 `<textarea>` 精修（深度适配中文安卓输入法）；划词/段落局部红绿 Diff 手术刀重写；多版本平行 Swipe (`‹ 2/3 ›`) 对比与锁定定稿。
2. **8 套精调主题 × 3 款内置离线中文文学字体**
   - **8 套主题**：纸白书卷、羊皮古卷、竹韵护眼、樱雪柔粉、墨水电纸、午夜深蓝、暗金剧场、OLED 极夜。
   - **3 款离线内置字体（SIL OFL 1.1）**：霞鹜文楷（LXGW WenKai Lite）、霞鹜新致宋（LXGW Neo ZhiSong）、霞鹜新晰黑（LXGW Neo XiHei），另含系统宋/黑/等宽与字号、行距、段距、边距、宣纸纹理、对话引号高亮、聚光段落等精细调节。
3. **`【】` 确定性元指令编译器与 XML 隔离协议**
   - 前端确定性词法解析：支持嵌套括号、`\` 字面量转义（如 `\【紧急密令\】`）、项目级自定义指令符（如系统流切换 `{{}}`）、纯指令轮次自动识别（改写上段生成同级版本或 0 费用本地配置）。
   - 硬指令直接驱动字数、出场人物、视角锁、模型、温度与禁词；软指令经 XML 通道隔离发往大模型，绝不混进剧情槽位。
4. **缓存友好四层上下文金字塔（KV Cache 命中率 85%+）**
   - Layer 1 静态大纲与常驻主角 → Layer 2 分块冻结纪要 → Layer 3 去引导化交替纯净正文流（Chunked Eviction 14K/24K 分块淘汰）→ Layer 4 动态尾注（配角/世界书/150 Token 场景锚点卡/本轮引导），大幅降低长篇连载 API 成本。
5. **长篇防 OOC 五重工程防线**
   - 静态人设锚点（负向禁忌、高唤醒防塌缩护栏、称呼矩阵、范例台词）+ 严格 1:1 绑定 `GenerationVersion` 的分支安全动态状态（伤势、衣着、关系矩阵、信息差盲区红线）+ Aho-Corasick 别名触发与 Sticky TTL=2 + L1 零成本规则 OOC 体检 + 可选三合一 `PostTurnAnalyzer` Diff 确认卡片。
6. **中文字数稳定达标闭环**
   - 分词器家族隔离的 EWMA 汉字-Token 校准、3~7 动态微节拍规划、统一 `StreamGuardFSM` 流式防泄漏/拒答/去重状态机、自动无缝续写与 AI 总结尾原子回滚。
7. **全题材合规 BYOK 路由与隐私安全**
   - 仓库本体零越狱代码，原生支持 DeepSeek / OpenRouter / OpenAI / Anthropic / Gemini / Mistral / 本地局域网 Ollama / KoboldCpp / TabbyAPI / vLLM，内置 Provider 能力矩阵、中文特化 DRY/XTC/Min-P 采样器、显式 Fallback 降级链与 SillyTavern 预设安全白名单导入。
   - Android 原生 **OkHttp 4 无 CORS 流式通道** + **SQLCipher AES-256 加密库 + FTS5 全文搜索** + **Android Keystore 硬件密钥存储** + PIN/生物识别锁 + 一键老板键伪装。
8. **一键纯净导出中心**
   - 数据层物理隔离作者输入舱与小说正文，经 4 阶段作用域限定净化管线一键导出纯净 **TXT（UTF-8 / UTF-8-BOM / 原生 JVM GB18030）**、**Clean Markdown**、**标准 EPUB 3.0** 与 **`.nbox` 整书备份**，提供红绿 Diff 校对预览与永久单句放行白名单。

---

## 引用与借鉴的开源项目致谢

本项目坚持**净室（Clean-Room）独立编写源码**，未复制任何 GPL/AGPL 项目代码。以下透明列出本项目直接集成的开源依赖、离线资产以及架构/理念参考项目，谨向所有开源社区作者致敬：

### 一、直接集成的开源库与离线字体资产（全部为宽松许可）

| 项目 / 仓库 | 开源协议 | 在 NovelBox 中的用途 |
| :--- | :--- | :--- |
| [preactjs/preact](https://github.com/preactjs/preact) & [preactjs/signals](https://github.com/preactjs/signals) | MIT | 轻量高性能移动端响应式 UI 与细粒度流式信号更新 |
| [codemirror/dev](https://github.com/codemirror/dev) (CodeMirror 6) | MIT | 底部 `【】` 导演指令编辑器（胶囊装饰、自动补全与安卓中文 IME 兼容） |
| [tailwindlabs/tailwindcss](https://github.com/tailwindlabs/tailwindcss) (Tailwind CSS v4) | MIT | 多主题语义样式与移动端自适应布局 |
| [ionic-team/capacitor](https://github.com/ionic-team/capacitor) (Capacitor 6) | MIT | Android 原生壳层与 TypeScript/Kotlin 插件桥接 |
| [square/okhttp](https://github.com/square/okhttp) (OkHttp 4) | Apache-2.0 | Android 原生无 CORS 限制 SSE 流式请求引擎 |
| [sqlcipher/sqlcipher-android](https://github.com/sqlcipher/sqlcipher-android) | BSD-3-Clause | Android 全架构 AES-256 加密本地数据库与 FTS5 全文搜索 |
| [AndroidX Security Crypto / Biometric](https://developer.android.com/jetpack/androidx) | Apache-2.0 | Android Keystore 硬件级 API Key 加密与指纹/锁屏隐私认证 |
| [101arrowz/fflate](https://github.com/101arrowz/fflate) | MIT | 零重依赖客户端标准 EPUB 3.0 打包 |
| [jhchen/fast-diff](https://github.com/jhchen/fast-diff) | Apache-2.0 | 划词局部重写与双版本对比字符级 Diff |
| [lucide-icons/lucide](https://github.com/lucide-icons/lucide) (`lucide-preact`) | ISC | 线性极简 UI 图标集 |
| [lxgw/LxgwWenKai-Lite](https://github.com/lxgw/LxgwWenKai-Lite)（霞鹜文楷 轻便版） | SIL OFL 1.1 | 内置离线中文手写楷韵文学字体 |
| [lxgw/LxgwNeoZhiSong](https://github.com/lxgw/LxgwNeoZhiSong)（霞鹜新致宋） | SIL OFL 1.1 | 内置离线中文出版级宋体文学字体 |
| [lxgw/LxgwNeoXiHei](https://github.com/lxgw/LxgwNeoXiHei)（霞鹜新晰黑） | SIL OFL 1.1 | 内置离线中文屏幕现代无衬线字体 |

### 二、架构思路与数据格式参考的开源项目（仅借鉴设计理念 / 兼容公开格式，未复用源码）

- **[chatboxai/chatbox](https://github.com/chatboxai/chatbox)**：借鉴其跨端 `Platform` 桥接抽象、BYOK 本地优先隐私理念与多模型费用统计思路，并针对长篇小说痛点进行书稿流升维。
- **[SillyTavern/SillyTavern](https://github.com/SillyTavern/SillyTavern)**：借鉴其动态世界书（World Info / Lorebook）触发机制与深度注入理念，并提供 SillyTavern 预设 JSON 的白名单安全导入兼容。
- **[kwaroran/RisuAI](https://github.com/kwaroran/RisuAI)**：参考其长程混合记忆压缩与角色设定分层思路。
- **[LostRuins/koboldcpp](https://github.com/LostRuins/koboldcpp)**：将其列为一等公民本地推理后端，原生对接其 DRY / XTC / Min-P 等文学防复读采样器参数。
- **[CherryHQ/cherry-studio](https://github.com/CherryHQ/cherry-studio)**：参考其多模型供应商预置模板与便捷配置体验。
- **[a-omukai/Writingway](https://github.com/a-omukai/Writingway)**：参考其场景节拍（Action Beat）驱动正文生成与独立设定百科（Codex）工作流。
- **[heider-x/vela](https://github.com/heider-x/vela)**、**[EthanYoQ/Pagekin](https://github.com/EthanYoQ/Pagekin)**、**[musnows/scriverse](https://github.com/musnows/scriverse)**、**[voocel/ainovel-cli](https://github.com/voocel/ainovel-cli)**：参考中文长篇网文细纲拆解、实体建模、伏笔追踪与多阶段审校摘要思路。
- **[kamjin3086/chatless](https://github.com/kamjin3086/chatless)** & **[rikkahub/rikkahub](https://github.com/rikkahub/rikkahub)**：参考本地优先轻量客户端及 Android 端流式交互设计。

---

## 本地构建与测试

### 环境要求
- Node.js 20+
- JDK 17
- Android SDK Platform 34 & Build-Tools 34.0.0

### 构建命令
```bash
# 1. 安装依赖
npm install

# 2. 运行核心引擎单元测试
npm run test

# 3. TypeScript 严格类型检查与前端构建
npm run build

# 4. 同步前端资源与 3 款离线字体至 Android 并打包 APK
npm run cap:sync
cd android && ./gradlew assembleDebug
```

编译产物位于 `android/app/build/outputs/apk/debug/app-debug.apk`（亦可直接从本项目 [Releases](../../releases) 下载已编译的 `NovelBox-v1.2.1-android.apk` 安装体验）。

---

## 更新日志

### v1.2.1
- **彻底修复角色/世界书 AI 识别 JSON 解析失败（`Unexpected non-whitespace character after JSON`）**：重写全容错 JSON 抽取与自动修复引擎，自动解包异常 SSE 帧与多服务商中转响应、支持平衡括号扫描多 JSON 块合并、自动修复字符串内未转义换行/引号与截断 JSON，并将解析 Token 上限放宽至 6400+ 以兼容深度思考模型。
- **任意格式 / 无格式全文本人物识别 + 文件直接导入**：升级全格式解析引擎，无论是 Markdown 设定卡（如 `[persona]` / `**键**：值` / 分组列表）、JSON 卡片，还是**完全无格式的大白话散文/小说摘录**均可一键提取标准人设并按需动态增槽；新增「导入 `.txt/.md`」文件按钮（自动兼容 UTF-8 与 GB18030）与零费用「本地秒解」模式，且在远程模型输出非标准格式或触发安全过滤时自动兜底不报错中断。

### v1.2.0
- **300+ 预设世界书百科全库**：内置 **364 条**高质量中文预设世界书，完整覆盖 **1970~2025 每隔 5 年（共 12 个年代节点 × 4 维度 = 48 条）** 的时代风貌与物价生活，以及 **中国古代朝代与近代民国（68 条）**、**西方幻想与蒸汽诡秘（62 条）**、**魔法世界与超凡规则（58 条）**、仙侠武侠民俗（48 条）、现代都市情感张力（40 条）与科幻无限流（40 条），支持按分类/年代筛选、全文搜索、单条与批量一键导入。
- **AI 自由行文总结提炼世界书**：支持直接写或粘贴一段自由世界观构思，一键调用已配置大模型总结概括并自动拆解为带触发关键词的结构化世界书词条，预览精修后批量入库。
- **AI 一键识别大段角色人设 + 动态按需新增扩展槽位**：新建或编辑角色档案时，粘贴大段杂乱人物小传即可一键调用 API 大模型自动填妥所有标准字段，同时根据题材与角色特征**动态新增专属扩展槽位（`customSlots`）**（并同步提取初始动态状态），扩展槽位可自由增删且自动注入人设提示词，彻底告别逐项手动填空。

### v1.1.0
- **完整分卷与章节管理**：支持分卷重命名、上移/下移排序、导出包含/排除切换、安全删卷（可选保留章节迁入他卷或连同删除），以及章节排序与跨卷移动。
- **空白自由模板 + 成人情色/官能文学模板**：开书模板首位新增纯空白零预设模板，并新增自带可自由编辑文学软注入与 Depth-1 注入槽的成人情色模板。
- **彻底取消创作束缚**：开放底层自定义系统提示词覆写、一键关闭内置执笔协议、关闭客户端拒答启发拦截、关闭流式寒暄自动裁剪，字数范围放宽至 `50~100,000` 字，每服务商支持自定义 JSON 扩展请求体。
- **全厂商 2026 最新模型 + 连接检测与实时模型拉取**：更新 DeepSeek V4、OpenAI GPT-6、Anthropic Claude 5.6、Google Gemini 4/3、xAI Grok 4.7、OpenRouter、阿里云百炼 Qwen3.6、Kimi K3、智谱 GLM-5、硅基流动等 15 项服务商最新模型，新增真实 API「测连接（含延迟毫秒显示）」与 `/models` 一键拉取最新模型列表。
