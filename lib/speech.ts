// TTS/STT ของเบราว์เซอร์ (Web Speech API) ใช้ได้ฝั่ง client เท่านั้น
"use client";
import { transcribe } from "@/lib/api";
import { MicError, startRecording } from "@/lib/audio";

type Rec = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

export function sttSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function ttsSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function thaiVoice(): SpeechSynthesisVoice | null {
  const vs = speechSynthesis.getVoices().filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith("th"));
  return vs.find((v) => /female|kanya|narisa|premwadee/i.test(v.name)) ?? vs[0] ?? null;
}

/** true ถ้าเครื่องนี้มีเสียงไทยติดตั้งอยู่ (บางเครื่องไม่มี จะอ่านไม่ออก) */
export function hasThaiVoice(): boolean {
  return ttsSupported() && thaiVoice() !== null;
}

export function speak(text: string, onEnd?: () => void): void {
  if (!ttsSupported() || !text) return onEnd?.();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "th-TH";
  u.rate = 0.85; // ช้าลงเล็กน้อยสำหรับผู้สูงอายุ
  const v = thaiVoice();
  if (v) u.voice = v;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  speechSynthesis.speak(u);
}

export function stopSpeaking(): void {
  if (ttsSupported()) speechSynthesis.cancel();
}

const STT_PREF_KEY = "dg_stt"; // "server" = เครื่องนี้ Web Speech ใช้ไม่ได้ ข้ามไปใช้ STT ฝั่ง server เลย
const readPref = () => {
  try {
    return localStorage.getItem(STT_PREF_KEY);
  } catch {
    return null;
  }
};
const writePref = (v: string | null) => {
  try {
    if (v) localStorage.setItem(STT_PREF_KEY, v);
    else localStorage.removeItem(STT_PREF_KEY);
  } catch {
    /* ไม่เป็นไร */
  }
};
// error ของ Web Speech ที่แปลว่า "เครื่อง/เบราว์เซอร์นี้ใช้บริการไม่ได้" ให้สลับไปใช้ server
const FALLBACK_CODES = new Set(["network", "audio-capture", "service-not-allowed", "language-not-supported"]);
// สองตัวนี้เป็นปัญหาถาวรของเบราว์เซอร์ ครั้งต่อไปข้าม Web Speech ไปเลย
const STICKY_CODES = new Set(["network", "service-not-allowed", "language-not-supported"]);

export type ListenHandlers = {
  onText: (t: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
  onStatus?: (message: string) => void;
};

/** ฟังหนึ่งประโยค ใช้ Web Speech ก่อน ถ้าใช้ไม่ได้สลับเป็นอัดเสียงแล้วส่งไป /api/stt คืนฟังก์ชันสำหรับหยุดก่อนเวลา */
export function listen(handlers: ListenHandlers): () => void {
  let stopFn: () => void = () => {};
  let cancelled = false;
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    handlers.onEnd();
  };

  async function listenViaServer(reason: string) {
    console.info(`[stt] using server STT (${reason})`);
    handlers.onStatus?.("ผมกำลังฟังอยู่ครับ");
    try {
      const rec = await startRecording({ maxMs: 20000, sampleRate: 16000, silenceStopMs: 1600, noSpeechStopMs: 7000 });
      stopFn = rec.stop;
      const { wav, heardSpeech } = await rec.done;
      if (cancelled) return finish();
      if (!heardSpeech) {
        handlers.onError("ไม่ได้ยินเสียงเลยครับ ลองกดแล้วพูดใหม่นะครับ");
        return finish();
      }
      handlers.onStatus?.("ผมกำลังฟังให้เข้าใจอยู่ครับ");
      const { text } = await transcribe(wav);
      if (cancelled) return finish();
      if (text.trim()) handlers.onText(text.trim());
      else handlers.onError("ฟังไม่ออกครับ ลองพูดใหม่ให้ชัดขึ้นนะครับ");
    } catch (e) {
      const code = e instanceof MicError ? e.code : "server-stt";
      console.warn("[stt] server STT failed:", code, e);
      handlers.onError(e instanceof Error && e.message ? `${e.message}` : `ฟังไม่สำเร็จครับ (${code})`);
    }
    finish();
  }

  const w = window as unknown as Record<string, new () => Rec>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor || readPref() === "server") {
    listenViaServer(!Ctor ? "no Web Speech" : "remembered preference");
    return () => {
      cancelled = true;
      stopFn();
    };
  }

  const rec = new Ctor();
  rec.lang = "th-TH";
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  let got = false;
  let errorCode: string | null = null;
  rec.onresult = (e) => {
    got = true;
    handlers.onText(e.results[0][0].transcript);
  };
  rec.onerror = (e) => {
    if (e.error === "aborted") return;
    errorCode = e.error;
    console.warn("[stt] Web Speech error:", e.error, e);
    if (FALLBACK_CODES.has(e.error)) {
      if (STICKY_CODES.has(e.error)) writePref("server");
      return; // onend จะสลับไปใช้ server
    }
    if (e.error === "not-allowed") handlers.onError("กรุณาอนุญาตให้ใช้ไมโครโฟนครับ");
    else if (e.error === "no-speech") handlers.onError("ไม่ได้ยินเสียงเลยครับ ลองกดแล้วพูดใหม่นะครับ");
    else handlers.onError(`ฟังไม่สำเร็จครับ (${e.error}) ลองใหม่อีกครั้งนะครับ`);
  };
  rec.onend = () => {
    if (cancelled) return finish();
    if (errorCode && FALLBACK_CODES.has(errorCode)) {
      handlers.onStatus?.(`ฟังด้วยวิธีปกติไม่ได้ (${errorCode}) กำลังลองวิธีสำรองครับ`);
      listenViaServer(`Web Speech error ${errorCode}`);
      return;
    }
    if (!got && !errorCode) handlers.onError("ไม่ได้ยินเลยครับ ลองกดแล้วพูดใหม่นะครับ");
    finish();
  };
  try {
    rec.start();
  } catch (e) {
    console.warn("[stt] Web Speech start failed:", e);
    listenViaServer("Web Speech start failed");
  }
  return () => {
    cancelled = true;
    try {
      rec.stop();
    } catch {
      /* ไม่เป็นไร */
    }
    stopFn();
  };
}
