import { Boom } from '@hapi/boom'
import { DEFAULT_PAIRING_CODE, LILYBAILS_NAME, LILYBAILS_VERSION } from '../Defaults'
import makeWASocket from '../Socket'
import type { UserFacingSocketConfig } from '../Types'
import { DisconnectReason } from '../Types'
import { makeCacheableSignalKeyStore } from '../Utils/auth-utils'
import { Browsers, formatPairingCode } from '../Utils/browser-utils'
import { fetchLatestBaileysVersion } from '../Utils/generics'
import logger from '../Utils/logger'
import { useMultiFileAuthState } from '../Utils/use-multi-file-auth-state'
import { useSqliteAuthState } from '../Utils/use-sqlite-auth-state'

export type StartLilySocketOptions = {
	/** Folder (for `multifile`) or `.db` file path (for `sqlite`) where session credentials are saved */
	authPath?: string
	/** Auth backend: `'multifile'` (default) or `'sqlite'` */
	authType?: 'multifile' | 'sqlite'
	/** WhatsApp phone number in international format (e.g. `'6281234567890'`) for Linked Devices pairing */
	phoneNumber?: string
	/** Custom 8-character pairing code (default: `'LILYMIAW'`) */
	pairingCode?: string
	/** Automatically enable LilyBails clickable in-WhatsApp Game Engine (default: true) */
	enableGames?: boolean
	/** Automatically reconnect on non-logout disconnects (default: true) */
	autoReconnect?: boolean
	/** Called when the `LILY-MIAW` pairing code has been generated and sent to WhatsApp */
	onPairingCode?: (code: string, formatted: string) => void
	/** Called whenever a new socket instance is created (including reconnects) */
	onReady?: (sock: ReturnType<typeof makeWASocket>) => void | Promise<void>
	/** Extra Baileys/LilyBails socket config overrides */
	socketConfig?: Partial<UserFacingSocketConfig>
}

/**
 * One-call launcher for a LilyBails bot with automatic `LILYMIAW` Linked Devices pairing,
 * latest WA Web version fetching, caching key store, and auto-reconnect.
 */
export const startLilySocket = async (options: StartLilySocketOptions = {}) => {
	const authType = options.authType ?? 'multifile'
	const authPath = options.authPath ?? (authType === 'sqlite' ? './lilybails_auth.db' : './lilybails_auth')
	const pairingCode = options.pairingCode ?? DEFAULT_PAIRING_CODE
	const sockLogger = options.socketConfig?.logger ?? logger.child({ class: LILYBAILS_NAME })

	const authBackend =
		authType === 'sqlite' ? await useSqliteAuthState({ dbPath: authPath }) : await useMultiFileAuthState(authPath)

	let version = options.socketConfig?.version
	if (!version) {
		try {
			const latest = await fetchLatestBaileysVersion()
			version = latest.version
		} catch {
			// fall back to bundled version in DEFAULT_CONNECTION_CONFIG
		}
	}

	const boot = async (): Promise<ReturnType<typeof makeWASocket>> => {
		const sock = makeWASocket({
			...(version ? { version } : {}),
			logger: sockLogger,
			browser: Browsers.lilybails('Chrome'),
			defaultPairingCode: pairingCode,
			generateHighQualityLinkPreview: true,
			markOnlineOnConnect: true,
			...options.socketConfig,
			auth: {
				creds: authBackend.state.creds,
				keys: makeCacheableSignalKeyStore(authBackend.state.keys, sockLogger)
			}
		})

		sock.ev.on('creds.update', authBackend.saveCreds)

		if (options.enableGames !== false) {
			sock.lily.enableGames()
		}

		let pairingRequested = false
		sock.ev.on('connection.update', async update => {
			const { connection, lastDisconnect, qr } = update

			if (qr && !sock.authState.creds.registered && options.phoneNumber && !pairingRequested) {
				pairingRequested = true
				try {
					const { code, formatted } = await sock.lily.requestLilyPairingCode(options.phoneNumber, pairingCode)
					if (options.onPairingCode) {
						options.onPairingCode(code, formatted)
					} else {
						console.log(`\n🐱 [${LILYBAILS_NAME} v${LILYBAILS_VERSION}] Kode Perangkat Tertaut: ${formatted}\n`)
					}
				} catch (err) {
					pairingRequested = false
					sockLogger.error({ err }, 'LilyBails pairing code request failed')
				}
			}

			if (connection === 'close') {
				const code = (lastDisconnect?.error as Boom)?.output?.statusCode
				const shouldReconnect = options.autoReconnect !== false && code !== DisconnectReason.loggedOut
				if (shouldReconnect) {
					setTimeout(() => {
						void boot()
					}, 2000)
				}
			}
		})

		await options.onReady?.(sock)
		return sock
	}

	return boot()
}

export { formatPairingCode }
