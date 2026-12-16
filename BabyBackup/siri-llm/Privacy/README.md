# SiriText 0.3.0 · Loon / iOS 27.3

这是一个供真机验证的独立分支。问答和写作共用一个模型和一把密钥。使用 OpenRouter 时还可以识图、绘图、搜索。插件沿用 [SiriLLM 1.6.2](https://github.com/githubdulong/Script/tree/e4f002ae48fc294ad190370ae8eb2d819dad1d7e/BabyBackup/siri-llm) 的协议封装、语音清理、写作格式与图片工具，保留 baby (Yu9191) 的 MIT 许可。仅加载本目录中固定到指定提交的 SiriText.js。

## 安装和升级

1. 更新 Loon。加密追问和图片回传使用 [Build 988 起提供的 AES-GCM 接口](https://nsloon.app/docs/Script/script_api/)。如版本较低，普通文字仍可测试。停用旧版 SiriText、原版 SiriLLM 和其他改写同一接口的插件，先保留旧配置以便恢复。
2. 在 GitHub 打开本版本目录的 SiriText.lpx，按 Y 固定提交后复制 Raw 地址，在 Loon 添加远程插件。不要安装模板文件 SiriText.lpx.in。确认脚本已下载、VPN 和脚本已启用、MitM 已开启并仅信任自己管理的 Loon 证书。只在 Loon 插件参数里填密钥。无需使用「反馈与申诉」页面。
3. 初始对话服务为 Local，五项功能开关均已打开，联网为 Auto。Local 仅演示路由。唤起 Siri 说「帮我问千问，为什么人会做梦」。再从备忘录的写作工具选择「撰写」，输入「写一句问候」。应分别看到「SiriText 本地自检通过 · 问答」和「· 撰写」。若没有看到，先勿提交私人内容。自检只能说明本次请求进入脚本。
4. 将对话服务改为 RouterHydrogen，填入一把可撤销、已限额的 OpenRouter 密钥。其余密钥栏全部留空。新装插件若未迁移参数，请在本机重新填写。想自己选模型，改用 RouterCustom 并填写完整模型 ID。天气城市可选填，留空时口述城市。核对 [OpenRouter 用量记录](https://openrouter.ai/activity) 后可以关闭「回答显示模型」。
5. 在同一次会话里追问「再简单点」。需要清除本插件缓存时说「帮我问千问，清除对话记录」。回滚时先清除缓存，清空新插件参数、停用新版，再启用原来那一版。

## 五个入口

| 功能 | 试用方式 | 处理规则 |
| --- | --- | --- |
| 问答 | 帮我问千问，为什么人会做梦 | 文字问答，支持同一会话内的短期追问 |
| 撰写 | 备忘录 → 写作工具 → 撰写 → 写一条改期通知 | 共用问答模型，按请求格式返回正文和三条修改建议，正文没有模型前缀 |
| 识图 | 视觉智能选一张无隐私的图片提问 | 一张内嵌 JPEG、PNG 或 WebP，需要支持图片输入的模型。图片和文字会外发 |
| 绘图 | 帮我问千问，画一张雨后的街道 | OpenRouter 专用。明确绘图口令触发，单独计费。绘图模型留空使用 google/gemini-nano-banana-3，可改为支持图文输出的完整 ID |
| 联网 | 帮我问千问，联网查深圳今天的天气 | OpenRouter 专用。Auto 识别部分天气、新闻、汇率等问题。Manual 仅限明确搜索口令。Off 关闭 |

系统可能先弹出写作工具或模型选择框。Loon 只能处理系统发到目标接口的请求，无法改变弹窗、开启系统权限或替代登录。系统自带天气等功能可能直接处理问题。遇到歧义，用「帮我问千问，联网查……」。对 Siri 明确发出的联网指令兼容撰写返回格式。直接从 WritingTools 提交的文稿、照片和历史不会被用作自动搜索的上下文。

已命中脚本的关闭项、无法识别的请求和调用失败会返回本地提示。脚本不主动把原请求转发给千问，也不重试。未命中的请求、系统登录、权限、其他系统服务、脚本未加载或 Loon 停止等情况不在此保证内。网址命中 prod-yabuli.qianwen.com 本身不能证明请求已被脚本处理。插件不解密账号域名。

## 选择模型

| 对话服务 | 密钥 | 默认模型 |
| --- | --- | --- |
| Local | 可留空 | 只在本机自检 |
| RouterHydrogen | OpenRouter | google/gemini-4-hydrogen |
| RouterGemini | OpenRouter | google/gemini-4-neon |
| RouterGPT | OpenRouter | openai/gpt-6-luna |
| RouterCustom | OpenRouter | 在「OpenRouter 模型 ID」中填写 [模型目录](https://openrouter.ai/models) 的厂商/模型名 |
| GPT | OpenAI 项目 | gpt-6-luna |
| Gemini | Google AI Studio | gemini-4-neon |
| DeepSeek | DeepSeek | deepseek-flash，仅支持问答和写作 |

自选 ID 使用固定的 OpenRouter 接口。不接受 URL、自动路由、预设和带冒号的变体。模型可用性、计费与隐私策略由服务商和账号决定。遇到 401 核对密钥，402 核对余额或消费限额，404 核对 ID、模型功能和隐私设置下的可用端点，429 稍后重试。不自动放宽隐私策略。网页、图片和普通文字可能分别计费，超时不代表没有扣费。

## 隐私边界

- 不转发系统 Cookie、认证头、原始请求、客户端历史、工具定义、定位字段。插件不请求 GPS。文字、常用城市和照片内容或元数据仍可能暴露个人信息。脚本不清洗图片元数据。敏感词拦截只能防止部分误发。请勿输入验证码、密钥、证件或私密照片。
- OpenRouter 推理请求均带 provider.zdr=true、data_collection=deny 和 allow_fallbacks=false。服务商仍须处理内容。[ZDR 的限制与例外](https://openrouter.ai/docs/guides/features/zdr) 也适用。[联网插件](https://openrouter.ai/docs/guides/features/plugins/web-search) 的查询可能交给额外搜索服务，推理的 ZDR 设置不覆盖它。只给出有来源标注的域名，缺少标注会提示，不能保证资料实时准确。
- Short 仅在同一会话、密钥、服务、模型和入口内复用至多三轮普通问答或撰写文字，总长度还有上限。仅保留最近一份文字缓存。无操作五分钟后失效，切换为 Off 后下一次有效请求清除文字缓存。识图、绘图、搜索独立处理，不写入文字历史。旧版 Loon 无 AES 接口时不落明文历史，绘图在请求前停止。
- 不持久化输入照片。最近一张生成图在本机加密缓存两分钟，用同域专用路径通过本地规则取回。有效期以脚本访问时校验为准，过期密文在下次检查时删除，无后台定时任务。清除指令只删除本插件的这两条缓存。无法清除系统、服务商、备份或 Loon 自身的日志。图片回传依赖系统是否接受该路径以及设备内存和超时限制，尚需真机验证。
- 缓存使用 Loon 的 AES-256-GCM，按密钥和记录上下文用 HMAC-SHA256 派生独立密钥。能读取插件参数及缓存的主体仍可能解密。密钥在 Loon 参数中，不承诺存放于钥匙串。避免将含密钥的配置、截图、抓包或备份发给他人。仅使用自己信任的脚本、证书和设备。

## 验证

在此目录使用 Node.js 24 运行 node --test test.mjs。测试模拟 Loon、Siri 和服务商，使用 Node 的加密接口交叉检查本地缓存。未用真实密钥、未实机联调。SiriText.lpx.in 是模板，SiriText.lpx 中两处脚本地址应固定到包含同一份 JS 的提交。发布新的 JS 后需同步更新两个地址。
