import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // Workspace packages load their own files by import.meta.url (migrations), so they must not be bundled.
  serverExternalPackages: [
    "@forkfirst/db",
    "@forkfirst/alerts",
    "@forkfirst/skills",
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
};

export default config;
