import type { Metadata } from "next";
import { PhoneCodeForm } from "@/app/ui/hand-in/phone-code-form";

export const metadata: Metadata = {
  title: "Hand in from your phone",
};

// The phone's way in without the QR code (docs/hand-in-grader-calendar-design.md):
// type the short code shown on the computer. No sign-in.
export default function PhoneCodePage() {
  return (
    <div className="panel p-5">
      <PhoneCodeForm />
    </div>
  );
}
