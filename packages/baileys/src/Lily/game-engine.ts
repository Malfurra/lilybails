import type { AnyMessageContent, NativeFlowButton, WAMessage } from '../Types'
import { getInteractiveResponse } from '../Utils/interactive-messages'

export type BuiltInGameType = 'tictactoe' | 'minesweeper' | 'quiz' | 'rps' | 'blackjack' | 'rpg' | 'slot' | 'guess'

export type GameSocketLike = {
	sendMessage: (jid: string, content: AnyMessageContent, options?: any) => Promise<WAMessage | undefined>
	ev: {
		on: (event: any, listener: (...args: any[]) => void) => void
		off: (event: any, listener: (...args: any[]) => void) => void
	}
}

export type QuizQuestion = {
	question: string
	options: [string, string, string, string]
	answerIndex: number
	category?: string
}

export type CustomGameContext = {
	chatJid: string
	senderJid: string
	action: string
	state: Record<string, any>
	sendInteractive: (opts: {
		title?: string
		subtitle?: string
		body: string
		footer?: string
		buttons: NativeFlowButton[]
	}) => Promise<WAMessage | undefined>
	endSession: () => void
}

export type CustomGameDefinition = {
	id: string
	title: string
	description: string
	emoji?: string
	onStart: (ctx: CustomGameContext) => Promise<void>
	onAction: (ctx: CustomGameContext) => Promise<void>
}

type GameSession = {
	game: string
	chatJid: string
	ownerJid: string
	opponentJid?: string
	updatedAt: number
	state: Record<string, any>
}

const PREFIX = 'lilygame'

const DEFAULT_QUIZ_BANK: QuizQuestion[] = [
	{
		category: 'Teknologi',
		question: 'Protokol enkripsi end-to-end yang digunakan oleh WhatsApp dan LilyBails adalah?',
		options: ['Signal Protocol', 'SMTP Protocol', 'FTP Secure', 'Telnet v2'],
		answerIndex: 0
	},
	{
		category: 'Geografi',
		question: 'Ibu kota negara Jepang adalah?',
		options: ['Osaka', 'Kyoto', 'Tokyo', 'Sapporo'],
		answerIndex: 2
	},
	{
		category: 'Sains',
		question: 'Planet terbesar di tata surya kita adalah?',
		options: ['Saturnus', 'Mars', 'Jupiter', 'Neptunus'],
		answerIndex: 2
	},
	{
		category: 'Coding',
		question: 'Bahasa pemrograman utama yang dikompilasi menjadi JavaScript dengan tipe statis adalah?',
		options: ['TypeScript', 'Python', 'Ruby', 'PHP'],
		answerIndex: 0
	},
	{
		category: 'Umum',
		question: 'Berapa jumlah warna utama dalam pelangi (MEJIKUHIBINIU)?',
		options: ['5 warna', '6 warna', '7 warna', '8 warna'],
		answerIndex: 2
	},
	{
		category: 'Gaming',
		question: 'Dalam permainan catur, bidak apa yang bergerak membentuk huruf "L"?',
		options: ['Benteng', 'Gajah', 'Kuda', 'Menteri'],
		answerIndex: 2
	},
	{
		category: 'Sains',
		question: 'Simbol kimia untuk unsur Emas (Gold) adalah?',
		options: ['Ag', 'Au', 'Fe', 'Gd'],
		answerIndex: 1
	},
	{
		category: 'Indonesia',
		question: 'Pulau terbesar yang seluruh wilayahnya berada di Indonesia adalah?',
		options: ['Jawa', 'Sumatra', 'Sulawesi', 'Bali'],
		answerIndex: 1
	},
	{
		category: 'Teknologi',
		question: 'Format gambar modern yang digunakan untuk stiker animasi WhatsApp adalah?',
		options: ['BMP', 'WebP', 'TIFF', 'ICO'],
		answerIndex: 1
	},
	{
		category: 'Matematika',
		question: 'Hasil dari 12 × 12 − 44 adalah?',
		options: ['90', '100', '110', '120'],
		answerIndex: 1
	}
]

const CELL_LABELS = ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3']
const NUM_EMOJI = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣']

const RPG_MONSTERS = [
	{ name: 'Slime Hijau', emoji: '🟢', maxHp: 45, atk: 8, xp: 25, gold: 40 },
	{ name: 'Goblin Pencuri', emoji: '👺', maxHp: 70, atk: 12, xp: 45, gold: 75 },
	{ name: 'Serigala Bayangan', emoji: '🐺', maxHp: 95, atk: 16, xp: 70, gold: 120 },
	{ name: 'Ksatria Kegelapan', emoji: '⚔️', maxHp: 130, atk: 21, xp: 110, gold: 200 },
	{ name: 'Naga Obsidian', emoji: '🐉', maxHp: 185, atk: 27, xp: 200, gold: 400 }
]

const SLOT_SYMBOLS = ['🍒', '🍋', '🍇', '🍉', '🔔', '💎', '7️⃣']

const makeButtonId = (game: string, action: string) => `${PREFIX}:${game}:${action}`

const parseButtonId = (id: string | undefined): { game: string; action: string } | undefined => {
	if (!id || !id.startsWith(`${PREFIX}:`)) {
		return undefined
	}

	const parts = id.split(':')
	if (parts.length < 3) {
		return undefined
	}

	return {
		game: parts[1]!,
		action: parts.slice(2).join(':')
	}
}

const hpBar = (hp: number, maxHp: number) => {
	const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)))
	const filled = Math.round(ratio * 8)
	return `${'🟩'.repeat(filled)}${'⬛'.repeat(8 - filled)} ${Math.max(0, hp)}/${maxHp}`
}

const checkTttWinner = (board: Array<'X' | 'O' | null>): 'X' | 'O' | 'DRAW' | null => {
	const lines = [
		[0, 1, 2],
		[3, 4, 5],
		[6, 7, 8],
		[0, 3, 6],
		[1, 4, 7],
		[2, 5, 8],
		[0, 4, 8],
		[2, 4, 6]
	]
	for (const [a, b, c] of lines) {
		if (board[a!] && board[a!] === board[b!] && board[a!] === board[c!]) {
			return board[a!]!
		}
	}

	if (board.every(cell => cell !== null)) {
		return 'DRAW'
	}

	return null
}

