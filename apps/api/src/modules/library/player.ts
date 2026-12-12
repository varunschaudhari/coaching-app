import { videoProgressBodySchema } from '@coaching/types';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { conflict, forbidden } from '../../http';
import type { LibraryService, PlayGrant } from './service';

/**
 * A player page served by the API. The apps open it in a web view and the admin site in a
 * frame, so the same page draws the watermark and saves watch progress everywhere. The link
 * carries a signed grant that runs out after a few hours; nobody can make one but the API.
 */

export const PLAY_LINK_TTL_MS = 4 * 60 * 60_000;

const tokenParam = z.object({ token: z.string().min(10).max(400) });

const b64url = (v: string) => Buffer.from(v).toString('base64url');

function sign(secret: string, payload: string) {
  return createHmac('sha256', secret).update(`play|${payload}`).digest('base64url');
}

export function playToken(secret: string, g: PlayGrant, expiresAt: Date) {
  const payload = b64url(
    JSON.stringify({ m: g.materialId, u: g.userId, s: g.studentId, e: expiresAt.getTime() }),
  );
  return `${payload}.${sign(secret, payload)}`;
}

export function readPlayToken(secret: string, token: string, now: Date): PlayGrant {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) forbidden('This player link is not valid.');
  const want = Buffer.from(sign(secret, payload));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got))
    forbidden('This player link is not valid.');
  const p = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
    m: number;
    u: number;
    s: number | null;
    e: number;
  };
  if (p.e < now.getTime()) forbidden('This player link has run out. Open the video again.');
  return { materialId: p.m, userId: p.u, studentId: p.s };
}

export function playerUrl(s: Services, g: PlayGrant) {
  const expiresAt = new Date(s.now().getTime() + PLAY_LINK_TTL_MS);
  const token = playToken(s.config.authSecret, g, expiresAt);
  return { playerUrl: `${s.config.publicApiUrl}/play/${token}`, expiresAt };
}

const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

function send(reply: FastifyReply, s: Services, nonce: string, title: string, body: string) {
  const ancestors = ["'self'", ...s.config.corsOrigins].join(' ');
  return reply
    .header('content-type', 'text/html; charset=utf-8')
    .header('cache-control', 'no-store')
    .header('referrer-policy', 'strict-origin')
    .header(
      'content-security-policy',
      [
        "default-src 'none'",
        `script-src 'nonce-${nonce}' https://www.youtube.com https://s.ytimg.com https://player.vdocipher.com`,
        "style-src 'unsafe-inline'",
        'frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vdocipher.com',
        "connect-src 'self'",
        "img-src 'self' data: https:",
        `frame-ancestors ${ancestors}`,
      ].join('; '),
    ).send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>${esc(title)}</title>
<style>
  html,body{margin:0;height:100%;background:#000;color:#e2e8f0;
    font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
  #wrap{position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center}
  #frame{position:relative;width:100%;max-height:100%;aspect-ratio:16/9}
  #frame iframe,#player{position:absolute;inset:0;width:100%;height:100%;border:0}
  #wm{position:absolute;pointer-events:none;color:rgba(255,255,255,.45);font-size:13px;font-weight:600;
    text-shadow:0 1px 2px rgba(0,0,0,.6);transition:top 1.2s ease,left 1.2s ease;white-space:nowrap;z-index:2}
  .msg{max-width:340px;text-align:center;padding:24px}
  .msg h1{font-size:18px;margin:0 0 8px;color:#fff}
  .msg p{font-size:14px;color:#94a3b8;margin:0}
</style>
</head>
<body>${body}</body>
</html>`);
}

/** Moves the name around so it can't be cropped out, and reports what was really watched. */
const tracker = `
  var wm = document.getElementById('wm');
  function moveMark(){ if(!wm) return; wm.style.top=(8+Math.random()*78)+'%'; wm.style.left=(4+Math.random()*60)+'%'; }
  moveMark(); setInterval(moveMark, 9000);
  var last = null, pending = 0, src = null;
  function post(m){ try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch(e){} try { parent !== window && parent.postMessage(m, '*'); } catch(e){} }
  function report(){
    if(!src || !cfg.save) return;
    var w = Math.min(600, Math.round(pending)); pending = 0;
    var body = { positionSeconds: Math.max(0, src.time()), watchedSeconds: w };
    var d = src.duration(); if (d > 0) body.durationSeconds = d;
    fetch(cfg.progressUrl, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), keepalive: true })
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(p){ if (p) post({ type: 'progress', progress: p }); })
      .catch(function(){});
  }
  setInterval(function(){
    if(!src) return;
    var t = src.time();
    if (src.playing() && last !== null) { var d = t - last; if (d > 0 && d <= 3) pending += d; }
    last = t;
  }, 1000);
  setInterval(function(){ if (pending >= 1) report(); }, 15000);
  document.addEventListener('visibilitychange', function(){ if (document.hidden && pending >= 1) report(); });
  window.addEventListener('pagehide', function(){ if (pending >= 1) report(); });
