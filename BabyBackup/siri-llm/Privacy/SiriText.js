/*
 * SiriText 0.2.0 | Loon | iOS 27.3
 * Speech cleanup and SSE framing adapted from baby (Yu9191), SiriLLM 1.6.2.
 * Source: githubdulong/Script @ e4f002ae48fc294ad190370ae8eb2d819dad1d7e
MIT License

Copyright (c) 2026 baby (Yu9191)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
(function () {
"use strict";
// These random values are protocol identifiers, never credentials.
const SIRI_MODEL_ID = "qwenapp-apple-tqa";
const randomHex = length => Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join("");
const NAMES = ["通义千问", "千问", "Qwen"].join("|");
const WAKE = new RegExp(`^\\s*(?:${["嘿", "hey", "hi"].join("|")})\\s*siri[,，、\\s]*`, "i");
/** 「帮我问千问」「让千问」「请千问」「用千问」：[帮我] + 动词 + 千问，后面可以跟「一下」「吧」和标点 */
const ROUTE_VERB = new RegExp(
	`^(?:${["帮我", "帮忙", "麻烦", "请", "替我", "给我", "你"].join("|")})?(?:去|来)?(?:${["问问", "问一下", "问下", "问", "请教", "询问", "告诉", "让", "叫", "请", "用", "找", "跟", "对"].join("|")})\\s*(?:${NAMES})(?:大模型)?(?:一下|下|吧|呀|啊)?[,，、:：\\s]*(?:帮我|给我|替我|来|去)?\\s*`,
	"i",
);
/** 「千问，……」「千问帮我……」：把千问当称呼放在开头 */
const ROUTE_NAME = new RegExp(`^(?:${NAMES})(?:大模型)?(?:[,，、:：]\\s*|(?:帮我|帮忙|给我|替我)\\s*[,，、:：]?\\s*)`, "i");

/**
 * 去掉一句话开头的「嘿 Siri」和「问千问」「让千问」这类唤起说法，只留下真正要问的内容。
 * 只处理开头；「千问是什么」「介绍一下千问」这种把千问当话题的句子不会被改动；去掉之后什么都不剩时保持原样。
 * @param {string} text 转写出来的用户原话
 * @returns {string} 清理后的话
 */
function cleanSpeech(text) {
	const noWake = text.replace(WAKE, "").trimStart();
	const route = ROUTE_VERB.exec(noWake) ?? ROUTE_NAME.exec(noWake);
	return (route ? noWake.slice(route[0].length) : noWake).trim() || noWake.trim() || text.trim();
}
function splitText(text, size) {
	const chars = Array.from(text);
	const chunks = [];
	for (let i = 0; i < chars.length; i += size) chunks.push(chars.slice(i, i + size).join(""));
	return chunks;
}

const E = {
	sessionCreated: "session.created",
	responseCreated: "session.response.created",
	choiceAdded: "session.response.choices[].added",
	itemAdded: "session.response.choices[].items[].added",
	contentAdded: "session.response.choices[].items[].message.content[].added",
	delta: "session.response.choices[].items[].message.content[].text.value.delta",
	valueDone: "session.response.choices[].items[].message.content[].text.value.done",
	contentDone: "session.response.choices[].items[].message.content[].done",
	itemDone: "session.response.choices[].items[].done",
	choiceCompleted: "session.response.choices[].completed",
	choiceDone: "session.response.choices[].done",
	responseDone: "session.response.done",
};

/**
 * 序列化一个 SSE 事件帧。载荷按真实格式双重包装：{"<事件名>": 载荷, "type": "<事件名>"}。
 * @param {string} name 事件名
 * @param {object} payload 载荷
 * @returns {string} 以空行结尾的 SSE 文本
 */
const frame = (name, payload) => `event: ${name}\ndata: ${JSON.stringify({ [name]: payload, type: name })}\n\n`;

/** JSON 字符串内部的转义（不含两端引号）；逐块转义再拼接，结果与整体转义等价 */
const escapeInner = text => JSON.stringify(text).slice(1, -1);

/** 生成 UUID v4 样式的 ID。Surge 的脚本环境没有可靠的 crypto.randomUUID，这里只是标识符，不涉及安全 */
const randomUUID = () => `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${randomHex(3)}-${randomHex(12)}`;

const text = value => ({ text: { annotations: [], value }, type: "text" });
const messageItem = content => ({ type: "message", message: { role: "assistant", content } });

