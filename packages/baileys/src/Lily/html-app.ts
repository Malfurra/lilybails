import { randomUUID } from 'crypto'
import type { proto } from 'protococktail'
import type { WAMessage } from '../Types'
import { generateMessageIDV2 } from '../Utils/generics'
import { generateWAMessageFromContent } from '../Utils/messages'
import type { BinaryNode } from '../WABinary'

export const AI_RICH_HTML_PRIMITIVE = 'GenAIaeacdsnwHtmlPrimitive'
export const META_AI_BOT_JID = '867051314767696@bot'
export const FORWARD_ORIGIN_META_AI = 4
export const BOT_ENTRY_POINT_META_AI_FORWARD = 31

export const HTML_APP_MESSAGE_CEILING = 1024 * 1024
export const HTML_APP_BYTE_BUDGET = 960 * 1024

const STORAGE_APIS = ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'caches']

export type AutoHeightOptions = {
	min?: number
	max?: number
	settleMs?: number
	maxReports?: number
}

export type HtmlAppCheckReport = {
	ok: boolean
	bytes: number
	wireBytes: number
	embeddedBytes: number
	problems: string[]
	warnings: string[]
}

export type HtmlSectionOptions = {
	trustedSources?: string[]
	height?: number
	typename?: string
}

export type SendHtmlAppOptions = {
	/** Optional bot disclaimer header text shown above the card */
	title?: string
	/** Fallback plain-text submessage (shown on WA Web / Desktop clients that do not render HTML bubbles) */
	label?: string
	/** Attribution origins */
	trustedSources?: string[]
	/** Pin bubble height in pixels to prevent Android WebView layout shudder */
	height?: number
	/** Dynamically measure and report bubble height via AndroidBridge.updateSize */
	autoHeight?: boolean | AutoHeightOptions
	/** Override the primitive __typename (defaults to GenAIaeacdsnwHtmlPrimitive) */
	typename?: string
	/**
	 * When true (default), immediately sends an edit protocolMessage (type 14) carrying the same payload
	 * so the HTML5 bubble renders directly without requiring the user to tap "Unduh".
	 * Set to false to relay a single message with the manual "Unduh" prompt.
	 */
	bypassDownload?: boolean
	/** Include forwarded Meta AI contextInfo (default: true — required for Android HTML rendering) */
	forwarded?: boolean
	/** Wrap inside botForwardedMessage (default: true — required for Android HTML rendering) */
	forwardWrapper?: boolean
	/** Custom bot JID (defaults to Meta AI bot JID) */
	botJid?: string
	/** Quote/reply to an existing message */
	quoted?: WAMessage
	/** Validation mode: 'warn' (default), true (throw on problems), or false (skip checks) */
	guard?: boolean | 'warn'
	/** Custom message ID */
	messageId?: string
	/** Additional binary nodes passed to relayMessage */
	additionalNodes?: BinaryNode[]
	/** Sender user JID (auto-filled from sock.user.id when omitted) */
	userJid?: string
}

/**
 * Serializes JSON escaping all non-ASCII characters as `\uXXXX` for WhatsApp's unifiedResponse parser.
 */
export const stringifyEscapedJson = (obj: unknown): string =>
	JSON.stringify(obj).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))

/**
 * Calculates the exact wire byte length of an HTML string after unifiedResponse JSON escaping.
 */
export const htmlAppWireBytes = (html: string): number =>
	Buffer.byteLength(stringifyEscapedJson(String(html)), 'utf-8')

/**
 * Injects a fixed-height container script that locks html/body height in pixels and moves content
 * into `#__wrap` on DOMContentLoaded so the WhatsApp Android WebView bubble never shudders.
 */
export const lockHeight = (height: number): string => {
	const px = Number(height)
	if (!Number.isFinite(px) || px <= 0) {
		throw new TypeError('lockHeight requires a positive pixel height')
	}

	return (
		`<style>html,body{margin:0;padding:0;height:${px}px;max-height:${px}px;overflow:hidden}` +
		`#__wrap{height:${px}px;overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y}</style>` +
		`<script>document.addEventListener("DOMContentLoaded",function(){` +
		`var w=document.createElement("div");w.id="__wrap";` +
		`while(document.body.firstChild)w.appendChild(document.body.firstChild);` +
		`document.body.appendChild(w);` +
		`try{if(window.AndroidBridge&&window.AndroidBridge.updateSize)window.AndroidBridge.updateSize(${px})}catch(e){}` +
		`});</script>`
	)
}

/**
 * Injects an auto-sizing script that reports the document's height to WhatsApp's AndroidBridge.
 */
