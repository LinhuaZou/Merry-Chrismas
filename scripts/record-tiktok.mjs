import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    width: 1080,
    height: 1920,
    fps: 60,
    greeting: 'Merry Christmas',
    sender: 'Merry Christmas',
    firework: '2026',
    track: 'jingleBells',
    outDir: path.join(rootDir, 'exports'),
    previewDir: '',
  };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq === -1) continue;
    const k = arg.slice(2, eq);
    const v = arg.slice(eq + 1);
    if (k === 'width' || k === 'height' || k === 'fps') opts[k] = Number(v) || opts[k];
    else if (k in opts) opts[k] = v;
  }
  return opts;
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('未找到 Chrome 或 Edge 浏览器可执行文件，请设置 CHROME_PATH 环境变量。');
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg exited with code ${code}:\n${stderr.slice(-1500)}`));
    });
  });
}

function buildSfxMixArgs(soundEvents, durationSec, baseAudioInput, outputPath) {
  const fwDir = path.join(rootDir, 'public', 'audio', 'fireworks');
  const inputs = [];
  const filters = [];

  if (baseAudioInput) {
    inputs.push('-i', baseAudioInput);
    filters.push(`[0:a]atrim=0:${durationSec.toFixed(3)},asetpts=PTS-STARTPTS[base]`);
  } else {
    inputs.push('-f', 'lavfi', '-t', durationSec.toFixed(3), '-i', 'anullsrc=r=44100:cl=stereo');
    filters.push('[0:a]anull[base]');
  }

  let idx = 1;
  const labels = ['[base]'];
  let liftCursor = 0;
  let burstCursor = 0;
  const lifts = ['lift1.mp3', 'lift2.mp3', 'lift3.mp3'];
  const bigBursts = ['burst1.mp3', 'burst2.mp3'];
  const smallBursts = ['burst-sm-1.mp3', 'burst-sm-2.mp3'];

  const addClip = (file, delaySec, vol, pan = 0) => {
    const full = path.join(fwDir, file);
    if (!fs.existsSync(full)) return;
    const ms = Math.max(0, Math.round(delaySec * 1000));
    const p = Math.max(-0.85, Math.min(0.85, pan));
    const lGain = (0.5 * (1 - p) * vol).toFixed(3);
    const rGain = (0.5 * (1 + p) * vol).toFixed(3);
    inputs.push('-i', full);
    const outLabel = `[s${idx}]`;
    filters.push(
      `[${idx}:a]aformat=sample_rates=44100:channel_layouts=stereo,` +
      `pan=stereo|c0=${lGain}*c0+${lGain}*c1|c1=${rGain}*c0+${rGain}*c1,` +
      `adelay=${ms}|${ms}${outLabel}`
    );
    labels.push(outLabel);
    idx++;
  };

  for (const ev of soundEvents) {
    if (ev.type === 'launch') {
      const file = lifts[liftCursor++ % lifts.length];
      addClip(file, ev.t, ev.big ? 0.58 : 0.36, ev.pan || 0);
    } else if (ev.type === 'burst') {
      const file = ev.big
        ? bigBursts[burstCursor++ % bigBursts.length]
        : smallBursts[burstCursor++ % smallBursts.length];
      addClip(file, ev.t, ev.big ? 0.92 : 0.62, ev.pan || 0);
      addClip(ev.big ? 'crackle1.mp3' : 'crackle-sm-1.mp3', ev.t + 0.22, ev.big ? 0.52 : 0.30, ev.pan || 0);
    }
  }

  filters.push(
    `${labels.join('')}amix=inputs=${labels.length}:duration=first:dropout_transition=0:normalize=0,` +
    `alimiter=limit=0.95,atrim=0:${durationSec.toFixed(3)}[aout]`
  );

  return [
    '-y',
    ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '[aout]',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-ar', '44100',
    outputPath,
  ];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.outDir, { recursive: true });
  if (opts.previewDir) fs.mkdirSync(opts.previewDir, { recursive: true });

  const executablePath = findBrowserExecutable();
  console.log(`🎬 Starting TikTok recorder (${opts.width}x${opts.height} @ ${opts.fps}fps)`);
  console.log(`   Browser: ${executablePath}`);

  const server = await createServer({
    root: rootDir,
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    logLevel: 'silent',
  });
  await server.listen();
  const addr = server.httpServer.address();
  const port = typeof addr === 'object' ? addr.port : 5173;

  const qs = new URLSearchParams({
    tiktok: '1',
    capture: '1',
    greeting: opts.greeting,
    sender: opts.sender,
    firework: opts.firework,
  });
  const url = `http://127.0.0.1:${port}/?${qs.toString()}`;

  let browser;
  const rawVideoPath = path.join(opts.outDir, '_tmp_raw_video.mp4');
  const musicWavPath = path.join(opts.outDir, '_tmp_music.wav');
  const musicAudioM4a = path.join(opts.outDir, '_tmp_audio_music.m4a');
  const sfxAudioM4a = path.join(opts.outDir, '_tmp_audio_sfx.m4a');

  const outMusicMp4 = path.join(opts.outDir, 'tiktok-christmas-tree-music.mp4');
  const outSfxMp4 = path.join(opts.outDir, 'tiktok-christmas-tree-sfx.mp4');

  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--headless=new',
        '--use-gl=angle',
        '--use-angle=d3d11',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-gpu-vsync',
        '--hide-scrollbars',
        '--mute-audio',
        `--window-size=${opts.width},${opts.height}`,
      ],
    });

    const context = await browser.newContext({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on('pageerror', (err) => console.error('PAGE ERROR:', err.message));

    await page.goto(url, { waitUntil: 'networkidle', timeout: 30_000 });
    await page.waitForFunction(() => Boolean(window.__TIKTOK_DIRECTOR__), { timeout: 25_000 });

    const duration = await page.evaluate(() => window.__TIKTOK_DIRECTOR__.getDuration());
    const totalFrames = Math.round(duration * opts.fps);
    const dt = 1 / opts.fps;

    console.log(`⏱  Choreography duration: ${duration}s (${totalFrames} frames)`);

    const cdp = await context.newCDPSession(page);

    // 启动 ffmpeg 直接从 stdin 管道编码高码率 H.264 MP4
    const ff = spawn(ffmpegPath, [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(opts.fps),
      '-i', 'pipe:0',
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '15',
      '-maxrate', '20M',
      '-bufsize', '30M',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      rawVideoPath,
    ], { stdio: ['pipe', 'ignore', 'pipe'] });

    let ffErr = '';
    ff.stderr.on('data', (c) => { ffErr += c.toString(); });
    const ffDone = new Promise((resolve, reject) => {
      ff.on('error', reject);
      ff.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg video encode failed (${code}):\n${ffErr.slice(-1500)}`));
      });
    });

    const keyframeMap = new Map([
      [Math.round(3.6 * opts.fps), 'keyframe_01_intro.jpg'],
      [Math.round(6.6 * opts.fps), 'keyframe_02_pinkgold.jpg'],
      [Math.round(9.8 * opts.fps), 'keyframe_03_aurora.jpg'],
      [Math.round(13.0 * opts.fps), 'keyframe_04_nebula.jpg'],
      [Math.round(19.9 * opts.fps), 'keyframe_05_fireworks.jpg'],
    ]);

    const tStart = Date.now();
    for (let i = 0; i < totalFrames; i++) {
      await page.evaluate((stepDt) => new Promise((resolve) => {
        window.__TIKTOK_DIRECTOR__.step(stepDt);
        requestAnimationFrame(() => resolve());
      }), dt);

      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 96,
      });
      const buf = Buffer.from(data, 'base64');

      if (opts.previewDir && keyframeMap.has(i)) {
        fs.writeFileSync(path.join(opts.previewDir, keyframeMap.get(i)), buf);
      }

      if (!ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }

      if ((i + 1) % 120 === 0 || i === totalFrames - 1) {
        const pct = (((i + 1) / totalFrames) * 100).toFixed(1);
        const sec = ((Date.now() - tStart) / 1000).toFixed(1);
        console.log(`   Captured ${i + 1}/${totalFrames} (${pct}%) in ${sec}s`);
      }
    }

    ff.stdin.end();
    await ffDone;
    console.log('✅ Raw video encoded, synthesizing audio & mixing fireworks SFX...');

    const soundEvents = await page.evaluate(() => window.__TIKTOK_DIRECTOR__.getSoundEvents());
    const musicB64 = await page.evaluate((tid) => window.__TIKTOK_DIRECTOR__.renderMusicWavBase64(tid), opts.track);
    fs.writeFileSync(musicWavPath, Buffer.from(musicB64, 'base64'));
    console.log(`   Recorded ${soundEvents.length} sound events; mixing stereo audio tracks...`);

    // 1. 混音：纯烟花立体声效版（适合上传 TikTok 套热门圣诞 BGM）
    await runFfmpeg(buildSfxMixArgs(soundEvents, duration, null, sfxAudioM4a));
    await runFfmpeg([
      '-y', '-i', rawVideoPath, '-i', sfxAudioM4a,
      '-c:v', 'copy', '-c:a', 'copy', '-shortest', '-movflags', '+faststart',
      outSfxMp4,
    ]);

    // 2. 混音：完整有声版（无版权风险公版钟琴圣诞乐 + 真实烟花立体声效）
    await runFfmpeg(buildSfxMixArgs(soundEvents, duration, musicWavPath, musicAudioM4a));
    await runFfmpeg([
      '-y', '-i', rawVideoPath, '-i', musicAudioM4a,
      '-c:v', 'copy', '-c:a', 'copy', '-shortest', '-movflags', '+faststart',
      outMusicMp4,
    ]);

    const sfxMB = (fs.statSync(outSfxMp4).size / (1024 * 1024)).toFixed(2);
    const musicMB = (fs.statSync(outMusicMp4).size / (1024 * 1024)).toFixed(2);
    console.log('🎉 Export complete!');
    console.log(`   [1] With copyright-safe music + fireworks SFX: ${outMusicMp4} (${musicMB} MB)`);
    console.log(`   [2] Fireworks SFX only (for TikTok music lib): ${outSfxMp4} (${sfxMB} MB)`);
  } finally {
    for (const tmp of [rawVideoPath, musicWavPath, musicAudioM4a, sfxAudioM4a]) {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
    }
    if (browser) await browser.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error('❌ Recording failed:', err);
  process.exit(1);
});
