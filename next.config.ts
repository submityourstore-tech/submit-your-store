import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import { blogRedirects } from "./src/lib/blog-redirects";

// Makes Cloudflare bindings available during `next dev`; no-op in builds.
initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
  images: {
    // Cloudflare Workers has no built-in Next.js image optimizer (sharp).
    // Listing media is already served as optimized WebP from Cloudinary,
    // so serve images unoptimized instead of paying for Cloudflare Images.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "media.licdn.com",
      },
    ],
  },
  async redirects() {
    return blogRedirects();
  },
};

export default nextConfig;