export const autoHeight = (opts: AutoHeightOptions = {}): string => {
	const low = Number(opts.min ?? 60)
	const high = Number(opts.max ?? 900)
	const wait = Number(opts.settleMs ?? 120)
	const cap = Number(opts.maxReports ?? 24)

	if (!Number.isFinite(low) || low <= 0) {
		throw new TypeError('autoHeight min must be a positive number of pixels')
	}

	if (!Number.isFinite(high) || high <= low) {
		throw new TypeError('autoHeight max must be greater than min')
	}

	if (!Number.isFinite(wait) || wait < 0) {
		throw new TypeError('autoHeight settleMs must not be negative')
	}

	if (!Number.isFinite(cap) || cap < 1) {
		throw new TypeError('autoHeight maxReports must be at least 1')
	}

	return (
		`<style>html,body{margin:0;padding:0}</style>` +
		`<script>(function(){` +
		`var LOW=${low},HIGH=${high},WAIT=${wait},CAP=${cap};` +
		`var sent=[],timer=null,stopped=false;` +
		`function measure(){var d=document.documentElement,b=document.body;` +
		`var h=Math.max(d?d.scrollHeight:0,b?b.scrollHeight:0,b?b.offsetHeight:0);` +
		`return Math.min(HIGH,Math.max(LOW,Math.ceil(h)))}` +
		`function report(){if(stopped)return;var h=measure();` +
		`if(sent.length&&sent[sent.length-1]===h)return;` +
		`if(sent.length>=2&&sent[sent.length-2]===h){stopped=true;return}` +
		`sent.push(h);if(sent.length>=CAP)stopped=true;` +
		`try{window.AndroidBridge.updateSize(h)}catch(e){stopped=true}}` +
		`function schedule(){if(stopped)return;` +
		`if(timer!==null)clearTimeout(timer);timer=setTimeout(function(){timer=null;report()},WAIT)}` +
		`function start(){report();` +
		`if(typeof ResizeObserver==="function"&&document.body){` +
		`try{new ResizeObserver(schedule).observe(document.body)}catch(e){}}` +
		`addEventListener("load",schedule)}` +
		`if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();` +
		`})();</script>`
	)
}

const stripCommentsAndData = (html: string): string =>
	html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/data:[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]*;base64,[A-Za-z0-9+/=]+/gi, 'data:')

const hasVisibilityGuard = (source: string): boolean =>
	/document\.(hidden|visibilityState)|visibilitychange|IntersectionObserver|cancelAnimationFrame|clearInterval/.test(
		source
	)

/**
 * Checks an inline HTML5 mini-app against WhatsApp Android WebView bubble sandbox rules.
 */
