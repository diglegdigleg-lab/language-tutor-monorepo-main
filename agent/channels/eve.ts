import { eveChannel } from "eve/channels/eve";
import { localDev, vercelOidc, type AuthFn } from "eve/channels/auth";
import { createClerkClient } from "@clerk/backend";

function clerkAuth(): AuthFn<Request> {
  return async (request) => {
    const secretKey = process.env.CLERK_SECRET_KEY;
    const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    if (!secretKey || !publishableKey) return null;

    const clerk = createClerkClient({ secretKey, publishableKey });
    const state = await clerk.authenticateRequest(request);
    if (!state.isAuthenticated) return null;

    const userId = state.toAuth().userId;
    if (!userId) return null;
    return {
      authenticator: "clerk",
      principalId: userId,
      principalType: "user",
    };
  };
}

export default eveChannel({
  auth: [
    clerkAuth(),
    // Lets the eve TUI and trusted Vercel services reach the deployed agent.
    vercelOidc(),
    // Open on localhost for `eve dev` and the REPL; ignored in production.
    localDev(),
  ],
});
