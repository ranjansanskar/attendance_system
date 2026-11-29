import { requireKioskPage } from "@/lib/auth";
import { KioskFace } from "./kiosk-face";

export const metadata = { title: "Kiosk · No phone" };

export default async function KioskFacePage() {
  await requireKioskPage();
  return <KioskFace />;
}
