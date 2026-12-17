import type { WAMessage } from '../Types'

export type VCardContactInput = {
	fullName: string
	phoneNumber: string
	org?: string
	email?: string
	website?: string
	note?: string
}

/** Generates a clean vCard 3.0 string for WhatsApp contact messages */
export const buildVCard = (contact: VCardContactInput): string => {
	const digits = contact.phoneNumber.replace(/[^0-9]/g, '')
	const lines = [
		'BEGIN:VCARD',
		'VERSION:3.0',
		`FN:${contact.fullName}`,
		`N:;${contact.fullName};;;`,
		...(contact.org ? [`ORG:${contact.org}`] : []),
		`TEL;type=CELL;type=VOICE;waid=${digits}:+${digits}`,
		...(contact.email ? [`EMAIL;type=INTERNET:${contact.email}`] : []),
		...(contact.website ? [`URL:${contact.website}`] : []),
		...(contact.note ? [`NOTE:${contact.note}`] : []),
		'END:VCARD'
	]
	return lines.join('\n')
}

/**
 * Fake / Verified Quoted Message Builders (popular across Baileys mods).
 * Pass the returned `WAMessage` to `{ quoted: createFakeQuoted.verifiedWhatsApp('LilyBails ✨') }`.
 */
export const createFakeQuoted = {
	/** Official WhatsApp verified account quote (`0@s.whatsapp.net`) */
	verifiedWhatsApp(text = 'LilyBails Official ✨', remoteJid = 'status@broadcast'): WAMessage {
		return {
			key: {
				fromMe: false,
				participant: '0@s.whatsapp.net',
				remoteJid
			},
			message: {
				conversation: text
			}
		}
	},

	/** Status broadcast quoted bubble */
	status(text = 'LilyBails Status ✨', participant = '0@s.whatsapp.net'): WAMessage {
		return {
			key: {
				fromMe: false,
				participant,
				remoteJid: 'status@broadcast'
			},
			message: {
				extendedTextMessage: { text }
			}
		}
	},

	/** Location card quote */
	location(name = 'LilyBails HQ', degreesLatitude = -6.2088, degreesLongitude = 106.8456, jpegThumbnail?: Uint8Array): WAMessage {
		return {
			key: {
				fromMe: false,
				participant: '0@s.whatsapp.net',
				remoteJid: 'status@broadcast'
			},
			message: {
				locationMessage: {
					name,
					degreesLatitude,
					degreesLongitude,
					jpegThumbnail
				}
			}
		}
	},

	/** Catalog Order card quote */
	order(
		orderTitle = 'LilyBails Store',
		itemCount = 1,
		totalAmount1000 = 100_000_000,
		totalCurrencyCode = 'IDR',
		thumbnail?: Uint8Array
	): WAMessage {
		return {
			key: {
				fromMe: false,
				participant: '0@s.whatsapp.net',
				remoteJid: 'status@broadcast'
			},
			message: {
				orderMessage: {
					itemCount,
					status: 1,
					surface: 1,
					message: orderTitle,
					orderTitle,
					sellerJid: '0@s.whatsapp.net',
					totalAmount1000,
					totalCurrencyCode,
					thumbnail
				}
			}
		}
	},

	/** Contact vCard quote */
	contact(fullName: string, phoneNumber: string): WAMessage {
		return {
			key: {
				fromMe: false,
				participant: '0@s.whatsapp.net',
				remoteJid: 'status@broadcast'
			},
			message: {
				contactMessage: {
					displayName: fullName,
					vcard: buildVCard({ fullName, phoneNumber })
				}
			}
		}
	},

	/** WhatsApp Channel / Newsletter quote */
	newsletter(newsletterJid: string, newsletterName = 'LilyBails Channel', serverMessageId = 100): WAMessage {
		return {
			key: {
				fromMe: false,
				remoteJid: newsletterJid,
				participant: '0@s.whatsapp.net'
			},
			message: {
				newsletterAdminInviteMessage: {
					newsletterJid,
					newsletterName,
					caption: `Channel #${serverMessageId}`
				}
			}
		}
	},

	/** Payment Request quote */
	payment(amount = 100000, currency = 'IDR', note = 'LilyBails Payment ✨'): WAMessage {
		return {
			key: {
				fromMe: false,
				participant: '0@s.whatsapp.net',
				remoteJid: 'status@broadcast'
			},
			message: {
				requestPaymentMessage: {
					currencyCodeIso4217: currency,
					amount1000: Math.round(amount * 1000),
					requestFrom: '0@s.whatsapp.net',
					noteMessage: { extendedTextMessage: { text: note } }
				}
			}
		}
	}
}
