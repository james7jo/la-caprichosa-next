import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "La Caprichosa Grill & Burger",
    short_name: "La Caprichosa",
    description: "Sistema de gestión, mesas, caja y pedidos",
    start_url: "/",
    display: "standalone",
    background_color: "#0c0a09",
    theme_color: "#f97316",
    icons: [
      {
        src: "/icon.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}