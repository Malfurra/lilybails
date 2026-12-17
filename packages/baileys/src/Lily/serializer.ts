import type {
	AnyMessageContent,
	InteractiveMessageOptions,
	InteractiveResponse,
	MiscMessageGenerationOptions,
	NativeFlowButton,
	ReplyButton,
	WAMessage,
	WAMessageContent,
	WAMessageKey
} from '../Types'
import { getInteractiveResponse } from '../Utils/interactive-messages'
import { downloadMediaMessage, getContentType, normalizeMessageContent } from '../Utils/messages'
import { isJidGroup, isJidNewsletter, isJidStatusBroadcast, jidNormalizedUser } from '../WABinary'

export type SerializerSocketLike = {
	user?: { id?: string; lid?: string; name?: string }
	sendMessage: (
		jid: string,
		content: AnyMessageContent,
		options?: MiscMessageGenerationOptions
	) => Promise<WAMessage | undefined>
	updateMediaMessage?: (msg: WAMessage) => Promise<WAMessage>
}

export type SerializeOptions = {
	prefixes?: string[]
}

export type SerializedQuotedMessage = {
	id: string
	chat: string
	sender: string
	fromMe: boolean
	type?: keyof WAMessageContent
	message?: WAMessageContent
	raw: WAMessage
	body: string
	isViewOnce: boolean
	isMedia: boolean
	download: () => Promise<Buffer>
}

export type SerializedMessage = {
	raw: WAMessage
	key: WAMessageKey
	id: string
	chat: string
	sender: string
	fromMe: boolean
	pushName: string
	timestamp: number
	isGroup: boolean
	isNewsletter: boolean
	isStatus: boolean
	isViewOnce: boolean
	isSpoiler: boolean
	isMedia: boolean
	type?: keyof WAMessageContent
	message?: WAMessageContent
	body: string
	prefix: string
	command: string
	args: string[]
	text: string
	mentions: string[]
	interactive?: InteractiveResponse
	clickedId?: string
	quoted?: SerializedQuotedMessage
	reply: (
		content: string | AnyMessageContent,
		options?: MiscMessageGenerationOptions
	) => Promise<WAMessage | undefined>
	replyButtons: (
		body: string,
		buttons: ReplyButton[],
		options?: { title?: string; footer?: string } & MiscMessageGenerationOptions
	) => Promise<WAMessage | undefined>
	replyInteractive: (
		interactive: InteractiveMessageOptions | { body: string; title?: string; footer?: string; buttons: NativeFlowButton[] },
		options?: MiscMessageGenerationOptions
	) => Promise<WAMessage | undefined>
	react: (emoji: string) => Promise<WAMessage | undefined>
	download: () => Promise<Buffer>
	delete: () => Promise<WAMessage | undefined>
	edit: (newText: string) => Promise<WAMessage | undefined>
	forward: (targetJid: string, force?: boolean) => Promise<WAMessage | undefined>
	pin: (time?: 86400 | 604800 | 2592000) => Promise<WAMessage | undefined>
}

const MEDIA_TYPES = new Set([
	'imageMessage',
	'videoMessage',
	'audioMessage',
	'documentMessage',
	'stickerMessage',
	'ptvMessage',
	'instantImageMessage',
	'instantVideoMessage'
])

const hasViewOnceWrapper = (content: WAMessageContent | null | undefined): boolean => {
	if (!content) return false
	const inner = content.ephemeralMessage?.message ?? content
	return !!(
		inner.viewOnceMessage ||
		inner.viewOnceMessageV2 ||
		inner.viewOnceMessageV2Extension ||
		inner.imageMessage?.viewOnce ||
		inner.videoMessage?.viewOnce ||
		inner.audioMessage?.viewOnce ||
		inner.ptvMessage?.viewOnce
	)
}

const extractBodyText = (
	content: WAMessageContent | undefined,
	interactive: InteractiveResponse | undefined
): string => {
	if (!content) return ''
	if (content.conversation) return content.conversation
	if (content.extendedTextMessage?.text) return content.extendedTextMessage.text
	if (content.imageMessage?.caption) return content.imageMessage.caption
	if (content.videoMessage?.caption) return content.videoMessage.caption
	if (content.documentMessage?.caption) return content.documentMessage.caption
	if (content.liveLocationMessage?.caption) return content.liveLocationMessage.caption
	if (content.interactiveMessage?.body?.text) return content.interactiveMessage.body.text
	if (content.buttonsMessage?.contentText) return content.buttonsMessage.contentText
	if (content.listMessage?.description) return content.listMessage.description
	if (interactive) {
		if (interactive.type === 'list') return interactive.title || interactive.id
		return interactive.text || interactive.id || ''
	}

	return ''
}

