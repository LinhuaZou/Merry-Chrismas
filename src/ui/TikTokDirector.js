import * as THREE from 'three';
import { CHRISTMAS_TRACKS } from '../config/tracks.js';
import { THEMES } from '../config/themes.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * 分段缓动插值：按时间关键帧列表返回丝滑连续的镜头参数。
 */
function sampleTrack(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t0, v0] = keys[i - 1];
    const [t1, v1] = keys[i];
    if (t <= t1) {
      return lerp(v0, v1, smoothstep(t0, t1, t));
    }
  }
  return keys[keys.length - 1][1];
}

// 23 秒黄金 TikTok 9:16 竖屏自动运镜关键帧脚本
const TOTAL_DURATION = 23.0;

const DISTANCE_KEYS = [
  [0.0, 32.8],   // 开场远景俯瞰星尘汇聚
  [3.8, 26.8],   // 螺旋生长完成时推至完美全身构图
  [7.4, 23.6],   // 粉金星河近景细节展示
  [10.8, 25.8],  // 冰蓝极光优雅回拉露出底座星盘
  [12.6, 31.2],  // 星云炸裂瞬间大广角拉远
  [14.4, 30.2],  // 星云漫游
  [16.2, 26.8],  // 聚合回归英雄机位
  [19.2, 27.6],  // 烟花绽放微微呼吸后撤
  [23.0, 29.2],  // 尾声缓拉留白
];

const PITCH_KEYS = [
  [0.0, 0.08],   // 开场低机位仰望圣诞树生长
  [3.6, 0.22],   // 升至黄金平视略俯角
  [7.2, 0.34],   // 粉金星河柔美微俯拍
  [10.2, 0.42],  // 冰蓝极光高机位展现 12 圈波纹星盘
  [12.0, 0.14],  // 星云炸裂切入沉浸低俯角
  [14.4, 0.18],  // 聚合前蓄势
  [16.4, 0.22],  // 烟花秀端正居中构图
  [23.0, 0.18],  // 结尾舒缓定格
];

const TARGET_Y_KEYS = [
  [0.0, 4.10],
  [3.8, 4.75],
  [11.2, 4.85],
  [12.8, 4.55],
  [16.4, 4.80],
  [23.0, 4.85],
];

// 顺滑角速度曲线（积分得到 yaw，彻底消除加速拐点）
const YAW_SPEED_KEYS = [
  [0.0, 0.42],
  [3.8, 0.34],
  [7.6, 0.36],
  [11.0, 0.30],
  [12.4, 0.22],
  [14.6, 0.40],
  [16.4, 0.22],
  [23.0, 0.16],
];

function encodeWav(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let c = 0; c < numChannels; c++) channels.push(audioBuffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = clamp(channels[c][i], -1, 1);
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}

/**
 * 离线合成 100% 无版权风险的公版圣诞旋律（钟琴音色 + Warm Pad 三和弦 + 雪橇铃），
 * 在烟花秀区间自动平滑压低音量以突出真实烟花立体声效。
 */
