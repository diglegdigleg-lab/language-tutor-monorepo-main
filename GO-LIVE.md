# ParleLive go-live checklist

This repository contains the app, the Clerk Billing UI, native-to-web SSO handoff, the Vercel Eve tutor agent, the Clerk-protected Next.js MCP routes, the Convex backend, and Expo QA Swarm workflows. Cloud accounts still need to be linked and configured before these flows work outside local development.

## Clerk

Use the selected app `app_3NxODNujaabPGtPtIyMOVyo4Jai` for both Expo and Next.js.

1. The Clerk CLI is linked to app `app_3NxODNujaabPGtPtIyMOVyo4Jai`; user Billing is enabled, the Android package is registered, and Native API is enabled. Sign in to the Clerk CLI and link this app from the repo root if setting up another machine:

   ```sh
   npx -y clerk@latest auth login
   npx -y clerk@latest link --app app_3NxODNujaabPGtPtIyMOVyo4Jai
   ```

2. The recurring user `pro` plan is configured at $9.99/month and includes the `pro_lessons` feature. The web app uses Clerk's `<PricingTable />`; backend access checks use Clerk's billing SDK. The first lesson in each language is free and the other 87 require that feature.
3. The Android package `com.languagetutor.app` is registered, the iOS bundle ID `com.languagetutor.app` is registered with App ID Prefix `B87AYGP76K`, and Native API is enabled. Native-to-Web SSO remains skipped by request. Its switch is in Clerk Dashboard → Native applications (`https://dashboard.clerk.com/~/native-applications`), not Social connections. The Expo SDK and web callback/error handling are implemented. If Clerk returns `feature_not_enabled`, the mobile app opens web billing normally and asks the user to sign in there; SDK or route changes cannot bypass Clerk's server-side feature gate.
4. Configure the Clerk OAuth resource for the deployed web URL after the web project has a domain:

   ```sh
   npx -y clerk@latest agents mcp configure https://<web-domain>/mcp --instance dev
   npx -y clerk@latest agents mcp check https://<web-domain>/mcp --instance dev
   ```

   Set `MCP_RESOURCE_URL=https://<web-domain>/mcp` in the web deployment. Keep `/mcp` and `/.well-known/oauth-protected-resource/*` outside any sign-in redirect protection so MCP clients receive the OAuth challenge. The server has Clerk reporting and the automatic `submit_feedback` tool disabled.

## Convex and catalog

1. The authenticated Convex dev deployment is linked at `helpful-nightingale-718`; functions are pushed and all 90 authored lessons plus reference audio are seeded.
2. `CLERK_JWT_ISSUER_DOMAIN` is configured to the Clerk development issuer.
3. `CONVEX_INTERNAL_SECRET` is configured on Convex and stored in the ignored local `.env.local`; the same value still needs to be added to the voice service host.
4. To repeat the seed on another deployment:

   ```sh
   pnpm convex:push
   pnpm validate:catalog
   pnpm seed:catalog
   ```

## Vercel Eve, web, and voice

1. The Vercel project `parle-live-eve` is linked and deployed at `https://parle-live-eve.vercel.app`. Its `vercel.ts` composes the Eve agent and the Next.js service under one project.
2. The deployment has Clerk keys and `MCP_RESOURCE_URL`; Clerk's OAuth resource is registered for `https://parle-live-eve.vercel.app/mcp`.
3. Set `EVE_AGENT_URL` in the voice service to the deployed Eve URL. Eve verifies the same Clerk bearer token used by the app; text chat and every spoken learner turn go through Eve. GPT-Live handles realtime audio capture and speech output, while the voice sideband returns Eve's tutor response to the live call.
4. Vercel hosts the voice service at the same project origin. The app opens an authenticated WebSocket control connection that stays attached to the GPT-Live sideband for the 180-second session window. `OPENAI_API_KEY` and `CONVEX_INTERNAL_SECRET` are Vercel Production and Preview secrets; `NEXT_PUBLIC_VOICE_SERVICE_URL`, `EVE_AGENT_URL`, and `CONVEX_SITE_URL` are configured for both environments. `/health` returns ready, and a production WebSocket probe confirmed invalid Clerk tokens are rejected. A real signed-in GPT-Live session still needs end-to-end confirmation. Never commit environment files.

## Expo and QA Swarm

The mobile app is on Expo SDK 58.1.5, the latest stable `expo` package available when this note was prepared. Its EAS project ID is already in `apps/mobile/app.json`, and the preview profile already targets an iOS simulator and Android APK.

1. The EAS CLI is signed in and linked to `@digleg_h/language-tutormobile` because the prior project ID was inaccessible to this account. `ANTHROPIC_API_KEY` is configured as a `preview` secret, and the cross-platform workflow validates successfully.
2. The user selected the Expo Free plan. Expo Simulators is not available on Free (`eas simulator:availability` returns `available: false`), so the cloud QA workflow cannot run unless the account later moves to a paid EAS plan. The QA lane removes the agent key before uploading evidence.
3. After simulator access is enabled, run the cross-platform QA Swarm from `apps/mobile`:

   ```sh
   eas workflow:run .eas/workflows/qa-swarm-cross-platform.yml --ref main
   ```

   The workflow uses Expo Cloud Simulators and separate lanes for launch, sign-in/navigation, lesson access, and account/billing. It does not purchase a subscription, edit/delete an account, or leave the app for checkout.

## Current machine setup

- Installed: Expo's official agent skills, the Expo Codex plugin, Expo MCP, Clerk's official plugin and Billing skill, and Vercel Eve skill.
- Clerk, Convex, Vercel, and EAS CLIs are authenticated. Clerk Billing is enabled and the Pro plan is set up. Convex functions are deployed and the 90 lessons are seeded. Vercel serves the Eve agent and Next.js app at `https://parle-live-eve.vercel.app`; the Clerk MCP check passes.
- Remaining live setup: confirm one real signed-in GPT-Live session; and run the cloud QA Swarm only if the EAS account later enables paid Expo Simulators. Native-to-Web SSO is intentionally left off, so mobile subscription management opens the web page but requires a separate web sign-in. Local typecheck, unit tests, builds, Vercel build/deploy, health, and WebSocket auth probes pass.
