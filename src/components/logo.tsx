import Image from "next/image";

/**
 * The Ranjan Tutorials logo, exactly as on ranjantutorials.com (public/logo.jpg, 243×76).
 * Never recoloured or cropped. Shown at its real size or smaller, because the file is small and
 * enlarging it would blur it. It always sits on a white panel, since the image has its own light background.
 */
export function Logo({ width = 243, className = "" }: { width?: number; className?: string }) {
  const w = Math.min(width, 243);
  return (
    <span className={`inline-flex shrink-0 rounded-xl bg-white px-2.5 py-1.5 shadow-[0_0_0_1px_rgb(15_42_92/0.08)] ${className}`}>
      <Image
        src="/logo.jpg"
        alt="Ranjan Tutorials Pvt. Ltd."
        width={w}
        height={Math.round((w * 76) / 243)}
        priority
        unoptimized
      />
    </span>
  );
}
