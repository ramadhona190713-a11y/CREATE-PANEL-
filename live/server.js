// TikTok Live -> SVG avatar wall
// Jalankan: npm install && npm start   (Node.js >= 18)
const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const sharp = require('sharp');
const TL = require('tiktok-live-connector');

// ---------- konfigurasi (bisa diubah lewat environment variable) ----------
const TIKTOK_USER = (process.env.TIKTOK_USER || 'maramadhona').replace(/^@/, '');
const PORT        = Number(process.env.PORT || 3000);
const MODE        = process.env.MODE || 'pixel';   // pixel = digambar per-kotak SVG, photo = foto di dalam SVG
const GRID        = Number(process.env.GRID || 24); // resolusi mode pixel (24 => 24x24 kotak)
const DEMO        = process.env.DEMO === '1';       // tes tanpa live

// ---------- web server + websocket ----------
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

let status = { state: 'starting', text: 'Memulai...' };
const history = []; // 40 komentar terakhir untuk klien yang baru buka

function broadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
}
function setStatus(state, text) {
  status = { state, text };
  console.log(`[status] ${state}: ${text}`);
  broadcast({ type: 'status', ...status });
}
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'config', user: TIKTOK_USER, mode: MODE }));
  ws.send(JSON.stringify({ type: 'status', ...status }));
  for (const h of history) ws.send(JSON.stringify(h));
});

// ---------- gambar avatar jadi SVG ----------
const hex = (n) => n.toString(16).padStart(2, '0');

async function toPixelSvg(buf) {
  const cell = 10, size = GRID * cell;
  const { data } = await sharp(buf)
    .resize(GRID, GRID, { fit: 'cover' })
    .removeAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const c = (GRID - 1) / 2, r = GRID / 2;
  let rects = '';
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (Math.hypot(x - c, y - c) > r) continue; // potong jadi bulat
      const i = (y * GRID + x) * 3;
      rects += `<rect x="${x * cell}" y="${y * cell}" width="${cell + 0.6}" height="${cell + 0.6}" fill="#${hex(data[i])}${hex(data[i + 1])}${hex(data[i + 2])}"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">${rects}</svg>`;
}

async function toPhotoSvg(buf) {
  const jpg = await sharp(buf).resize(160, 160, { fit: 'cover' }).jpeg({ quality: 80 }).toBuffer();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
<defs><clipPath id="c"><circle cx="80" cy="80" r="78"/></clipPath></defs>
<image href="data:image/jpeg;base64,${jpg.toString('base64')}" width="160" height="160" clip-path="url(#c)"/>
<circle cx="80" cy="80" r="78" fill="none" stroke="#fff" stroke-width="3"/></svg>`;
}

// avatar pengganti kalau foto gagal diunduh (inisial nama)
function fallbackSvg(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const letter = (name.trim()[0] || '?').toUpperCase().replace(/[<>&]/g, '?');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
<circle cx="80" cy="80" r="78" fill="hsl(${h},60%,45%)"/>
<text x="80" y="102" font-size="70" font-family="sans-serif" fill="#fff" text-anchor="middle">${letter}</text></svg>`;
}

async function makeAvatarSvg(url, name) {
  try {
    if (!url) throw new Error('no url');
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    return MODE === 'photo' ? await toPhotoSvg(buf) : await toPixelSvg(buf);
  } catch (e) {
    return fallbackSvg(name);
  }
}

// ---------- proses komentar ----------
const queue = [];
let busy = false;
async function handleChat(d) {
  const user = d.user || {};
  const pp = d.profilePictureUrl
    || user.profilePicture?.urls?.[0]
    || user.profilePicture?.url
    || (Array.isArray(user.avatarThumb?.urlList) ? user.avatarThumb.urlList[0] : '');
  const uniqueId = d.uniqueId || user.uniqueId || 'unknown';
  const nickname = d.nickname || user.nickname || uniqueId;
  const comment = d.comment || '';
  const svg = await makeAvatarSvg(pp, nickname);
  const msg = { type: 'comment', id: String(d.userId || uniqueId), uniqueId, nickname, comment, svg, t: Date.now() };
  history.push(msg);
  if (history.length > 40) history.shift();
  broadcast(msg);
  console.log(`[chat] @${uniqueId}: ${comment}`);
}
async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    try { await handleChat(queue.shift()); } catch (e) { console.error(e.message); }
  }
  busy = false;
}
function enqueue(d) {
  if (queue.length > 200) queue.shift(); // jaga-jaga kalau live sangat ramai
  queue.push(d);
  pump();
}

// ---------- koneksi ke live TikTok ----------
function startTikTok() {
  const Conn = TL.WebcastPushConnection || TL.TikTokLiveConnection;
  const conn = new Conn(TIKTOK_USER);
  let retrying = false;

  const retry = (why) => {
    if (retrying) return;
    retrying = true;
    setStatus('waiting', `${why} — coba lagi 15 detik...`);
    setTimeout(() => { retrying = false; connect(); }, 15000);
  };
  const connect = () => {
    setStatus('connecting', `Menghubungkan ke live @${TIKTOK_USER}...`);
    conn.connect()
      .then((s) => setStatus('live', `Terhubung ke live @${TIKTOK_USER} (room ${s.roomId || '-'})`))
      .catch((e) => retry(`Gagal: ${e.message || e}`));
  };

  conn.on('chat', enqueue);
  conn.on('streamEnd', () => retry('Live berakhir'));
  conn.on('disconnected', () => retry('Terputus'));
  conn.on('error', (e) => console.error('[tiktok error]', e?.message || e));
  connect();
}

// ---------- mode demo (tanpa live, untuk tes tampilan) ----------
function startDemo() {
  setStatus('live', 'MODE DEMO (komentar palsu)');
  const names = ['Rina', 'Budi', 'Sari', 'Dimas', 'Putri', 'Agus', 'Nanda', 'Citra', 'Eko', 'Lia'];
  const texts = ['halo kak!', 'salam dari Bandung', 'first!', 'semangat live-nya 🔥', 'lagu apa ini?', 'hai hai'];
  let n = 0;
  setInterval(() => {
    const nm = names[Math.floor(Math.random() * names.length)] + (n++ % 7);
    enqueue({ userId: nm, uniqueId: nm.toLowerCase(), nickname: nm, comment: texts[Math.floor(Math.random() * texts.length)], profilePictureUrl: '' });
  }, 1500);
}

server.listen(PORT, () => {
  console.log(`Buka tampilan di  http://localhost:${PORT}`);
  console.log(`Target live: @${TIKTOK_USER} | mode avatar: ${MODE}`);
  DEMO ? startDemo() : startTikTok();
});
