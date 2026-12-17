import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { URL } from 'url'
import type { GameSocketLike } from './game-engine'

export type WebGameId = 'hub' | 'lily-jump' | 'snake' | '2048' | 'memory'

export type WebGameScoreEvent = {
	game: WebGameId | string
	score: number
	chatJid?: string
	playerName?: string
	timestamp: number
}

export type LilyWebGameServerOptions = {
	port?: number
	host?: string
	/** Public HTTPS/HTTP base URL (e.g. from Cloudflare Tunnel / ngrok / VPS domain) used in WhatsApp buttons */
	publicUrl?: string
	/** Optional callback invoked whenever a player submits a score from WhatsApp's in-app WebView */
	onScore?: (event: WebGameScoreEvent) => void | Promise<void>
	/** If a socket is attached, high scores are automatically posted back into the player's WhatsApp chat */
	sock?: GameSocketLike
}

const SHARED_STYLE = `
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;user-select:none}
body{margin:0;min-height:100vh;background:radial-gradient(circle at top,#1f1147,#0b0818 70%);color:#f8fafc;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:flex;flex-direction:column;align-items:center;padding:14px}
.card{width:100%;max-width:420px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:18px;padding:16px;backdrop-filter:blur(12px);box-shadow:0 18px 40px rgba(0,0,0,.45)}
h1{margin:0 0 6px;font-size:20px;text-align:center;background:linear-gradient(90deg,#f472b6,#a78bfa,#38bdf8);-webkit-background-clip:text;-webkit-text-fill-color:transparent}
.sub{text-align:center;color:#cbd5e1;font-size:13px;margin:0 0 14px}
.hud{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-weight:700;font-size:14px}
.pill{background:rgba(255,255,255,.1);padding:6px 12px;border-radius:999px}
canvas{display:block;width:100%;height:auto;border-radius:14px;background:#0f172a;border:1px solid rgba(255,255,255,.15);touch-action:none}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;padding:12px;border:none;border-radius:12px;background:linear-gradient(135deg,#ec4899,#8b5cf6);color:#fff;font-weight:700;font-size:15px;cursor:pointer;text-decoration:none;margin-top:10px}
.btn:active{transform:scale(.97)}
.btn-ghost{background:rgba(255,255,255,.1);color:#e2e8f0}
.grid{display:grid;gap:10px}
.dpad{display:grid;grid-template-columns:repeat(3,64px);justify-content:center;gap:8px;margin-top:12px}
.dpad button{height:52px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.1);color:#fff;font-size:20px;cursor:pointer}
.dpad button:active{background:#8b5cf6}
.toast{margin-top:8px;text-align:center;font-size:12px;color:#86efac;min-height:18px}
`

const SCORE_CLIENT_JS = `
const params = new URLSearchParams(location.search);
const chatJid = params.get('chat') || '';
const playerName = params.get('name') || 'Player';
async function reportScore(game, score) {
  const el = document.getElementById('toast');
  try {
    await fetch('/api/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game, score, chatJid, playerName })
    });
    if (el) el.textContent = '✅ Skor ' + score + ' terkirim ke chat WhatsApp!';
  } catch {
    if (el) el.textContent = '🏆 Skor tersimpan lokal: ' + score;
  }
}
`

const pageShell = (title: string, bodyHtml: string) => `<!doctype html>
<html lang="id"><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<title>${title} — LilyBails Arcade</title>
<style>${SHARED_STYLE}</style>
</head><body>
<div class="card">${bodyHtml}<div id="toast" class="toast"></div></div>
</body></html>`

const renderHubPage = (leaderboard: WebGameScoreEvent[], queryStr: string) => {
	const games = [
		{ id: 'lily-jump', icon: '🐱', name: 'Lily Jump', desc: 'Tap-to-fly Flappy Cat neon arcade' },
		{ id: 'snake', icon: '🐍', name: 'Neon Snake', desc: 'Swipe & D-Pad ular klasik super mulus' },
		{ id: '2048', icon: '🧩', name: '2048 Glow', desc: 'Gabungkan angka sampai 2048' },
		{ id: 'memory', icon: '🃏', name: 'Memory Miaw', desc: 'Cocokkan 8 pasang kartu emoji' }
	]
	const lbHtml = leaderboard.length
		? `<div style="margin-top:14px;font-size:13px"><b>🏆 Top Skor Terbaru</b><div style="margin-top:6px;display:grid;gap:4px">${leaderboard
				.slice(0, 5)
				.map(
					(e, i) =>
						`<div style="display:flex;justify-content:space-between;background:rgba(255,255,255,.06);padding:6px 10px;border-radius:8px"><span>${i + 1}. ${escapeHtml(e.playerName || 'Player')} (${escapeHtml(e.game)})</span><b>${e.score}</b></div>`
				)
				.join('')}</div></div>`
		: ''

	return pageShell(
		'LilyBails Web Arcade',
		`<h1>🐱 LilyBails Web Arcade</h1>
		<p class="sub">Main game HTML5 langsung di dalam WhatsApp WebView!</p>
		<div class="grid">
			${games
				.map(
					g =>
						`<a class="btn" href="/play/${g.id}${queryStr}">${g.icon} ${g.name} <span style="font-weight:400;font-size:12px;opacity:.85">— ${g.desc}</span></a>`
				)
				.join('')}
		</div>
		${lbHtml}`
	)
}

