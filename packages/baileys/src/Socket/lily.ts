import { proto } from 'protococktail'
import { DEFAULT_PAIRING_CODE, LILYBAILS_NAME, LILYBAILS_VERSION } from '../Defaults'
import type {
	AnyMessageContent,
	InteractiveCarouselCard,
	InteractiveMessageOptions,
	ListOptions,
	LiveLocationOptions,
	MiscMessageGenerationOptions,
	NativeFlowButton,
	NewsletterInviteOptions,
	OrderMessageOptions,
	PaymentInviteOptions,
	PollResultSnapshotOptions,
	ReplyButton,
	RequestPaymentOptions,
	RichResponseSection,
	ScheduledCallOptions,
	SocketConfig,
	WAMediaUpload,
	WAMessage
} from '../Types'
import { LilyGameEngine } from '../Lily/game-engine'
import { sendHtmlApp as sendHtmlAppHelper, type SendHtmlAppOptions } from '../Lily/html-app'
import { type LivePhotoMode, resolveMediaToBuffer, videoToLivePhoto } from '../Lily/live-photo'
import { buildVCard, type VCardContactInput } from '../Lily/quoted'
import { type SerializeOptions, serializeMessage } from '../Lily/serializer'
import { mediaToWebpSticker, type StickerExifMetadata } from '../Lily/sticker-exif'
import { LilyWebGameServer, type LilyWebGameServerOptions } from '../Lily/webgame-server'
import { Boom } from '@hapi/boom'
import { formatPairingCode } from '../Utils/browser-utils'
import { sha256 } from '../Utils/crypto'
import { encodeNewsletterMessage, generateMessageIDV2 } from '../Utils/generics'
import { generateWAMessageContent } from '../Utils/messages'
import { isJidGroup, jidNormalizedUser } from '../WABinary'
import { makeCommunitiesSocket } from './communities'

export type SendLivePhotoOptions = {
	/** Source video (Buffer, file path, URL, or stream) */
	video: WAMediaUpload | string
	/** Optional cover image; if omitted, LilyBails extracts a still frame from the video */
	coverImage?: WAMediaUpload | string
	caption?: string
	/**
	 * Delivery mode (default: `'native'`):
	 * - `'native'`: WhatsApp Native Live Photo (`imageMessage` + `MOTION_PHOTO` child video!)
	 * - `'motion_jpeg'`: Google/Android Motion Photo v2 `.jpg` document with embedded MP4 + XMP
	 * - `'both'`: Sends both native WA Live Photo and Motion Photo `.jpg`
	 * - `'ptv'`: Circular Push-to-Video live note
	 * - `'gif'`: Auto-looping GIF live video
	 */
	mode?: LivePhotoMode
	posterTimeSec?: number
	presentationOffsetMs?: number
	fileName?: string
}

export type AlbumMediaItem =
	| { image: WAMediaUpload; caption?: string }
	| { video: WAMediaUpload; caption?: string; gifPlayback?: boolean }

export type AntiCallOptions = {
	rejectMessage?: string
	blockCaller?: boolean
	onReject?: (call: { id: string; from: string; isVideo?: boolean }) => void | Promise<void>
}

export type AutoReadOptions = {
	readMessages?: boolean
	readStatus?: boolean
	reactStatusEmoji?: string | string[]
}

export type AntiDeleteOptions = {
	maxCachedMessages?: number
	onDelete: (deleted: WAMessage, revokeMsg: WAMessage) => void | Promise<void>
}

