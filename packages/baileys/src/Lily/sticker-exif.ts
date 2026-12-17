import { spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { WAMediaUpload } from '../Types'
import { resolveMediaToBuffer } from './live-photo'

export type StickerExifMetadata = {
	packId?: string
	packname?: string
	author?: string
	emojis?: string[]
	androidAppStoreLink?: string
	iosAppStoreLink?: string
	isAvatarSticker?: boolean
}

const EXIF_HEADER_PREFIX = Buffer.from([
	0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16,
	0x00, 0x00, 0x00
])

/** Builds the raw WhatsApp EXIF binary payload for a WebP sticker */
export const createStickerExifBuffer = (metadata: StickerExifMetadata = {}): Buffer => {
	const jsonObj: Record<string, unknown> = {
		'sticker-pack-id': metadata.packId ?? `lilybails.${randomBytes(6).toString('hex')}`,
		'sticker-pack-name': metadata.packname ?? 'LilyBails Sticker',
		'sticker-pack-publisher': metadata.author ?? 'LilyBails ✨',
		emojis: metadata.emojis?.length ? metadata.emojis : ['✨']
	}
	if (metadata.androidAppStoreLink) {
		jsonObj['android-app-store-link'] = metadata.androidAppStoreLink
	}

	if (metadata.iosAppStoreLink) {
		jsonObj['ios-app-store-link'] = metadata.iosAppStoreLink
	}

	if (metadata.isAvatarSticker) {
		jsonObj['is-avatar-sticker'] = 1
	}

	const jsonBuf = Buffer.from(JSON.stringify(jsonObj), 'utf8')
	const header = Buffer.from(EXIF_HEADER_PREFIX)
	header.writeUInt32LE(jsonBuf.length, 14)
	return Buffer.concat([header, jsonBuf])
}

type RiffChunk = { fourcc: string; data: Buffer }

const parseWebpChunks = (buf: Buffer): RiffChunk[] => {
	if (buf.length < 12 || buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WEBP') {
		throw new Error('Input buffer is not a valid WebP RIFF file')
	}

	const chunks: RiffChunk[] = []
	let offset = 12
	while (offset + 8 <= buf.length) {
		const fourcc = buf.subarray(offset, offset + 4).toString('ascii')
		const size = buf.readUInt32LE(offset + 4)
		const dataStart = offset + 8
		const dataEnd = Math.min(buf.length, dataStart + size)
		chunks.push({ fourcc, data: buf.subarray(dataStart, dataEnd) })
		offset = dataStart + size + (size % 2)
	}

	return chunks
}

const getCanvasDimensions = (chunks: RiffChunk[]): { width: number; height: number; hasAlpha: boolean; hasAnim: boolean } => {
	const vp8x = chunks.find(c => c.fourcc === 'VP8X')
	if (vp8x && vp8x.data.length >= 10) {
		const flags = vp8x.data[0]!
		const wMinus1 = vp8x.data[4]! | (vp8x.data[5]! << 8) | (vp8x.data[6]! << 16)
		const hMinus1 = vp8x.data[7]! | (vp8x.data[8]! << 8) | (vp8x.data[9]! << 16)
		return {
			width: wMinus1 + 1,
			height: hMinus1 + 1,
			hasAlpha: Boolean(flags & 0x10),
			hasAnim: Boolean(flags & 0x02)
		}
	}

	const vp8 = chunks.find(c => c.fourcc === 'VP8 ')
	if (vp8 && vp8.data.length >= 10 && vp8.data[3] === 0x9d && vp8.data[4] === 0x01 && vp8.data[5] === 0x2a) {
		return {
			width: vp8.data.readUInt16LE(6) & 0x3fff,
			height: vp8.data.readUInt16LE(8) & 0x3fff,
			hasAlpha: chunks.some(c => c.fourcc === 'ALPH'),
			hasAnim: false
		}
	}

	const vp8l = chunks.find(c => c.fourcc === 'VP8L')
	if (vp8l && vp8l.data.length >= 5 && vp8l.data[0] === 0x2f) {
		const bits = vp8l.data.readUInt32LE(1)
		return {
			width: (bits & 0x3fff) + 1,
			height: ((bits >> 14) & 0x3fff) + 1,
			hasAlpha: Boolean((bits >> 28) & 1),
			hasAnim: false
		}
	}

	return { width: 512, height: 512, hasAlpha: true, hasAnim: chunks.some(c => c.fourcc === 'ANIM') }
}

const serializeWebpChunks = (chunks: RiffChunk[]): Buffer => {
	const parts: Buffer[] = []
	for (const chunk of chunks) {
		const header = Buffer.alloc(8)
		header.write(chunk.fourcc, 0, 4, 'ascii')
		header.writeUInt32LE(chunk.data.length, 4)
		parts.push(header, chunk.data)
		if (chunk.data.length % 2 === 1) {
			parts.push(Buffer.from([0x00]))
		}
	}

	const body = Buffer.concat(parts)
	const riffHeader = Buffer.alloc(12)
	riffHeader.write('RIFF', 0, 4, 'ascii')
	riffHeader.writeUInt32LE(4 + body.length, 4)
	riffHeader.write('WEBP', 8, 4, 'ascii')
	return Buffer.concat([riffHeader, body])
}

/**
 * Pure-TypeScript WhatsApp Sticker EXIF writer (zero external dependencies!).
 * Injects `packname`, `author`, `packId`, and `emojis` directly into any static or animated WebP buffer.
 */
export const writeStickerExif = (webpBuffer: Buffer, metadata: StickerExifMetadata): Buffer => {
	const chunks = parseWebpChunks(webpBuffer).filter(c => c.fourcc !== 'EXIF')
	const exifData = createStickerExifBuffer(metadata)

	const existingVp8x = chunks.find(c => c.fourcc === 'VP8X')
	if (existingVp8x && existingVp8x.data.length >= 10) {
		const patched = Buffer.from(existingVp8x.data)
		patched[0] = patched[0]! | 0x08 // set EXIF flag
		existingVp8x.data = patched
	} else {
		const { width, height, hasAlpha, hasAnim } = getCanvasDimensions(chunks)
		const vp8xData = Buffer.alloc(10)
		let flags = 0x08 // EXIF bit
		if (hasAlpha) flags |= 0x10
		if (hasAnim) flags |= 0x02
		if (chunks.some(c => c.fourcc === 'ICCP')) flags |= 0x20
		if (chunks.some(c => c.fourcc === 'XMP ')) flags |= 0x04
		vp8xData[0] = flags
		const w = Math.max(0, width - 1)
		const h = Math.max(0, height - 1)
		vp8xData[4] = w & 0xff
		vp8xData[5] = (w >> 8) & 0xff
		vp8xData[6] = (w >> 16) & 0xff
		vp8xData[7] = h & 0xff
		vp8xData[8] = (h >> 8) & 0xff
		vp8xData[9] = (h >> 16) & 0xff
		chunks.unshift({ fourcc: 'VP8X', data: vp8xData })
	}

	chunks.push({ fourcc: 'EXIF', data: exifData })
	return serializeWebpChunks(chunks)
}

/** Reads WhatsApp Sticker EXIF JSON metadata from a WebP sticker buffer */
export const readStickerExif = (webpBuffer: Buffer): Record<string, unknown> | undefined => {
	try {
		const chunks = parseWebpChunks(webpBuffer)
		const exif = chunks.find(c => c.fourcc === 'EXIF')
		if (!exif || exif.data.length <= 22) return undefined
		const str = exif.data.subarray(22).toString('utf8')
		const start = str.indexOf('{')
		const end = str.lastIndexOf('}')
		if (start < 0 || end < start) return undefined
		return JSON.parse(str.slice(start, end + 1)) as Record<string, unknown>
	} catch {
		return undefined
	}
}

const isWebpBuffer = (buf: Buffer) =>
	buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP'

/**
 * Converts an image or video into a WhatsApp-ready 512×512 WebP sticker with EXIF metadata.
 * Uses `sharp` for images, or `ffmpeg` for videos/animated stickers.
 */
export const mediaToWebpSticker = async (
	input: WAMediaUpload | string,
	options: StickerExifMetadata & { isVideo?: boolean; fps?: number; maxDurationSec?: number; quality?: number } = {}
): Promise<Buffer> => {
	const raw = await resolveMediaToBuffer(input)
	let webp: Buffer

	if (isWebpBuffer(raw)) {
		webp = raw
	} else if (!options.isVideo) {
		try {
			const sharpMod = await import('sharp')
			const sharp = sharpMod.default ?? (sharpMod as any)
			webp = await sharp(raw)
				.resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
				.webp({ quality: options.quality ?? 85 })
				.toBuffer()
		} catch {
			webp = await convertWithFfmpeg(raw, false, options)
		}
	} else {
		webp = await convertWithFfmpeg(raw, true, options)
	}

	if (options.packname || options.author || options.emojis || options.packId) {
		return writeStickerExif(webp, options)
	}

	return webp
}

const convertWithFfmpeg = async (
	raw: Buffer,
	isVideo: boolean,
	options: { fps?: number; maxDurationSec?: number; quality?: number }
): Promise<Buffer> => {
	const id = `lily_stk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
	const inPath = join(tmpdir(), `${id}.${isVideo ? 'mp4' : 'bin'}`)
	const outPath = join(tmpdir(), `${id}.webp`)
	try {
		await fs.writeFile(inPath, raw)
		const vf = isVideo
			? `fps=${options.fps ?? 15},scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`
			: `scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`
		const args = [
			'-y',
			'-i',
			inPath,
			...(isVideo ? ['-t', String(options.maxDurationSec ?? 7), '-loop', '0', '-an'] : []),
			'-vcodec',
			'libwebp',
			'-vf',
			vf,
			'-q:v',
			String(options.quality ?? 75),
			outPath
		]
		const ok = await new Promise<boolean>(resolve => {
			const p = spawn('ffmpeg', args, { stdio: 'ignore' })
			p.on('error', () => resolve(false))
			p.on('close', code => resolve(code === 0))
		})
		if (!ok) {
			throw new Error('ffmpeg is required to convert video/media to WebP sticker')
		}

		return await fs.readFile(outPath)
	} finally {
		await fs.unlink(inPath).catch(() => undefined)
		await fs.unlink(outPath).catch(() => undefined)
	}
}
