import { withEve } from "eve/vercel";

export default await withEve({
  services: {
    web: {
      framework: "nextjs",
      root: "apps/web",
      buildCommand: "pnpm build",
    },
    voice: {
      root: "services/voice",
      entrypoint: "dist/index.js",
      buildCommand: "pnpm build",
    },
  },
  routes: [
    {
      src: "^/(health|v1/.*)$",
      destination: { type: "service", service: "voice" },
    },
    {
      src: "^(.*)$",
      destination: { type: "service", service: "web" },
    },
  ],
});