const pickTttBotMove = (board: Array<'X' | 'O' | null>): number => {
	const empty = board.map((v, i) => (v === null ? i : -1)).filter(i => i >= 0)
	if (!empty.length) return -1

	// 1. Win if possible
	for (const idx of empty) {
		const copy = [...board]
		copy[idx] = 'O'
		if (checkTttWinner(copy) === 'O') return idx
	}

	// 2. Block player win
	for (const idx of empty) {
		const copy = [...board]
		copy[idx] = 'X'
		if (checkTttWinner(copy) === 'X') return idx
	}

	// 3. Take center
	if (board[4] === null) return 4

	// 4. Take a corner
	const corners = [0, 2, 6, 8].filter(i => board[i] === null)
	if (corners.length) return corners[Math.floor(Math.random() * corners.length)]!

	return empty[Math.floor(Math.random() * empty.length)]!
}

const createDeck = () => {
	const suits = ['♠️', '♥️', '♦️', '♣️']
	const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
	const deck: Array<{ suit: string; rank: string }> = []
	for (const suit of suits) {
		for (const rank of ranks) {
			deck.push({ suit, rank })
		}
	}

	for (let i = deck.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1))
		;[deck[i], deck[j]] = [deck[j]!, deck[i]!]
	}

	return deck
}

const handValue = (cards: Array<{ suit: string; rank: string }>) => {
	let total = 0
	let aces = 0
	for (const c of cards) {
		if (c.rank === 'A') {
			aces += 1
			total += 11
		} else if (['K', 'Q', 'J'].includes(c.rank)) {
			total += 10
		} else {
			total += Number(c.rank)
		}
	}

	while (total > 21 && aces > 0) {
		total -= 10
		aces -= 1
	}

	return total
}

const formatHand = (cards: Array<{ suit: string; rank: string }>) => cards.map(c => `[${c.rank}${c.suit}]`).join(' ')

/**
 * Clickable In-WhatsApp Game Engine for LilyBails.
 *
 * Uses WhatsApp's NativeFlow interactive buttons (`quick_reply`, `single_select`, `open_webview`)
 * so players can click tiles, choices, and actions right inside WhatsApp just like an HTML web app.
 */
export class LilyGameEngine {
	private sessions = new Map<string, GameSession>()
	private customGames = new Map<string, CustomGameDefinition>()
	private quizBank: QuizQuestion[] = [...DEFAULT_QUIZ_BANK]
	private sessionTtlMs: number
	private webArcadeUrl?: string

	constructor(options?: { sessionTtlMs?: number; webArcadeUrl?: string; extraQuizQuestions?: QuizQuestion[] }) {
		this.sessionTtlMs = options?.sessionTtlMs ?? 30 * 60 * 1000
		this.webArcadeUrl = options?.webArcadeUrl
		if (options?.extraQuizQuestions?.length) {
			this.quizBank.push(...options.extraQuizQuestions)
		}
	}

	setWebArcadeUrl(url: string | undefined) {
		this.webArcadeUrl = url
	}

	addQuizQuestions(questions: QuizQuestion[]) {
		this.quizBank.push(...questions)
	}

	registerGame(definition: CustomGameDefinition) {
		this.customGames.set(definition.id, definition)
	}

	getSession(chatJid: string): GameSession | undefined {
		const session = this.sessions.get(chatJid)
		if (!session) return undefined
		if (Date.now() - session.updatedAt > this.sessionTtlMs) {
			this.sessions.delete(chatJid)
			return undefined
		}

		return session
	}

	endSession(chatJid: string) {
		this.sessions.delete(chatJid)
	}

	listGames() {
		const builtIn = [
			{ id: 'tictactoe', emoji: '❌', title: 'Tic-Tac-Toe 3×3', description: 'Klik kotak grid 3×3 lawan AI atau teman' },
			{ id: 'minesweeper', emoji: '💣', title: 'Bom Klik (Minesweeper)', description: 'Buka kotak aman 3×3 tanpa kena bom' },
			{ id: 'quiz', emoji: '🧠', title: 'Quiz Trivia Interaktif', description: 'Jawab soal A/B/C/D dengan tombol klik' },
			{ id: 'rps', emoji: '✂️', title: 'Suit (Batu Gunting Kertas)', description: 'Duel suit instan dengan skor' },
			{ id: 'blackjack', emoji: '🃏', title: 'Blackjack 21', description: 'Hit, Stand, & Double kartu 21' },
			{ id: 'rpg', emoji: '⚔️', title: 'Lily Dungeon RPG', description: 'Lawan monster, level up, & kumpulkan gold' },
			{ id: 'slot', emoji: '🎰', title: 'Arcade Slot Miaw', description: 'Putar slot & kejar jackpot koin' },
			{ id: 'guess', emoji: '🔢', title: 'Tebak Angka 1–100', description: 'Tebak angka rahasia dengan tombol rentang' }
		]
		const custom = Array.from(this.customGames.values()).map(g => ({
			id: g.id,
			emoji: g.emoji ?? '🎮',
			title: g.title,
			description: g.description
		}))
		return [...builtIn, ...custom]
	}

	private async sendInteractive(
		sock: GameSocketLike,
		jid: string,
		opts: {
			title?: string
			subtitle?: string
			body: string
			footer?: string
			buttons: NativeFlowButton[]
		}
	) {
		return sock.sendMessage(jid, {
			interactive: {
				header: opts.title ? { title: opts.title, subtitle: opts.subtitle } : undefined,
				body: opts.body,
				footer: opts.footer ?? 'LilyBails Interactive Arcade ✨',
				nativeFlow: {
					buttons: opts.buttons
				}
			}
		})
	}

