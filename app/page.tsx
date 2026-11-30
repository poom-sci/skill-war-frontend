"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import RiddleGame from "@/components/RiddleGame";
import VoiceSetup from "@/components/VoiceSetup";
import { elderSpeak, fetchVoiceAudio, getHistory, getVoice, riddleAnswer, riddleStart, warmupTts, type HistoryDay } from "@/lib/api";
import { listen, speak, stopSpeaking, sttSupported } from "@/lib/speech";

type Phase = "idle" | "listening" | "thinking" | "speaking";
const STATUS_TEXT: Record<Phase, string> = { idle: "", listening: "กำลังฟัง…", thinking: "กำลังคิด…", speaking: "กำลังพูด…" };
const WELCOME = "สวัสดีครับคุณยาย ผมน้องรัสเซลเองครับ กดปุ่มสีส้มแล้วเล่าให้ผมฟังได้เลยครับ";
const SETUP_KEY = "dg_setup_done";
// เสียงโคลนจะมาทาง HF Inference Endpoint ภายหลัง ตอนนี้ปิดไว้ (ตั้ง NEXT_PUBLIC_VOICE_CLONE=1 เมื่อพร้อม) แล้วใช้เสียงของเครื่องแทน
const CLONE_TTS_LIVE = process.env.NEXT_PUBLIC_VOICE_CLONE === "1";
// wav สั้นๆ ที่ไม่มีเสียง ใช้ปลดล็อกการเล่นเสียงบน iOS/Safari ตอนผู้ใช้กดปุ่ม
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00+07:00`).toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });

export default function Home() {
  const [ready, setReady] = useState(false);
  const [needSetup, setNeedSetup] = useState(false);
  const [hasVoice, setHasVoice] = useState(false);
  const [you, setYou] = useState("");
  const [bot, setBot] = useState(WELCOME);
  const [phase, setPhase] = useState<Phase>("idle");
  const [notice, setNotice] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [typed, setTyped] = useState("");
  const [recording, setRecording] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [playingGame, setPlayingGame] = useState(false);
  const [days, setDays] = useState<HistoryDay[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const stopListenRef = useRef<(() => void) | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playId = useRef(0);
  const lastAudio = useRef<{ text: string; blob: Blob } | null>(null);
  const hasVoiceRef = useRef(false);
  hasVoiceRef.current = hasVoice;

  // ปลุก endpoint เสียงโคลนหนึ่งครั้งตอนเปิดแอป (ใช้เวลาตื่นสักพัก ไม่ต้องรอผล)
  useEffect(() => {
    if (CLONE_TTS_LIVE) warmupTts();
  }, []);

  // เปิดครั้งแรก: ดูว่าต้องตั้งเสียงไหม และดึงบทสนทนาล่าสุดมาแสดง
  useEffect(() => {
    let alive = true;
    (async () => {
      let done = false;
      try {
        done = localStorage.getItem(SETUP_KEY) === "1";
      } catch {
        /* ไม่เป็นไร */
      }
      try {
        const v = await getVoice();
        if (!alive) return;
        setHasVoice(Boolean(v.profile));
        if (v.profile && !done) {
          try {
            localStorage.setItem(SETUP_KEY, "1");
          } catch {
            /* ไม่เป็นไร */
          }
          done = true;
        }
      } catch {
        // เช็กไม่ได้ ไม่ต้องบังคับตั้งเสียง ใช้เสียงมาตรฐานไปก่อน
        done = true;
      }
      try {
        const h = await getHistory();
        const last = h.days[0]?.items.at(-1);
        if (alive && last) {
          setYou(last.you);
          setBot(last.bot);
        }
      } catch {
        /* ไม่เป็นไร แสดงข้อความต้อนรับ */
      }
      if (alive) {
        setNeedSetup(!done);
        setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const unlockAudio = useCallback(() => {
    if (!audioRef.current) audioRef.current = new Audio();
    const a = audioRef.current;
    if (a.dataset.unlocked) return;
    a.dataset.unlocked = "1";
    a.src = SILENT;
    a.play().catch(() => {});
  }, []);

  const stopSound = useCallback(() => {
    playId.current += 1;
    stopSpeaking();
    audioRef.current?.pause();
    setPhase((p) => (p === "speaking" ? "idle" : p));
  }, []);

  // แสดงข้อความก่อนเสมอ แล้วค่อยพูด: ถ้ามีเสียงที่ตั้งไว้ลองสร้างเสียงนั้น ไม่สำเร็จใช้เสียงของเครื่อง
  const say = useCallback(async (text: string, opts: { cache?: boolean; onEnd?: () => void } = {}) => {
    const allowCache = opts.cache ?? true;
    const id = ++playId.current;
    stopSpeaking();
    audioRef.current?.pause();
    setPhase("speaking");
    const finish = () => {
      if (playId.current !== id) return;
      setPhase("idle");
      opts.onEnd?.();
    };
    let blob: Blob | null = null;
    if (allowCache && lastAudio.current?.text === text) blob = lastAudio.current.blob;
    else if (hasVoiceRef.current && CLONE_TTS_LIVE) {
      blob = await fetchVoiceAudio(text);
      if (blob) lastAudio.current = { text, blob };
    }
    if (playId.current !== id) return;
    if (blob && audioRef.current) {
      const a = audioRef.current;
      const url = URL.createObjectURL(blob);
      a.onended = () => {
        URL.revokeObjectURL(url);
        finish();
      };
      a.onerror = () => {
        URL.revokeObjectURL(url);
        speak(text, finish);
      };
      a.src = url;
      try {
        await a.play();
        return;
      } catch (e) {
        console.warn("[tts] audio play failed, using device voice:", e);
      }
    }
    speak(text, finish);
  }, []);

  async function ask(raw: string) {
    const text = raw.trim();
    if (!text) return;
    stopSound();
    setNotice("");
    setUrgent(false);
    setYou(text);
    setPhase("thinking");
    try {
      const r = await elderSpeak(text);
      setBot(r.elder_speech);
      setUrgent(r.risk_level === "urgent" || r.source === "emergency_rule");
      say(r.elder_speech, { cache: false });
    } catch (e) {
      setBot("ขอโทษครับ ตอนนี้ผมตอบไม่ได้ ลองใหม่อีกครั้งนะครับ");
      setNotice(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
      setPhase("idle");
    }
  }

  function toggleMic() {
    unlockAudio();
    if (recording) {
      stopListenRef.current?.();
      return;
    }
    stopSound();
    setNotice("");
    setRecording(true);
    setPhase("listening");
    stopListenRef.current = listen({
      onText: (t) => ask(t),
      onError: (m) => {
        setNotice(m);
        setPhase("idle");
      },
      onStatus: (m) => setNotice(m),
      onEnd: () => {
        setRecording(false);
        setPhase((p) => (p === "listening" ? "idle" : p));
      },
    });
  }

  // ให้เกมเรียกใช้: พูดข้อความ (เสียงที่ตั้งไว้ → เสียงเครื่อง) และฟังหนึ่งประโยค ไม่ throw เพื่อไม่ให้เกมค้าง
  const sayForGame = useCallback((text: string, onEnd?: () => void) => {
    unlockAudio();
    say(text, { cache: false, onEnd });
  }, [say, unlockAudio]);
  const listenOnce = useCallback(
    () =>
      new Promise<string>((resolve) => {
        unlockAudio();
        stopSound();
        setNotice("");
        let got = "";
        listen({
          onText: (t) => {
            got = t;
          },
          onError: (m) => setNotice(m),
          onStatus: (m) => setNotice(m),
          onEnd: () => resolve(got),
        });
      }),
    [stopSound, unlockAudio],
  );

  async function openHistory() {
    setShowHistory(true);
    setHistoryError("");
    try {
      setDays((await getHistory()).days);
    } catch (e) {
      setHistoryError(e instanceof Error ? e.message : "โหลดประวัติไม่สำเร็จ");
    }
  }

  if (!ready) return <main className="chat"><div className="inner"><p className="state-line">กำลังเปิด…</p></div></main>;

  if (needSetup) {
    return (
      <main className="chat">
        <div className="inner">
          <VoiceSetup
            onDone={(saved) => {
              try {
                localStorage.setItem(SETUP_KEY, "1");
              } catch {
                /* ไม่เป็นไร */
              }
              setHasVoice(saved);
              setNeedSetup(false);
            }}
          />
        </div>
      </main>
    );
  }

  return (
    <main className="chat">
      <div className="inner">
        <div className="chat-top">
          <span className="brand"><Avatar size={40} /> น้องรัสเซล</span>
          <button className="pill" onClick={openHistory}>📜 ประวัติ</button>
        </div>
        {playingGame ? (
          <div className="stage">
            <RiddleGame start={riddleStart} answer={riddleAnswer} say={sayForGame} listenOnce={listenOnce} onClose={() => { stopSound(); setPlayingGame(false); }} />
            {notice && <div className="state-line err">{notice}</div>}
          </div>
        ) : (
        <div className="stage">
          {you && <div className="you-bubble" aria-label="สิ่งที่คุณพูด">{you}</div>}
          <div className="bot-bubble" aria-live="polite">
            <div className="bot-label"><Avatar size={30} /> น้องรัสเซล</div>
            {bot}
          </div>
          <div className="state-line" aria-live="polite">{STATUS_TEXT[phase]}</div>
          {notice && <div className={`state-line ${/ไม่สำเร็จ|ไม่ได้|กรุณา|\(/.test(notice) ? "err" : ""}`}>{notice}</div>}
          {urgent && (
            <a className="btn danger block" href="tel:1669" style={{ fontSize: 28, minHeight: 80 }}>📞 โทร 1669 เดี๋ยวนี้</a>
          )}
        </div>
        )}
        <div className="controls" style={playingGame ? { display: "none" } : undefined}>
          <button className={`mic-big ${recording ? "rec" : ""}`} onClick={toggleMic} disabled={phase === "thinking"}>
            {recording ? "พูดเสร็จแล้วกดตรงนี้" : "🎤 กดแล้วพูด"}
          </button>
          <div className="row" style={{ gap: 12 }}>
            <button className="soft" onClick={() => { unlockAudio(); say(bot); }} disabled={phase === "thinking"}>🔊 ฟังอีกครั้ง</button>
            <button className="soft" onClick={() => { unlockAudio(); stopSound(); setPlayingGame(true); }} disabled={phase === "thinking"}>🎲 เล่นเกม</button>
            {phase === "speaking" && <button className="soft" onClick={stopSound}>⏹ หยุดเสียง</button>}
          </div>
          <form
            className="typebox"
            onSubmit={(e) => {
              e.preventDefault();
              unlockAudio();
              const t = typed;
              setTyped("");
              ask(t);
            }}
          >
            <input className="field" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={sttSupported() ? "หรือพิมพ์ตรงนี้" : "พิมพ์ตรงนี้"} aria-label="พิมพ์ข้อความ" />
            <button className="soft" style={{ flex: "0 0 auto" }} disabled={!typed.trim() || phase === "thinking"}>ส่ง</button>
          </form>
          <p className="muted" style={{ textAlign: "center", margin: "4px 0 0" }}>ไม่ใช่คำแนะนำทางการแพทย์ กรณีฉุกเฉินโทร 1669</p>
        </div>
      </div>

      {showHistory && (
        <div className="history" role="dialog" aria-label="ประวัติการคุย">
          <div className="inner">
            <div className="chat-top">
              <span className="brand">ประวัติการคุย</span>
              <button className="pill" onClick={() => setShowHistory(false)}>✕ ปิด</button>
            </div>
            {historyError && <p className="state-line err">{historyError}</p>}
            {!days && !historyError && <p className="state-line">กำลังโหลด…</p>}
            {days && !days.length && <p className="muted">ยังไม่มีบทสนทนา คุยกับน้องรัสเซลได้เลยครับ</p>}
            {days?.map((d) => (
              <section key={d.date}>
                <div className="day-head">{dayLabel(d.date)}</div>
                {d.items.map((it, i) => (
                  <div className="h-item" key={`${it.at}-${i}`}>
                    <div className="h-time">{timeLabel(it.at)}</div>
                    <div className="h-you">คุณ: {it.you}</div>
                    <div className="h-bot">หลาน: {it.bot}</div>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
