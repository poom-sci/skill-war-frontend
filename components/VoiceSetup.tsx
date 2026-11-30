"use client";
import { useEffect, useRef, useState } from "react";
import { saveVoice } from "@/lib/api";
import { MicError, startRecording, toWav, type Recording } from "@/lib/audio";

// ประโยคที่ให้อ่าน (ใช้เวลาอ่านราว 10–12 วินาที) เก็บคู่กับเสียงเป็น "ข้อความต้นแบบ" ของโมเดลเสียง
export const READ_TEXT = "วันนี้อากาศดีมากเลยนะครับ ฉันอยากชวนคุณยายออกไปเดินเล่นที่สวนสาธารณะใกล้บ้าน แล้วค่อยแวะกินข้าวต้มร้อนๆ ด้วยกันครับ";
const MIN_S = 9.5;
const MAX_S = 15.5;

export default function VoiceSetup({ onDone }: { onDone: (saved: boolean) => void }) {
  const [label, setLabel] = useState("");
  const [consent, setConsent] = useState(false);
  const [clip, setClip] = useState<{ wav: Blob; seconds: number; url: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recRef = useRef<Recording | null>(null);

  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  function accept(wav: Blob, seconds: number) {
    if (seconds < MIN_S || seconds > MAX_S) {
      setClip(null);
      setError(`เสียงยาว ${seconds.toFixed(1)} วินาที ต้องอยู่ระหว่าง 10–15 วินาที ลองอ่านประโยคข้างบนอีกครั้งนะครับ`);
      return;
    }
    setError("");
    setClip({ wav, seconds, url: URL.createObjectURL(wav) });
  }

  async function record() {
    setError("");
    setClip(null);
    try {
      const rec = await startRecording({ maxMs: 15000, sampleRate: 24000 });
      recRef.current = rec;
      setRecording(true);
      setElapsed(0);
      const t0 = Date.now();
      const tick = setInterval(() => setElapsed((Date.now() - t0) / 1000), 200);
      try {
        const out = await rec.done;
        accept(out.wav, out.seconds);
      } finally {
        clearInterval(tick);
        setRecording(false);
      }
    } catch (e) {
      setRecording(false);
      setError(e instanceof MicError ? e.message : "อัดเสียงไม่สำเร็จ ลองใหม่หรืออัปโหลดไฟล์แทนได้ครับ");
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    setError("");
    setClip(null);
    try {
      const out = await toWav(file, 24000);
      accept(out.wav, out.seconds);
    } catch {
      setError("เปิดไฟล์เสียงนี้ไม่ได้ ลองไฟล์ .wav .mp3 หรือ .m4a นะครับ");
    }
  }

  async function save() {
    if (!clip || !consent || !label.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveVoice(clip.wav, { label: label.trim(), text: READ_TEXT });
      onDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ ลองใหม่อีกครั้งนะครับ");
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="chat-top"><span className="brand">ตั้งเสียงให้น้องรัสเซล</span></div>
      <p style={{ fontSize: 22, margin: "4px 0" }}>
        ให้ลูกหลานอ่านประโยคนี้ให้ฟัง เก็บไว้ให้น้องรัสเซลใช้พูดด้วยเสียงนี้เมื่อระบบเสียงพร้อม ตอนนี้ยังใช้เสียงของเครื่องไปก่อน (ข้ามได้เลย)
      </p>
      <div className="setup-card">
        <div className="bot-label">อ่านประโยคนี้ออกเสียงให้ชัดๆ ประมาณ 10–15 วินาที</div>
        <div className="read-text">{READ_TEXT}</div>

        {!recording ? (
          <button className="mic-big" style={{ width: "100%", minHeight: 96, fontSize: 26 }} onClick={record} disabled={busy}>
            🎤 {clip ? "อัดใหม่" : "กดเพื่อเริ่มอัดเสียง"}
          </button>
        ) : (
          <button className="mic-big rec" style={{ width: "100%", minHeight: 96, fontSize: 26 }} onClick={() => recRef.current?.stop()}>
            ⏹ อ่านจบแล้วกดตรงนี้ ({elapsed.toFixed(0)} วินาที)
          </button>
        )}
        <div style={{ margin: "12px 0" }}>
          <label className="soft" style={{ display: "inline-flex", alignItems: "center", cursor: "pointer" }}>
            หรืออัปโหลดไฟล์เสียง
            <input type="file" accept="audio/*" style={{ display: "none" }} onChange={(e) => upload(e.target.files?.[0])} disabled={recording || busy} />
          </label>
        </div>

        {clip && (
          <div style={{ margin: "8px 0 12px" }}>
            <div className="muted">ฟังเสียงที่อัด ({clip.seconds.toFixed(1)} วินาที)</div>
            <audio controls src={clip.url} style={{ width: "100%", marginTop: 6 }} />
          </div>
        )}

        <label htmlFor="voice-label" style={{ fontWeight: 600 }}>ชื่อของเสียงนี้</label>
        <input id="voice-label" className="field" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder="เช่น เสียงหลานนุ่น" />

        <label className="check">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>เป็นเสียงของฉันเอง / ได้รับอนุญาตจากเจ้าของเสียงแล้ว</span>
        </label>

        {error && <p className="state-line err" role="alert">{error}</p>}
        <button className="mic-big" style={{ width: "100%", minHeight: 80, fontSize: 26 }} onClick={save} disabled={!clip || !consent || !label.trim() || busy}>
          {busy ? "กำลังบันทึก…" : "บันทึกเสียง"}
        </button>
      </div>
      <div style={{ textAlign: "center", marginTop: 8 }}>
        <button className="link-btn" onClick={() => onDone(false)} disabled={busy || recording}>ใช้เสียงมาตรฐานไปก่อน</button>
      </div>
    </div>
  );
}
