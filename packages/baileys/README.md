# 🐱 LilyBails (`@lilymiaw/baileys`) — Supercharged Full-Featured Mod Baileys

**LilyBails** adalah modifikasi lengkap dari **Baileys v7.2.2** (dengan Rust/WASM `baileys-core`, `libsignal`, `protococktail`, dan `baileys-voip`) yang menggabungkan **seluruh fitur Baileys resmi + fitur-fitur mod Baileys terlengkap di seluruh dunia**:

- 🔑 **Default Custom Pairing Code `LILYMIAW` (`LILY-MIAW`)** via Perangkat Tertaut (Linked Devices), dengan nama perangkat **`LilyBails`**
- 🎮 **Clickable In-WhatsApp Game Engine (8 Game Klik Langsung di WA + 4 Game HTML5 WebView)** — main game klik-klik kayak web HTML langsung di dalam WhatsApp!
- 📸 **Video to Live Photo (`sendLivePhoto` / `videoToLivePhoto`)** — mendukung **WhatsApp Native Motion Photo (`AssociationType.MOTION_PHOTO`)**, **Google/Android Motion Photo v2 JPEG (XMP + embedded MP4)**, **PTV Video Note**, dan **Auto-Loop GIF**!
- 🎛️ **Full Interactive Suite**: NativeFlow (`quick_reply`, `single_select`, `cta_url`, `cta_copy`, `cta_call`, `open_webview`, `galaxy_message` WhatsApp Flows, `cta_reminder`, `address_message`, `send_location`, `catalog_message`, `cta_catalog`, `review_and_pay`, `payment_info`, `call_permission_request`, `form_message`), Legacy Buttons, Lists, Templates, **Swipeable Carousel**, dan shorthand kompatibel mod lain (`{ text, buttons }`, `{ text, interactiveButtons }`, `{ text, sections }`)!
- 🧠 **AI Rich Response (`sendRichResponse` & `ai: true`)**: Tabel native WhatsApp, Syntax-Highlighted Code Block, LaTeX, Map, Inline Image, dan `<bot biz_bot="1"/>` badge!
- 🎞️ **Album, HD Dual Upload, Image Poll, Sound Sticker & EXIF**: `sendAlbum`, `sendHDImage`, `sendHDVideo`, `sendImagePoll`, `sendStickerWithExif` (zero-dependency pure TS WebP RIFF EXIF writer!), `sendVoiceNote` dengan waveform otomatis, `sendViewOnce` & `readViewOnce`!
- 📢 **Status Mention, Group Status, Channel/Newsletter, Communities & VoIP Calls**: `sendStatusMention` (auto-resolve anggota grup!), `sendGroupStatus`, `sendNewsletterInvite`, `sendEvent`, `sendRequestPayment`, `sendPaymentInvite`, `sendOrder`, `sendPollResult`, `sendScheduledCall`, `sendSpoiler`, `sendLiveLocation`, `sendContact`!
- 🔗 **Built-in Fullscreen Channel Media Attribution**: Seluruh media foto, video, PTV, dan Live Photo otomatis menyertakan anotasi saluran resmi **Noya Company's** (`https://whatsapp.com/channel/0029VbCQC7D9RZAOyYQTcg1P`) pada tombol **Lihat saluran** di mode layar penuh tanpa label *Diteruskan* di bubble chat.
- 🧩 **Message Serializer & Bot Automation**: `sock.serializeMessage(msg)` (`m.reply`, `m.react`, `m.download`, `m.edit`, `m.delete`, `m.pin`, `m.quoted`, `m.clickedId`), `createFakeQuoted`, `enableAntiCall`, `enableAutoRead`, `enableAntiDelete`, `tagAll`, `hidetag`, `resolveLid` / `resolvePn`!

---

## 🚀 Cara Menjalankan Demo Bot (`LILY-MIAW`)