export const makeLilySocket = (config: SocketConfig) => {
	const sock = makeCommunitiesSocket(config)
	const gameEngine = new LilyGameEngine()

	// ---- Interactive, Buttons, Carousels, Flows, WebView & AI Rich Responses ----

	const sendButtons = (
		jid: string,
		body: string,
		buttons: ReplyButton[],
		options?: { title?: string; footer?: string; image?: WAMediaUpload; video?: WAMediaUpload } & MiscMessageGenerationOptions
	) => {
		const { title, footer, image, video, ...genOpts } = options ?? {}
		return sock.sendMessage(
			jid,
			{
				replyButtons: {
					body,
					footer,
					header: title || image || video ? { title, image, video } : undefined,
					buttons
				}
			},
			genOpts
		)
	}

	const sendInteractive = (
		jid: string,
		interactive: InteractiveMessageOptions,
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(jid, { interactive }, options)

	const sendList = (jid: string, list: ListOptions, options?: MiscMessageGenerationOptions) =>
		sock.sendMessage(jid, { list }, options)

	const sendCarousel = (
		jid: string,
		cards: InteractiveCarouselCard[],
		options?: { body?: string; footer?: string; title?: string } & MiscMessageGenerationOptions
	) => {
		const { body, footer, title, ...genOpts } = options ?? {}
		return sock.sendMessage(
			jid,
			{
				interactive: {
					header: title ? { title } : undefined,
					body,
					footer,
					carousel: { cards }
				}
			},
			genOpts
		)
	}

	const sendWebViewButton = (
		jid: string,
		opts: {
			title?: string
			subtitle?: string
			body: string
			footer?: string
			buttonText: string
			url: string
			presentation?: 'full' | 'tall' | 'compact'
			extraButtons?: NativeFlowButton[]
		},
		genOpts?: MiscMessageGenerationOptions
	) =>
		sock.sendMessage(
			jid,
			{
				interactive: {
					header: opts.title ? { title: opts.title, subtitle: opts.subtitle } : undefined,
					body: opts.body,
					footer: opts.footer ?? 'LilyBails WebView ✨',
					nativeFlow: {
						buttons: [
							{
								type: 'open_webview',
								title: opts.buttonText,
								url: opts.url,
								inAppWebview: true,
								presentation: opts.presentation ?? 'full'
							},
							...(opts.extraButtons ?? [])
						]
					}
				}
			},
			genOpts
		)

	const sendFlow = (
		jid: string,
		opts: {
			title?: string
			body: string
			footer?: string
			text: string
			flowId: string
			flowToken?: string
			flowAction?: 'navigate' | 'data_exchange'
			screen?: string
			data?: Record<string, unknown>
			mode?: 'published' | 'draft'
		},
		genOpts?: MiscMessageGenerationOptions
	) =>
		sock.sendMessage(
			jid,
			{
				interactive: {
					header: opts.title ? { title: opts.title } : undefined,
					body: opts.body,
					footer: opts.footer,
					nativeFlow: {
						buttons: [
							{
								type: 'flow',
								text: opts.text,
								flowId: opts.flowId,
								flowToken: opts.flowToken,
								flowAction: opts.flowAction,
								screen: opts.screen,
								data: opts.data,
								mode: opts.mode
							}
						]
					}
				}
			},
			genOpts
		)

	const sendCopyButton = (
		jid: string,
		body: string,
		buttonText: string,
		code: string,
		options?: { title?: string; footer?: string } & MiscMessageGenerationOptions
	) => {
		const { title, footer, ...genOpts } = options ?? {}
		return sock.sendMessage(
			jid,
			{
				interactive: {
					header: title ? { title } : undefined,
					body,
					footer,
					nativeFlow: { buttons: [{ type: 'cta_copy', text: buttonText, code }] }
				}
			},
			genOpts
		)
	}

	const sendUrlButton = (
		jid: string,
		body: string,
		buttonText: string,
		url: string,
		options?: { title?: string; footer?: string; merchantUrl?: string } & MiscMessageGenerationOptions
	) => {
		const { title, footer, merchantUrl, ...genOpts } = options ?? {}
		return sock.sendMessage(
			jid,
			{
				interactive: {
					header: title ? { title } : undefined,
					body,
					footer,
					nativeFlow: { buttons: [{ type: 'cta_url', text: buttonText, url, merchantUrl }] }
				}
			},
			genOpts
		)
	}

	const sendRichResponse = (
		jid: string,
		sections: RichResponseSection[],
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(jid, { richResponse: { sections } }, { ai: true, ...options })

	const sendHtmlApp = (jid: string, html: string, options?: SendHtmlAppOptions) =>
		sendHtmlAppHelper(sock, jid, html, options)

	const sendSpoiler = (
		jid: string,
		content: string | AnyMessageContent,
		options?: MiscMessageGenerationOptions
	) => {
		const payload: AnyMessageContent =
			typeof content === 'string' ? { text: content, spoiler: true } : ({ ...content, spoiler: true } as AnyMessageContent)
		return sock.sendMessage(jid, payload, options)
	}

	const sendAI = (jid: string, content: string | AnyMessageContent, options?: MiscMessageGenerationOptions) => {
		const payload: AnyMessageContent = typeof content === 'string' ? { text: content } : content
		return sock.sendMessage(jid, payload, { ...options, ai: true })
	}

	// ---- Video-to-Live-Photo (Motion Photo), PTV, GIF, Album, HD, Image Poll, Stickers ----

	const sendLivePhoto = async (
		jid: string,
		opts: SendLivePhotoOptions,
		genOpts?: MiscMessageGenerationOptions
	): Promise<{ parent?: WAMessage; motionChild?: WAMessage; document?: WAMessage }> => {
		const mode = opts.mode ?? 'native'
		if (mode === 'ptv') {
			const videoBuf = await resolveMediaToBuffer(opts.video)
			const parent = await sock.sendMessage(jid, { video: videoBuf, ptv: true, caption: opts.caption }, genOpts)
			return { parent }
		}

		if (mode === 'gif') {
			const videoBuf = await resolveMediaToBuffer(opts.video)
			const parent = await sock.sendMessage(jid, { video: videoBuf, gifPlayback: true, caption: opts.caption }, genOpts)
			return { parent }
		}

		const built = await videoToLivePhoto({
			video: opts.video,
			coverImage: opts.coverImage,
			posterTimeSec: opts.posterTimeSec,
			presentationOffsetMs: opts.presentationOffsetMs
		})

		let parent: WAMessage | undefined
		let motionChild: WAMessage | undefined
		let docMsg: WAMessage | undefined

		if (mode === 'native' || mode === 'both') {
			parent = await sock.sendMessage(
				jid,
				{
					image: built.coverJpeg,
					mimetype: 'image/jpeg',
					caption: opts.caption,
					contextInfo: {
						pairedMediaType: proto.ContextInfo.PairedMediaType.MOTION_PHOTO_PARENT
					}
				},
				genOpts
			)
			if (parent) {
				const { quoted: _omitQuoted, ...childGenOpts } = genOpts ?? {}
				motionChild = await sock.sendMessage(
					jid,
					{
						video: built.videoBuffer,
						mimetype: 'video/mp4',
						motionPhotoPresentationOffsetMs: built.presentationOffsetMs,
						contextInfo: {
							pairedMediaType: proto.ContextInfo.PairedMediaType.MOTION_PHOTO_CHILD
						},
						association: {
							type: 'MOTION_PHOTO',
							parent: parent.key
						}
					},
					childGenOpts
				)
			}
		}

		if (mode === 'motion_jpeg' || mode === 'both') {
			docMsg = await sock.sendMessage(
				jid,
				{
					document: built.motionPhotoJpeg,
					mimetype: 'image/jpeg',
					fileName: opts.fileName ?? `MVIMG_LILY_${Date.now()}.jpg`,
					caption: opts.caption ?? '📸 Live Photo (Motion Photo JPEG)'
				},
				genOpts
			)
		}

		return { parent, motionChild, document: docMsg }
	}

	const sendPtv = (jid: string, video: WAMediaUpload, options?: { caption?: string } & MiscMessageGenerationOptions) => {
		const { caption, ...genOpts } = options ?? {}
		return sock.sendMessage(jid, { video, ptv: true, caption }, genOpts)
	}

	const sendGif = (jid: string, video: WAMediaUpload, caption?: string, options?: MiscMessageGenerationOptions) =>
		sock.sendMessage(jid, { video, gifPlayback: true, caption }, options)

	const sendAlbum = async (
		jid: string,
		items: AlbumMediaItem[],
		options?: MiscMessageGenerationOptions
	): Promise<{ parent: WAMessage | undefined; items: Array<WAMessage | undefined> }> => {
		if (!items.length) {
			throw new Error('Album requires at least one image or video item')
		}

		const expectedImageCount = items.filter(i => 'image' in i).length
		const expectedVideoCount = items.filter(i => 'video' in i).length
		const parent = await sock.sendMessage(
			jid,
			{
				album: { expectedImageCount, expectedVideoCount }
			},
			options
		)

		const sentItems: Array<WAMessage | undefined> = []
		for (const item of items) {
			const msg = await sock.sendMessage(
				jid,
				{
					...item,
					association: parent ? { type: 'MEDIA_ALBUM', parent: parent.key } : undefined
				} as AnyMessageContent,
				options
			)
			sentItems.push(msg)
		}

		return { parent, items: sentItems }
	}

	const sendHDImage = async (
		jid: string,
		image: WAMediaUpload,
		hdImage?: WAMediaUpload,
		options?: { caption?: string } & MiscMessageGenerationOptions
	) => {
		const { caption, ...genOpts } = options ?? {}
		const parent = await sock.sendMessage(jid, { image, caption }, genOpts)
		if (!parent) return { parent, hd: undefined }
		const hd = await sock.sendMessage(
			jid,
			{
				image: hdImage ?? image,
				association: { type: 'HD_IMAGE_DUAL_UPLOAD', parent: parent.key }
			},
			genOpts
		)
		return { parent, hd }
	}

	const sendHDVideo = async (
		jid: string,
		video: WAMediaUpload,
		hdVideo?: WAMediaUpload,
		options?: { caption?: string } & MiscMessageGenerationOptions
	) => {
		const { caption, ...genOpts } = options ?? {}
		const parent = await sock.sendMessage(jid, { video, caption }, genOpts)
		if (!parent) return { parent, hd: undefined }
		const hd = await sock.sendMessage(
			jid,
			{
				video: hdVideo ?? video,
				association: { type: 'HD_VIDEO_DUAL_UPLOAD', parent: parent.key }
			},
			genOpts
		)
		return { parent, hd }
	}

	const sendImagePoll = async (
		jid: string,
		opts: { name: string; options: Array<{ name: string; image: WAMediaUpload | string }>; selectableCount?: number },
		genOpts?: MiscMessageGenerationOptions
	) => {
		const buffers = await Promise.all(opts.options.map(o => resolveMediaToBuffer(o.image)))
		const hashes = buffers.map(buf => sha256(buf))
		const pollMsg = await sock.sendMessage(
			jid,
			{
				poll: {
					name: opts.name,
					values: opts.options.map(o => o.name),
					selectableCount: opts.selectableCount ?? 1,
					contentType: 'IMAGE',
					optionImageHashes: hashes
				}
			},
			genOpts
		)

		const optionMessages: Array<WAMessage | undefined> = []
		if (pollMsg) {
			for (let i = 0; i < opts.options.length; i++) {
				const sent = await sock.sendMessage(
					jid,
					{
						image: buffers[i]!,
						caption: opts.options[i]!.name,
						association: { type: 'MEDIA_POLL', parent: pollMsg.key }
					},
					genOpts
				)
				optionMessages.push(sent)
			}
		}

		return { poll: pollMsg, optionMessages }
	}

	const sendStickerWithExif = async (
		jid: string,
		media: WAMediaUpload | string,
		metadata?: StickerExifMetadata & { isVideo?: boolean; isAnimated?: boolean; sound?: WAMediaUpload },
		options?: MiscMessageGenerationOptions
	) => {
		const webp = await mediaToWebpSticker(media, metadata)
		return sock.sendMessage(
			jid,
			{
				sticker: webp,
				isAnimated: metadata?.isAnimated ?? metadata?.isVideo,
				sound: metadata?.sound
			},
			options
		)
	}

	const sendViewOnce = (
		jid: string,
		media:
			| { image: WAMediaUpload; caption?: string }
			| { video: WAMediaUpload; caption?: string; ptv?: boolean }
			| { audio: WAMediaUpload; ptt?: boolean },
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(jid, { ...media, viewOnce: true } as AnyMessageContent, options)

	const sendVoiceNote = (
		jid: string,
		audio: WAMediaUpload,
		options?: { seconds?: number; mimetype?: string } & MiscMessageGenerationOptions
	) => {
		const { seconds, mimetype, ...genOpts } = options ?? {}
		return sock.sendMessage(jid, { audio, ptt: true, seconds, mimetype: mimetype ?? 'audio/ogg; codecs=opus' }, genOpts)
	}

	const sendContact = (
		jid: string,
		contacts: VCardContactInput | VCardContactInput[],
		options?: { displayName?: string } & MiscMessageGenerationOptions
	) => {
		const { displayName, ...genOpts } = options ?? {}
		const list = Array.isArray(contacts) ? contacts : [contacts]
		return sock.sendMessage(
			jid,
			{
				contacts: {
					displayName: displayName ?? list[0]?.fullName,
					contacts: list.map(c => ({
						displayName: c.fullName,
						vcard: buildVCard(c)
					}))
				}
			},
			genOpts
		)
	}

	const sendLiveLocation = (jid: string, liveLocation: LiveLocationOptions, options?: MiscMessageGenerationOptions) =>
		sock.sendMessage(jid, { liveLocation }, options)

	const sendRequestPayment = (
		jid: string,
		requestPayment: RequestPaymentOptions,
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(jid, { requestPayment }, options)

	const sendPaymentInvite = (
		jid: string,
		paymentInvite: PaymentInviteOptions,
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(jid, { paymentInvite }, options)

	const sendOrder = (jid: string, order: OrderMessageOptions, options?: MiscMessageGenerationOptions) =>
		sock.sendMessage(jid, { order }, options)

	const sendPollResult = (
		jid: string,
		pollResult: PollResultSnapshotOptions,
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(jid, { pollResult }, options)

	const sendScheduledCall = (
		jid: string,
		scheduledCall: ScheduledCallOptions,
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(jid, { scheduledCall }, options)

	const sendNewsletterInvite = (
		jid: string,
		newsletterInvite: NewsletterInviteOptions,
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(jid, { newsletterInvite }, options)

	// ---- Status Mention & Group Status ----

	const sendStatusMention = async (
		targets: string[],
		content: AnyMessageContent,
		options?: MiscMessageGenerationOptions
	) => {
		const audience = new Set<string>(options?.statusJidList ?? [])
		if (sock.user?.id) {
			audience.add(jidNormalizedUser(sock.user.id))
		}

		for (const target of targets) {
			if (isJidGroup(target)) {
				try {
					const meta = await sock.groupMetadata(target)
					for (const p of meta.participants) {
						audience.add(p.id)
					}
				} catch {
					// ignore if metadata fetch fails
				}
			} else {
				audience.add(target)
			}
		}

		return sock.sendMessage('status@broadcast', content, {
			...options,
			statusJidList: Array.from(audience),
			statusMentions: targets
		})
	}

	const sendGroupStatus = (
		groupJid: string,
		content: AnyMessageContent,
		options?: MiscMessageGenerationOptions
	) => sock.sendMessage(groupJid, content, { ...options, groupStatus: true })

	// Channel status ("status saluran"): a status post published as the
	// channel itself. On the wire this is a <status> stanza addressed to
	// the @newsletter JID carrying a plaintext message with a
	// NEWSLETTER_STATUS attribution; the server acks with class="status".
	// The account must be a channel admin and the channel needs the
	// CHANNEL_STATUS_PRODUCER capability, otherwise the server acks
	// without a server_id and stores nothing.
	const sendChannelStatus = async (
		channelJid: string,
		content: AnyMessageContent,
		options?: MiscMessageGenerationOptions
	) => {
		let mediaHandle: string | undefined
		const upload = async (...args: Parameters<typeof sock.waUploadToServer>) => {
			const result = await sock.waUploadToServer(...args)
			if (args[1]?.newsletter) {
				mediaHandle = result?.handle ?? mediaHandle
			}
			return result
		}
		const attributed = {
			...content,
			contextInfo: {
				statusAttributions: [{ type: proto.StatusAttribution?.Type?.NEWSLETTER_STATUS ?? 9 }],
				featureEligibilities: { canBeReshared: true },
				...('contextInfo' in content ? content.contextInfo : undefined)
			}
		} as AnyMessageContent
		const inner = await generateWAMessageContent(attributed, {
			upload,
			userJid: sock.user?.id || '',
			jid: channelJid,
			...options
		})
		const mediaType = inner.imageMessage
			? 'image'
			: inner.videoMessage
				? inner.videoMessage.gifPlayback
					? 'gif'
					: 'video'
				: inner.audioMessage
					? 'audio'
					: undefined
		const messageId = generateMessageIDV2(sock.user?.id)
		const ackPromise = sock.waitForMessage(messageId, 20_000)
		await sock.sendNode({
			tag: 'status',
			attrs: {
				to: channelJid,
				id: messageId,
				type: mediaType ? 'media' : 'text',
				...(mediaType && mediaHandle ? { media_id: mediaHandle } : {})
			},
			content: [
				{
					tag: 'plaintext',
					attrs: mediaType ? { mediatype: mediaType } : {},
					content: encodeNewsletterMessage(inner)
				}
			]
		})
		const ack = await ackPromise
		if (ack?.attrs?.error) {
			throw new Boom(`Channel status rejected by server (${ack.attrs.error})`, {
				statusCode: Number(ack.attrs.error) || 400,
				data: ack
			})
		}
		return { key: { remoteJid: channelJid, fromMe: true, id: messageId }, ack }
	}

	// ---- Group, Presence & LID/PN Helpers ----

	const getGroupAdmins = async (groupJid: string): Promise<string[]> => {
		const meta = await sock.groupMetadata(groupJid)
		return meta.participants.filter(p => p.admin === 'admin' || p.admin === 'superadmin').map(p => p.id)
	}

	const isGroupAdmin = async (groupJid: string, userJid: string): Promise<boolean> => {
		const admins = await getGroupAdmins(groupJid)
		const norm = jidNormalizedUser(userJid)
		return admins.some(a => jidNormalizedUser(a) === norm)
	}

	const hidetag = async (groupJid: string, text: string, options?: MiscMessageGenerationOptions) => {
		const meta = await sock.groupMetadata(groupJid)
		const mentions = meta.participants.map(p => p.id)
		return sock.sendMessage(groupJid, { text, mentions }, options)
	}

	const tagAll = async (groupJid: string, headerText = '📢 *TAG ALL*', options?: MiscMessageGenerationOptions) => {
		const meta = await sock.groupMetadata(groupJid)
		const mentions = meta.participants.map(p => p.id)
		const list = mentions.map((m, i) => `${i + 1}. @${m.split('@')[0]}`).join('\n')
		return sock.sendMessage(groupJid, { text: `${headerText}\n\n${list}`, mentions }, options)
	}

	const sendTyping = async (jid: string, durationMs = 1200) => {
		await sock.sendPresenceUpdate('composing', jid)
		if (durationMs > 0) {
			await new Promise(resolve => setTimeout(resolve, durationMs))
			await sock.sendPresenceUpdate('paused', jid)
		}
	}

	const sendRecording = async (jid: string, durationMs = 1500) => {
		await sock.sendPresenceUpdate('recording', jid)
		if (durationMs > 0) {
			await new Promise(resolve => setTimeout(resolve, durationMs))
			await sock.sendPresenceUpdate('paused', jid)
		}
	}

	const resolveLid = (pnJid: string) => sock.signalRepository.lidMapping.getLIDForPN(pnJid)
	const resolvePn = (lidJid: string) => sock.signalRepository.lidMapping.getPNForLID(lidJid)

	// ---- Bot Automation & LilyBails Namespace ----

	const requestLilyPairingCode = async (phoneNumber: string, customCode?: string) => {
		const code = await sock.requestPairingCode(phoneNumber, customCode ?? config.defaultPairingCode ?? DEFAULT_PAIRING_CODE)
		return {
			code,
			formatted: formatPairingCode(code)
		}
	}

	const enableAntiCall = (opts: AntiCallOptions = {}) => {
		const listener = async (calls: Array<{ id: string; from: string; status: string; isVideo?: boolean }>) => {
			for (const call of calls) {
				if (call.status !== 'offer') continue
				try {
					await sock.rejectCall(call.id, call.from)
					if (opts.rejectMessage) {
						await sock.sendMessage(call.from, { text: opts.rejectMessage })
					}

					if (opts.blockCaller) {
						await sock.updateBlockStatus(call.from, 'block')
					}

					await opts.onReject?.({ id: call.id, from: call.from, isVideo: call.isVideo })
				} catch {
					// ignore call rejection errors
				}
			}
		}

		sock.ev.on('call', listener as any)
		return () => sock.ev.off('call', listener as any)
	}

	const enableAutoRead = (opts: AutoReadOptions = { readMessages: true, readStatus: true }) => {
		const listener = async ({ messages, type }: { messages: WAMessage[]; type: string }) => {
			if (type !== 'notify') return
			for (const msg of messages) {
				if (msg.key.fromMe) continue
				const remote = msg.key.remoteJid
				if (!remote) continue
				try {
					if (remote === 'status@broadcast') {
						if (opts.readStatus) {
							await sock.readMessages([msg.key])
							if (opts.reactStatusEmoji) {
								const emojis = Array.isArray(opts.reactStatusEmoji) ? opts.reactStatusEmoji : [opts.reactStatusEmoji]
								const emoji = emojis[Math.floor(Math.random() * emojis.length)]!
								await sock.sendMessage(
									'status@broadcast',
									{ react: { text: emoji, key: msg.key } },
									{ statusJidList: msg.key.participant ? [msg.key.participant] : undefined }
								)
							}
						}
					} else if (opts.readMessages) {
						await sock.readMessages([msg.key])
					}
				} catch {
					// ignore read/status errors
				}
			}
		}

		sock.ev.on('messages.upsert', listener)
		return () => sock.ev.off('messages.upsert', listener)
	}

	const enableAntiDelete = (opts: AntiDeleteOptions) => {
		const max = opts.maxCachedMessages ?? 500
		const cache = new Map<string, WAMessage>()
		const listener = async ({ messages }: { messages: WAMessage[] }) => {
			for (const msg of messages) {
				const protoMsg = msg.message?.protocolMessage
				if (protoMsg?.type === proto.Message.ProtocolMessage.Type.REVOKE && protoMsg.key?.id) {
					const original = cache.get(protoMsg.key.id)
					if (original) {
						await opts.onDelete(original, msg)
					}

					continue
				}

				if (msg.key.id && msg.message) {
					cache.set(msg.key.id, msg)
					if (cache.size > max) {
						const oldestKey = cache.keys().next().value
						if (oldestKey) cache.delete(oldestKey)
					}
				}
			}
		}

		sock.ev.on('messages.upsert', listener)
		return () => sock.ev.off('messages.upsert', listener)
	}

	const createWebGameServer = (opts?: Omit<LilyWebGameServerOptions, 'sock'>) => {
		const srv = new LilyWebGameServer({ ...opts, sock })
		if (opts?.publicUrl) {
			gameEngine.setWebArcadeUrl(opts.publicUrl)
		}

		return srv
	}

	const lily = {
		name: LILYBAILS_NAME,
		version: LILYBAILS_VERSION,
		defaultPairingCode: config.defaultPairingCode ?? DEFAULT_PAIRING_CODE,
		game: gameEngine,
		enableGames: () => gameEngine.attachToSocket(sock),
		createWebGameServer,
		enableAntiCall,
		enableAutoRead,
		enableAntiDelete,
		requestLilyPairingCode
	}

	return {
		...sock,
		lily,
		// Interactive / Rich / Mod Messaging
		sendButtons,
		sendInteractive,
		sendList,
		sendCarousel,
		sendWebViewButton,
		sendFlow,
		sendCopyButton,
		sendUrlButton,
		sendRichResponse,
		sendHtmlApp,
		sendSpoiler,
		sendAI,
		// Live Photo & Advanced Media
		sendLivePhoto,
		sendPtv,
		sendGif,
		sendAlbum,
		sendHDImage,
		sendHDVideo,
		sendImagePoll,
		sendStickerWithExif,
		sendViewOnce,
		sendVoiceNote,
		sendContact,
		sendLiveLocation,
		sendRequestPayment,
		sendPaymentInvite,
		sendOrder,
		sendPollResult,
		sendScheduledCall,
		sendNewsletterInvite,
		// Status & Group helpers
		sendStatusMention,
		sendGroupStatus,
		sendChannelStatus,
		getGroupAdmins,
		isGroupAdmin,
		hidetag,
		tagAll,
		sendTyping,
		sendRecording,
		resolveLid,
		resolvePn,
		serializeMessage: (msg: WAMessage, opts?: SerializeOptions) => serializeMessage(sock, msg, opts)
	}
}