const renderLilyJumpPage = (queryStr: string) =>
	pageShell(
		'Lily Jump',
		`<h1>🐱 Lily Jump</h1>
		<div class="hud"><span class="pill">Skor: <b id="sc">0</b></span><span class="pill">Best: <b id="best">0</b></span></div>
		<canvas id="c" width="360" height="460"></canvas>
		<button class="btn" id="restart">🔄 Main Ulang</button>
		<a class="btn btn-ghost" href="/${queryStr}">⬅️ Kembali ke Arcade</a>
		<script>
		${SCORE_CLIENT_JS}
		const c=document.getElementById('c'),ctx=c.getContext('2d'),scEl=document.getElementById('sc'),bestEl=document.getElementById('best');
		let best=+localStorage.getItem('lilyjump_best')||0; bestEl.textContent=best;
		let y,vy,pipes,score,dead,frame;
		function reset(){y=200;vy=0;pipes=[];score=0;dead=false;frame=0;scEl.textContent=0;}
		function flap(){if(dead){reset();return;}vy=-6.6;}
		c.addEventListener('pointerdown',flap);
		document.getElementById('restart').onclick=reset;
		reset();
		function loop(){
			ctx.fillStyle='#0f172a';ctx.fillRect(0,0,360,460);
			if(!dead){
				frame++;vy+=0.34;y+=vy;
				if(frame%95===0){const gap=128,top=50+Math.random()*(460-gap-120);pipes.push({x:360,top,gap,passed:false});}
				for(const p of pipes){
					p.x-=2.5;
					if(!p.passed&&p.x+48<75){p.passed=true;score++;scEl.textContent=score;}
					if(75+16>p.x&&75-16<p.x+48&&(y-16<p.top||y+16>p.top+p.gap)) dead=true;
				}
				pipes=pipes.filter(p=>p.x>-60);
				if(y<16||y>444) dead=true;
				if(dead){
					if(score>best){best=score;localStorage.setItem('lilyjump_best',best);bestEl.textContent=best;}
					reportScore('lily-jump',score);
				}
			}
			for(const p of pipes){
				ctx.fillStyle='#a855f7';ctx.fillRect(p.x,0,48,p.top);ctx.fillRect(p.x,p.top+p.gap,48,460);
			}
			ctx.font='30px serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('🐱',75,y);
			if(dead){
				ctx.fillStyle='rgba(0,0,0,.62)';ctx.fillRect(0,0,360,460);
				ctx.fillStyle='#fff';ctx.font='bold 24px system-ui';ctx.fillText('GAME OVER',180,205);
				ctx.font='16px system-ui';ctx.fillText('Skor: '+score+' • Tap untuk ulang',180,242);
			}
			requestAnimationFrame(loop);
		}
		loop();
		</script>`
	)

