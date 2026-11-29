import Link from "next/link";
import { redirect } from "next/navigation";
import { hasStudentCookie } from "@/lib/student-session";
import { BrandPanel } from "@/components/brand-panel";
import { ui } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (await hasStudentCookie()) redirect("/s");
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <BrandPanel />
      <main className="bg-notebook flex flex-1 items-center justify-center px-4 py-12">
        <div className={`${ui.card} w-full max-w-sm space-y-4 p-8 shadow-[0_1px_2px_rgb(15_42_92/0.06),0_18px_40px_-12px_rgb(15_42_92/0.22)]`}>
          <div>
            <h2 className={ui.h1}>Welcome</h2>
            <p className={`${ui.muted} mt-1`}>Who&apos;s signing in?</p>
          </div>
          <Link href="/s/login" className={`${ui.buttonAccent} w-full py-3.5 text-base`}>I&apos;m a student</Link>
          <Link href="/login" className={`${ui.buttonSecondary} w-full`}>Teacher / staff</Link>
        </div>
      </main>
    </div>
  );
}