const getContextInfo = (content: WAMessageContent | undefined) => {
	if (!content) return undefined
	const type = getContentType(content)
	if (!type) return undefined
	const payload = content[type] as any
	return payload?.contextInfo
}

/**
 * Inspects a message (or its quoted message) for View-Once media and provides a 1-line `download()` helper.
 */
export const readViewOnce = (msg: WAMessage, sock?: SerializerSocketLike) => {
	const rawContent = msg.message
	const normalized = normalizeMessageContent(rawContent)
	const ctx = getContextInfo(normalized)
	const targetContent = hasViewOnceWrapper(rawContent)
		? rawContent
		: ctx?.quotedMessage && hasViewOnceWrapper(ctx.quotedMessage)
			? ctx.quotedMessage
			: undefined

	if (!targetContent) {
		return {
			isViewOnce: false as const,
			mediaType: undefined,
			caption: undefined,
			message: undefined,
			download: async (): Promise<Buffer> => {
				throw new Error('Message is not a view-once media message')
			}
		}
	}

	const unwrapped = normalizeMessageContent(targetContent)
	const mediaType = getContentType(unwrapped)
	const payload = mediaType ? (unwrapped?.[mediaType] as any) : undefined
	const fakeMsg: WAMessage = {
		key: msg.key,
		message: unwrapped
	}

	return {
		isViewOnce: true as const,
		mediaType,
		caption: (payload?.caption as string | undefined) ?? undefined,
		message: unwrapped,
		download: async (): Promise<Buffer> => {
			const result = await downloadMediaMessage(
				fakeMsg,
				'buffer',
				{},
				sock?.updateMediaMessage
					? {
							logger: undefined as any,
							reuploadRequest: sock.updateMediaMessage
						}
					: undefined
			)
			return Buffer.isBuffer(result) ? result : Buffer.from(result as any)
		}
	}
}

/**
 * Rich Message Serializer for LilyBails.
 * Unwraps ephemeral/viewOnce/spoiler/groupStatus containers, parses commands & interactive clicks,
 * extracts quoted messages, and attaches ergonomic helper methods (`m.reply`, `m.react`, `m.download`, etc.).
 */
