import { redirect } from "next/navigation";

// หน้าเดิมของผู้สูงอายุ ตอนนี้แอปมีหน้าเดียวที่ "/"
export default function ElderRedirect() {
  redirect("/");
}
