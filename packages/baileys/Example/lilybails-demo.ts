import P from 'pino'
import readline from 'readline'
import {
	createFakeQuoted,
	DEFAULT_PAIRING_CODE,
	formatPairingCode,
	LILYBAILS_NAME,
	LILYBAILS_VERSION,
	readViewOnce,
	startLilySocket
} from '../src'

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const ask = (q: string) => new Promise<string>(resolve => rl.question(q, resolve))

const logger = P({ level: process.env.LILY_LOG_LEVEL ?? 'silent' })

const main = async () => {
	console.log('====================================================')
	console.log(`🐱  ${LILYBAILS_NAME.toUpperCase()} v${LILYBAILS_VERSION} — SUPER MOD BAILEYS`)
	console.log(`🔑  Kode Perangkat Tertaut Default: ${formatPairingCode(DEFAULT_PAIRING_CODE)}`)
	console.log('====================================================\n')

	let phoneNumber = process.env.WA_PHONE
	if (!phoneNumber) {
		phoneNumber = (await ask('📱 Masukkan nomor WhatsApp (contoh: 6281234567890, kosongkan jika sudah login): ')).trim()
	}

	rl.close()

	const webGamePort = Number(process.env.WEBGAME_PORT ?? 3737)
	const publicWebUrl = process.env.WEBGAME_PUBLIC_URL

	const sock = await startLilySocket({
		authPath: './lilybails_session',
		authType: 'multifile',
		phoneNumber: phoneNumber || undefined,
		pairingCode: DEFAULT_PAIRING_CODE, // LILYMIAW -> LILY-MIAW
		enableGames: true,
		socketConfig: { logger },
		onPairingCode: (_code, formatted) => {
			console.log('\n╔════════════════════════════════════════════════╗')
			console.log(`║  🔑 KODE PAIRING WA:   ${formatted}               ║`)
			console.log('║  Buka WA -> Perangkat Tertaut -> Tautkan       ║')
			console.log('║  dengan nomor telepon -> Masukkan kode di atas ║')
			console.log('╚════════════════════════════════════════════════╝\n')
		},
		onReady: async s => {
			// Start embedded HTML5 WebView Game Server
			const webServer = s.lily.createWebGameServer({
				port: webGamePort,
				publicUrl: publicWebUrl
			})
			try {
				const started = await webServer.start()
				s.lily.game.setWebArcadeUrl(started.url)
				console.log(`🌐 HTML5 WebView Arcade Server aktif di: ${started.url}`)
			} catch {
				// Port may already be in use on reconnect
			}

			// Optional: Anti-Call & Auto-Read Status
			s.lily.enableAntiCall({
				rejectMessage: '🚫 Maaf, LilyBails bot tidak menerima panggilan suara/video.'
			})
			s.lily.enableAutoRead({ readMessages: false, readStatus: true })

			s.ev.on('connection.update', ({ connection }) => {
				if (connection === 'open') {
					console.log(`✅ Terhubung ke WhatsApp sebagai ${s.user?.name || s.user?.id}!`)
					console.log('💬 Kirim ".menu" atau ".game" di WhatsApp untuk mencoba semua fitur!')
				}
			})

			s.ev.on('messages.upsert', async ({ messages, type }) => {
				if (type !== 'notify') return
				for (const rawMsg of messages) {
					if (!rawMsg.message || rawMsg.key.fromMe) continue

					const m = s.serializeMessage(rawMsg)
					if (!m.command) continue

					const cmd = m.command
					const fakeVerified = createFakeQuoted.verifiedWhatsApp('LilyBails Official ✨')

					try {
						switch (cmd) {
							case 'menu':
							case 'help': {
								await s.sendInteractive(
									m.chat,
									{
										header: { title: '🐱 LILYBAILS SUPER MENU', subtitle: `v${LILYBAILS_VERSION}` },
										body:
											`Halo *${m.pushName || 'Kak'}*! 👋\n\n` +
											`Semua fitur mod Baileys lengkap ada di sini:\n` +
											`🎮 *Game Klik di WA:* .game, .ttt, .bom, .quiz, .suit, .bj, .rpg, .slot, .tebak, .webgame\n` +
											`📸 *Media & Live Photo:* .livephoto (reply video), .livejpeg (reply video), .ptv (reply video), .sticker, .rvo\n` +
											`✨ *Rich & Interactive:* .carousel, .rich, .spoiler <teks>, .poll, .event, .pay, .copy\n` +
											`👥 *Grup & Status:* .tagall, .hidetag <teks>, .swtag <teks>`,
										footer: `Pairing Code: ${formatPairingCode(DEFAULT_PAIRING_CODE)}`,
										nativeFlow: {
											buttons: [
												{
													type: 'single_select',
													title: '📋 Pilih Fitur Cepat',
													sections: [
														{
															title: '🎮 Game Interaktif (Klik Langsung)',
															rows: [
																{ id: 'lilygame:menu:open', title: '🎮 Buka Game Arcade', description: '8 game klik + HTML5 WebView' },
																{ id: 'lilygame:menu:start_tictactoe', title: '❌ Tic-Tac-Toe 3×3', description: 'Klik kotak langsung di WA' },
																{ id: 'lilygame:menu:start_minesweeper', title: '💣 Minesweeper Bom Klik', description: 'Buka kotak aman tanpa kena bom' },
																{ id: 'lilygame:menu:start_rpg', title: '⚔️ Lily Dungeon RPG', description: 'Lawan monster & level up' },
																{ id: 'lilygame:menu:start_quiz', title: '🧠 Quiz Trivia', description: 'Jawab soal A/B/C/D' }
															]
														}
													]
												}
											]
										}
									},
									{ quoted: fakeVerified }
								)
								break
							}

							case 'game':
							case 'arcade':
								await s.lily.game.sendArcadeMenu(s, m.chat)
								break

							case 'ttt':
							case 'tictactoe':
								await s.lily.game.startGame(s, m.chat, 'tictactoe', m.sender)
								break

							case 'bom':
							case 'minesweeper':
								await s.lily.game.startGame(s, m.chat, 'minesweeper', m.sender)
								break

							case 'quiz':
								await s.lily.game.startGame(s, m.chat, 'quiz', m.sender)
								break

							case 'suit':
							case 'rps':
								await s.lily.game.startGame(s, m.chat, 'rps', m.sender)
								break

							case 'bj':
							case 'blackjack':
								await s.lily.game.startGame(s, m.chat, 'blackjack', m.sender)
								break

							case 'rpg':
								await s.lily.game.startGame(s, m.chat, 'rpg', m.sender)
								break

							case 'slot':
								await s.lily.game.startGame(s, m.chat, 'slot', m.sender)
								break

							case 'tebak':
							case 'guess':
								await s.lily.game.startGame(s, m.chat, 'guess', m.sender)
								break

							case 'webgame':
								await webServer.sendWebGameButton(s, m.chat, 'hub', {
									playerName: m.pushName || 'Player'
								})
								break

							// Video -> Live Photo (Native WA Motion Photo)
							case 'livephoto':
							case 'fotolive':
							case 'livejpeg': {
								const isVideo = m.type === 'videoMessage' || m.quoted?.type === 'videoMessage'
								if (!isVideo) {
									await m.reply('📹 Reply atau kirim sebuah *video* dengan caption `.livephoto` (Native WA Live Photo) atau `.livejpeg` (Motion Photo JPEG)!')
									break
								}

								await m.react('⏳')
								const videoBuf = m.type === 'videoMessage' ? await m.download() : await m.quoted!.download()
								await s.sendLivePhoto(
									m.chat,
									{
										video: videoBuf,
										mode: cmd === 'livejpeg' ? 'motion_jpeg' : 'native',
										caption: m.text || '📸 Live Photo by LilyBails ✨'
									},
									{ quoted: rawMsg }
								)
								await m.react('✅')
								break
							}

							case 'ptv': {
								const isVideo = m.type === 'videoMessage' || m.quoted?.type === 'videoMessage'
								if (!isVideo) {
									await m.reply('📹 Reply atau kirim video dengan caption `.ptv`!')
									break
								}

								const videoBuf = m.type === 'videoMessage' ? await m.download() : await m.quoted!.download()
								await s.sendPtv(m.chat, videoBuf, { quoted: rawMsg })
								break
							}

							case 'sticker':
							case 's': {
								const targetType = m.isMedia ? m.type : m.quoted?.type
								if (targetType !== 'imageMessage' && targetType !== 'videoMessage' && targetType !== 'stickerMessage') {
									await m.reply('🖼️ Reply atau kirim foto/video dengan `.sticker`!')
									break
								}

								const buf = m.isMedia ? await m.download() : await m.quoted!.download()
								await s.sendStickerWithExif(
									m.chat,
									buf,
									{
										packname: m.args[0] || 'LilyBails Pack',
										author: m.args[1] || 'LilyMiaw ✨',
										isVideo: targetType === 'videoMessage'
									},
									{ quoted: rawMsg }
								)
								break
							}

							case 'rvo': {
								const vo = readViewOnce(rawMsg, s)
								if (!vo.isViewOnce) {
									await m.reply('👁️ Reply pesan View-Once (sekali lihat) dengan `.rvo`!')
									break
								}

								const buf = await vo.download()
								if (vo.mediaType === 'imageMessage') {
									await s.sendMessage(m.chat, { image: buf, caption: vo.caption ?? '🔓 View-Once dibuka oleh LilyBails' }, { quoted: rawMsg })
								} else if (vo.mediaType === 'videoMessage' || vo.mediaType === 'ptvMessage') {
									await s.sendMessage(m.chat, { video: buf, caption: vo.caption ?? '🔓 View-Once dibuka oleh LilyBails' }, { quoted: rawMsg })
								} else if (vo.mediaType === 'audioMessage') {
									await s.sendVoiceNote(m.chat, buf, { quoted: rawMsg })
								}

								break
							}

							case 'rich': {
								await s.sendRichResponse(
									m.chat,
									[
										{ type: 'text', text: '✨ *LilyBails AI Rich Response Demo*' },
										{
											type: 'table',
											title: 'Perbandingan Fitur LilyBails',
											headers: ['Fitur', 'Status'],
											rows: [
												['Clickable In-WA Games', '✅ 8 Game + HTML5'],
												['Video to Live Photo', '✅ Native + Motion JPEG'],
												['Pairing Code Default', '✅ LILY-MIAW']
											]
										},
										{
											type: 'code',
											language: 'typescript',
											code: `await sock.sendLivePhoto(jid, { video: buf, mode: 'native' })`
										}
									],
									{ quoted: rawMsg }
								)
								break
							}

							case 'spoiler': {
								await s.sendSpoiler(m.chat, m.text || 'Rahasia LilyBails Miaw! 🐱✨', { quoted: rawMsg })
								break
							}

							case 'copy': {
								await s.sendCopyButton(
									m.chat,
									'Klik tombol di bawah untuk menyalin kode pairing *LilyBails*!',
									'📋 Salin LILYMIAW',
									DEFAULT_PAIRING_CODE,
									{ title: '🔑 Copy Button Demo', footer: 'LilyBails ✨', quoted: rawMsg }
								)
								break
							}

							case 'poll': {
								await s.sendMessage(
									m.chat,
									{
										poll: {
											name: m.text || 'Game apa favorit kamu di LilyBails?',
											values: ['❌ Tic-Tac-Toe', '💣 Minesweeper', '⚔️ Dungeon RPG', '🌐 HTML5 Arcade'],
											selectableCount: 1
										}
									},
									{ quoted: rawMsg }
								)
								break
							}

							case 'event': {
								await s.sendMessage(
									m.chat,
									{
										event: {
											name: m.text || 'Turnamen Game LilyBails 🎮',
											description: 'Mabar game interaktif langsung di grup WhatsApp!',
											startDate: new Date(Date.now() + 3600_000),
											extraGuestsAllowed: true
										}
									},
									{ quoted: rawMsg }
								)
								break
							}

							case 'pay': {
								await s.sendRequestPayment(
									m.chat,
									{
										amount: 50_000,
										currency: 'IDR',
										note: m.text || 'Traktir kopi untuk LilyBails ☕✨',
										requestFrom: m.sender
									},
									{ quoted: rawMsg }
								)
								break
							}

							case 'tagall': {
								if (!m.isGroup) {
									await m.reply('⚠️ Command ini hanya untuk grup!')
									break
								}

								await s.tagAll(m.chat, m.text || '📢 *Panggilan Grup LilyBails!*', { quoted: rawMsg })
								break
							}

							case 'hidetag': {
								if (!m.isGroup) {
									await m.reply('⚠️ Command ini hanya untuk grup!')
									break
								}

								await s.hidetag(m.chat, m.text || 'Halo semuanya! 👋', { quoted: rawMsg })
								break
							}

							case 'swtag': {
								await s.sendStatusMention([m.chat], {
									text: m.text || '✨ Status Mention dari LilyBails!'
								})
								await m.reply('✅ Status Mention terkirim!')
								break
							}
						}
					} catch (err: any) {
						await m.reply(`❌ Error: ${err?.message ?? String(err)}`)
					}
				}
			})
		}
	})

	return sock
}

void main()
