import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/platform";
const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: Object.entries(securityHeaders).map(([key, value]) => ({ key, value })) },
      // Widget page is meant to be embedded by shops; relax framing only there.
      { source: "/widget", headers: [
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Content-Security-Policy", value: securityHeaders["Content-Security-Policy"].replace("frame-ancestors 'none'", "frame-ancestors *") },
      ]},
    ];
  },
};
export default nextConfig;