/**
 * 新会话的编号，样子和千问真实的一样。
 * @param {() => string} [uuid] 生成 UUID 的函数（供测试注入）
 * @returns {string} sess_ 加 UUID
 */
const newSessionId = (uuid = randomUUID) => `sess_${uuid()}`;

/**
 * 所有响应共用的外壳：开头的会话 / 响应 / choice 三个事件，和结尾的 completed / done 三个事件。
 * 追问是在已有的会话里再发一次响应：会话早就建好了，开头不再发 session.created。
 * @param {{continueUrl:string,now:()=>number,uuid:()=>string,session?:{id:string,resumed:boolean}}} options 继续对话的网址，可注入的时间 / ID 函数，以及会话（不给就新建一个）
 * @returns {{opening:()=>string,closing:(output:object[],model:string)=>string}} 开头和结尾的 SSE 文本
 */
function envelope({ continueUrl, now, uuid, session }) {
	const sessionId = session?.id ?? newSessionId(uuid);
	const responseId = `resp_${uuid().replaceAll("-", "")}`;
	const choiceId = `choice_${uuid()}`;
	const createdAt = now();
	const created = () =>
		frame(E.sessionCreated, {
			expires_at: createdAt + 600,
			expires_after: { seconds: 600, anchor: "last_active_at" },
			last_active_at: createdAt,
			created_at: createdAt,
			id: sessionId,
			object: "session",
		});
	return {
		opening: () =>
			(session?.resumed ? "" : created()) +
			frame(E.responseCreated, { notices: [], session_id: sessionId, created_at: createdAt, model: SIRI_MODEL_ID, id: responseId, choices: [], object: "session.response" }) +
			frame(E.choiceAdded, { index: 0, choice: { output: [], id: choiceId, continue_url: continueUrl, status: "incomplete" } }),
		closing: (output, model) => {
			const completed = { output, moderation: [], id: choiceId, continue_url: continueUrl, status: "completed" };
			return (
				frame(E.choiceCompleted, { index: 0, choice: completed }) +
				frame(E.choiceDone, { index: 0, choice: completed }) +
				frame(E.responseDone, { notices: [], session_id: sessionId, created_at: now(), model, id: responseId, choices: [completed], object: "session.response" })
			);
		},
	};
}

/**
 * 创建一次文字回答的事件生成器。
 * 正文以「JSON 文本的片段」形式流出：全部 delta 拼起来是 {"content":"…","suggestions":["","",""],"summary":"…"}。
 * 写作工具要的是 {"body":"…","refinements":[…]}：用 contentKey 换掉放正文的键，用 rest 换掉正文之后的其余成员。
 * @param {{continueUrl:string,summary?:string,contentKey?:string,rest?:string,model?:string,session?:{id:string,resumed:boolean},now?:()=>number,uuid?:()=>string}} options 参数；
 *   contentKey 是放正文的键（默认 content）；rest 是正文之后的 JSON 成员，以逗号开头（默认是 suggestions 和 summary）；model 是响应结束时的 model 字段（默认 qwenapp-apple-tqa，视觉智能是 qwenapp-apple-vqa-siri）；
 *   session 是这条响应所属的会话（id 是会话号，resumed 为真表示追问、不再发 session.created；不给就新建一个会话）；now/uuid 供测试注入
 * @returns {{start:()=>string,delta:(text:string)=>string,finish:()=>string}} 每个方法返回要写出的 SSE 文本
 */
function createSiriResponse({ continueUrl, summary, contentKey = "content", rest, model = SIRI_MODEL_ID, session, now = () => Math.floor(Date.now() / 1000), uuid = randomUUID }) {
	const shell = envelope({ continueUrl, now, uuid, session });
	const head = `{${JSON.stringify(contentKey)}:"`;
	const members = rest ?? `, "suggestions":["", "", ""], "summary": ${JSON.stringify(summary)}`;
	let full = "";
	let started = false;
	const deltaFrame = fragment => {
		full += fragment;
		return frame(E.delta, { item_index: 0, choice_index: 0, content_index: 0, delta: fragment });
	};

	return {
		/** 开头五个事件（会话、响应、choice、item、空内容） */
		start: () => shell.opening() + frame(E.itemAdded, { choice_index: 0, item: messageItem([]), index: 0 }) + frame(E.contentAdded, { item_index: 0, choice_index: 0, index: 0, content: text("") }),
		/** 一段模型输出文本 → 一个 delta 事件 */
		delta(chunk) {
			const prefix = started ? "" : head;
			started = true;
			return deltaFrame(prefix + escapeInner(chunk));
		},
		/** 补上 JSON 结尾，再依次发出各层 done / completed 事件 */
		finish() {
			const tail = `${started ? "" : head}"${members}}`;
			started = true;
			const tailFrame = deltaFrame(tail);
			return (
				tailFrame +
				frame(E.valueDone, { item_index: 0, choice_index: 0, content_index: 0, value: full }) +
				frame(E.contentDone, { item_index: 0, choice_index: 0, index: 0, content: text(full) }) +
				frame(E.itemDone, { choice_index: 0, item: messageItem([text(full)]), index: 0 }) +
				shell.closing([messageItem([text(full)])], model)
			);
		},
	};
}