export const checkHtmlApp = (
	html: string,
	opts: { height?: number; maxBytes?: number } = {}
): HtmlAppCheckReport => {
	if (typeof html !== 'string') {
		throw new TypeError('checkHtmlApp requires an HTML string')
	}

	const maxBytes = opts.maxBytes ?? HTML_APP_BYTE_BUDGET
	const bytes = Buffer.byteLength(html, 'utf-8')
	const wire = htmlAppWireBytes(html)
	const source = stripCommentsAndData(html)
	const problems: string[] = []
	const warnings: string[] = []

	if (wire > maxBytes) {
		problems.push(
			`${Math.round(wire / 1024)}KB on the wire exceeds ${Math.round(maxBytes / 1024)}KB budget (client drops > ${Math.round(HTML_APP_MESSAGE_CEILING / 1024)}KB)`
		)
	}

	if (wire > bytes * 1.15) {
		warnings.push(
			`non-ASCII escaping inflates payload from ${Math.round(bytes / 1024)}KB to ${Math.round(wire / 1024)}KB`
		)
	}

	const remote = [...source.matchAll(/\b(?:src|href)\s*=\s*["']?(https?:)?\/\//gi)]
	if (remote.length) {
		problems.push(
			`${remote.length} remote subresource(s) found — opaque WebView origin has no HTTP network; inline assets or use data: URIs`
		)
	}

	if (/\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon|new\s+EventSource/.test(source)) {
		problems.push('HTTP API (fetch/XHR/sendBeacon/EventSource) is blocked inside WhatsApp HTML bubble WebView')
	}

	const storage = STORAGE_APIS.filter(api => source.includes(api))
	if (storage.length) {
		problems.push(`${storage.join(', ')} throws SecurityError in opaque WebView origin; store state in memory`)
	}

	if (/crypto\.subtle/.test(source)) {
		problems.push('crypto.subtle requires a secure context unavailable in about:blank WebView')
	}

	if ((/requestAnimationFrame/.test(source) || /setInterval\s*\(/.test(source)) && !hasVisibilityGuard(source)) {
		problems.push('animation/timer loop lacks a document.hidden/visibilitychange pause guard')
	}

	const reportsHeight = /AndroidBridge\s*\.\s*updateSize/.test(source)
	if (opts.height === undefined && !reportsHeight) {
		const pinned = /(?:html|body)[^{}]*\{[^{}]*height\s*:\s*\d/i.test(source)
		if (!pinned) {
			warnings.push('no fixed height or AndroidBridge.updateSize call detected; pass height or autoHeight')
		}
	}

	if (/aspect-ratio\s*:/i.test(source)) {
		warnings.push('aspect-ratio causes width-height feedback shudder in WhatsApp bubble WebView')
	}

	if (/<canvas[^>]*style\s*=\s*["'][^"']*height\s*:\s*auto/i.test(source)) {
		warnings.push('canvas with height:auto shudders in bubble; use fixed pixel dimensions')
	}

	const dataUris = [...html.matchAll(/data:[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]*;base64,([A-Za-z0-9+/=]+)/gi)]
	const embeddedBytes = dataUris.reduce((total, match) => total + (match[1]?.length ?? 0), 0)

	return {
		ok: problems.length === 0,
		bytes,
		wireBytes: wire,
		embeddedBytes,
		problems,
		warnings
	}
}

/**
 * Injects an HTML style/script snippet inside `<head>` or right after `<!doctype ...>`
 * so HTML5 standards mode is always preserved.
 */
const injectHeadSnippet = (html: string, snippet: string): string => {
	const headMatch = /<head\b[^>]*>/i.exec(html)
	if (headMatch) {
		const idx = headMatch.index + headMatch[0].length
		return html.slice(0, idx) + snippet + html.slice(idx)
	}

	const doctypeMatch = /^\s*<!doctype\b[^>]*>/i.exec(html)
	if (doctypeMatch) {
		const idx = doctypeMatch.index + doctypeMatch[0].length
		return html.slice(0, idx) + snippet + html.slice(idx)
	}

	return snippet + html
}

/**
 * Builds a single `GenAIUnifiedResponseSection` carrying an inline HTML5 mini-app primitive.
 */
export const buildHtmlSection = (html: string, opts: HtmlSectionOptions = {}) => {
	if (typeof html !== 'string' || html.trim() === '') {
		throw new TypeError('buildHtmlSection requires a non-empty HTML string')
	}

	const trustedSources = opts.trustedSources ?? []
	if (!Array.isArray(trustedSources)) {
		throw new TypeError('buildHtmlSection trustedSources must be an array of strings')
	}

	const typename = opts.typename ?? AI_RICH_HTML_PRIMITIVE
	const payload = opts.height === undefined ? html : injectHeadSnippet(html, lockHeight(opts.height))

	return {
		__typename: 'GenAIUnifiedResponseSection',
		view_model: {
			__typename: 'GenAISingleLayoutViewModel',
			primitive: {
				__typename: typename,
				payload,
				trusted_sources: trustedSources.map(String)
			}
		}
	}
}

/**
 * Builds the `WAMessage` protobuf payload for an inline HTML5 bubble (`botForwardedMessage` -> `richResponseMessage`).
 */
export const buildHtmlAppMessage = (jid: string, html: string, opts: SendHtmlAppOptions = {}): WAMessage => {
	if (!jid) {
		throw new TypeError('buildHtmlAppMessage requires a target jid')
	}

	if (opts.autoHeight && opts.height !== undefined) {
		throw new TypeError('buildHtmlAppMessage takes either height or autoHeight, not both')
	}

	let finalHtml = html
	if (opts.autoHeight) {
		finalHtml = injectHeadSnippet(finalHtml, autoHeight(opts.autoHeight === true ? undefined : opts.autoHeight))
	}

	const section = buildHtmlSection(finalHtml, {
		trustedSources: opts.trustedSources,
		height: opts.height,
		typename: opts.typename
	})

	const unifiedJson = stringifyEscapedJson({
		response_id: randomUUID(),
		sections: [section]
	})

	const forwarded = opts.forwarded !== false
	const forwardWrapper = opts.forwardWrapper !== false
	const botJid = opts.botJid ?? META_AI_BOT_JID
	const quoted = opts.quoted

	const contextInfo: proto.IContextInfo = {
		...(forwarded
			? {
					forwardingScore: 1,
					isForwarded: true,
					forwardedAiBotMessageInfo: { botJid },
					forwardOrigin: FORWARD_ORIGIN_META_AI,
					botMessageSharingInfo: {
						botEntryPointOrigin: BOT_ENTRY_POINT_META_AI_FORWARD,
						forwardScore: 1
					}
				}
			: {}),
		...(quoted
			? {
					stanzaId: quoted.key?.id,
					participant: quoted.key?.participant || quoted.participant || quoted.key?.remoteJid,
					quotedType: 0,
					quotedMessage: quoted.message ?? undefined
				}
			: {})
	}

	const richResponseMessage: proto.IAIRichResponseMessage = {
		messageType: 1,
		submessages: opts.label ? [{ messageType: 2, messageText: String(opts.label) }] : [],
		unifiedResponse: {
			data: Buffer.from(unifiedJson, 'utf-8')
		},
		contextInfo
	}

	const messagePayload: proto.IMessage = {
		messageContextInfo: {
			deviceListMetadata: {},
			deviceListMetadataVersion: 2,
			botMetadata: {
				...(opts.title ? { messageDisclaimerText: opts.title } : {}),
				botResponseId: randomUUID()
			}
		},
		...(forwardWrapper
			? { botForwardedMessage: { message: { richResponseMessage } } }
			: { richResponseMessage })
	}

	return generateWAMessageFromContent(jid, messagePayload, {
		messageId: opts.messageId || generateMessageIDV2(),
		userJid: opts.userJid || ''
	})
}

/**
 * Builds the `protocolMessage` edit envelope used when `bypassDownload: true`.
 */
export const buildHtmlAppEditMessage = (
	jid: string,
	targetMessageId: string,
	originalMessage: proto.IMessage,
	opts: { forwardWrapper?: boolean; messageId?: string; userJid?: string } = {}
): WAMessage => {
	const forwardWrapper = opts.forwardWrapper !== false
	const protocolMessage: proto.Message.IProtocolMessage = {
		key: {
			remoteJid: jid,
			fromMe: true,
			id: targetMessageId
		},
		type: 14,
		editedMessage: originalMessage
	}

	const payload: proto.IMessage = forwardWrapper
		? { botForwardedMessage: { message: { protocolMessage } } }
		: { protocolMessage }

	return generateWAMessageFromContent(jid, payload, {
		messageId: opts.messageId || generateMessageIDV2(),
		userJid: opts.userJid || ''
	})
}

export type HtmlAppSocketLike = {
	user?: { id?: string }
	logger?: { warn?: (obj: unknown, msg?: string) => void }
	relayMessage: (
		jid: string,
		message: proto.IMessage,
		options: { messageId?: string; additionalNodes?: BinaryNode[] }
	) => Promise<string>
}

/**
 * Sends a self-contained HTML5 mini-app or game rendered directly inside a WhatsApp chat bubble
 * via the `GenAIaeacdsnwHtmlPrimitive` rich response WebView.
 */
export const sendHtmlApp = async (
	sock: HtmlAppSocketLike,
	jid: string,
	html: string,
	opts: SendHtmlAppOptions = {}
): Promise<WAMessage> => {
	if (!sock || typeof sock.relayMessage !== 'function') {
		throw new TypeError('sendHtmlApp requires a Baileys socket with relayMessage')
	}

	const guard = opts.guard ?? 'warn'
	if (guard !== false) {
		const previewHtml = opts.autoHeight
			? autoHeight(opts.autoHeight === true ? undefined : opts.autoHeight) + html
			: html
		const report = checkHtmlApp(previewHtml, { height: opts.height })
		if (!report.ok && guard === true) {
			throw new TypeError('HTML app failed WebView validation:\n  ' + report.problems.join('\n  '))
		}

		if (guard === 'warn') {
			for (const problem of report.problems) {
				sock.logger?.warn?.({ jid }, 'html app: ' + problem)
			}

			for (const warning of report.warnings) {
				sock.logger?.warn?.({ jid }, 'html app: ' + warning)
			}
		}
	}

	const userJid = opts.userJid || sock.user?.id || ''
	const bypassDownload = opts.bypassDownload !== false
	const built = buildHtmlAppMessage(jid, html, { ...opts, userJid })

	await sock.relayMessage(jid, built.message!, {
		messageId: built.key.id!,
		additionalNodes: opts.additionalNodes
	})

	if (bypassDownload) {
		const editMsg = buildHtmlAppEditMessage(jid, built.key.id!, built.message!, {
			forwardWrapper: opts.forwardWrapper,
			userJid
		})
		await sock.relayMessage(jid, editMsg.message!, {
			messageId: editMsg.key.id!,
			additionalNodes: opts.additionalNodes
		})
	}

	return built
}
