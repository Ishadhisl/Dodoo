import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Dodoo — pet care, made a little easier",
    short_name: "Dodoo",
    description: "A happy home for all the little things that come with loving a pet.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f7f1",
    theme_color: "#bedb62",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "any" }
    ]
  };
}
