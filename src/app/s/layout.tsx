export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-notebook min-h-dvh">
      <div className="mx-auto min-h-dvh max-w-md py-6 pr-4 pl-11">{children}</div>
    </div>
  );
}
