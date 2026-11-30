// บันทึกเสียงจากไมค์ด้วย MediaRecorder แล้วแปลงเป็น WAV 16-bit mono ฝั่งเบราว์เซอร์
// (Chrome/Arc ให้ webm, Safari ให้ mp4 ส่วน API ฝั่ง server รับเฉพาะ WAV)
"use client";

export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

type AudioCtor = typeof AudioContext;
const audioCtor = (): AudioCtor =>
  (window.AudioContext || (window as unknown as { webkitAudioContext: AudioCtor }).webkitAudioContext);

/** ถอดรหัสไฟล์เสียงอะไรก็ได้ที่เบราว์เซอร์เล่นได้ แล้วแปลงเป็น WAV mono ที่ sampleRate ที่ต้องการ */
export async function toWav(data: Blob, sampleRate: number): Promise<{ wav: Blob; seconds: number }> {
  const ctx = new (audioCtor())();
  try {
    const raw = await data.arrayBuffer();
    const decoded = await new Promise<AudioBuffer>((resolve, reject) => {
      // Safari เก่าใช้ callback แทน promise
      const p = ctx.decodeAudioData(raw, resolve, reject);
      if (p && typeof p.then === "function") p.then(resolve, reject);
    });
    const length = Math.max(1, Math.ceil(decoded.duration * sampleRate));
    const off = new OfflineAudioContext(1, length, sampleRate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const rendered = await off.startRendering();
    return { wav: encodeWav(rendered.getChannelData(0), sampleRate), seconds: decoded.duration };
  } finally {
    ctx.close().catch(() => {});
  }
}

export type RecordOptions = {
  maxMs: number;
  sampleRate: number;
  /** หยุดเองเมื่อเงียบต่อเนื่องหลังเริ่มพูดแล้ว (มิลลิวินาที) ไม่ใส่ = ไม่หยุดเอง */
  silenceStopMs?: number;
  /** ไม่มีเสียงพูดเลยภายในเวลานี้ให้หยุด */
  noSpeechStopMs?: number;
  onLevel?: (rms: number) => void;
};
export type Recording = { stop: () => void; done: Promise<{ wav: Blob; seconds: number; heardSpeech: boolean }> };

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export class MicError extends Error {
  constructor(public code: "mic-denied" | "no-mic" | "unsupported" | "mic-failed", message: string) {
    super(message);
  }
}

export async function startRecording(opts: RecordOptions): Promise<Recording> {
  if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new MicError("unsupported", "เบราว์เซอร์นี้อัดเสียงไม่ได้");
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") throw new MicError("mic-denied", "กรุณาอนุญาตให้ใช้ไมโครโฟนครับ");
    if (name === "NotFoundError" || name === "OverconstrainedError") throw new MicError("no-mic", "ไม่พบไมโครโฟนในเครื่องนี้ครับ");
    throw new MicError("mic-failed", `เปิดไมโครโฟนไม่สำเร็จ (${name || "unknown"})`);
  }
  const mimeType = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  // วัดความดังเพื่อรู้ว่าเริ่มพูดแล้วหรือเงียบแล้ว
  const meterCtx = new (audioCtor())();
  const analyser = meterCtx.createAnalyser();
  analyser.fftSize = 1024;
  meterCtx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const started = Date.now();
  let speechMs = 0;
  let lastVoice = 0;
  let heard = false;
  let stopped = false;
  const THRESHOLD = 0.02;
  const TICK = 100;

  let resolveDone!: Recording["done"] extends Promise<infer T> ? (v: T) => void : never;
  let rejectDone!: (e: unknown) => void;
  const done: Recording["done"] = new Promise((res, rej) => {
    resolveDone = res;
    rejectDone = rej;
  });
  const cleanup = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    meterCtx.close().catch(() => {});
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (rec.state !== "inactive") rec.stop();
  };
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const x of buf) sum += x * x;
    const rms = Math.sqrt(sum / buf.length);
    opts.onLevel?.(rms);
    const now = Date.now();
    if (rms > THRESHOLD) {
      speechMs += TICK;
      lastVoice = now;
      if (speechMs >= 200) heard = true;
    }
    if (now - started >= opts.maxMs) stop();
    else if (opts.silenceStopMs && heard && now - lastVoice >= opts.silenceStopMs) stop();
    else if (opts.noSpeechStopMs && !heard && now - started >= opts.noSpeechStopMs) stop();
  }, TICK);

  rec.onerror = () => {
    stopped = true;
    cleanup();
    rejectDone(new MicError("mic-failed", "อัดเสียงไม่สำเร็จ"));
  };
  rec.onstop = async () => {
    cleanup();
    try {
      const blob = new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" });
      if (!blob.size) throw new MicError("mic-failed", "ไม่ได้เสียงเลย");
      const { wav, seconds } = await toWav(blob, opts.sampleRate);
      resolveDone({ wav, seconds, heardSpeech: heard });
    } catch (e) {
      rejectDone(e);
    }
  };
  rec.start();
  return { stop, done };
}