const renderSnakePage = (queryStr: string) =>
	pageShell(
		'Neon Snake',
		`<h1>🐍 Neon Snake</h1>
		<div class="hud"><span class="pill">Skor: <b id="sc">0</b></span><span class="pill">Best: <b id="best">0</b></span></div>
		<canvas id="c" width="360" height="360"></canvas>
		<div class="dpad">
			<div></div><button onclick="setDir(0,-1)">⬆️</button><div></div>
			<button onclick="setDir(-1,0)">⬅️</button><button onclick="reset()">🔄</button><button onclick="setDir(1,0)">➡️</button>
			<div></div><button onclick="setDir(0,1)">⬇️</button><div></div>
		</div>
		<a class="btn btn-ghost" href="/${queryStr}">⬅️ Kembali ke Arcade</a>
		<script>
		${SCORE_CLIENT_JS}
		const c=document.getElementById('c'),ctx=c.getContext('2d'),scEl=document.getElementById('sc'),bestEl=document.getElementById('best');
		const N=18,S=20;let best=+localStorage.getItem('snake_best')||0;bestEl.textContent=best;
		let snake,dir,nextDir,food,score,dead;
		function spawn(){food={x:Math.floor(Math.random()*N),y:Math.floor(Math.random()*N)};}
		function reset(){snake=[{x:9,y:9},{x:8,y:9},{x:7,y:9}];dir={x:1,y:0};nextDir={x:1,y:0};score=0;dead=false;scEl.textContent=0;spawn();}
		function setDir(x,y){if(x===-dir.x&&y===-dir.y)return;nextDir={x,y};}
		window.addEventListener('keydown',e=>{if(e.key==='ArrowUp')setDir(0,-1);if(e.key==='ArrowDown')setDir(0,1);if(e.key==='ArrowLeft')setDir(-1,0);if(e.key==='ArrowRight')setDir(1,0);});
		let sx=0,sy=0;
		c.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY;});
		c.addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;if(Math.abs(dx)>Math.abs(dy))setDir(dx>0?1:-1,0);else setDir(0,dy>0?1:-1);});
		reset();
		setInterval(()=>{
			if(dead)return;
			dir=nextDir;
			const head={x:(snake[0].x+dir.x+N)%N,y:(snake[0].y+dir.y+N)%N};
			if(snake.some(s=>s.x===head.x&&s.y===head.y)){
				dead=true;
				if(score>best){best=score;localStorage.setItem('snake_best',best);bestEl.textContent=best;}
				reportScore('snake',score);
			} else {
				snake.unshift(head);
				if(head.x===food.x&&head.y===food.y){score+=10;scEl.textContent=score;spawn();}else snake.pop();
			}
			ctx.fillStyle='#0f172a';ctx.fillRect(0,0,360,360);
			ctx.fillStyle='#f43f5e';ctx.beginPath();ctx.arc(food.x*S+10,food.y*S+10,8,0,Math.PI*2);ctx.fill();
			snake.forEach((s,i)=>{ctx.fillStyle=i===0?'#38bdf8':'#a855f7';ctx.fillRect(s.x*S+1,s.y*S+1,S-2,S-2);});
			if(dead){ctx.fillStyle='rgba(0,0,0,.6)';ctx.fillRect(0,0,360,360);ctx.fillStyle='#fff';ctx.font='bold 24px system-ui';ctx.textAlign='center';ctx.fillText('GAME OVER • Skor '+score,180,180);}
		},120);
		</script>`
	)

const render2048Page = (queryStr: string) =>
	pageShell(
		'2048 Glow',
		`<h1>🧩 2048 Glow</h1>
		<div class="hud"><span class="pill">Skor: <b id="sc">0</b></span><span class="pill">Best: <b id="best">0</b></span></div>
		<div id="board" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;background:#0f172a;padding:10px;border-radius:14px"></div>
		<div class="dpad">
			<div></div><button onclick="move('up')">⬆️</button><div></div>
			<button onclick="move('left')">⬅️</button><button onclick="init()">🔄</button><button onclick="move('right')">➡️</button>
			<div></div><button onclick="move('down')">⬇️</button><div></div>
		</div>
		<button class="btn" onclick="reportScore('2048',score)">📤 Kirim Skor ke WA</button>
		<a class="btn btn-ghost" href="/${queryStr}">⬅️ Kembali ke Arcade</a>
		<script>
		${SCORE_CLIENT_JS}
		const bEl=document.getElementById('board'),scEl=document.getElementById('sc'),bestEl=document.getElementById('best');
		let best=+localStorage.getItem('g2048_best')||0;bestEl.textContent=best;
		let g=[],score=0;
		const colors={0:'#1e293b',2:'#334155',4:'#475569',8:'#7c3aed',16:'#9333ea',32:'#db2777',64:'#e11d48',128:'#0284c7',256:'#0d9488',512:'#16a34a',1024:'#ca8a04',2048:'#f59e0b'};
		function addTile(){const e=[];g.forEach((v,i)=>{if(!v)e.push(i)});if(e.length)g[e[Math.floor(Math.random()*e.length)]]=Math.random()<.9?2:4;}
		function draw(){bEl.innerHTML=g.map(v=>'<div style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:10px;font-weight:800;font-size:20px;background:'+(colors[v]||'#f59e0b')+'">'+(v||'')+'</div>').join('');scEl.textContent=score;if(score>best){best=score;localStorage.setItem('g2048_best',best);bestEl.textContent=best;}}
		function slide(line){const a=line.filter(Boolean);for(let i=0;i<a.length-1;i++){if(a[i]===a[i+1]){a[i]*=2;score+=a[i];a.splice(i+1,1);}}while(a.length<4)a.push(0);return a;}
		function move(dir){
			const prev=g.join(',');
			for(let i=0;i<4;i++){
				let idx=dir==='left'?[i*4,i*4+1,i*4+2,i*4+3]:dir==='right'?[i*4+3,i*4+2,i*4+1,i*4]:dir==='up'?[i,i+4,i+8,i+12]:[i+12,i+8,i+4,i];
				const res=slide(idx.map(k=>g[k]));
				idx.forEach((k,j)=>g[k]=res[j]);
			}
			if(g.join(',')!==prev){addTile();draw();}
		}
		function init(){g=Array(16).fill(0);score=0;addTile();addTile();draw();}
		init();
		</script>`
	)

