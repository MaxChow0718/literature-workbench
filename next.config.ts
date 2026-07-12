import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  output: "standalone",
  // https://nextjs.org/docs/app/api-reference/config/next-config-js/output#caveats
  outputFileTracingExcludes: {
    "/*": ["./.env", "./.env.*", "./storage/pdfs/**/*", "./prisma/*.db", "./prisma/*.db-*"],
  },
};

export default nextConfig;
