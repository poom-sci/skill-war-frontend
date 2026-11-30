import "./globals.css";
import { Prompt } from "next/font/google";

const prompt = Prompt({ weight: ["400", "500", "600", "700"], subsets: ["thai", "latin"], display: "swap" });

export const metadata = {
  title: "น้องรัสเซล",
  description: "น้องรัสเซล เพื่อนคุยภาษาไทยสำหรับผู้สูงอายุ คุยด้วยเสียงได้ ใช้ง่าย",
};

export const viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body className={prompt.className}>{children}</body>
    </html>
  );
}
