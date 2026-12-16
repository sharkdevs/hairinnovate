import { catalogueSnapshotDate } from "@hair/shared";

// Startup guard: a dated merchant preview needs a real date and a local or test environment.
catalogueSnapshotDate(process.env);

export default {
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