const renderMemoryPage = (queryStr: string) =>
	pageShell(
		'Memory Miaw',
		`<h1>🃏 Memory Miaw</h1>
		<div class="hud"><span class="pill">Langkah: <b id="mv">0</b></span><span class="pill">Cocok: <b id="mt">0</b>/8</span></div>
		<div id="grid" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px"></div>
		<button class="btn" onclick="init()">🔄 Acak Ulang</button>
		<a class="btn btn-ghost" href="/${queryStr}">⬅️ Kembali ke Arcade</a>
		<script>
		${SCORE_CLIENT_JS}
		const icons=['🐱','🦊','🐼','🐸','🦄','🐙','🍓','💎'];
		let cards=[],open=[],matched=0,moves=0,lock=false;
		function init(){
			cards=[...icons,...icons].sort(()=>Math.random()-.5);
			open=[];matched=0;moves=0;lock=false;render();
		}
		function pick(i){
			if(lock||open.includes(i)||cards[i]==='')return;
			open.push(i);render();
			if(open.length===2){
				moves++;lock=true;
				const [a,b]=open;
				if(cards[a]===cards[b]){
					setTimeout(()=>{cards[a]='';cards[b]='';matched++;open=[];lock=false;render();
						if(matched===8){const sc=Math.max(100,1000-moves*25);reportScore('memory',sc);}
					},320);
				}else{setTimeout(()=>{open=[];lock=false;render();},650);}
			}
		}
		function render(){
			document.getElementById('mv').textContent=moves;document.getElementById('mt').textContent=matched;
			document.getElementById('grid').innerHTML=cards.map((c,i)=>{
				const shown=open.includes(i);const done=c==='';
				return '<button onclick="pick('+i+')" style="aspect-ratio:1;border-radius:12px;border:1px solid rgba(255,255,255,.15);font-size:26px;cursor:pointer;background:'+(done?'rgba(34,197,94,.2)':shown?'#7c3aed':'rgba(255,255,255,.08)')+'">'+(done?'✅':shown?c:'❓')+'</button>';
			}).join('');
		}
		init();
		</script>`
	)

const escapeHtml = (str: string) =>
	str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Zero-dependency HTML5 WebView Game Server for LilyBails.
 * Serves playable HTML5 Canvas/DOM games designed for WhatsApp's `open_webview` NativeFlow button
 * and posts scores right back into the WhatsApp chat!
 */
export class LilyWebGameServer {
	private server?: Server
	private port: number
	private host: string
	private publicUrl?: string
	private onScore?: (event: WebGameScoreEvent) => void | Promise<void>
	private sock?: GameSocketLike
	private leaderboard: WebGameScoreEvent[] = []

	constructor(options: LilyWebGameServerOptions = {}) {
		this.port = options.port ?? 3737
		this.host = options.host ?? '127.0.0.1'
		this.publicUrl = options.publicUrl?.replace(/\/+$/, '')
		this.onScore = options.onScore
		this.sock = options.sock
	}

	attachSocket(sock: GameSocketLike) {
		this.sock = sock
	}

	getBaseUrl(): string {
		if (this.publicUrl) return this.publicUrl
		const addr = this.server?.address()
		const actualPort = addr && typeof addr === 'object' ? addr.port : this.port
		return `http://${this.host}:${actualPort}`
	}

	getGameUrl(game: WebGameId = 'hub', opts?: { chatJid?: string; playerName?: string }): string {
		const base = this.getBaseUrl()
		const path = game === 'hub' ? '/' : `/play/${game}`
		const params = new URLSearchParams()
		if (opts?.chatJid) params.set('chat', opts.chatJid)
		if (opts?.playerName) params.set('name', opts.playerName)
		const q = params.toString()
		return `${base}${path}${q ? `?${q}` : ''}`
	}

	getLeaderboard() {
		return [...this.leaderboard]
	}

