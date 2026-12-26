import { createClerkClient } from "@clerk/backend";
import { isClerkAPIResponseError } from "@clerk/backend/errors";
import {
  clerkInstrumentHandler,
  clerkInstrumentServer,
  isClerkAuthInfo,
} from "@clerk/mcp-tools/next";
import { ALL_LESSON_BLUEPRINTS, getLessonGuide } from "@language-tutor/contracts";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { mcpAuthOptions } from "@/lib/mcp";

const handler = createMcpHandler((server) => {
  clerkInstrumentServer(server, { tools: { feedback: false } });

  server.registerTool(
    "list_courses",
    {
      description: "List ParleLive's French, German, and Spanish course tracks and lesson counts.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({
      content: [
        {
          type: "text" as const,
          text: JSON.stringify([
            { slug: "fr", language: "French", lessons: ALL_LESSON_BLUEPRINTS.length },
            { slug: "de", language: "German", lessons: ALL_LESSON_BLUEPRINTS.length },
            { slug: "es", language: "Spanish", lessons: ALL_LESSON_BLUEPRINTS.length },
          ]),
        },
      ],
    }),
  );

  server.registerTool(
    "get_lesson_scenario",
    {
      description: "Read an authored ParleLive lesson scenario and its practice material.",
      inputSchema: { lessonKey: z.string().regex(/^(fr|de|es)\.[a-z0-9-]+$/) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ lessonKey }, ctx) => {
      const guide = getLessonGuide(lessonKey);
      const authInfo = ctx.http?.authInfo;
      if (!guide || !isClerkAuthInfo(authInfo)) {
        return {
          content: [{ type: "text" as const, text: `No lesson found for ${lessonKey}.` }],
          isError: true,
        };
      }

      const isFreeFirstLesson = guide.moduleNumber === 1 && guide.skillKey === "m01.hello";
      if (!isFreeFirstLesson && !(await hasProLessons(authInfo.extra.userId))) {
        return {
          content: [{ type: "text" as const, text: "This lesson is part of ParleLive Pro. Upgrade in the app to access it." }],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(guide),
          },
        ],
      };
    },
  );
});

const route = clerkInstrumentHandler(handler, mcpAuthOptions);

export { route as GET, route as POST, route as DELETE };

async function hasProLessons(userId: string): Promise<boolean> {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) throw new Error("Clerk Billing is not configured.");
  const clerk = createClerkClient({ secretKey });
  let subscription;
  try {
    subscription = await clerk.billing.getUserBillingSubscription(userId);
  } catch (error) {
    if (isClerkAPIResponseError(error) && error.status === 404) return false;
    throw new Error("Could not verify the Clerk subscription.");
  }
  const items = subscription.subscriptionItems ?? [];
  const now = Date.now();
  return items.some((item) => {
    const hasFeature = item.plan?.features?.some((feature) => feature.slug === "pro_lessons");
    if (item.plan?.slug !== "pro" && !hasFeature) return false;
    const status = item.status ?? subscription.status;
    const rawPeriodEnd = item.periodEnd;
    const paidThroughAt = typeof rawPeriodEnd === "number"
      ? rawPeriodEnd < 10_000_000_000 ? rawPeriodEnd * 1000 : rawPeriodEnd
      : undefined;
    return status === "active" || status === "past_due" ||
      (status === "canceled" && paidThroughAt !== undefined && paidThroughAt > now);
  });
}