export async function renderCopyrightSafeMusicWav(trackId = 'jingleBells', durationSec = TOTAL_DURATION) {
  const track = CHRISTMAS_TRACKS.find((t) => t.id === trackId) || CHRISTMAS_TRACKS[1];
  const sampleRate = 44100;
  const totalSamples = Math.ceil(durationSec * sampleRate);
  const ctx = new OfflineAudioContext(2, totalSamples, sampleRate);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.001, 0);
  master.gain.linearRampToValueAtTime(0.62, 1.1);
  // 烟花秀（16.2s ~ 22.8s）平滑压低背景乐，给真实烟花音效留出空间
  master.gain.setValueAtTime(0.62, 16.0);
  master.gain.linearRampToValueAtTime(0.28, 16.8);
  master.gain.setValueAtTime(0.28, Math.max(17.0, durationSec - 1.5));
  master.gain.linearRampToValueAtTime(0.0001, durationSec);
  master.connect(ctx.destination);

  // 柔和噪声缓冲（雪橇铃沙锤）
  const noiseBuf = ctx.createBuffer(1, sampleRate, sampleRate);
  const noiseData = noiseBuf.getChannelData(0);
  for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;

  const stepSec = track.tempoMs / 1000;
  const totalSteps = Math.ceil(durationSec / stepSec);

  for (let step = 0; step < totalSteps; step++) {
    const t = step * stepSec;
    if (t >= durationSec - 0.15) break;

    const melIdx = step % track.melody.length;
    const freq = track.melody[melIdx];
    const barIdx = Math.floor(melIdx / 8) % track.chords.length;

    // 1. 钟琴高音主旋律（清澈泛音 + 立体声微摆动）
    if (freq > 0) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.sin(step * 0.45) * 0.24, t);
      panner.connect(master);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.26, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, t + stepSec * 2.3);
      g.connect(panner);

      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, t);
      osc1.connect(g);
      osc1.start(t);
      osc1.stop(t + stepSec * 2.4);

      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(0.09, t + 0.008);
      g2.gain.exponentialRampToValueAtTime(0.0005, t + stepSec * 1.15);
      g2.connect(panner);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, t);
      osc2.connect(g2);
      osc2.start(t);
      osc2.stop(t + stepSec * 1.2);
    }

    // 2. 每小节 Warm Pad 三和弦铺底 + 低音
    if (step % 8 === 0) {
      const chord = track.chords[barIdx] || [261.63, 329.63, 392.0];
      const barDur = stepSec * 8;
      for (const f of chord) {
        const pg = ctx.createGain();
        pg.gain.setValueAtTime(0.0001, t);
        pg.gain.linearRampToValueAtTime(0.068, t + 0.22);
        pg.gain.setValueAtTime(0.058, t + barDur - 0.25);
        pg.gain.linearRampToValueAtTime(0.0005, t + barDur + 0.12);
        pg.connect(master);

        const po = ctx.createOscillator();
        po.type = 'sine';
        po.frequency.setValueAtTime(f, t);
        po.connect(pg);
        po.start(t);
        po.stop(t + barDur + 0.15);
      }

      const bassF = track.bass[barIdx];
      if (bassF) {
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.0001, t);
        bg.gain.linearRampToValueAtTime(0.14, t + 0.05);
        bg.gain.exponentialRampToValueAtTime(0.001, t + barDur * 0.95);
        bg.connect(master);

        const bo = ctx.createOscillator();
        bo.type = 'triangle';
        bo.frequency.setValueAtTime(bassF, t);
        bo.connect(bg);
        bo.start(t);
        bo.stop(t + barDur);
      }
    }

    // 3. 轻盈雪橇铃沙锤点缀
    if (track.sleighBell && step % 2 === 0) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(step % 4 === 0 ? 7800 : 6200, t);
      bp.Q.setValueAtTime(2.6, t);
      const sg = ctx.createGain();
      const peak = step % 4 === 0 ? 0.055 : 0.028;
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime(peak, t + 0.008);
      sg.gain.exponentialRampToValueAtTime(0.0004, t + 0.095);
      src.connect(bp);
      bp.connect(sg);
      sg.connect(master);
      src.start(t);
      src.stop(t + 0.11);
    }
  }

  const rendered = await ctx.startRendering();
  return encodeWav(rendered);
}

export class TikTokDirector {
  constructor({ experience, controls, greetingEl, captureMode = false, config = {} }) {
    this.experience = experience;
    this.controls = controls;
    this.greetingEl = greetingEl;
    this.captureMode = captureMode;
    this.duration = config.duration || TOTAL_DURATION;
    this.greetingText = config.greeting || 'Merry Christmas';
    this.senderText = config.sender || '2026';
    this.fireworkText = config.fireworkText || 'Merry Christmas';

    this.t = 0;
    this.yaw = -Math.PI * 0.88;
    this.soundEvents = [];
    this.triggered = new Set();
    this.finaleActive = false;
    this.liveRaf = 0;
    this.liveLast = 0;
  }

  _recordSound(type, detail = {}) {
    this.soundEvents.push({ t: Number(this.t.toFixed(4)), type, ...detail });
  }

  _setTheme(themeId) {
    this.experience.setTheme(themeId);
    this.controls.applyThemeUI(themeId);
  }

