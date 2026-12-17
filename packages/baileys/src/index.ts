/**
 * LilyBails — Supercharged Full-Featured Modded Baileys WhatsApp Web API.
 *
 * Includes everything from Baileys v7.2.2 + custom `LILYMIAW` Linked Devices pairing,
 * clickable in-WhatsApp games & HTML5 WebView Arcade, Video-to-Live-Photo (Motion Photo),
 * NativeFlow buttons / carousels / flows / open_webview, AI Rich Responses, Albums,
 * HD media, Image Polls, Sticker EXIF, Status Mentions, Group Status, Serializer, & Automation.
 *
 * @packageDocumentation
 */
import makeWASocket, { makeLilySocket } from './Socket/index'

export { proto } from 'protococktail'
export * from './Utils/index'
export * from './Types/index'
export * from './Defaults/index'
export * from './WABinary/index'
export * from './WAM/index'
export * from './WAUSync/index'
export * from './Lily/index'

export type WASocket = ReturnType<typeof makeWASocket>
export type LilySocket = WASocket
export { makeWASocket, makeLilySocket }
export default makeWASocket
