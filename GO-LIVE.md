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
3. The Android package `com.languagetutor.app` is registered and Native API is enabled. Turn on Native-to-Web SSO in Clerk Dashboard → Native applications. iOS registration is deferred until an Apple Developer account and App ID Prefix are available. The native upgrade/manage screen opens the web billing page through Clerk's `openInBrowser()` transfer.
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
4. Deploy the voice worker on a host that supports its long-lived sideband connection, then set its URL as `NEXT_PUBLIC_VOICE_SERVICE_URL` in Vercel and `OPENAI_API_KEY`, `EVE_AGENT_URL`, `CONVEX_SITE_URL`, `CONVEX_INTERNAL_SECRET`, and Clerk keys in the voice environment. Never commit environment files.

## Expo and QA Swarm

The mobile app is on Expo SDK 58.1.5, the latest stable `expo` package available when this note was prepared. Its EAS project ID is already in `apps/mobile/app.json`, and the preview profile already targets an iOS simulator and Android APK.

1. The EAS CLI is signed in and linked to `@digleg_h/language-tutormobile` because the prior project ID was inaccessible to this account. `ANTHROPIC_API_KEY` is configured as a `preview` secret, and the cross-platform workflow validates successfully.
2. Expo reports that this account does not have Expo Simulators access (`eas simulator:availability` returns `available: false`). Enable the required Expo Simulators access for `digleg_h` before running the cloud QA workflow. The QA lane removes the agent key before uploading evidence.
3. After simulator access is enabled, run the cross-platform QA Swarm from `apps/mobile`:

   ```sh
   eas workflow:run .eas/workflows/qa-swarm-cross-platform.yml --ref main
   ```

   The workflow uses Expo Cloud Simulators and separate lanes for launch, sign-in/navigation, lesson access, and account/billing. It does not purchase a subscription, edit/delete an account, or leave the app for checkout.

## Current machine setup

- Installed: Expo's official agent skills, the Expo Codex plugin, Expo MCP, Clerk's official plugin and Billing skill, and Vercel Eve skill.
- Clerk, Convex, Vercel, and EAS CLIs are authenticated. Clerk Billing is enabled and the Pro plan is set up. Convex functions are deployed and the 90 lessons are seeded. Vercel serves the Eve agent and Next.js app at `https://parle-live-eve.vercel.app`; the Clerk MCP check passes.
- Remaining live setup: enable Native-to-Web SSO in Clerk Dashboard; add the OpenAI key to a selected voice-service host and deploy that host; enable Expo Simulators access for the EAS account and run the QA Swarm. iOS SSO can be registered after the Apple App ID Prefix is available.
