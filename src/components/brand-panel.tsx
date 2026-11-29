import { Logo } from "./logo";

/** Navy panel with the open-book pattern, used beside the sign-in forms. */
export function BrandPanel() {
  return (
    <aside className="bg-bookpattern flex flex-col justify-between gap-10 px-6 py-8 text-white sm:px-12 sm:py-12 lg:min-h-dvh lg:w-[44%]">
      <Logo width={200} className="self-start" />
      <div className="max-w-md">
        <p className="font-chalk -rotate-2 text-3xl text-amber-500">Every class counts.</p>
        <h1 className="font-display mt-3 text-4xl leading-[1.05] font-extrabold tracking-tight sm:text-5xl">
          Attendance, the moment you walk in.
        </h1>
        <p className="mt-5 text-base leading-relaxed text-blue-100 sm:text-lg">
          Scan the QR at the front desk, show your face, and you&apos;re marked. Parents hear from us only if you
          miss a class.
        </p>
      </div>
      <p className="hidden gap-7 text-sm text-blue-200 sm:flex">
        <span>Since 1999</span>
        <span>Kaushambi</span>
        <span>Indirapuram</span>
      </p>
    </aside>
  );
}