export const serializeMessage = (
	sock: SerializerSocketLike,
	msg: WAMessage,
	options?: SerializeOptions
): SerializedMessage => {
	const prefixes = options?.prefixes ?? ['.', '!', '/', '#']
	const chat = msg.key.remoteJid ?? ''
	const isGroup = isJidGroup(chat) ?? false
	const isNewsletter = isJidNewsletter(chat) ?? false
	const isStatus = isJidStatusBroadcast(chat) ?? false
	const fromMe = !!msg.key.fromMe
	const selfJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : ''
	const sender = fromMe ? selfJid : isGroup || isStatus ? (msg.key.participant ?? chat) : chat

	const rawContent = msg.message ?? undefined
	const isViewOnce = hasViewOnceWrapper(rawContent)
	const isSpoiler = !!(rawContent?.spoilerMessage || rawContent?.ephemeralMessage?.message?.spoilerMessage)
	const content = normalizeMessageContent(rawContent)
	const type = getContentType(content)
	const interactive = getInteractiveResponse(msg)
	const clickedId =
		interactive?.type === 'buttons' || interactive?.type === 'template' || interactive?.type === 'list'
			? interactive.id
			: interactive?.id
	const body = extractBodyText(content, interactive).trim()

	let prefix = ''
	let command = ''
	let args: string[] = []
	let text = body
	for (const p of prefixes) {
		if (body.startsWith(p)) {
			prefix = p
			const withoutPrefix = body.slice(p.length).trim()
			const parts = withoutPrefix.split(/\s+/).filter(Boolean)
			command = (parts.shift() ?? '').toLowerCase()
			args = parts
			text = withoutPrefix.slice(command.length).trim()
			break
		}
	}

	const ctx = getContextInfo(content)
	const mentions: string[] = Array.isArray(ctx?.mentionedJid) ? ctx.mentionedJid : []

	let quoted: SerializedQuotedMessage | undefined
	if (ctx?.quotedMessage) {
		const qRawContent = ctx.quotedMessage as WAMessageContent
		const qNormalized = normalizeMessageContent(qRawContent)
		const qType = getContentType(qNormalized)
		const qSender = ctx.participant ?? chat
		const qFromMe = !!selfJid && jidNormalizedUser(qSender) === selfJid
		const qRaw: WAMessage = {
			key: {
				remoteJid: ctx.remoteJid ?? chat,
				id: ctx.stanzaId ?? '',
				fromMe: qFromMe,
				participant: ctx.participant ?? undefined
			},
			message: qNormalized
		}
		quoted = {
			id: ctx.stanzaId ?? '',
			chat: ctx.remoteJid ?? chat,
			sender: qSender,
			fromMe: qFromMe,
			type: qType,
			message: qNormalized,
			raw: qRaw,
			body: extractBodyText(qNormalized, getInteractiveResponse(qNormalized)).trim(),
			isViewOnce: hasViewOnceWrapper(qRawContent),
			isMedia: !!qType && MEDIA_TYPES.has(qType),
			download: async () => {
				const buf = await downloadMediaMessage(
					qRaw,
					'buffer',
					{},
					sock.updateMediaMessage
						? { logger: undefined as any, reuploadRequest: sock.updateMediaMessage }
						: undefined
				)
				return Buffer.isBuffer(buf) ? buf : Buffer.from(buf as any)
			}
		}
	}

	const downloadableMsg: WAMessage = { ...msg, message: content }

	return {
		raw: msg,
		key: msg.key,
		id: msg.key.id ?? '',
		chat,
		sender,
		fromMe,
		pushName: msg.pushName ?? '',
		timestamp: Number(msg.messageTimestamp ?? 0),
		isGroup,
		isNewsletter,
		isStatus,
		isViewOnce,
		isSpoiler,
		isMedia: !!type && MEDIA_TYPES.has(type),
		type,
		message: content,
		body,
		prefix,
		command,
		args,
		text,
		mentions,
		interactive,
		clickedId,
		quoted,
		reply: (replyContent, opts) => {
			const payload: AnyMessageContent = typeof replyContent === 'string' ? { text: replyContent } : replyContent
			return sock.sendMessage(chat, payload, { quoted: msg, ...opts })
		},
		replyButtons: (bodyText, buttons, opts) => {
			const { title, footer, ...rest } = opts ?? {}
			return sock.sendMessage(
				chat,
				{
					replyButtons: {
						body: bodyText,
						footer,
						header: title ? { title } : undefined,
						buttons
					}
				},
				{ quoted: msg, ...rest }
			)
		},
		replyInteractive: (interactiveOpt, opts) => {
			const normalizedInteractive: InteractiveMessageOptions =
				'buttons' in interactiveOpt
					? {
							header: interactiveOpt.title ? { title: interactiveOpt.title } : undefined,
							body: interactiveOpt.body,
							footer: interactiveOpt.footer,
							nativeFlow: { buttons: interactiveOpt.buttons }
						}
					: interactiveOpt
			return sock.sendMessage(chat, { interactive: normalizedInteractive }, { quoted: msg, ...opts })
		},
		react: emoji =>
			sock.sendMessage(chat, {
				react: { text: emoji, key: msg.key }
			}),
		download: async () => {
			const buf = await downloadMediaMessage(
				downloadableMsg,
				'buffer',
				{},
				sock.updateMediaMessage
					? { logger: undefined as any, reuploadRequest: sock.updateMediaMessage }
					: undefined
			)
			return Buffer.isBuffer(buf) ? buf : Buffer.from(buf as any)
		},
		delete: () => sock.sendMessage(chat, { delete: msg.key }),
		edit: newText => sock.sendMessage(chat, { text: newText, edit: msg.key }),
		forward: (targetJid, force = false) => sock.sendMessage(targetJid, { forward: msg, force }),
		pin: (time = 86400) => sock.sendMessage(chat, { pin: msg.key, type: 1, time })
	}
}
