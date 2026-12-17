import { spawn } from 'child_process'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { WAMediaUpload } from '../Types'

const XMP_NAMESPACE_PREFIX = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii')

// Valid minimal 1x1 dark purple JPEG fallback when neither cover image nor ffmpeg is available
const FALLBACK_POSTER_JPEG = Buffer.from(
	'/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
	'base64'
)

export type LivePhotoMode = 'native' | 'motion_jpeg' | 'both' | 'ptv' | 'gif'

export type VideoToLivePhotoOptions = {
	/** Source video (Buffer, file path, URL, or stream) */
	video: WAMediaUpload | string
	/** Optional custom still cover image (JPEG/PNG). If omitted, LilyBails extracts a frame from the video. */
	coverImage?: WAMediaUpload | string
	/** Timestamp offset in seconds to capture poster frame from the video (default: 0.3s) */
	posterTimeSec?: number
	/** Presentation timestamp offset in milliseconds for WhatsApp's `motionPhotoPresentationOffsetMs` (default: 0) */
	presentationOffsetMs?: number
}

export type LivePhotoBuildResult = {
	/** Still JPEG cover image (used as WhatsApp `MOTION_PHOTO_PARENT`) */
	coverJpeg: Buffer
	/** Raw MP4 video bytes (used as WhatsApp `MOTION_PHOTO_CHILD`) */
	videoBuffer: Buffer
	/** Standalone Google/Android Motion Photo v2 JPEG with XMP metadata + embedded MP4 trailer */
	motionPhotoJpeg: Buffer
	/** Presentation offset in ms */
	presentationOffsetMs: number
}

/** Resolves a `WAMediaUpload | string` into a raw `Buffer` */
export const resolveMediaToBuffer = async (input: WAMediaUpload | string): Promise<Buffer> => {
	if (Buffer.isBuffer(input)) {
		return input
	}

	if (typeof input === 'string') {
		if (/^https?:\/\//i.test(input)) {
			const res = await fetch(input)
			if (!res.ok) {
				throw new Error(`Failed to fetch media URL (${res.status}): ${input}`)
			}

			return Buffer.from(await res.arrayBuffer())
		}

		return fs.readFile(input)
	}

	if ('url' in input) {
		const urlStr = input.url.toString()
		if (/^https?:\/\//i.test(urlStr)) {
			const res = await fetch(urlStr)
			if (!res.ok) {
				throw new Error(`Failed to fetch media URL (${res.status}): ${urlStr}`)
			}

			return Buffer.from(await res.arrayBuffer())
		}

		return fs.readFile(urlStr)
	}

	if ('stream' in input) {
		const chunks: Buffer[] = []
		for await (const chunk of input.stream) {
			chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
		}

		return Buffer.concat(chunks)
	}

	throw new Error('Unsupported media input')
}

const buildMotionPhotoXmpXml = (videoLength: number, presentationOffsetUs: number) =>
	`<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
	`<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="LilyBails MotionPhoto Engine">` +
	`<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
	`<rdf:Description rdf:about="" ` +
	`xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" ` +
	`xmlns:Container="http://ns.google.com/photos/1.0/container/" ` +
	`xmlns:Item="http://ns.google.com/photos/1.0/container/item/" ` +
	`GCamera:MotionPhoto="1" ` +
	`GCamera:MotionPhotoVersion="1" ` +
	`GCamera:MotionPhotoPresentationTimestampUs="${Math.max(0, Math.round(presentationOffsetUs))}">` +
	`<Container:Directory><rdf:Seq>` +
	`<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg"/></rdf:li>` +
	`<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="MotionPhoto" Item:Mime="video/mp4" Item:Length="${videoLength}" Item:Padding="0"/></rdf:li>` +
	`</rdf:Seq></Container:Directory>` +
	`</rdf:Description></rdf:RDF></x:xmpmeta>` +
	`<?xpacket end="w"?>`

