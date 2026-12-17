import { jest } from '@jest/globals'
import {
	Browsers,
	buildBotBizNode,
	buildHtmlAppMessage,
	buildMotionPhotoJpeg,
	buildNativeFlowButton,
	buildVCard,
	checkHtmlApp,
	createFakeQuoted,
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_PAIRING_CODE,
	extractVideoFromMotionPhoto,
	formatPairingCode,
	generateWAMessageContent,
	getBizNodeForMessage,
	isMotionPhotoJpeg,
	LILYBAILS_NAME,
	LilyGameEngine,
	LilyWebGameServer,
	lockHeight,
	normalizeMessageContent,
	proto,
	readStickerExif,
	readViewOnce,
	sendHtmlApp,
	serializeMessage,
	videoToLivePhoto,
	type WAMessage,
	writeStickerExif
} from '../../index'

const dummyUpload = async () => ({ mediaUrl: 'https://mmg.whatsapp.net/test', directPath: '/test' })

// Minimal valid 1x1 JPEG
const SAMPLE_JPEG = Buffer.from(
	'/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
	'base64'
)

// Minimal valid 1x1 VP8L WebP
const SAMPLE_WEBP = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', 'base64')

describe('LilyBails Mod Suite', () => {
	describe('Branding & LILYMIAW Pairing Code', () => {
		it('configures lilybails identity and default LILYMIAW pairing code', () => {
			expect(LILYBAILS_NAME).toBe('lilybails')
			expect(DEFAULT_PAIRING_CODE).toBe('LILYMIAW')
			expect(DEFAULT_CONNECTION_CONFIG.defaultPairingCode).toBe('LILYMIAW')
			expect(DEFAULT_CONNECTION_CONFIG.browser[0]).toBe('LilyBails')
			expect(Browsers.lilybails('Chrome')[0]).toBe('LilyBails')
			expect(formatPairingCode('LILYMIAW')).toBe('LILY-MIAW')
			expect(formatPairingCode('lily-miaw')).toBe('LILY-MIAW')
		})
	})

	describe('Interactive, WebView, Flows & Rich Messages', () => {
		it('builds open_webview, flow (galaxy_message), review_and_pay, and cta_reminder native flow buttons', () => {
			const webview = buildNativeFlowButton({
				type: 'open_webview',
				title: 'Play Game',
				url: 'https://arcade.lilybails.dev/play/lily-jump',
				presentation: 'full'
			})
			expect(webview.name).toBe('open_webview')
			expect(JSON.parse(webview.buttonParamsJson!)).toMatchObject({
				title: 'Play Game',
				link: { in_app_webview: true, url: 'https://arcade.lilybails.dev/play/lily-jump' },
				webview_presentation: 'full'
			})

			const flow = buildNativeFlowButton({
				type: 'flow',
				text: 'Buka Form',
				flowId: '123456',
				screen: 'WELCOME'
			})
			expect(flow.name).toBe('galaxy_message')
			expect(JSON.parse(flow.buttonParamsJson!)).toMatchObject({
				flow_id: '123456',
				flow_cta: 'Buka Form',
				flow_action_payload: { screen: 'WELCOME' }
			})

			const pay = buildNativeFlowButton({
				type: 'review_and_pay',
				referenceId: 'ORD-1',
				currency: 'IDR',
				totalAmount: 50000,
				items: [{ name: 'VIP Pack', amount: 50000, quantity: 1 }]
			})
			expect(pay.name).toBe('review_and_pay')
			expect(JSON.parse(pay.buttonParamsJson!).reference_id).toBe('ORD-1')

			const biz = getBizNodeForMessage({
				interactiveMessage: { nativeFlowMessage: { buttons: [webview], messageVersion: 1 } }
			})
			expect(biz?.tag).toBe('biz')
			expect(buildBotBizNode()).toEqual({ tag: 'bot', attrs: { biz_bot: '1' } })
		})

		it('generates richResponse, requestPayment, paymentInvite, liveLocation, pollResult, scheduledCall, order, spoiler, and mod shorthands', async () => {
			const rich = await generateWAMessageContent(
				{
					richResponse: {
						sections: [
							{ type: 'text', text: 'Hello' },
							{ type: 'table', title: 'Scores', headers: ['Name', 'Pts'], rows: [['Lily', '100']] },
							{ type: 'code', language: 'ts', code: 'const x = 1' },
							{ type: 'latex', text: 'E = mc^2' },
							{ type: 'map', latitude: -6.2, longitude: 106.8, title: 'Jakarta' }
						]
					}
				},
				{ upload: dummyUpload }
			)
			expect(rich.richResponseMessage?.submessages?.length).toBe(5)

			const payment = await generateWAMessageContent(
				{ requestPayment: { amount: 25000, currency: 'IDR', note: 'Coffee' } },
				{ upload: dummyUpload }
			)
			expect(payment.requestPaymentMessage?.amount1000).toBe(25_000_000)

			const invite = await generateWAMessageContent(
				{ paymentInvite: { serviceType: 'PIX' } },
				{ upload: dummyUpload }
			)
			expect(invite.paymentInviteMessage?.serviceType).toBe(proto.Message.PaymentInviteMessage.ServiceType.PIX)

			const liveLoc = await generateWAMessageContent(
				{ liveLocation: { degreesLatitude: -6.2, degreesLongitude: 106.8, caption: 'Live!' } },
				{ upload: dummyUpload }
			)
			expect(liveLoc.liveLocationMessage?.degreesLatitude).toBe(-6.2)

			const pollRes = await generateWAMessageContent(
				{ pollResult: { name: 'Vote', votes: [{ optionName: 'A', optionVoteCount: 5 }] } },
				{ upload: dummyUpload }
			)
			expect(pollRes.pollResultSnapshotMessage?.pollVotes?.[0]?.optionVoteCount).toBe(5)

			const schedCall = await generateWAMessageContent(
				{ scheduledCall: { title: 'Meeting', callType: 'VIDEO' } },
				{ upload: dummyUpload }
			)
			expect(schedCall.scheduledCallCreationMessage?.callType).toBe(
				proto.Message.ScheduledCallCreationMessage.CallType.VIDEO
			)

			const order = await generateWAMessageContent(
				{ order: { orderId: 'ORD-99', itemCount: 2, orderTitle: 'Lily Shop' } },
				{ upload: dummyUpload }
			)
			expect(order.orderMessage?.orderId).toBe('ORD-99')

			const spoiler = await generateWAMessageContent(
				{ text: 'Secret text', spoiler: true },
				{ upload: dummyUpload }
			)
			expect(spoiler.spoilerMessage?.message?.extendedTextMessage?.text).toBe('Secret text')
			expect(normalizeMessageContent(spoiler)?.extendedTextMessage?.text).toBe('Secret text')

			// Legacy mod shorthands
			const shorthandInteractive = await generateWAMessageContent(
				{
					text: 'Klik tombol',
					footer: 'LilyBails',
					interactiveButtons: [{ type: 'quick_reply', id: 'ok', text: 'OK' }]
				},
				{ upload: dummyUpload }
			)
			expect(shorthandInteractive.interactiveMessage?.nativeFlowMessage?.buttons?.length).toBe(1)

			const shorthandButtons = await generateWAMessageContent(
				{ text: 'Pilih', buttons: [{ id: 'a', text: 'A' }] },
				{ upload: dummyUpload }
			)
			expect(shorthandButtons.buttonsMessage?.buttons?.length).toBe(1)

			const shorthandList = await generateWAMessageContent(
				{ text: 'Daftar', buttonText: 'Buka', sections: [{ title: 'Sec', rows: [{ id: '1', title: 'Row 1' }] }] },
				{ upload: dummyUpload }
			)
			expect(shorthandList.listMessage?.sections?.length).toBe(1)
		})
	})

	describe('Video-to-Live-Photo (Motion Photo Engine)', () => {
		it('builds a standards-compliant Google Motion Photo JPEG and extracts the MP4 back out', async () => {
			const fakeMp4 = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom00000000mp42')])
			const motionJpeg = buildMotionPhotoJpeg(SAMPLE_JPEG, fakeMp4, 500_000)

			expect(isMotionPhotoJpeg(motionJpeg)).toBe(true)
			expect(isMotionPhotoJpeg(SAMPLE_JPEG)).toBe(false)

			const extracted = extractVideoFromMotionPhoto(motionJpeg)
			expect(extracted).toEqual(fakeMp4)

			const result = await videoToLivePhoto({
				video: fakeMp4,
				coverImage: SAMPLE_JPEG,
				presentationOffsetMs: 250
			})
			expect(result.presentationOffsetMs).toBe(250)
			expect(isMotionPhotoJpeg(result.motionPhotoJpeg)).toBe(true)
			expect(extractVideoFromMotionPhoto(result.motionPhotoJpeg)).toEqual(fakeMp4)
		})
	})

	describe('Pure-TS Sticker EXIF Injector', () => {
		it('injects and reads back WhatsApp sticker pack metadata on WebP buffers', () => {
			const tagged = writeStickerExif(SAMPLE_WEBP, {
				packname: 'LilyBails Pack',
				author: 'LilyMiaw',
				emojis: ['🐱', '✨']
			})
			const meta = readStickerExif(tagged)
			expect(meta?.['sticker-pack-name']).toBe('LilyBails Pack')
			expect(meta?.['sticker-pack-publisher']).toBe('LilyMiaw')
			expect(meta?.emojis).toEqual(['🐱', '✨'])
		})
	})

	describe('Clickable In-WhatsApp Game Engine', () => {
		const createMockSock = () => {
			const sent: Array<{ jid: string; content: any }> = []
			const sock = {
				sendMessage: jest.fn(async (jid: string, content: any) => {
					sent.push({ jid, content })
					return { key: { id: `m_${sent.length}`, remoteJid: jid, fromMe: true } } as WAMessage
				}),
				ev: { on: jest.fn(), off: jest.fn() }
			}
			return { sock, sent }
		}

		it('launches arcade menu and handles Tic-Tac-Toe, Minesweeper, Quiz, RPS, Blackjack, RPG, Slot, Guess clicks', async () => {
			const engine = new LilyGameEngine()
			const { sock, sent } = createMockSock()
			const chat = '6281234567890@s.whatsapp.net'

			await engine.sendArcadeMenu(sock, chat)
			expect(sent.at(-1)?.content.interactive.nativeFlow.buttons[0].type).toBe('single_select')

			// Start Tic-Tac-Toe via simulated menu click
			const handledMenu = await engine.handleMessage(sock, {
				key: { remoteJid: chat, id: 'c1' },
				message: {
					interactiveResponseMessage: {
						body: { text: 'Tic-Tac-Toe' },
						nativeFlowResponseMessage: {
							name: 'single_select',
							paramsJson: JSON.stringify({ id: 'lilygame:menu:start_tictactoe' })
						}
					}
				}
			})
			expect(handledMenu).toBe(true)
			expect(sent.at(-1)?.content.interactive.nativeFlow.buttons.length).toBe(9)

			// Click cell 4 (center)
			const handledMove = await engine.handleMessage(sock, {
				key: { remoteJid: chat, id: 'c2' },
				message: {
					templateButtonReplyMessage: {
						selectedId: 'lilygame:tictactoe:move_4',
						selectedDisplayText: '⬜ 5 (B2)'
					}
				}
			})
			expect(handledMove).toBe(true)
			expect(sent.at(-1)?.content.interactive.body).toContain('❌')
			expect(sent.at(-1)?.content.interactive.body).toContain('⭕')

			// Test Quiz, RPG, Slot, Blackjack, RPS, Minesweeper, Guess start cleanly
			for (const g of ['minesweeper', 'quiz', 'rps', 'blackjack', 'rpg', 'slot', 'guess'] as const) {
				await engine.startGame(sock, chat, g, chat)
				expect(sent.at(-1)?.content.interactive.nativeFlow.buttons.length).toBeGreaterThan(0)
			}

			// Test Custom Game plugin registration
			engine.registerGame({
				id: 'custom_clicker',
				title: 'Lily Clicker',
				description: 'Klik kucing!',
				onStart: async ctx => {
					ctx.state.clicks = 0
					await ctx.sendInteractive({
						body: 'Clicks: 0',
						buttons: [{ type: 'quick_reply', id: 'lilygame:custom_clicker:tap', text: '🐱 Miaw!' }]
					})
				},
				onAction: async ctx => {
					ctx.state.clicks += 1
					await ctx.sendInteractive({
						body: `Clicks: ${ctx.state.clicks}`,
						buttons: [{ type: 'quick_reply', id: 'lilygame:custom_clicker:tap', text: '🐱 Miaw!' }]
					})
				}
			})
			await engine.startGame(sock, chat, 'custom_clicker', chat)
			await engine.handleMessage(sock, {
				key: { remoteJid: chat, id: 'c3' },
				message: { buttonsResponseMessage: { selectedButtonId: 'lilygame:custom_clicker:tap', selectedDisplayText: '🐱 Miaw!' } }
			})
			expect(sent.at(-1)?.content.interactive.body).toBe('Clicks: 1')
		})
	})

	describe('HTML5 WebView Game Server', () => {
		it('serves all 4 HTML5 games and relays submitted scores back to WhatsApp chat', async () => {
			const sent: Array<{ jid: string; content: any }> = []
			const mockSock = {
				sendMessage: jest.fn(async (jid: string, content: any) => {
					sent.push({ jid, content })
					return { key: { id: 'score1', remoteJid: jid, fromMe: true } } as WAMessage
				}),
				ev: { on: jest.fn(), off: jest.fn() }
			}

			const server = new LilyWebGameServer({ port: 0, sock: mockSock })
			const { url } = await server.start()
			try {
				for (const path of ['/', '/play/lily-jump', '/play/snake', '/play/2048', '/play/memory']) {
					const res = await fetch(`${url}${path}`)
					expect(res.status).toBe(200)
					const html = await res.text()
					expect(html).toContain('LilyBails')
				}

				const postRes = await fetch(`${url}/api/score`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						game: 'lily-jump',
						score: 42,
						chatJid: '628111@s.whatsapp.net',
						playerName: 'Yasin'
					})
				})
				expect(postRes.status).toBe(200)
				expect(sent.length).toBe(1)
				expect(sent[0]?.content.text).toContain('42')
				expect(server.getLeaderboard()[0]?.score).toBe(42)
			} finally {
				await server.stop()
			}
		})
	})

	describe('Serializer, View-Once Reader, vCard & Fake Quoted', () => {
		it('serializes messages, commands, quoted view-once, and creates fake verified quotes', () => {
			const mockSock = {
				user: { id: '6280000:1@s.whatsapp.net' },
				sendMessage: jest.fn(async () => undefined)
			}
			const msg: WAMessage = {
				key: { remoteJid: '120363000@g.us', id: 'MSG1', participant: '628999@s.whatsapp.net' },
				pushName: 'Yasin',
				message: {
					ephemeralMessage: {
						message: {
							extendedTextMessage: {
								text: '.livephoto halo dunia',
								contextInfo: {
									stanzaId: 'Q1',
									participant: '628888@s.whatsapp.net',
									quotedMessage: {
										viewOnceMessageV2: {
											message: {
												imageMessage: { caption: 'secret pic' }
											}
										}
									}
								}
							}
						}
					}
				}
			}

			const m = serializeMessage(mockSock, msg)
			expect(m.isGroup).toBe(true)
			expect(m.prefix).toBe('.')
			expect(m.command).toBe('livephoto')
			expect(m.text).toBe('halo dunia')
			expect(m.quoted?.isViewOnce).toBe(true)

			const vo = readViewOnce(msg, mockSock)
			expect(vo.isViewOnce).toBe(true)
			expect(vo.mediaType).toBe('imageMessage')
			expect(vo.caption).toBe('secret pic')

			expect(buildVCard({ fullName: 'Lily', phoneNumber: '+62 812-3456' })).toContain('waid=628123456')
			expect(createFakeQuoted.verifiedWhatsApp('Test').key.participant).toBe('0@s.whatsapp.net')
		})
	})

	describe('Inline HTML5 Bubble App (GenAIaeacdsnwHtmlPrimitive)', () => {
		it('validates HTML5 mini-apps against WhatsApp WebView sandbox rules', () => {
			const cleanHtml =
				'<!doctype html><html><body style="height:300px"><canvas id="c" width="300" height="200"></canvas><script>let r=true;document.addEventListener("visibilitychange",()=>{r=!document.hidden});function f(){if(r)requestAnimationFrame(f)}</script></body></html>'
			const okReport = checkHtmlApp(cleanHtml, { height: 300 })
			expect(okReport.ok).toBe(true)
			expect(okReport.problems).toEqual([])

			const badHtml = '<script src="https://evil.example/a.js"></script><script>localStorage.setItem("a","1");fetch("/x");requestAnimationFrame(()=>{})</script>'
			const badReport = checkHtmlApp(badHtml)
			expect(badReport.ok).toBe(false)
			expect(badReport.problems.length).toBeGreaterThanOrEqual(3)
			expect(lockHeight(360)).toContain('AndroidBridge.updateSize(360)')
		})

		it('encodes and decodes botForwardedMessage unifiedResponse HTML cleanly via protobuf and relays edit on bypassDownload', async () => {
			const chat = '6281234567890@s.whatsapp.net'
			const html = '<!doctype html><html><body><h1>Flappy</h1></body></html>'
			const built = buildHtmlAppMessage(chat, html, {
				title: 'Flappy Bird',
				label: 'Flappy Bird (HTML5)',
				height: 400,
				userJid: '62882005397687@s.whatsapp.net'
			})

			const bytes = proto.Message.encode(built.message!).finish()
			const decoded = proto.Message.decode(bytes)
			const rr = decoded.botForwardedMessage?.message?.richResponseMessage
			expect(rr?.messageType).toBe(1)
			expect(rr?.submessages?.[0]?.messageText).toBe('Flappy Bird (HTML5)')
			expect(rr?.contextInfo?.forwardOrigin).toBe(4)
			expect(rr?.contextInfo?.forwardedAiBotMessageInfo?.botJid).toBe('867051314767696@bot')
			expect(decoded.messageContextInfo?.botMetadata?.messageDisclaimerText).toBe('Flappy Bird')

			const unified = JSON.parse(Buffer.from(rr!.unifiedResponse!.data!).toString('utf-8'))
			expect(unified.sections[0].__typename).toBe('GenAIUnifiedResponseSection')
			expect(unified.sections[0].view_model.__typename).toBe('GenAISingleLayoutViewModel')
			expect(unified.sections[0].view_model.primitive.__typename).toBe('GenAIaeacdsnwHtmlPrimitive')
			expect(unified.sections[0].view_model.primitive.payload).toContain('<h1>Flappy</h1>')
			expect(unified.sections[0].view_model.primitive.payload).toContain('height:400px')

			const relayed: Array<{ jid: string; msg: proto.IMessage }> = []
			const mockSock = {
				user: { id: '62882005397687@s.whatsapp.net' },
				relayMessage: jest.fn(async (jid: string, msg: proto.IMessage) => {
					relayed.push({ jid, msg })
					return 'OK'
				})
			}

			// Default bypassDownload=true relays initial message + immediate type-14 edit
			await sendHtmlApp(mockSock, chat, html, { height: 400 })
			expect(relayed.length).toBe(2)
			expect(relayed[1]?.msg.botForwardedMessage?.message?.protocolMessage?.type).toBe(14)

			// Explicit bypassDownload=false relays single message only
			await sendHtmlApp(mockSock, chat, html, { height: 400, bypassDownload: false })
			expect(relayed.length).toBe(3)
		})
	})
})
