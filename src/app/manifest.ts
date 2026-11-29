import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ranjan Tutorials Attendance",
    short_name: "Attendance",
    description: "Check in to your Ranjan Tutorials batch",
    start_url: "/s",
    display: "standalone",
    background_color: "#f7f4ec",
    theme_color: "#0f2a5c",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
