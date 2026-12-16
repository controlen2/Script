# SiriText 0.2.0 · Loon 单轮文字版

这是一个供真机验证的独立版本。基于 [SiriLLM 1.6.2](https://github.com/githubdulong/Script/tree/e4f002ae48fc294ad190370ae8eb2d819dad1d7e/BabyBackup/siri-llm)，复用原作者 baby (Yu9191) 的唤起词清理和文字 SSE 封装，保留 MIT 许可。运行时只需要一个可读的 JS，不下载额外依赖。原项目其他脚本不参与运行。

## 在 iPhone 上验证

1. 先停用 SiriText 0.1、原版 Siri 大模型和任何改写同一接口的插件。保留系统千问扩展。只使用自己生成并信任的 Loon 证书。开启脚本、MitM 和 Loon VPN。新插件只添加 prod-yabuli.qianwen.com 一个解密域名，不会清空其他插件已有的解密域名。
2. 在自己的 Fork 中打开已发布的 Privacy/SiriText.lpx。请使用固定到完整提交编号的 Raw 地址添加远程插件，避免添加 master 分支、模板或旧版 Siri.LLM.lpx。确认脚本已下载。无需进入「反馈与申诉」，那里会是原来的千问页面，切勿在该页填密钥。
3. 在 Loon 插件参数里保留 Local，所有密钥留空。新开一次 Siri，问「帮我问千问，请用一句话解释回声」。只有看到「SiriText 本地自检通过」才说明这次请求确实进入脚本。自检不从脚本调用模型，不能证明整台手机断网。若看到正常答案、未知错误或不支持提示，先停止，不要填写密钥或发私人内容。
4. 选择下表一项，并且只填对应栏。请用新建、可撤销、有限额的专用密钥。切换服务商前清空旧栏。再新开一次 Siri 问同样的问题，并在服务商控制台核对该密钥用量。只使用你有权使用的服务。

| 对话服务 | 密钥栏 | 模型 |
| --- | --- | --- |
| Local | 全空 | 仅自检 |
| GPT | OpenAI 项目密钥 | gpt-6-luna |
| Gemini | Google AI Studio 密钥 | gemini-4-neon |
| RouterGPT | OpenRouter 密钥 | openai/gpt-6-luna |
| RouterGemini | OpenRouter 密钥 | google/gemini-4-neon |
| RouterHydrogen | OpenRouter 密钥 | google/gemini-4-hydrogen |
| RouterCustom | OpenRouter 密钥 | 使用 OpenRouter 模型 ID 栏 |
| DeepSeek | DeepSeek 密钥 | deepseek-flash |

## 通过 OpenRouter 自选模型

选择 RouterHydrogen 可以直接使用 Gemini 4 Hydrogen。选择 RouterCustom 时，把 [OpenRouter 模型目录](https://openrouter.ai/models) 中的完整模型 ID 粘贴到「OpenRouter 模型 ID」，例如 google/gemini-4-carbon。只需填 OpenRouter 密钥，其他密钥留空。RouterGemini 仍然固定为 Neon，预设不会读取自定义栏。

仅支持可用 Chat Completions 调用的单轮文字模型，格式为厂商/模型名。禁止自动路由、网址、插件和冒号后缀。不传定位信息，不提供天气查询或联网工具。请直接使用系统天气功能查实时天气。

「回答显示模型」开启时，脚本在答案前显示 OpenRouter 返回的模型 ID。若缺失或格式不兼容，脚本会提示查看 [Activity](https://openrouter.ai/activity)。核对时间、密钥及实际模型。模型名由接口提供，不能作为独立身份证明。选 Off 可省去语音前缀。使用自选模型前确认价格、数据策略和消费上限。

如果提示 404，先查模型 ID 和隐私策略。严格 ZDR only 可能让 Gemini 无可用线路，建议保留隐私设置并换用符合要求的模型。请求仅设置 zdr=true 并不自动关闭 OpenRouter 账户中的 Allow Safety Retention。

## 数据流与限制

- 匹配已知的 /v1/sessions 路径后，只接受已知 Siri 客户端标记、指定对话格式、单条用户纯文字，最长 1200 个 UTF-16 单元。文本经唤起词清理和简单敏感模式检查，连同固定系统提示和模型参数发往选定的 HTTPS 服务。过滤可能漏报或误报，用户文本仍然可能含隐私。不会复制原始 Cookie、请求头、历史或位置字段。保留原版响应协议所需的模型标识，它不能证明实际模型。继续对话链接使用保留的无效域名，不提供跳转。
- 匹配并执行脚本后，图片、写作工具、追问、混合内容、未知结构会在本地被拒绝。没有绘图工具，不存聊天，不读写原版存储，不记录日志。上游超时或失败不主动重试、不回传服务商错误原文。脚本不能控制 iOS 重发、未命中路径、Loon 停止、加载失败、进程被终止、超大请求被跳过或其他插件。这里没有系统级的防泄漏保证，账号登录和反馈等流量也不受本脚本保护。
- 不跟随 HTTP 重定向，启用 TLS 证书校验，禁用自动 Cookie。OpenRouter 请求使用 zdr=true、data_collection=deny 和 allow_fallbacks=false。另请在 [隐私设置](https://openrouter.ai/settings/privacy) 强制 ZDR 并为 Google 和其他模型选择 ZDR only，关闭输入输出日志与训练授权。严格模式下可能无可用线路，尤其是 Gemini。官方 API 和中转仍可处理请求并按各自政策保留数据。
- 只识别常见的密钥前缀或格式，密钥格式更新时可能拒绝合法密钥。脚本不能授予或限制服务商侧权限。请在平台限制额度、项目和模型范围。Loon 参数不等同于系统钥匙串。勿导出含密钥的配置、上传抓包、截图或把密钥填入公开文件。已在旧插件使用过的密钥可在服务商处撤销，停用旧插件不会清除其历史。
- 退出时先清空密钥、回到 Local，再停用本插件，按需撤销专用密钥。此时系统扩展可能恢复使用千问。若不希望使用千问，可同时关闭系统千问扩展。

## 维护

在该目录运行 `node --test test.mjs`（Node.js 22 或更新），无需 npm 安装。测试只用虚构输入和模拟服务，不使用真实密钥。文件 SiriText.js 就是完整运行源码。更新时先提交并检查该文件，再把 SiriText.lpx.in 中的 __SCRIPT_URL__ 替换为该提交的 GitHub Raw HTTPS 地址，生成 SiriText.lpx 并单独提交。安装地址同样固定到第二次提交。不要把参数或实际密钥写入 Git。该版本尚未经 iOS 和真实 API 联调。