	/** Sends the interactive Arcade Game Launcher menu where users click to start any game */
	async sendArcadeMenu(sock: GameSocketLike, jid: string, opts?: { title?: string; webArcadeUrl?: string }) {
		const games = this.listGames()
		const arcadeUrl = opts?.webArcadeUrl ?? this.webArcadeUrl

		const sections = [
			{
				title: '🎮 Game Klik Langsung di Chat WA',
				highlightLabel: 'Populer',
				rows: games.map(g => ({
					header: g.emoji,
					title: `${g.emoji} ${g.title}`,
					description: g.description,
					id: makeButtonId('menu', `start_${g.id}`)
				}))
			}
		]

		const buttons: NativeFlowButton[] = [
			{
				type: 'single_select',
				title: '🎮 Pilih Game Arcade',
				sections
			}
		]

		if (arcadeUrl) {
			buttons.push({
				type: 'open_webview',
				title: '🌐 Buka Game HTML5 di WA',
				url: arcadeUrl,
				inAppWebview: true,
				presentation: 'full'
			})
		}

		return this.sendInteractive(sock, jid, {
			title: opts?.title ?? '🎮 LILYBAILS GAME ARCADE',
			subtitle: 'Main game interaktif langsung klik di WhatsApp!',
			body:
				'Selamat datang di *LilyBails Game Arcade*!\n\n' +
				'Semua game bisa dimainkan langsung dengan *klik tombol* tanpa mengetik command ribet:\n' +
				games.map(g => `• ${g.emoji} *${g.title}* — ${g.description}`).join('\n') +
				(arcadeUrl ? '\n\n🌐 *Bonus:* Tersedia juga game *HTML5 Canvas* yang terbuka langsung di WebView WA!' : ''),
			footer: 'Klik tombol di bawah untuk mulai bermain',
			buttons
		})
	}

	/** Starts a built-in or custom clickable game in `chatJid` */
	async startGame(
		sock: GameSocketLike,
		chatJid: string,
		game: BuiltInGameType | string,
		ownerJid: string,
		options?: { opponentJid?: string; rounds?: number; mines?: number }
	) {
		if (this.customGames.has(game)) {
			const def = this.customGames.get(game)!
			const session: GameSession = {
				game,
				chatJid,
				ownerJid,
				updatedAt: Date.now(),
				state: {}
			}
			this.sessions.set(chatJid, session)
			await def.onStart({
				chatJid,
				senderJid: ownerJid,
				action: 'start',
				state: session.state,
				sendInteractive: opts => this.sendInteractive(sock, chatJid, opts),
				endSession: () => this.sessions.delete(chatJid)
			})
			return
		}

		switch (game) {
			case 'tictactoe': {
				const session: GameSession = {
					game: 'tictactoe',
					chatJid,
					ownerJid,
					opponentJid: options?.opponentJid,
					updatedAt: Date.now(),
					state: {
						board: Array(9).fill(null) as Array<'X' | 'O' | null>,
						turn: 'X' as 'X' | 'O',
						vsBot: !options?.opponentJid
					}
				}
				this.sessions.set(chatJid, session)
				await this.renderTicTacToe(sock, session, 'Klik kotak yang kamu mau!')
				break
			}
			case 'minesweeper': {
				const mineCount = Math.max(1, Math.min(4, options?.mines ?? 2))
				const mines = new Set<number>()
				while (mines.size < mineCount) {
					mines.add(Math.floor(Math.random() * 9))
				}

				const session: GameSession = {
					game: 'minesweeper',
					chatJid,
					ownerJid,
					updatedAt: Date.now(),
					state: {
						mines: Array.from(mines),
						revealed: [] as number[],
						status: 'playing' as 'playing' | 'won' | 'lost'
					}
				}
				this.sessions.set(chatJid, session)
				await this.renderMinesweeper(sock, session, `Ada *${mineCount} bom* tersembunyi di grid 3×3. Klik kotak aman!`)
				break
			}
			case 'quiz': {
				const shuffled = [...this.quizBank].sort(() => Math.random() - 0.5)
				const total = Math.min(options?.rounds ?? 5, shuffled.length)
				const session: GameSession = {
					game: 'quiz',
					chatJid,
					ownerJid,
					updatedAt: Date.now(),
					state: {
						questions: shuffled.slice(0, total),
						index: 0,
						score: 0,
						streak: 0
					}
				}
				this.sessions.set(chatJid, session)
				await this.renderQuiz(sock, session)
				break
			}
			case 'rps': {
				const session: GameSession = {
					game: 'rps',
					chatJid,
					ownerJid,
					updatedAt: Date.now(),
					state: { wins: 0, losses: 0, draws: 0, round: 1 }
				}
				this.sessions.set(chatJid, session)
				await this.renderRps(sock, session, 'Pilih senjatamu dengan klik tombol di bawah!')
				break
			}
			case 'blackjack': {
				const deck = createDeck()
				const player = [deck.pop()!, deck.pop()!]
				const dealer = [deck.pop()!, deck.pop()!]
				const session: GameSession = {
					game: 'blackjack',
					chatJid,
					ownerJid,
					updatedAt: Date.now(),
					state: { deck, player, dealer, bet: 100, status: 'playing' }
				}
				this.sessions.set(chatJid, session)
				if (handValue(player) === 21) {
					session.state.status = 'won'
					await this.renderBlackjack(sock, session, '🎉 *BLACKJACK NATURAL 21!* Kamu langsung menang!')
				} else {
					await this.renderBlackjack(sock, session, 'Pilih *Hit* (ambil kartu), *Stand* (tahan), atau *Double*!')
				}

				break
			}
			case 'rpg': {
				const monster = RPG_MONSTERS[0]!
				const session: GameSession = {
					game: 'rpg',
					chatJid,
					ownerJid,
					updatedAt: Date.now(),
					state: {
						level: 1,
						xp: 0,
						gold: 50,
						hp: 100,
						maxHp: 100,
						mp: 40,
						maxMp: 40,
						atk: 16,
						potions: 3,
						stage: 0,
						monsterHp: monster.maxHp,
						monsterMaxHp: monster.maxHp,
						monsterName: monster.name,
						monsterEmoji: monster.emoji,
						monsterAtk: monster.atk,
						defending: false
					}
				}
				this.sessions.set(chatJid, session)
				await this.renderRpg(sock, session, `Seekor *${monster.emoji} ${monster.name}* muncul di depanmu!`)
				break
			}
			case 'slot': {
				const session: GameSession = {
					game: 'slot',
					chatJid,
					ownerJid,
					updatedAt: Date.now(),
					state: { coins: 1000, reels: ['🍒', '💎', '7️⃣'], spins: 0 }
				}
				this.sessions.set(chatJid, session)
				await this.renderSlot(sock, session, 'Saldo awal kamu *1.000 koin*. Klik Spin untuk mulai!')
				break
			}
			case 'guess': {
				const session: GameSession = {
					game: 'guess',
					chatJid,
					ownerJid,
					updatedAt: Date.now(),
					state: {
						secret: Math.floor(Math.random() * 100) + 1,
						low: 1,
						high: 100,
						attempts: 0
					}
				}
				this.sessions.set(chatJid, session)
				await this.renderGuess(sock, session, 'Aku memikirkan angka antara *1 sampai 100*. Klik tebakanmu!')
				break
			}
			default:
				await this.sendArcadeMenu(sock, chatJid)
		}
	}