`;

export function registerPlayerRoutes(app: FastifyInstance, s: Services, library: LibraryService) {
  app.get('/play/:token', async (request, reply) => {
    const { token } = parseOrThrow(tokenParam, request.params);
    const grant = readPlayToken(s.config.authSecret, token, s.now());
    const m = await library.row(grant.materialId);
    if (m.kind !== 'video' || !m.videoProvider || !m.videoRef)
      conflict('This is not a recorded lecture.');
    const nonce = randomBytes(16).toString('base64');
    const mark = await library.watermarkFor(grant.userId, grant.studentId);
    const progress = await library.progressFor(m.id, grant.studentId);
    const start =
      progress && progress.positionSeconds < (m.durationSeconds ?? Infinity) - 10
        ? Math.max(0, progress.positionSeconds - 3)
        : 0;
    const cfg = {
      save: grant.studentId !== null,
      progressUrl: `${s.config.publicApiUrl}/play/${token}/progress`,
      start,
    };

    if (m.videoProvider === 'youtube') {
      return send(
        reply,
        s,
        nonce,
        m.title,
        `<div id="wrap"><div id="frame"><div id="player"></div><div id="wm">${esc(mark)}</div></div></div>
<script nonce="${nonce}">
  var cfg = ${scriptJson(cfg)};
  var yt = null;
  ${tracker}
  window.onYouTubeIframeAPIReady = function(){
    yt = new YT.Player('player', {
      videoId: ${scriptJson(m.videoRef)},
      host: 'https://www.youtube-nocookie.com',
      playerVars: { start: cfg.start, rel: 0, modestbranding: 1, playsinline: 1, fs: 0, iv_load_policy: 3 },
      events: {
        onReady: function(){
          src = {
            time: function(){ return yt.getCurrentTime() || 0; },
            duration: function(){ return yt.getDuration() || 0; },
            playing: function(){ return yt.getPlayerState() === 1; }
          };
          post({ type: 'ready' });
        },
        onStateChange: function(e){ if (e.data === 2 || e.data === 0) report(); if (e.data === 0) post({ type: 'ended' }); }
      }
    });
  };
</script>
<script nonce="${nonce}" src="https://www.youtube.com/iframe_api"></script>`,
      );
    }

    if (!library.vdo.enabled) conflict('VdoCipher is not set up yet.');
    const vdo = await library.vdo.playback(m.videoRef, mark);
    if (vdo.testMode) {
      return send(
        reply,
        s,
        nonce,
        m.title,
        `<div id="wrap"><div class="msg"><h1>Test mode</h1><p>This lecture is hosted on VdoCipher, which is not set up yet. Once the API secret is added, it plays here with the viewer's name burned into the video.</p></div></div>`,
      );
    }
    const src = `https://player.vdocipher.com/v2/?${new URLSearchParams({
      otp: vdo.otp,
      playbackInfo: vdo.playbackInfo,
    })}`;
    return send(
      reply,
      s,
      nonce,
      m.title,
      `<div id="wrap"><div id="frame"><iframe id="vdo" src="${esc(src)}" allow="encrypted-media; autoplay" allowfullscreen></iframe></div></div>
<script nonce="${nonce}" src="https://player.vdocipher.com/v2/api.js"></script>
<script nonce="${nonce}">
  var cfg = ${scriptJson(cfg)};
  ${tracker}
  var player = VdoPlayer.getInstance(document.getElementById('vdo'));
  player.video.addEventListener('loadedmetadata', function(){
    if (cfg.start) player.video.currentTime = cfg.start;
    src = {
      time: function(){ return player.video.currentTime || 0; },
      duration: function(){ return player.video.duration || 0; },
      playing: function(){ return !player.video.paused; }
    };
    post({ type: 'ready' });
  });
  player.video.addEventListener('pause', report);
  player.video.addEventListener('ended', function(){ report(); post({ type: 'ended' }); });
</script>`,
    );
  });

  app.post('/play/:token/progress', async (request, reply) => {
    const { token } = parseOrThrow(tokenParam, request.params);
    const grant = readPlayToken(s.config.authSecret, token, s.now());
    const body = parseOrThrow(videoProgressBodySchema, request.body);
    const p = await library.saveProgress(grant, body);
    if (!p) return reply.code(204).send();
    return p;
  });
}
