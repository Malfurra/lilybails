import { platform, release } from 'os'
import { proto } from 'protococktail'
import type { BrowsersMap } from '../Types'

const PLATFORM_MAP = {
	aix: 'AIX',
	darwin: 'Mac OS',
	win32: 'Windows',
	android: 'Android',
	freebsd: 'FreeBSD',
	openbsd: 'OpenBSD',
	sunos: 'Solaris',
	linux: undefined,
	haiku: undefined,
	cygwin: undefined,
	netbsd: undefined
}

export const Browsers: BrowsersMap = {
	ubuntu: browser => ['Ubuntu', browser, '22.04.4'],
	macOS: browser => ['Mac OS', browser, '14.4.1'],
	baileys: browser => ['Baileys', browser, '6.5.0'],
	lilybails: (browser = 'Chrome') => ['LilyBails', browser, '1.0.0'],
	windows: browser => ['Windows', browser, '10.0.22631'],
	android: browser => [browser, 'Android', ''],
	/** The appropriate browser based on your OS & release */
	appropriate: browser => [PLATFORM_MAP[platform()] || 'Ubuntu', browser, release()]
}

/** Formats an 8-char pairing code like `LILYMIAW` into `LILY-MIAW` for display */
export const formatPairingCode = (code: string) => {
	const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
	return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean
}

export const getPlatformId = (browser: string) => {
	const platformType = proto.DeviceProps.PlatformType[browser.toUpperCase() as any]
	return platformType ? platformType.toString() : '1' //chrome
}
