import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Sözleşme PDF'i için Türkçe karakterli DejaVu fontları sunucu paketine dahil edilir.
  outputFileTracingIncludes: {
    "/api/**": ["./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf", "./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf"],
  },
};

export default nextConfig;
