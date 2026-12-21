import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // Self-contained server for the Docker image (apps/web/Dockerfile). Dependencies are traced from the repo root
  // because this is a pnpm workspace; `next build` runs with apps/web as the working directory.
  output: "standalone",
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  // Workspace packages load their own files by import.meta.url (migrations), so they must not be bundled.
  serverExternalPackages: [
    "@forkfirst/db",
    "@forkfirst/alerts",
    "@forkfirst/skills",
    "@forkfirst/mcp",
    "@modelcontextprotocol/server",
    "unpdf",
    "mammoth",
    "yaml",
    "pg",
    "grammy",
    "resend",
    "web-push",
    "nodemailer",
  ],
  poweredByHeader: false,
  async headers() {
    return [
      {
        // The consent page must not be framed, so an app cannot trick a user into clicking Allow.
        source: "/oauth/authorize",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
};

export default config;