/**
 * Pure TypeScript builder for **Google / Android Motion Photo v2 (Live Photo JPEG)**.
 *
 * Injects an `APP1` XMP metadata segment (`GCamera:MotionPhoto=1` + `Container:Directory`)
 * right after the JPEG SOI marker (`FF D8`) and appends the MP4 video payload after the JPEG bytes.
 * Android/Pixel/Samsung/Google Photos galleries natively recognize and animate this JPEG as a Live Photo!
 */
export const buildMotionPhotoJpeg = (
	jpegBuffer: Buffer,
	mp4Buffer: Buffer,
	presentationOffsetUs = 0
): Buffer => {
	if (jpegBuffer.length < 4 || jpegBuffer[0] !== 0xff || jpegBuffer[1] !== 0xd8) {
		throw new Error('Cover image must be a valid JPEG buffer (starts with FF D8)')
	}

	const xmpBody = Buffer.from(buildMotionPhotoXmpXml(mp4Buffer.length, presentationOffsetUs), 'utf8')
	const payload = Buffer.concat([XMP_NAMESPACE_PREFIX, xmpBody])
	const segLen = payload.length + 2
	if (segLen > 0xffff) {
		throw new Error('XMP segment exceeds JPEG APP1 maximum length')
	}

	const app1Header = Buffer.alloc(4)
	app1Header[0] = 0xff
	app1Header[1] = 0xe1 // APP1 marker
	app1Header.writeUInt16BE(segLen, 2)

	// SOI (FF D8) + APP1 XMP segment + rest of JPEG + appended MP4 trailer
	return Buffer.concat([jpegBuffer.subarray(0, 2), app1Header, payload, jpegBuffer.subarray(2), mp4Buffer])
}

/** Checks whether a JPEG buffer contains Motion Photo XMP metadata */
export const isMotionPhotoJpeg = (buffer: Buffer): boolean => {
	if (buffer.length < 64 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
		return false
	}

	const head = buffer.subarray(0, Math.min(buffer.length, 65536)).toString('utf8')
	return head.includes('GCamera:MotionPhoto="1"') || head.includes('GCamera:MicroVideo="1"')
}

/** Extracts the embedded MP4 video from a Motion Photo JPEG (returns `undefined` if not a Motion Photo) */
export const extractVideoFromMotionPhoto = (buffer: Buffer): Buffer | undefined => {
	const head = buffer.subarray(0, Math.min(buffer.length, 65536)).toString('utf8')

	// Motion Photo v2: Item:Length="<bytes>"
	const lengthMatch =
		head.match(/Item:Semantic="MotionPhoto"[^>]*Item:Length="(\d+)"/) ||
		head.match(/Item:Length="(\d+)"[^>]*Item:Semantic="MotionPhoto"/) ||
		head.match(/GCamera:MicroVideoOffset="(\d+)"/)

	if (lengthMatch) {
		const videoLen = Number(lengthMatch[1])
		if (videoLen > 0 && videoLen < buffer.length) {
			return buffer.subarray(buffer.length - videoLen)
		}
	}

	// Fallback: search for MP4 `ftyp` box after JPEG EOI (`FF D9`)
	const ftypIdx = buffer.indexOf(Buffer.from('ftyp', 'ascii'))
	if (ftypIdx >= 4) {
		return buffer.subarray(ftypIdx - 4)
	}

	return undefined
}

let resolvedFfmpegBin: string | undefined

const getFfmpegBin = async (): Promise<string> => {
	if (resolvedFfmpegBin) return resolvedFfmpegBin
	if (process.env.FFMPEG_PATH) {
		resolvedFfmpegBin = process.env.FFMPEG_PATH
		return resolvedFfmpegBin
	}

	try {
		const mod = (await import('ffmpeg-static' as string)) as { default?: string }
		if (typeof mod?.default === 'string' && mod.default.length > 0) {
			resolvedFfmpegBin = mod.default
			return resolvedFfmpegBin
		}
	} catch {
		// fall back to system PATH ffmpeg
	}

	resolvedFfmpegBin = 'ffmpeg'
	return resolvedFfmpegBin
}

