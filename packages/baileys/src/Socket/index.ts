import { DEFAULT_CONNECTION_CONFIG } from '../Defaults'
import type { SocketStatus, UserFacingSocketConfig } from '../Types'
import { makeLilySocket } from './lily'

// export the last socket layer (LilyBails supercharged socket wrapping all Baileys layers)
const makeWASocket = (config: UserFacingSocketConfig) => {
	const newConfig = {
		...DEFAULT_CONNECTION_CONFIG,
		...config
	}

	const sock = makeLilySocket(newConfig)
	// the socket layers copy each other with `...sock`, which turns getters into the
	// value they had when the socket was created; define the live ones on the final object
	const { creds } = sock.authState
	return Object.defineProperties(sock, {
		user: {
			get: () => creds.me,
			enumerable: true,
			configurable: true
		},
		status: {
			get: sock.getStatus,
			enumerable: true,
			configurable: true
		}
	}) as typeof sock & {
		/** Where the socket is in its life: see `SocketStatus`. */
		readonly status: SocketStatus
	}
}

export { makeLilySocket }
export default makeWASocket
