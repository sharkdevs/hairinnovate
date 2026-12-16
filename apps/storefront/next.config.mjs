export default {
  // A local preview can build beside a running server (see docs/RUNBOOK.md); releases use .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  transpilePackages: ["@hair/ui"],
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};