  async init() {
    document.body.classList.add('tiktok-record');
    if (this.greetingEl) {
      this.greetingEl.textContent = this.greetingText;
      this.greetingEl.style.opacity = '0';
    }

    // 取消常规开场诗意文字，保持纯净电影感
    this.controls.cancelIntroPoetry();
    this.controls.setToolbarHidden(true);

    // 强制最高桌面画质档位（确保 1080x1920 全粒子密度）
    this.experience.mobile = false;
    this.experience.setQuality('high');
    this.experience.setAutoRotate(false);
    this._setTheme('classicEmerald');

    // 重置开场并预设首帧英雄镜头
    this.experience.replayIntro();
    this.t = 0;
    this.yaw = -Math.PI * 0.88;
    this.soundEvents = [];
    this.triggered.clear();
    this.finaleActive = false;

    const d0 = sampleTrack(DISTANCE_KEYS, 0);
    const p0 = sampleTrack(PITCH_KEYS, 0);
    const y0 = sampleTrack(TARGET_Y_KEYS, 0);
    this.experience.cameraTargetYOverride = y0;
    this.experience.yaw = this.yaw;
    this.experience.targetYaw = this.yaw;
    this.experience.pitch = p0;
    this.experience.targetPitch = p0;
    this.experience.distance = d0;
    this.experience.targetDistance = d0;

    // 接管烟花音效回调，精准记录每发烟花的毫秒时间戳
    this.controls.finale.onSound = (type, detail) => {
      this._recordSound(type, detail);
      if (!this.captureMode) {
        this.controls.sound?.playFireworkEvent(type, detail);
      }
    };

    if (document.fonts?.ready) {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((r) => setTimeout(r, 2500)),
        ]);
      } catch {}
    }

    // 渲染第 0 帧
    this.experience.stepFrame(0.0001);
  }

  _once(id, condition, fn) {
    if (!this.triggered.has(id) && condition) {
      this.triggered.add(id);
      fn();
    }
  }

  step(dt) {
    this.t += dt;

    // 1. 丝滑推进镜头参数
    const yawSpeed = sampleTrack(YAW_SPEED_KEYS, this.t);
    this.yaw += yawSpeed * dt;
    const dist = sampleTrack(DISTANCE_KEYS, this.t);
    const pitch = sampleTrack(PITCH_KEYS, this.t);
    const targetY = sampleTrack(TARGET_Y_KEYS, this.t);

    this.experience.cameraTargetYOverride = targetY;
    this.experience.targetYaw = this.yaw;
    this.experience.targetPitch = pitch;
    this.experience.targetDistance = dist;

    // 2. 标题淡入（与树顶星芒绽放同步）并在烟花文字出现时柔和淡出避免重叠
    if (this.greetingEl) {
      const fadeIn = smoothstep(2.55, 3.65, this.t);
      const dimForFinale = 1 - 0.55 * smoothstep(18.5, 19.6, this.t);
      this.greetingEl.style.opacity = String((fadeIn * dimForFinale).toFixed(3));
    }

    // 3. 剧本事件时间轴
    this._once('introCrownSpark', this.t >= 2.66, () => {
      this._recordSound('spark', { pan: 0 });
    });

    this._once('themePinkGold', this.t >= 4.4, () => {
      this._setTheme('pinkGold');
      const mid = new THREE.Vector3(0, 5.4, 0);
      this.experience.sparkBurst.trigger(mid, THEMES.pinkGold.sparkColors);
      this.experience.treeParticles.triggerPulse(mid);
      this._recordSound('spark', { pan: 0.25 });
    });

    this._once('themeAuroraIce', this.t >= 7.8, () => {
      this._setTheme('auroraIce');
      const upper = new THREE.Vector3(0, 7.0, 0);
      this.experience.sparkBurst.trigger(upper, THEMES.auroraIce.sparkColors);
      this.experience.treeParticles.triggerPulse(upper);
      this._recordSound('spark', { pan: -0.25 });
    });

    this._once('scatterViolet', this.t >= 11.2, () => {
      this._setTheme('violetNebula');
      this.experience.setMode('SCATTER');
      this._recordSound('explode', { pan: 0 });
    });

    this._once('gatherEmerald', this.t >= 14.4, () => {
      this._setTheme('classicEmerald');
      this.experience.setMode('TREE');
      this._recordSound('gather', { pan: 0 });
    });

    this._once('startFinaleFireworks', this.t >= 16.2, () => {
      this.finaleActive = true;
      this.controls.finale.play(
        {
          sender: this.senderText,
          fireworkText: this.fireworkText,
        },
        () => {
          this.finaleActive = false;
        },
        { standalone: false, manualClock: this.captureMode }
      );
    });

    // 4. 推进 3D 场景与 2D 烟花粒子画布
    this.experience.stepFrame(dt);
    if (this.captureMode && this.finaleActive) {
      this.controls.finale.stepFrame(dt);
    }

    return { t: this.t, done: this.t >= this.duration };
  }

  startLiveLoop() {
    cancelAnimationFrame(this.liveRaf);
    this.liveLast = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - this.liveLast) / 1000, 0.05);
      this.liveLast = now;
      const res = this.step(dt);
      if (res.done) {
        // 实时预览模式下循环重播
        this.init().then(() => this.startLiveLoop());
        return;
      }
      this.liveRaf = requestAnimationFrame(tick);
    };
    this.liveRaf = requestAnimationFrame(tick);
  }
}
