import Link from "next/link";
import { redirect } from "next/navigation";
import { getStudent } from "@/lib/student-session";
import { ui } from "@/components/ui";
import { Logo } from "@/components/logo";
import { StudentLoginForm } from "./login-form";

export const metadata = { title: "Student login" };

export default async function StudentLoginPage() {
  if (await getStudent()) redirect("/s");
  return (
    <main className="flex min-h-[80dvh] flex-col justify-center">
      <Logo width={180} className="mb-6 self-start" />
      <div className={`${ui.card} p-6 shadow-[0_1px_2px_rgb(15_42_92/0.06),0_18px_40px_-12px_rgb(15_42_92/0.22)]`}>
        <p className="font-chalk -rotate-2 text-2xl text-red-600">Every class counts.</p>
        <h1 className={`${ui.h1} mt-1`}>Student log in</h1>
        <p className={`${ui.muted} mt-1 mb-6`}>Use the roll number and PIN from your slip.</p>
        <StudentLoginForm />
        <div className="mt-6 border-t border-zinc-100 pt-5 text-center dark:border-zinc-800">
          <p className={`${ui.muted} mb-2`}>Teacher or office staff?</p>
          <Link href="/login" className={`${ui.buttonSecondary} w-full py-3`}>
            Staff log in here
          </Link>
        </div>
      </div>
      <InstallHint />
    </main>
  );
}

function InstallHint() {
  return (
    <div className={`${ui.muted} mt-6 space-y-2 px-1`}>
      <p className="font-medium text-zinc-700 dark:text-zinc-300">Install the app first, then log in:</p>
      <p>
        <b>Android (Chrome):</b> menu ⋮ → <i>Add to Home screen</i> / <i>Install app</i>.
      </p>
      <p>
        <b>iPhone (Safari):</b> Share button → <i>Add to Home Screen</i>. Then open it from the home screen and log
        in there.
      </p>
      <p>Use your own phone. Your account works on up to 3 phones; ask the office to remove an old one.</p>
    </div>
  );
}
