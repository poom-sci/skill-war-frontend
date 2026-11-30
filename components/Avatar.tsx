// อวตารของน้องรัสเซล ออกแบบเอง: หน้ากลมสีส้มอบอุ่น ตาโต ยิ้มกว้าง ต้นอ่อนบนหัว (ไม่อิงตัวละครหรือโลโก้ของใคร)
export default function Avatar({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="น้องรัสเซล" style={{ verticalAlign: "middle", flex: "none" }}>
      <circle cx="32" cy="35" r="26" fill="#ffb067" stroke="#7a2e0e" strokeWidth="3" />
      <path d="M32 10 C32 4 38 2 42 4 C40 9 36 10 32 10 Z" fill="#3f9b4a" stroke="#1f5d2a" strokeWidth="2" strokeLinejoin="round" />
      <path d="M32 10 L32 15" stroke="#1f5d2a" strokeWidth="3" strokeLinecap="round" />
      <circle cx="23" cy="32" r="4.5" fill="#2b1b12" />
      <circle cx="41" cy="32" r="4.5" fill="#2b1b12" />
      <circle cx="24.5" cy="30.5" r="1.4" fill="#fff" />
      <circle cx="42.5" cy="30.5" r="1.4" fill="#fff" />
      <circle cx="16" cy="40" r="4" fill="#ff8d7a" opacity=".6" />
      <circle cx="48" cy="40" r="4" fill="#ff8d7a" opacity=".6" />
      <path d="M22 42 Q32 53 42 42" fill="none" stroke="#2b1b12" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}