const runFfmpeg = async (args: string[]): Promise<boolean> => {
	const bin = await getFfmpegBin()
	return new Promise(resolve => {
		const proc = spawn(bin, args, { stdio: 'ignore' })
		proc.on('error', () => resolve(false))
		proc.on('close', code => resolve(code === 0))
	})
}

const ensureJpeg = async (imgBuf: Buffer): Promise<Buffer> => {
	if (imgBuf.length >= 2 && imgBuf[0] === 0xff && imgBuf[1] === 0xd8) {
		return imgBuf
	}

	try {
		const sharpMod = await import('sharp')
		const sharp = sharpMod.default ?? (sharpMod as any)
		return await sharp(imgBuf).jpeg({ quality: 90 }).toBuffer()
	} catch {
		// fall back to jimp if available
		try {
			const jimpMod = (await import('jimp')) as any
			const Jimp = jimpMod.Jimp ?? jimpMod.default
			if (Jimp?.read) {
				const image = await Jimp.read(imgBuf)
				return await image.getBuffer('image/jpeg')
			}
		} catch {
			// ignore
		}
	}

	throw new Error('Could not convert cover image to JPEG (pass a JPEG buffer or install sharp)')
}

/**
 * Extracts a crisp JPEG poster frame from a video using `ffmpeg` (if installed on the system).
 * Falls back gracefully to a minimal valid JPEG if `ffmpeg` is unavailable.
 */
export const extractPosterFromVideo = async (videoBuffer: Buffer, timeOffsetSec = 0.3): Promise<Buffer> => {
	const id = `lily_lp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
	const inPath = join(tmpdir(), `${id}.mp4`)
	const outPath = join(tmpdir(), `${id}.jpg`)
	try {
		await fs.writeFile(inPath, videoBuffer)
		const ok = await runFfmpeg([
			'-y',
			'-ss',
			String(Math.max(0, timeOffsetSec)),
			'-i',
			inPath,
			'-frames:v',
			'1',
			'-q:v',
			'2',
			outPath
		])
		if (ok) {
			return await fs.readFile(outPath)
		}

		// Try frame 0 if video is shorter than timeOffsetSec
		const okZero = await runFfmpeg(['-y', '-i', inPath, '-frames:v', '1', '-q:v', '2', outPath])
		if (okZero) {
			return await fs.readFile(outPath)
		}
	} catch {
		// fallback below
	} finally {
		await fs.unlink(inPath).catch(() => undefined)
		await fs.unlink(outPath).catch(() => undefined)
	}

	return FALLBACK_POSTER_JPEG
}

/**
 * Converts any video into a **Live Photo / Motion Photo** bundle:
 * - Extracts (or converts) the JPEG still cover photo (`coverJpeg`)
 * - Builds a standards-compliant Google/Android Motion Photo JPEG (`motionPhotoJpeg`)
 * - Returns both components ready for WhatsApp's native `MOTION_PHOTO` protocol OR `.jpg` Live Photo export!
 */
export const videoToLivePhoto = async (options: VideoToLivePhotoOptions): Promise<LivePhotoBuildResult> => {
	const videoBuffer = await resolveMediaToBuffer(options.video)
	const presentationOffsetMs = options.presentationOffsetMs ?? 0

	const coverJpeg = options.coverImage
		? await ensureJpeg(await resolveMediaToBuffer(options.coverImage))
		: await extractPosterFromVideo(videoBuffer, options.posterTimeSec ?? 0.3)

	const motionPhotoJpeg = buildMotionPhotoJpeg(coverJpeg, videoBuffer, presentationOffsetMs * 1000)

	return {
		coverJpeg,
		videoBuffer,
		motionPhotoJpeg,
		presentationOffsetMs
	}
}