	/**
	 * Sends an interactive button launching the HTML5 game.
	 * Uses universally supported `cta_url` by default (works across all WhatsApp versions without
	 * triggering "versi WhatsApp tidak mendukung"); pass `useInAppWebview: true` for WABA `open_webview`.
	 */
	async sendWebGameButton(
		sock: GameSocketLike,
		jid: string,
		game: WebGameId = 'hub',
		opts?: {
			title?: string
			body?: string
			buttonText?: string
			playerName?: string
			presentation?: 'full' | 'tall' | 'compact'
			useInAppWebview?: boolean
		}
	) {
		const url = this.getGameUrl(game, { chatJid: jid, playerName: opts?.playerName })
		return sock.sendMessage(jid, {
			interactive: {
				header: { title: opts?.title ?? 'LilyBails HTML5 Game' },
				body:
					opts?.body ??
					`Klik tombol di bawah untuk memainkan game HTML5.\nSkor kamu akan dikirim balik ke obrolan ini.\n\nTautan: ${url}`,
				footer: 'LilyBails Arcade',
				nativeFlow: {
					buttons: opts?.useInAppWebview
						? [
								{
									type: 'open_webview',
									title: opts?.buttonText ?? 'Main Sekarang',
									url,
									inAppWebview: true,
									presentation: opts?.presentation ?? 'full'
								}
							]
						: [
								{
									type: 'cta_url',
									text: opts?.buttonText ?? 'Main Sekarang',
									url,
									merchantUrl: url
								}
							]
				}
			}
		})
	}

	async start(): Promise<{ url: string; port: number }> {
		if (this.server) {
			const addr = this.server.address()
			const actualPort = addr && typeof addr === 'object' ? addr.port : this.port
			return { url: this.getBaseUrl(), port: actualPort }
		}

		this.server = createServer((req, res) => {
			void this.handleRequest(req, res)
		})

		await new Promise<void>((resolve, reject) => {
			this.server!.once('error', reject)
			this.server!.listen(this.port, this.host, () => resolve())
		})

		const addr = this.server.address()
		const actualPort = addr && typeof addr === 'object' ? addr.port : this.port
		return { url: this.getBaseUrl(), port: actualPort }
	}

	async stop(): Promise<void> {
		if (!this.server) return
		const srv = this.server
		this.server = undefined
		await new Promise<void>((resolve, reject) => srv.close(err => (err ? reject(err) : resolve())))
	}

	private async handleRequest(req: IncomingMessage, res: ServerResponse) {
		const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
		const queryStr = url.search || ''

		if (req.method === 'POST' && url.pathname === '/api/score') {
			let raw = ''
			for await (const chunk of req) {
				raw += chunk.toString()
				if (raw.length > 16_384) break
			}

			try {
				const parsed = JSON.parse(raw) as Partial<WebGameScoreEvent>
				const event: WebGameScoreEvent = {
					game: String(parsed.game || 'unknown'),
					score: Number(parsed.score) || 0,
					chatJid: typeof parsed.chatJid === 'string' && parsed.chatJid ? parsed.chatJid : undefined,
					playerName: typeof parsed.playerName === 'string' ? parsed.playerName.slice(0, 40) : 'Player',
					timestamp: Date.now()
				}
				this.leaderboard.unshift(event)
				this.leaderboard.sort((a, b) => b.score - a.score)
				this.leaderboard = this.leaderboard.slice(0, 50)

				if (this.onScore) {
					await this.onScore(event)
				} else if (this.sock && event.chatJid) {
					await this.sock.sendMessage(event.chatJid, {
						text: `🏆 *SKOR BARU LILYBAILS ARCADE!*\n\n🎮 Game: *${event.game}*\n👤 Pemain: *${event.playerName}*\n⭐ Skor: *${event.score}*`
					})
				}

				res.writeHead(200, { 'Content-Type': 'application/json' })
				res.end(JSON.stringify({ ok: true }))
			} catch {
				res.writeHead(400, { 'Content-Type': 'application/json' })
				res.end(JSON.stringify({ ok: false }))
			}

			return
		}

		if (req.method === 'GET' && url.pathname === '/api/leaderboard') {
			res.writeHead(200, { 'Content-Type': 'application/json' })
			res.end(JSON.stringify({ leaderboard: this.leaderboard }))
			return
		}

		res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
		switch (url.pathname) {
			case '/play/lily-jump':
				res.end(renderLilyJumpPage(queryStr))
				return
			case '/play/snake':
				res.end(renderSnakePage(queryStr))
				return
			case '/play/2048':
				res.end(render2048Page(queryStr))
				return
			case '/play/memory':
				res.end(renderMemoryPage(queryStr))
				return
			default:
				res.end(renderHubPage(this.leaderboard, queryStr))
		}
	}
}
