"use client";
// เกมทายปริศนา "อะไรเอ่ย" สำหรับผู้สูงอายุ ตัวใหญ่ ปุ่มใหญ่ ตอบได้ด้วยเสียงหรือพิมพ์
// ต่อเข้า lib/api.ts (2 บรรทัด):
//   export type Riddle = { id: string; question: string; max_tries: number; speech: string };
//   export type RiddleResult = { correct: boolean; done: boolean; speech: string; hint?: string; tries_left?: number; answer?: string };
//   export const riddleStart = (exclude: string[]) => call<Riddle>("/api/games/riddle/start", post({ exclude }));
//   export const riddleAnswer = (id: string, answer: string, attempt: number) => call<RiddleResult>("/api/games/riddle/answer", post({ id, answer, attempt }));
// แล้วใช้: <RiddleGame start={riddleStart} answer={riddleAnswer} say={(t, done) => speakReply(t, done)} listenOnce={...} onClose={...} />
import { useCallback, useEffect, useRef, useState } from "react";

export type Riddle = { id: string; question: string; max_tries: number; speech: string };
export type RiddleResult = {
  correct: boolean;
  done: boolean;
  speech: string;
  hint?: string;
  tries_left?: number;
  answer?: string;
};

type Props = {
  start: (exclude: string[]) => Promise<Riddle>;
  answer: (id: string, answer: string, attempt: number) => Promise<RiddleResult>;
  /** พูดข้อความ (ใช้เสียงที่ตั้งไว้ หรือเสียงเครื่องถ้ายังไม่พร้อม) */
  say: (text: string, onEnd?: () => void) => void;
  /** ฟังหนึ่งประโยคแล้วคืนข้อความ ไม่ส่งมาก็ตอบด้วยการพิมพ์อย่างเดียว */
  listenOnce?: () => Promise<string>;
  onClose: () => void;
};

type Phase = "loading" | "asking" | "checking" | "result" | "error";

export default function RiddleGame({ start, answer, say, listenOnce, onClose }: Props) {
  const [riddle, setRiddle] = useState<Riddle | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [attempt, setAttempt] = useState(1);
  const [line, setLine] = useState("");
  const [typed, setTyped] = useState("");
  const [score, setScore] = useState({ right: 0, played: 0 });
  const [listening, setListening] = useState(false);
  const seen = useRef<string[]>([]);

  const next = useCallback(async () => {
    setPhase("loading");
    setTyped("");
    setAttempt(1);
    try {
      const r = await start(seen.current);
      seen.current = [...seen.current, r.id].slice(-30);
      setRiddle(r);
      setLine(r.question);
      setPhase("asking");
      say(r.speech);
    } catch {
      setPhase("error");
      setLine("ตอนนี้เปิดเกมไม่ได้ค่ะ ลองใหม่อีกครั้งนะคะ");
    }
  }, [start, say]);

  useEffect(() => {
    next();
  }, [next]);

  const submit = async (text: string) => {
    const value = text.trim();
    if (!riddle || !value || phase === "checking") return;
    setPhase("checking");
    try {
      const r = await answer(riddle.id, value, attempt);
      setLine(r.speech);
      say(r.speech);
      setTyped("");
      if (r.done) {
        setScore((s) => ({ right: s.right + (r.correct ? 1 : 0), played: s.played + 1 }));
        setPhase("result");
      } else {
        setAttempt((a) => a + 1);
        setPhase("asking");
      }
    } catch {
      setPhase("asking");
      setLine("ส่งคำตอบไม่สำเร็จค่ะ ลองอีกครั้งนะคะ");
    }
  };

  const speakAnswer = async () => {
    if (!listenOnce || listening) return;
    setListening(true);
    try {
      const t = await listenOnce();
      if (t) await submit(t);
    } finally {
      setListening(false);
    }
  };

  const big: React.CSSProperties = { fontSize: 30, lineHeight: 1.45, fontWeight: 700, margin: "8px 0 4px" };
  const tries = riddle ? riddle.max_tries - attempt + 1 : 0;

  return (
    <section className="card" aria-live="polite" style={{ borderRadius: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 24 }}>ทายปริศนา อะไรเอ่ย</h2>
        <span className="muted">
          ถูก {score.right} จาก {score.played} ข้อ
        </span>
      </div>

      <p style={big}>{phase === "loading" ? "กำลังหาข้อใหม่ค่ะ…" : line}</p>
      {phase === "asking" && riddle && line !== riddle.question && (
        <p className="muted" style={{ fontSize: 20, margin: "4px 0 0" }}>
          โจทย์: {riddle.question}
        </p>
      )}
      {phase === "asking" && <p className="muted">ตอบได้อีก {tries} ครั้ง</p>}

      {(phase === "asking" || phase === "checking") && (
        <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
          {listenOnce && (
            <button className="btn" onClick={speakAnswer} disabled={listening || phase === "checking"} style={{ minHeight: 72, fontSize: 24 }}>
              {listening ? "กำลังฟังค่ะ…" : "🎤 กดแล้วพูดคำตอบ"}
            </button>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(typed);
            }}
            style={{ display: "flex", gap: 10 }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="หรือพิมพ์คำตอบตรงนี้"
              aria-label="คำตอบ"
              style={{ flex: 1, minHeight: 64, fontSize: 22, padding: "10px 16px", borderRadius: 14, border: "3px solid var(--ink)" }}
            />
            <button className="btn" type="submit" disabled={!typed.trim() || phase === "checking"}>
              {phase === "checking" ? "…" : "ตอบ"}
            </button>
          </form>
        </div>
      )}

      {phase === "result" && (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
          <button className="btn" onClick={next} style={{ background: "var(--brand)", color: "var(--brand-ink)", borderColor: "var(--brand)" }}>
            ข้อต่อไป
          </button>
          <button className="btn" onClick={onClose}>
            กลับไปคุยกัน
          </button>
        </div>
      )}
      {phase === "error" && (
        <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
          <button className="btn" onClick={next}>ลองใหม่</button>
          <button className="btn" onClick={onClose}>กลับไปคุยกัน</button>
        </div>
      )}
      {phase !== "result" && phase !== "error" && (
        <button className="btn" onClick={onClose} style={{ marginTop: 12, fontSize: 18, minHeight: 52 }}>
          เลิกเล่น
        </button>
      )}
    </section>
  );
}
