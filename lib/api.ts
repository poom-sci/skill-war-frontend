// ตัวเรียก backend (digital-grandchild) ตั้ง NEXT_PUBLIC_API_URL ตอน build ให้ชี้ Cloud Run
export const API = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/$/, "");

export type Level = { id: string; label: string; index: number } | null;
export type Env = {
  pm25: number | null;
  pm25_level: Level;
  feels_like: number | null;
  heat_level: Level;
  temperature: number | null;
  humidity: number | null;
  safer_window_today: { from: string; to: string; max_feels_like: number; max_pm25: number | null } | null;
  source: string;
} | null;
export type Med = { id: string; name: string; time: string; note: string; taken_today: boolean };
export type Turn = {
  seq: number;
  at: string;
  kind: "elder" | "family";
  input?: string;
  elder_speech?: string;
  family_summary?: string;
  risk_level?: "normal" | "watch" | "urgent";
  suggested_action?: string;
  source?: string | null;
};
export type State = {
  elder: { id: string; name: string; call_name: string; district: string };
  today: { date: string; environment: Env; medications: Med[]; all_medication_taken: boolean | null };
  timeline: Turn[];
  elder_outbox: { seq: number; at: string; elder_speech: string }[];
  latest_seq: number;
  ui: {
    disclaimer: string;
    polling_interval_ms: number;
    risk_badges: Record<string, { emoji: string; label: string }>;
  };
};
export type ElderReply = {
  elder_speech: string;
  family_summary?: string;
  risk_level?: "normal" | "watch" | "urgent";
  source: string | null;
  seq: number | null;
};
export type FamilyReply = {
  elder_speech: string;
  intent: string;
  source: string | null;
  seq: number | null;
  medication_added: string | null;
};

// ผู้ใช้จำลอง: ไม่มีรหัสผ่าน เบราว์เซอร์เก็บ token สุ่มไว้ใน localStorage และส่งไปกับทุกคำขอ
const TOKEN_KEY = "dg_token";
export type Session = { user: { id: string; name: string }; household_code: string };
let sessionPromise: Promise<string> | null = null;
function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
async function rawFetch(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API}${path}`, { cache: "no-store", ...init });
  } catch {
    throw new Error("ต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้งนะครับ");
  }
}
function ensureToken(): Promise<string> {
  const existing = readToken();
  if (existing) return Promise.resolve(existing);
  sessionPromise ??= (async () => {
    try {
      const r = await rawFetch("/api/session", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || typeof j.token !== "string") {
        throw new Error(typeof j.error === "string" ? j.error : "เริ่มใช้งานไม่สำเร็จ ลองใหม่อีกครั้งนะครับ");
      }
      try {
        localStorage.setItem(TOKEN_KEY, j.token);
      } catch {
        /* โหมดส่วนตัวบางแบบเขียน localStorage ไม่ได้ ใช้ได้เฉพาะแท็บนี้ */
      }
      return j.token as string;
    } finally {
      sessionPromise = null;
    }
  })();
  return sessionPromise;
}
async function authed(path: string, init?: RequestInit, retried = false): Promise<Response> {
  const token = await ensureToken();
  const r = await rawFetch(path, { ...init, headers: { ...(init?.headers as Record<string, string>), "x-user-token": token } });
  if (r.status === 401 && !retried) {
    // token ไม่รู้จัก (เช่นฐานข้อมูลถูกล้าง) สร้างผู้ใช้ใหม่แล้วลองอีกครั้ง
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ไม่เป็นไร */
    }
    return authed(path, init, true);
  }
  return r;
}
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await authed(path, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j.error === "string" ? j.error : "เกิดข้อผิดพลาด ลองใหม่อีกครั้งนะครับ");
  return j as T;
}
const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const getState = (since = 0) => call<State>(`/api/state?since=${since}`);
export const elderSpeak = (transcript: string) => call<ElderReply>("/api/elder/speak", post({ transcript }));
export const familySend = (text: string) => call<FamilyReply>("/api/family/send", post({ text }));
export const getSession = () => call<Session>("/api/session");
export const joinHousehold = (code: string) => call<Session>("/api/session/join", post({ code }));
export const transcribe = (wav: Blob) =>
  call<{ text: string; seconds: number }>("/api/stt", { method: "POST", headers: { "content-type": "audio/wav" }, body: wav });
export type HistoryDay = { date: string; items: { at: string; you: string; bot: string }[] };
export const getHistory = () => call<{ days: HistoryDay[] }>("/api/history");
export type VoiceInfo = { profile: { id: string; label: string; seconds: number; created_at: string } | null };
export const getVoice = () => call<VoiceInfo>("/api/voice");
export const deleteVoice = () => call<{ ok: boolean }>("/api/voice", { method: "DELETE" });
export const saveVoice = (wav: Blob, meta: { label: string; text: string }) =>
  call<VoiceInfo>("/api/voice", {
    method: "PUT",
    headers: {
      "content-type": "audio/wav",
      "x-voice-label": encodeURIComponent(meta.label),
      "x-voice-text": encodeURIComponent(meta.text),
      "x-voice-consent": "confirmed",
    },
    body: wav,
  });
/** เสียงตอบด้วยเสียงที่ตั้งไว้ คืน null ถ้าสร้างไม่ได้ (ให้ใช้เสียงของเครื่องแทน) */
export async function fetchVoiceAudio(text: string, timeoutMs = 25000): Promise<Blob | null> {
  try {
    const r = await authed("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok || !(r.headers.get("content-type") || "").startsWith("audio/")) return null;
    return await r.blob();
  } catch {
    return null;
  }
}
export type Riddle = { id: string; question: string; max_tries: number; speech: string };
export type RiddleResult = { correct: boolean; done: boolean; speech: string; hint?: string; tries_left?: number; answer?: string };
export const riddleStart = (exclude: string[]) => call<Riddle>("/api/games/riddle/start", post({ exclude }));
export const riddleAnswer = (id: string, answer: string, attempt: number) =>
  call<RiddleResult>("/api/games/riddle/answer", post({ id, answer, attempt }));
/** ปลุก HF Inference Endpoint (scale-to-zero) ตอนเปิดแอป ยิงแล้วไม่รอผล ไม่โยน error */
export function warmupTts(): void {
  authed("/api/tts/warmup", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
}