```bash
# Build library
pnpm run build

# Jalankan demo bot LilyBails (otomatis minta nomor WA & pairing dengan kode LILY-MIAW)
pnpm run demo
```

Atau jalankan langsung dengan nomor WA:
```bash
WA_PHONE=6281234567890 pnpm run demo
```

Buka WhatsApp di HP → **Perangkat Tertaut (Linked Devices)** → **Tautkan Perangkat** → **Tautkan dengan nomor telepon saja** → masukkan kode **`LILY-MIAW`**!

---

## 💻 Contoh Penggunaan Cepat

### 1. Koneksi Cepat dengan Kode `LILYMIAW`
```ts
import { startLilySocket } from '@lilymiaw/baileys'

const sock = await startLilySocket({
	authPath: './lilybails_session',
	phoneNumber: '6281234567890',
	pairingCode: 'LILYMIAW', // default otomatis LILYMIAW (LILY-MIAW)
	enableGames: true
})
```

### 2. Main Game Klik Langsung di WA + HTML5 WebView Arcade
```ts
// Game klik langsung di chat WhatsApp (Tic-Tac-Toe, Bom Klik, Quiz, Suit, Blackjack, RPG, Slot, Tebak Angka)
await sock.lily.game.sendArcadeMenu(sock, jid)
await sock.lily.game.startGame(sock, jid, 'tictactoe', senderJid)

// Game HTML5 Canvas yang terbuka langsung di dalam WhatsApp WebView (open_webview)
const webServer = sock.lily.createWebGameServer({ port: 3737, publicUrl: 'https://arcade.domainkamu.com' })
await webServer.start()
await webServer.sendWebGameButton(sock, jid, 'lily-jump', { playerName: 'Yasin' })
```

### 3. Video to Live Photo (Motion Photo)
```ts
// Native WhatsApp Live Photo (imageMessage + MOTION_PHOTO child video)
await sock.sendLivePhoto(jid, {
	video: './clip.mp4',
	mode: 'native', // 'native' | 'motion_jpeg' | 'both' | 'ptv' | 'gif'
	caption: '📸 Live Photo dari Video!'
})
```

### 4. Interactive Buttons, Carousel, WebView, Flows & AI Rich Response
```ts
// Shorthand mod Baileys
await sock.sendMessage(jid, {
	text: 'Pilih menu di bawah!',
	footer: 'LilyBails ✨',
	interactiveButtons: [
		{ type: 'quick_reply', id: 'btn_1', text: '✨ Klik Aku' },
		{ type: 'cta_copy', text: '📋 Salin Kode', code: 'LILYMIAW' }
	]
})

// AI Rich Response (Tabel + Code Block + <bot biz_bot="1"/>)
await sock.sendRichResponse(jid, [
	{ type: 'text', text: 'Hasil Analisis LilyBails:' },
	{ type: 'table', title: 'Statistik', headers: ['Item', 'Nilai'], rows: [['Speed', '⚡ Fast'], ['Mode', '🐱 Lily']] },
	{ type: 'code', language: 'ts', code: `console.log('LILYMIAW!')` }
])
```

### 5. Album, HD Media, Image Poll, Sticker EXIF, Status Mention, View-Once
```ts
// 1 baris kirim Album
await sock.sendAlbum(jid, [
	{ image: { url: './foto1.jpg' }, caption: 'Foto 1' },
	{ image: { url: './foto2.jpg' }, caption: 'Foto 2' }
])

// Sticker dengan EXIF tanpa dependency tambahan
await sock.sendStickerWithExif(jid, './gambar.png', { packname: 'LilyBails', author: 'LilyMiaw' })

// Status Mention (otomatis ambil semua anggota grup!)
await sock.sendStatusMention(['120363xxxx@g.us'], { text: 'Halo semua dari status LilyBails!' })

// Baca View-Once
const vo = readViewOnce(msg, sock)
if (vo.isViewOnce) {
	const buffer = await vo.download()
}
```
