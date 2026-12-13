import type { NextConfig } from "next";
import { copyFileSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";

// Keep the runtime and its notices on our origin, including in the standalone
// image. Never download code at runtime or require an external CDN.
const runtime = "public/appearance/runtime";
mkdirSync(runtime, { recursive: true });
for (const name of [
  "vision_bundle.js",
  "wasm/vision_wasm_internal.js",
  "wasm/vision_wasm_internal.wasm",
  "LICENSE",
  "NOTICE",
]) {
  copyFileSync(
    join("node_modules/@mediapipe/tasks-vision", name),
    join(runtime, basename(name)),
  );
}

const cfg: NextConfig = {
  output: "standalone",
  // The sharp native addon links libvips dynamically. Include the binaries
  // even when Next's standalone file tracer sees only the .node entry point.
  outputFileTracingIncludes: {
    "/card": [
      "./node_modules/.pnpm/@img+sharp-win32-*@*/node_modules/@img/sharp-win32-*/lib/*.dll",
      "./node_modules/.pnpm/@img+sharp-libvips-*@*/node_modules/@img/sharp-libvips-*/lib/**/*",
    ],
  },
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: ["@resvg/resvg-js", "sharp"],
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination:
          (process.env.API_INTERNAL_URL || "http://127.0.0.1:8080") +
          "/api/v1/:path*",
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; base-uri 'self'; object-src 'none'; worker-src 'self'; script-src 'self' 'unsafe-inline' " +
              (process.env.NODE_ENV === "development" ? "'unsafe-eval' " : "") +
              "https://telegram.org https://st.max.ru; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: ws://localhost:3000; form-action 'self'; frame-ancestors 'self' https://web.telegram.org https://web.max.ru",
          },
        ],
      },
      {
        source: "/appearance/worker.js",
        headers: [
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; frame-ancestors 'none'",
          },
        ],
      },
    ];
  },
};
export default cfg;