/**
 * 一次性生成完整的文字响应体（Surge 的脚本只能一次返回整个响应，不能边生成边发）。
 * @param {{text:string,continueUrl:string,summary:string,model?:string,session?:{id:string,resumed:boolean},chunkSize?:number}} options 回答文本等参数
 * @returns {string} 完整的 SSE 文本
 */
function buildSiriBody({ text: answer, continueUrl, summary, model, session, chunkSize = 40 }) {
	const siri = createSiriResponse({ continueUrl, summary, model, session });
	return siri.start() + splitText(answer, chunkSize).map(chunk => siri.delta(chunk)).join("") + siri.finish();
}

// Only this known text format is forwarded. No raw body, prior turns or headers.
function readText(req) {
    if (req.method !== "POST" ||
        !/^https:\/\/prod-yabuli\.qianwen\.com\/v1\/sessions\/responses(?:\?[^#\s]*)?$/.test(req.url)) return null;
    const agents = Object.entries(req.headers || {}).filter(([k]) => k.toLowerCase() === "user-agent");
    if (agents.length !== 1 || !/^Siri(?:\s|\(|\/|$)/i.test(agents[0][1])) return null;
    if (typeof req.body === "string" && req.body.length > 65536) return null;
    const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (b?.configuration?.response_configuration_group_id !== "siri.multimodal.noRTI" ||
        b?.response_format?.json_schema?.content_property !== "content" ||
        !Array.isArray(b.input) || b.input.length !== 1 || b.input[0]?.type !== "message") return null;
    const m = b.input[0].message;
    if (m?.role !== "user" || !Array.isArray(m.content) || m.content.length !== 1) return null;
    const p = m.content[0];
    if (p?.type !== "text" || typeof p.text !== "string" || p.text.length > 1200 ||
        Object.keys(p).some(k => k !== "type" && k !== "text")) return null;
    const q = cleanSpeech(p.text);
    // A narrow accidental-disclosure guard, not a PII detector.
    if (!q || /(?:验证码|动态口令|银行卡号|身份证号|私钥|密码是|sk-[\w-]{12,}|AIza[\w-]{16,}|-----BEGIN |(?:\d[ -]?){15,}|data:\w+\/\w+;base64,)/i.test(q)) return null;
    return q;
}

const choices = Object.freeze({
    GPT: ["https://api.openai.com/v1/chat/completions", "gpt-6-luna", "GPTKey"],
    Gemini: ["https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "gemini-4-neon", "GeminiKey"],
    RouterGPT: ["https://openrouter.ai/api/v1/chat/completions", "openai/gpt-6-luna", "RouterKey"],
    RouterGemini: ["https://openrouter.ai/api/v1/chat/completions", "google/gemini-4-neon", "RouterKey"],
    RouterHydrogen: ["https://openrouter.ai/api/v1/chat/completions", "google/gemini-4-hydrogen", "RouterKey"],
    RouterCustom: ["https://openrouter.ai/api/v1/chat/completions", "", "RouterKey"],
    DeepSeek: ["https://api.deepseek.com/v1/chat/completions", "deepseek-flash", "DeepSeekKey"]
});
let sent = false;
function finish(msg) {
    if (sent) return;
    sent = true;
    let response;
    try {
        const body = buildSiriBody({ text: msg, summary: "SiriText", continueUrl: "https://example.invalid/" });
        response = { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" }, body };
    } catch {
        response = { status: 403, headers: { "Cache-Control": "no-store" }, body: "Blocked" };
    }
    $done({ response });
}

// Only accept explicit, single model IDs. No auto-router, tool suffix or custom URL.
function safeId(id) {
    return typeof id === "string" && id.length <= 140 &&
        /^[a-z0-9][a-z0-9_-]{0,47}\/[a-z0-9][a-z0-9._-]*$/i.test(id) &&
        !/^(?:openrouter|auto|preset)\//i.test(id) && !id.includes("..") &&
        !/(?:^|\/)(?:sk-|AIza|AQ\.)/i.test(id);
}
function routerError(status) {
    switch (status) {
        case 400: return "SiriText 400，请检查模型 ID 及文字对话支持。";
        case 401: return "SiriText 401，请检查 OpenRouter 密钥。";
        case 402: return "SiriText 402，请检查余额和密钥消费上限。";
        case 403: return "SiriText 403，访问被拒绝，请检查模型权限。";
        case 404: return "SiriText 404，请核对模型 ID 和隐私设置下可用的线路。";
        case 429: return "SiriText 429，调用过于频繁，请稍后再试。";
        case 503: return "SiriText 503，当前无可用服务，请稍后再试。";
        default: return failed;
    }
}
const blocked = "SiriText 已阻止此请求。仅支持单轮文字，请重新唤起 Siri。";
const failed = "SiriText 未获得有效回答。请检查模型权限、余额或隐私设置。";
const invalid = "请在 Loon 插件参数中仅填写所选服务商的专用密钥。";
function run() {
    const q = readText($request);
    if (!q) return finish(blocked);
    const args = typeof $argument === "object" && $argument ? $argument : {};
    const route = args.Route;
    if (route === "Local") return finish("SiriText 本地自检通过，本次没有调用模型。");
    if (typeof route !== "string" || !Object.prototype.hasOwnProperty.call(choices, route))
        return finish("请在 Loon 插件参数中选择 Local 自检或指定服务商。");
    const [url, preset, slot] = choices[route];
    const model = route === "RouterCustom" && typeof args.RouterModel === "string"
        ? args.RouterModel.trim() : preset;
    if (route === "RouterCustom" && !safeId(model))
        return finish("SiriText 请在 OpenRouter 模型 ID 栏填写厂商/模型名，例如 google/gemini-4-hydrogen。");
    const key = args[slot];
    if (typeof key !== "string" || !/^[A-Za-z0-9_.-]{16,512}$/.test(key) ||
        ["GPTKey","GeminiKey","RouterKey","DeepSeekKey"].some(k => k !== slot && args[k])) return finish(invalid);
    const formats = {
        RouterKey: /^sk-or-v1-/, GeminiKey: /^(?:AIza|AQ\.)/,
        GPTKey: /^sk-(?!or-)(?:proj-|svcacct-)/, DeepSeekKey: /^sk-[a-fA-F0-9]{32}$/
    };
    if (!formats[slot].test(key) || model.includes(key)) return finish(invalid);
    const body = { model, stream: false, messages: [
        { role: "system", content: "请用适合语音朗读的简短自然语言直接回答。不知道就说明，不声称已经联网。" },
        { role: "user", content: q }
    ] };
    if (route === "GPT") {
        body.max_completion_tokens = 512;
        body.reasoning_effort = "none";
        body.store = false;
    } else {
        body.max_tokens = 768;
        if (route === "DeepSeek") body.thinking = { type: "disabled" };
        if (slot === "RouterKey") {
            body.provider = { zdr: true, data_collection: "deny", allow_fallbacks: false };
        }
    }
    const config = {
        url, timeout: 25000, insecure: false, "auto-cookie": false, "auto-redirect": false,
        headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify(body)
    };
    setTimeout(() => finish("SiriText 等待超时，未重试。"), 30000);
    $httpClient.post(config, (err, res, raw) => {
        if (sent) return;
        try {
            if (!err && slot === "RouterKey" && res?.status !== 200)
                return finish(routerError(res?.status));
            if (err || res?.status !== 200 || typeof raw !== "string" || raw.length > 131072)
                return finish(failed);
            const data = JSON.parse(raw);
            if (slot === "RouterKey" && data?.error) return finish(routerError(data.error.code));
            const answer = data?.choices?.[0]?.message?.content;
            if (typeof answer !== "string" || !answer.trim() || answer.length > 6000 ||
                answer.includes(key) || /<(?:think|thinking|reasoning)\b/i.test(answer)) return finish(failed);
            if (slot === "RouterKey" && args.ShowModel === "On") {
                const label = safeId(data.model) && !data.model.includes(key)
                    ? data.model : "未返回模型名，请查用量记录";
                return finish("OpenRouter · " + label + "\n" + answer.trim());
            }
            finish(answer.trim());
        } catch { finish(failed); }
    });
}
try { run(); } catch { finish(blocked); }
})();
