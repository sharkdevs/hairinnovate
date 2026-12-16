import { catalogueSnapshotDate } from "@hair/shared";

// Startup guard: a dated merchant preview needs a real date and a local or test environment.
catalogueSnapshotDate(process.env);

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
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};
