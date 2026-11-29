import Link from "next/link";
import { LoginForm } from "./login-form";
import { BrandPanel } from "@/components/brand-panel";
import { ui } from "@/components/ui";

export const metadata = { title: "Staff login" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next = "/admin", error } = await searchParams;
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <BrandPanel />
      <main className="bg-notebook flex flex-1 items-center justify-center px-4 py-12">
        <div className={`${ui.card} w-full max-w-sm p-8 shadow-[0_1px_2px_rgb(15_42_92/0.06),0_18px_40px_-12px_rgb(15_42_92/0.22)]`}>
          <h2 className={ui.h1}>Staff sign in</h2>
          <p className={`${ui.muted} mt-1 mb-6`}>Teachers, office and kiosk accounts</p>
          <LoginForm next={next} notStaff={error === "not-staff"} />
          <p className={`${ui.muted} mt-6 text-center`}>
            Student? <Link href="/s/login" className="font-semibold text-blue-600 underline dark:text-blue-300">Log in here</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
