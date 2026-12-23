import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

/** CSP — zamknieta lista domen; CEIDG/KRS wolane wprost z przegladarki (sekcja 09/10 spec). */
const csp = [
  "default-src 'self'",
  `script-src 'self' ${isProd ? "" : "'unsafe-eval'"} 'unsafe-inline'`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://wl-api.mf.gov.pl https://api-krs.ms.gov.pl https://dane.biznes.gov.pl",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Wtyczki (<object>, <embed>) nie sa potrzebne nigdzie — zamkniete na stale.
  "object-src 'none'",
  // Na produkcji kazde odwolanie po http jest podnoszone do https.
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Bez naglowka "X-Powered-By: Next.js" — nie podpowiadamy, na czym stoi aplikacja.
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // Izolacja okna i zasobow: obca strona otwarta z naszej (i odwrotnie) nie dostaje
          // uchwytu do okna, a nasze odpowiedzi nie daja sie osadzic na cudzych stronach.
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          ...(isProd
            ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