	/**
	 * Processes any incoming WhatsApp message; returns `true` if it was a LilyBails game button click
	 * and handled by the engine.
	 */
	async handleMessage(sock: GameSocketLike, msg: WAMessage): Promise<boolean> {
		const response = getInteractiveResponse(msg)
		if (!response) return false

		const clickedId =
			response.type === 'buttons' || response.type === 'template' || response.type === 'list'
				? response.id
				: response.id

		const parsed = parseButtonId(clickedId)
		if (!parsed) return false

		const chatJid = msg.key.remoteJid
		if (!chatJid) return false

		const senderJid = msg.key.participant || msg.key.remoteJid || ''
		const { game, action } = parsed

		if (game === 'menu') {
			if (action === 'open') {
				await this.sendArcadeMenu(sock, chatJid)
				return true
			}

			if (action.startsWith('start_')) {
				const targetGame = action.slice('start_'.length)
				await this.startGame(sock, chatJid, targetGame, senderJid)
				return true
			}

			return false
		}

		if (action === 'restart') {
			await this.startGame(sock, chatJid, game, senderJid)
			return true
		}

		const session = this.getSession(chatJid)
		if (!session || session.game !== game) {
			await this.sendInteractive(sock, chatJid, {
				title: '⏱️ Sesi Game Berakhir',
				body: 'Sesi game ini sudah selesai atau kedaluwarsa. Mau mulai ulang?',
				buttons: [
					{ type: 'quick_reply', id: makeButtonId(game, 'restart'), text: '🔄 Main Lagi' },
					{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Arcade' }
				]
			})
			return true
		}

		session.updatedAt = Date.now()

		if (this.customGames.has(game)) {
			const def = this.customGames.get(game)!
			await def.onAction({
				chatJid,
				senderJid,
				action,
				state: session.state,
				sendInteractive: opts => this.sendInteractive(sock, chatJid, opts),
				endSession: () => this.sessions.delete(chatJid)
			})
			return true
		}

		switch (game) {
			case 'tictactoe':
				await this.handleTicTacToeAction(sock, session, action)
				return true
			case 'minesweeper':
				await this.handleMinesweeperAction(sock, session, action)
				return true
			case 'quiz':
				await this.handleQuizAction(sock, session, action)
				return true
			case 'rps':
				await this.handleRpsAction(sock, session, action)
				return true
			case 'blackjack':
				await this.handleBlackjackAction(sock, session, action)
				return true
			case 'rpg':
				await this.handleRpgAction(sock, session, action)
				return true
			case 'slot':
				await this.handleSlotAction(sock, session, action)
				return true
			case 'guess':
				await this.handleGuessAction(sock, session, action)
				return true
			default:
				return false
		}
	}

	/** Automatically attaches the game engine to `sock.ev` (`messages.upsert`). Returns an unsubscribe function. */
	attachToSocket(sock: GameSocketLike) {
		const listener = async ({ messages, type }: { messages: WAMessage[]; type: string }) => {
			if (type !== 'notify') return
			for (const msg of messages) {
				if (msg.key.fromMe) continue
				try {
					await this.handleMessage(sock, msg)
				} catch {
					// swallow per-message game errors so bot stays alive
				}
			}
		}

		sock.ev.on('messages.upsert', listener)
		return () => sock.ev.off('messages.upsert', listener)
	}

	// ---- Built-in Game Renderers & Handlers ----

	private async renderTicTacToe(sock: GameSocketLike, session: GameSession, statusText: string) {
		const board = session.state.board as Array<'X' | 'O' | null>
		const winner = checkTttWinner(board)
		const renderCell = (v: 'X' | 'O' | null, idx: number) => (v === 'X' ? '❌' : v === 'O' ? '⭕' : NUM_EMOJI[idx + 1]!)
		const grid = [
			`${renderCell(board[0]!, 0)} │ ${renderCell(board[1]!, 1)} │ ${renderCell(board[2]!, 2)}`,
			'───┼───┼───',
			`${renderCell(board[3]!, 3)} │ ${renderCell(board[4]!, 4)} │ ${renderCell(board[5]!, 5)}`,
			'───┼───┼───',
			`${renderCell(board[6]!, 6)} │ ${renderCell(board[7]!, 7)} │ ${renderCell(board[8]!, 8)}`
		].join('\n')

		const buttons: NativeFlowButton[] = winner
			? [
					{ type: 'quick_reply', id: makeButtonId('tictactoe', 'restart'), text: '🔄 Main Lagi' },
					{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
				]
			: board
					.map((v, i) => (v === null ? i : -1))
					.filter(i => i >= 0)
					.map(i => ({
						type: 'quick_reply' as const,
						id: makeButtonId('tictactoe', `move_${i}`),
						text: `⬜ ${i + 1} (${CELL_LABELS[i]})`
					}))

		if (winner) {
			this.sessions.delete(session.chatJid)
		}

		await this.sendInteractive(sock, session.chatJid, {
			title: '❌⭕ TIC-TAC-TOE INTERAKTIF',
			subtitle: session.state.vsBot ? 'Kamu (❌) vs LilyBot AI (⭕)' : `Giliran: ${session.state.turn === 'X' ? '❌' : '⭕'}`,
			body: `${grid}\n\n${statusText}`,
			footer: winner ? 'Game selesai!' : 'Klik tombol kotak di bawah untuk melangkah',
			buttons
		})
	}

	private async handleTicTacToeAction(sock: GameSocketLike, session: GameSession, action: string) {
		if (!action.startsWith('move_')) return
		const idx = Number(action.slice('move_'.length))
		const board = session.state.board as Array<'X' | 'O' | null>
		if (Number.isNaN(idx) || idx < 0 || idx > 8 || board[idx] !== null) return

		const turn = session.state.turn as 'X' | 'O'
		board[idx] = turn
		let winner = checkTttWinner(board)
		if (winner === 'X') {
			await this.renderTicTacToe(sock, session, '🏆 *SELAMAT! ❌ MENANG!*')
			return
		}

		if (winner === 'O') {
			await this.renderTicTacToe(sock, session, '🏆 *⭕ MENANG!*')
			return
		}

		if (winner === 'DRAW') {
			await this.renderTicTacToe(sock, session, '🤝 *SERI!* Pertandingan sengit!')
			return
		}

		if (session.state.vsBot) {
			const botMove = pickTttBotMove(board)
			if (botMove >= 0) {
				board[botMove] = 'O'
			}

			winner = checkTttWinner(board)
			if (winner === 'O') {
				await this.renderTicTacToe(sock, session, `🤖 *LilyBot AI (⭕) MENANG!* (langkah: ${CELL_LABELS[botMove]})`)
				return
			}

			if (winner === 'DRAW') {
				await this.renderTicTacToe(sock, session, '🤝 *SERI!* Kamu hampir mengalahkan AI!')
				return
			}

			await this.renderTicTacToe(
				sock,
				session,
				`Kamu klik *${CELL_LABELS[idx]}*, AI membalas di *${CELL_LABELS[botMove]}*. Giliranmu!`
			)
		} else {
			session.state.turn = turn === 'X' ? 'O' : 'X'
			await this.renderTicTacToe(
				sock,
				session,
				`Langkah *${turn}* di *${CELL_LABELS[idx]}*. Sekarang giliran *${session.state.turn}*!`
			)
		}
	}

	private async renderMinesweeper(sock: GameSocketLike, session: GameSession, statusText: string) {
		const mines = new Set<number>(session.state.mines as number[])
		const revealed = new Set<number>(session.state.revealed as number[])
		const status = session.state.status as 'playing' | 'won' | 'lost'

		const countAdjacent = (idx: number) => {
			const r = Math.floor(idx / 3)
			const c = idx % 3
			let count = 0
			for (let dr = -1; dr <= 1; dr++) {
				for (let dc = -1; dc <= 1; dc++) {
					if (dr === 0 && dc === 0) continue
					const nr = r + dr
					const nc = c + dc
					if (nr >= 0 && nr < 3 && nc >= 0 && nc < 3 && mines.has(nr * 3 + nc)) {
						count++
					}
				}
			}

			return count
		}

		const cellText = (i: number) => {
			if (status !== 'playing' && mines.has(i)) return '💣'
			if (revealed.has(i)) return NUM_EMOJI[countAdjacent(i)]!
			return '🟦'
		}

		const grid = [
			`${cellText(0)} ${cellText(1)} ${cellText(2)}`,
			`${cellText(3)} ${cellText(4)} ${cellText(5)}`,
			`${cellText(6)} ${cellText(7)} ${cellText(8)}`
		].join('\n')

		const buttons: NativeFlowButton[] =
			status === 'playing'
				? Array.from({ length: 9 }, (_, i) => i)
						.filter(i => !revealed.has(i))
						.map(i => ({
							type: 'quick_reply' as const,
							id: makeButtonId('minesweeper', `open_${i}`),
							text: `🟦 Buka ${i + 1} (${CELL_LABELS[i]})`
						}))
				: [
						{ type: 'quick_reply', id: makeButtonId('minesweeper', 'restart'), text: '🔄 Main Lagi' },
						{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
					]

		if (status !== 'playing') {
			this.sessions.delete(session.chatJid)
		}

		await this.sendInteractive(sock, session.chatJid, {
			title: '💣 MINESWEEPER BOM KLIK 3×3',
			subtitle: `Aman dibuka: ${revealed.size}/${9 - mines.size}`,
			body: `${grid}\n\n${statusText}`,
			footer: status === 'playing' ? 'Hindari bom! Klik kotak aman' : 'Game selesai!',
			buttons
		})
	}

	private async handleMinesweeperAction(sock: GameSocketLike, session: GameSession, action: string) {
		if (!action.startsWith('open_')) return
		const idx = Number(action.slice('open_'.length))
		const mines = new Set<number>(session.state.mines as number[])
		const revealed = new Set<number>(session.state.revealed as number[])

		if (mines.has(idx)) {
			session.state.status = 'lost'
			await this.renderMinesweeper(sock, session, `💥 *DUARRR!* Kotak *${CELL_LABELS[idx]}* ternyata BOM!`)
			return
		}

		revealed.add(idx)
		session.state.revealed = Array.from(revealed)

		if (revealed.size >= 9 - mines.size) {
			session.state.status = 'won'
			await this.renderMinesweeper(sock, session, '🏆 *MENANG!* Semua kotak aman berhasil dibuka tanpa meledak!')
			return
		}

		await this.renderMinesweeper(sock, session, `✅ Kotak *${CELL_LABELS[idx]}* aman! Lanjut buka kotak berikutnya.`)
	}

	private async renderQuiz(sock: GameSocketLike, session: GameSession, feedback?: string) {
		const questions = session.state.questions as QuizQuestion[]
		const index = session.state.index as number
		const score = session.state.score as number
		const streak = session.state.streak as number

		if (index >= questions.length) {
			this.sessions.delete(session.chatJid)
			const grade = score >= questions.length * 80 ? '🏆 JENIUS!' : score >= questions.length * 50 ? '👏 KEREN!' : '💪 COBA LAGI!'
			await this.sendInteractive(sock, session.chatJid, {
				title: '🧠 HASIL QUIZ TRIVIA',
				body: `${feedback ? `${feedback}\n\n` : ''}${grade}\n\n📊 Skor Akhir: *${score}*\n🎯 Soal Selesai: *${questions.length}*`,
				buttons: [
					{ type: 'quick_reply', id: makeButtonId('quiz', 'restart'), text: '🔄 Quiz Baru' },
					{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
				]
			})
			return
		}

		const q = questions[index]!
		const letters = ['A', 'B', 'C', 'D']
		await this.sendInteractive(sock, session.chatJid, {
			title: `🧠 QUIZ (${index + 1}/${questions.length}) ${q.category ? `• ${q.category}` : ''}`,
			subtitle: `Skor: ${score} | Streak: ${streak}🔥`,
			body:
				`${feedback ? `${feedback}\n\n` : ''}*${q.question}*\n\n` +
				q.options.map((opt, i) => `*${letters[i]}.* ${opt}`).join('\n'),
			footer: 'Klik jawaban yang benar!',
			buttons: q.options.map((opt, i) => ({
				type: 'quick_reply' as const,
				id: makeButtonId('quiz', `ans_${i}`),
				text: `${letters[i]}. ${opt.slice(0, 20)}`
			}))
		})
	}

	private async handleQuizAction(sock: GameSocketLike, session: GameSession, action: string) {
		if (!action.startsWith('ans_')) return
		const choice = Number(action.slice('ans_'.length))
		const questions = session.state.questions as QuizQuestion[]
		const q = questions[session.state.index as number]
		if (!q) return

		let feedback: string
		if (choice === q.answerIndex) {
			session.state.streak += 1
			const bonus = 100 + (session.state.streak - 1) * 20
			session.state.score += bonus
			feedback = `✅ *BENAR!* (+${bonus} poin, Streak ${session.state.streak}🔥)`
		} else {
			session.state.streak = 0
			feedback = `❌ *SALAH!* Jawaban benar: *${q.options[q.answerIndex]}*`
		}

		session.state.index += 1
		await this.renderQuiz(sock, session, feedback)
	}

	private async renderRps(sock: GameSocketLike, session: GameSession, statusText: string) {
		const { wins, losses, draws, round } = session.state
		await this.sendInteractive(sock, session.chatJid, {
			title: `✂️ SUIT INTERAKTIF • Ronde ${round}`,
			subtitle: `Menang: ${wins} | Kalah: ${losses} | Seri: ${draws}`,
			body: statusText,
			footer: 'Klik Batu, Gunting, atau Kertas!',
			buttons: [
				{ type: 'quick_reply', id: makeButtonId('rps', 'rock'), text: '🪨 Batu' },
				{ type: 'quick_reply', id: makeButtonId('rps', 'scissors'), text: '✂️ Gunting' },
				{ type: 'quick_reply', id: makeButtonId('rps', 'paper'), text: '📄 Kertas' },
				{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
			]
		})
	}

	private async handleRpsAction(sock: GameSocketLike, session: GameSession, action: string) {
		const choices = ['rock', 'scissors', 'paper'] as const
		if (!choices.includes(action as any)) return

		const labels: Record<string, string> = { rock: '🪨 Batu', scissors: '✂️ Gunting', paper: '📄 Kertas' }
		const bot = choices[Math.floor(Math.random() * 3)]!
		let result: string
		if (action === bot) {
			session.state.draws += 1
			result = '🤝 *SERI!*'
		} else if (
			(action === 'rock' && bot === 'scissors') ||
			(action === 'scissors' && bot === 'paper') ||
			(action === 'paper' && bot === 'rock')
		) {
			session.state.wins += 1
			result = '🏆 *KAMU MENANG!*'
		} else {
			session.state.losses += 1
			result = '😈 *LILYBOT MENANG!*'
		}

		session.state.round += 1
		await this.renderRps(
			sock,
			session,
			`Kamu: *${labels[action]}*\nBot: *${labels[bot]}*\n\n${result}\nPilih lagi untuk ronde berikutnya!`
		)
	}

	private async renderBlackjack(sock: GameSocketLike, session: GameSession, statusText: string) {
		const player = session.state.player as Array<{ suit: string; rank: string }>
		const dealer = session.state.dealer as Array<{ suit: string; rank: string }>
		const status = session.state.status as string
		const pVal = handValue(player)
		const dVal = handValue(dealer)
		const dealerDisplay = status === 'playing' ? `[${dealer[0]!.rank}${dealer[0]!.suit}] [❓]` : `${formatHand(dealer)} (*${dVal}*)`

		const buttons: NativeFlowButton[] =
			status === 'playing'
				? [
						{ type: 'quick_reply', id: makeButtonId('blackjack', 'hit'), text: '🃏 Hit (Ambil)' },
						{ type: 'quick_reply', id: makeButtonId('blackjack', 'stand'), text: '✋ Stand (Tahan)' },
						{ type: 'quick_reply', id: makeButtonId('blackjack', 'double'), text: '💰 Double Down' }
					]
				: [
						{ type: 'quick_reply', id: makeButtonId('blackjack', 'restart'), text: '🔄 Main Lagi' },
						{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
					]

		if (status !== 'playing') {
			this.sessions.delete(session.chatJid)
		}

		await this.sendInteractive(sock, session.chatJid, {
			title: '🃏 BLACKJACK 21',
			subtitle: `Taruhan: ${session.state.bet} koin`,
			body: `🤖 *Dealer:* ${dealerDisplay}\n🧑 *Kartumu:* ${formatHand(player)} (*${pVal}*)\n\n${statusText}`,
			buttons
		})
	}

	private async handleBlackjackAction(sock: GameSocketLike, session: GameSession, action: string) {
		const deck = session.state.deck as Array<{ suit: string; rank: string }>
		const player = session.state.player as Array<{ suit: string; rank: string }>
		const dealer = session.state.dealer as Array<{ suit: string; rank: string }>

		if (action === 'hit' || action === 'double') {
			if (action === 'double') {
				session.state.bet *= 2
			}

			player.push(deck.pop()!)
			const pVal = handValue(player)
			if (pVal > 21) {
				session.state.status = 'lost'
				await this.renderBlackjack(sock, session, `💥 *BUST (${pVal})!* Kartumu melebihi 21!`)
				return
			}

			if (action === 'hit' && pVal < 21) {
				await this.renderBlackjack(sock, session, 'Kartu diambil! Mau *Hit* lagi atau *Stand*?')
				return
			}
		}

		// Dealer draws until 17+
		while (handValue(dealer) < 17 && deck.length > 0) {
			dealer.push(deck.pop()!)
		}

		const pVal = handValue(player)
		const dVal = handValue(dealer)
		session.state.status = 'done'

		if (dVal > 21 || pVal > dVal) {
			await this.renderBlackjack(sock, session, `🏆 *KAMU MENANG!* (+${session.state.bet} koin)`)
		} else if (pVal < dVal) {
			await this.renderBlackjack(sock, session, `😈 *DEALER MENANG!* (${dVal} vs ${pVal})`)
		} else {
			await this.renderBlackjack(sock, session, `🤝 *PUSH / SERI!* (${pVal} vs ${dVal})`)
		}
	}

	private async renderRpg(sock: GameSocketLike, session: GameSession, logText: string) {
		const s = session.state
		const alive = s.hp > 0
		const monsterAlive = s.monsterHp > 0

		const buttons: NativeFlowButton[] = !alive
			? [
					{ type: 'quick_reply', id: makeButtonId('rpg', 'restart'), text: '🔄 Respawn' },
					{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
				]
			: !monsterAlive
				? [
						{ type: 'quick_reply', id: makeButtonId('rpg', 'next'), text: '➡️ Monster Berikutnya' },
						{ type: 'quick_reply', id: makeButtonId('rpg', 'shop_potion'), text: '🧪 Beli Potion (30G)' },
						{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
					]
				: [
						{ type: 'quick_reply', id: makeButtonId('rpg', 'attack'), text: '⚔️ Attack' },
						{ type: 'quick_reply', id: makeButtonId('rpg', 'skill'), text: '🔥 Fireball (15 MP)' },
						{ type: 'quick_reply', id: makeButtonId('rpg', 'defend'), text: '🛡️ Defend' },
						{ type: 'quick_reply', id: makeButtonId('rpg', 'heal'), text: `🧪 Potion (${s.potions})` },
						{ type: 'quick_reply', id: makeButtonId('rpg', 'flee'), text: '🏃 Kabur' }
					]

		if (!alive) {
			this.sessions.delete(session.chatJid)
		}

		await this.sendInteractive(sock, session.chatJid, {
			title: `⚔️ LILY DUNGEON RPG • Lv.${s.level}`,
			subtitle: `💰 ${s.gold} Gold | ⭐ ${s.xp} XP | 🧪 ${s.potions}`,
			body:
				`🧙 *Hero*\n❤️ HP: ${hpBar(s.hp, s.maxHp)}\n💙 MP: ${s.mp}/${s.maxMp} | ⚔️ ATK: ${s.atk}\n\n` +
				`${s.monsterEmoji} *${s.monsterName}*\n❤️ HP: ${hpBar(s.monsterHp, s.monsterMaxHp)}\n\n` +
				`📜 ${logText}`,
			buttons
		})
	}

	private async handleRpgAction(sock: GameSocketLike, session: GameSession, action: string) {
		const s = session.state
		if (action === 'flee') {
			this.sessions.delete(session.chatJid)
			await this.sendInteractive(sock, session.chatJid, {
				title: '🏃 Berhasil Kabur!',
				body: `Kamu kabur dari dungeon dengan *${s.gold} Gold* dan *Level ${s.level}*.`,
				buttons: [
					{ type: 'quick_reply', id: makeButtonId('rpg', 'restart'), text: '⚔️ Masuk Lagi' },
					{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
				]
			})
			return
		}

		if (action === 'shop_potion') {
			if (s.gold >= 30) {
				s.gold -= 30
				s.potions += 1
				await this.renderRpg(sock, session, '🧪 Berhasil membeli *1 Potion* seharga 30 Gold!')
			} else {
				await this.renderRpg(sock, session, '💰 Gold kamu belum cukup (butuh 30 Gold).')
			}

			return
		}

		if (action === 'next') {
			s.stage = Math.min(RPG_MONSTERS.length - 1, s.stage + 1)
			const m = RPG_MONSTERS[s.stage]!
			s.monsterName = m.name
			s.monsterEmoji = m.emoji
			s.monsterMaxHp = m.maxHp + (s.level - 1) * 15
			s.monsterHp = s.monsterMaxHp
			s.monsterAtk = m.atk + (s.level - 1) * 2
			s.mp = Math.min(s.maxMp, s.mp + 15)
			await this.renderRpg(sock, session, `Lawan baru muncul: *${m.emoji} ${m.name}*! (+15 MP dipulihkan)`)
			return
		}

		let log = ''
		s.defending = false

		if (action === 'attack') {
			const dmg = s.atk + Math.floor(Math.random() * 8)
			s.monsterHp = Math.max(0, s.monsterHp - dmg)
			log = `Kamu menyerang dan memberi *${dmg} damage*!`
		} else if (action === 'skill') {
			if (s.mp < 15) {
				await this.renderRpg(sock, session, '💙 MP tidak cukup untuk Fireball (butuh 15 MP)!')
				return
			}

			s.mp -= 15
			const dmg = Math.round(s.atk * 1.9) + Math.floor(Math.random() * 10)
			s.monsterHp = Math.max(0, s.monsterHp - dmg)
			log = `🔥 *FIREBALL!* Menghantam monster sebesar *${dmg} damage*!`
		} else if (action === 'defend') {
			s.defending = true
			s.mp = Math.min(s.maxMp, s.mp + 10)
			log = '🛡️ Kamu bertahan (damage masuk -60% & +10 MP)!'
		} else if (action === 'heal') {
			if (s.potions <= 0) {
				await this.renderRpg(sock, session, '🧪 Potion habis!')
				return
			}

			s.potions -= 1
			const heal = 45
			s.hp = Math.min(s.maxHp, s.hp + heal)
			log = `🧪 Meminum Potion! HP pulih *+${heal}*!`
		}

		if (s.monsterHp <= 0) {
			const m = RPG_MONSTERS[s.stage]!
			s.xp += m.xp
			s.gold += m.gold
			let lvlMsg = ''
			if (s.xp >= s.level * 60) {
				s.xp -= s.level * 60
				s.level += 1
				s.maxHp += 20
				s.hp = s.maxHp
				s.maxMp += 10
				s.mp = s.maxMp
				s.atk += 5
				lvlMsg = `\n🎉 *LEVEL UP! Sekarang Lv.${s.level}* (HP/MP Penuh, ATK +5)`
			}

			await this.renderRpg(sock, session, `${log}\n🏆 *${s.monsterName} dikalahkan!* (+${m.xp} XP, +${m.gold} Gold)${lvlMsg}`)
			return
		}

		// Monster counterattack
		const rawMonsterDmg = s.monsterAtk + Math.floor(Math.random() * 6)
		const monsterDmg = s.defending ? Math.max(1, Math.round(rawMonsterDmg * 0.4)) : rawMonsterDmg
		s.hp = Math.max(0, s.hp - monsterDmg)
		log += `\n${s.monsterEmoji} ${s.monsterName} membalas sebesar *${monsterDmg} damage*!`
		if (s.hp <= 0) {
			log += '\n💀 *KAMU KALAH!* Klik Respawn untuk coba lagi.'
		}

		await this.renderRpg(sock, session, log)
	}

	private async renderSlot(sock: GameSocketLike, session: GameSession, statusText: string) {
		const { coins, reels, spins } = session.state
		const broke = coins < 50
		const buttons: NativeFlowButton[] = broke
			? [
					{ type: 'quick_reply', id: makeButtonId('slot', 'restart'), text: '💰 Isi Ulang 1.000 Koin' },
					{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
				]
			: [
					{ type: 'quick_reply', id: makeButtonId('slot', 'spin_100'), text: '🎰 Spin (100)' },
					{ type: 'quick_reply', id: makeButtonId('slot', 'spin_250'), text: '💎 Spin (250)' },
					{ type: 'quick_reply', id: makeButtonId('slot', 'spin_all'), text: '🔥 All-In' },
					{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
				]

		await this.sendInteractive(sock, session.chatJid, {
			title: '🎰 LILY ARCADE SLOT',
			subtitle: `💰 Saldo: ${coins.toLocaleString()} koin | Spin: ${spins}`,
			body: `╔═══════════╗\n║  ${reels[0]} │ ${reels[1]} │ ${reels[2]}  ║\n╚═══════════╝\n\n${statusText}`,
			buttons
		})
	}

	private async handleSlotAction(sock: GameSocketLike, session: GameSession, action: string) {
		if (!action.startsWith('spin_')) return
		const coins = session.state.coins as number
		const rawBet = action === 'spin_all' ? coins : Number(action.slice('spin_'.length))
		const bet = Math.min(coins, Math.max(50, rawBet))
		if (coins < bet) return

		session.state.coins -= bet
		session.state.spins += 1
		const r = [
			SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)]!,
			SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)]!,
			SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)]!
		]
		session.state.reels = r

		let msg: string
		if (r[0] === r[1] && r[1] === r[2]) {
			const mult = r[0] === '7️⃣' ? 10 : r[0] === '💎' ? 7 : 5
			const win = bet * mult
			session.state.coins += win
			msg = `🎉 *JACKPOT ${mult}x!!* Kamu menang *+${win.toLocaleString()} koin!*`
		} else if (r[0] === r[1] || r[1] === r[2] || r[0] === r[2]) {
			const win = Math.round(bet * 1.8)
			session.state.coins += win
			msg = `✨ *2 SAMA!* Kamu dapat *+${win.toLocaleString()} koin!*`
		} else {
			msg = `💨 Belum beruntung (-${bet.toLocaleString()} koin). Coba putar lagi!`
		}

		await this.renderSlot(sock, session, msg)
	}

	private async renderGuess(sock: GameSocketLike, session: GameSession, statusText: string) {
		const { low, high, attempts } = session.state
		const span = high - low
		const choices: number[] = []
		if (span <= 7) {
			for (let n = low; n <= high; n++) choices.push(n)
		} else {
			const step = span / 6
			for (let i = 1; i <= 5; i++) {
				const candidate = Math.round(low + step * i)
				if (!choices.includes(candidate)) choices.push(candidate)
			}
		}

		await this.sendInteractive(sock, session.chatJid, {
			title: '🔢 TEBAK ANGKA INTERAKTIF',
			subtitle: `Rentang: ${low} – ${high} | Percobaan: ${attempts}`,
			body: statusText,
			footer: 'Klik angka tebakanmu!',
			buttons: [
				...choices.map(n => ({
					type: 'quick_reply' as const,
					id: makeButtonId('guess', `pick_${n}`),
					text: `🎯 ${n}`
				})),
				{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
			]
		})
	}

	private async handleGuessAction(sock: GameSocketLike, session: GameSession, action: string) {
		if (!action.startsWith('pick_')) return
		const pick = Number(action.slice('pick_'.length))
		const secret = session.state.secret as number
		session.state.attempts += 1

		if (pick === secret) {
			const attempts = session.state.attempts
			this.sessions.delete(session.chatJid)
			await this.sendInteractive(sock, session.chatJid, {
				title: '🏆 TEBAKAN BENAR!',
				body: `🎉 Angka rahasianya memang *${secret}*!\nKamu berhasil menebak dalam *${attempts} klik*!`,
				buttons: [
					{ type: 'quick_reply', id: makeButtonId('guess', 'restart'), text: '🔄 Main Lagi' },
					{ type: 'quick_reply', id: makeButtonId('menu', 'open'), text: '🎮 Menu Game' }
				]
			})
			return
		}

		if (pick < secret) {
			session.state.low = Math.max(session.state.low, pick + 1)
			await this.renderGuess(sock, session, `⬆️ *${pick}* terlalu KECIL! Angka rahasia lebih BESAR.`)
		} else {
			session.state.high = Math.min(session.state.high, pick - 1)
			await this.renderGuess(sock, session, `⬇️ *${pick}* terlalu BESAR! Angka rahasia lebih KECIL.`)
		}
	}
}
