import { Client } from "eve/client";
import type { TutorChatCatalog } from "./convex-client.js";

export interface TutorChatMessage {
  role: "user" | "assistant";
  content: string;
}

type EveSessionClient = Pick<Client, "sessions">;

export function createTutorChatResponder(config: {
  eveAgentUrl: string;
  catalog: Pick<TutorChatCatalog, "getTutorChatLesson">;
  clientFactory?: (accessToken: string) => EveSessionClient;
}) {
  return async (
    lessonKey: string,
    clerkUserId: string,
    accessToken: string,
    messages: TutorChatMessage[],
  ): Promise<string> => {
    const latest = messages.at(-1);
    if (!latest || latest.role !== "user") {
      throw new Error("Tutor chat requires a latest learner message.");
    }
    await config.catalog.getTutorChatLesson({ lessonKey, clerkUserId });

    const authenticatedClient = config.clientFactory?.(accessToken) ?? new Client({
        baseUrl: config.eveAgentUrl.replace(/\/$/, ""),
        auth: { bearer: accessToken },
      });
    const { delivery } = await authenticatedClient.sessions.create({
      message: latest.content,
      clientContext: {
        lessonKey,
        conversationHistory: JSON.stringify(messages.slice(0, -1)),
        channel: "ParleLive text lesson",
      },
    });
    const result = await delivery.result({ signal: AbortSignal.timeout(45_000) });
    if (result.status !== "completed" || typeof result.reply !== "string" || !result.reply.trim()) {
      throw new Error(result.error?.message ?? "The Eve tutor did not return a reply.");
    }
    return result.reply.trim();
  };
}
