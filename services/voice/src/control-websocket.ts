import type { IncomingMessage, Server } from "node:http";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { ConvexInternalError } from "./convex-client.js";
import type { VoiceSessionManager } from "./session-manager.js";
import type { AuthenticateRequestFn } from "./server.js";

const MAX_CONTROL_MESSAGE_BYTES = 128 * 1024;

type ControlMessage = {
  type?: unknown;
  token?: unknown;
  sdpOffer?: unknown;
  direction?: unknown;
  fromLessonKey?: unknown;
  targetLessonKey?: unknown;
  requestId?: unknown;
};

function send(socket: WebSocket, payload: Record<string, unknown>) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(payload));
}

function getError(error: unknown) {
  if (error instanceof ConvexInternalError) {
    return { code: error.code, message: error.message };
  }
  return {
    code: "VOICE_PROVIDER_UNAVAILABLE",
    message: "Voice tutor is temporarily unavailable. Please retry.",
  };
}

function requestForToken(request: IncomingMessage, token: string): IncomingMessage {
  return {
    method: "GET",
    url: request.url,
    headers: {
      host: request.headers.host ?? "localhost",
      authorization: `Bearer ${token}`,
    },
  } as IncomingMessage;
}

export function attachVoiceControlWebSocket(
  server: Server,
  options: {
    sessionManager: VoiceSessionManager;
    authenticate: AuthenticateRequestFn;
  }
) {
  const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: MAX_CONTROL_MESSAGE_BYTES });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    const match = url.pathname.match(/^\/v1\/attempts\/([^/]+)\/voice\/control$/);
    if (!match) {
      socket.destroy();
      return;
    }

    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      webSocketServer.emit("connection", webSocket, request, decodeURIComponent(match[1]));
    });
  });

  webSocketServer.on("connection", (socket: WebSocket, request: IncomingMessage, attemptId: string) => {
    let caller: Awaited<ReturnType<AuthenticateRequestFn>> = null;
    let sessionStarted = false;
    let sessionEnded = false;
    let operationQueue = Promise.resolve();

    socket.on("message", (raw: RawData) => {
      operationQueue = operationQueue.then(async () => {
        let message: ControlMessage;
        try {
          message = JSON.parse(raw.toString()) as ControlMessage;
        } catch {
          send(socket, { type: "error", code: "INVALID_REQUEST", message: "Send a valid voice control message." });
          return;
        }

        if (message.type === "start") {
          if (caller || sessionStarted || typeof message.token !== "string" || typeof message.sdpOffer !== "string") {
            send(socket, { type: "error", code: "INVALID_REQUEST", message: "A valid voice session start is required." });
            return;
          }
          caller = await options.authenticate(requestForToken(request, message.token));
          if (!caller) {
            send(socket, { type: "error", code: "AUTH_EXPIRED", message: "Sign in again to continue voice practice." });
            socket.close(4401, "Authentication required");
            return;
          }
          try {
            const started = await options.sessionManager.startSession({
              requestId: randomUUID(),
              attemptId,
              clerkUserId: caller.clerkUserId,
              hasClerkProFeature: caller.hasProLessons,
              accessToken: message.token,
              sdpOffer: message.sdpOffer,
            });
            sessionStarted = true;
            send(socket, { type: "session.started", ...started });
          } catch (error) {
            send(socket, { type: "error", ...getError(error) });
            socket.close(1011, "Voice session failed");
          }
          return;
        }

        if (!caller || !sessionStarted || sessionEnded) {
          send(socket, { type: "error", code: "INVALID_REQUEST", message: "No active voice session is available." });
          return;
        }

        if (message.type === "navigate") {
          const direction = message.direction;
          const fromLessonKey = typeof message.fromLessonKey === "string" ? message.fromLessonKey : "";
          const targetLessonKey = typeof message.targetLessonKey === "string" ? message.targetLessonKey : "";
          const requestId = typeof message.requestId === "string" ? message.requestId : randomUUID();
          if ((direction !== "next" && direction !== "previous" && direction !== "select") || !fromLessonKey || fromLessonKey.length > 128 || targetLessonKey.length > 128 || ((direction === "select") !== Boolean(targetLessonKey))) {
            send(socket, { type: "navigate.result", requestId, ok: false, message: "A valid destination and current lesson are required." });
            return;
          }
          try {
            const result = await options.sessionManager.navigateSession({
              requestId,
              attemptId,
              direction,
              fromLessonKey,
              ...(targetLessonKey ? { targetLessonKey } : {}),
              clerkUserId: caller.clerkUserId,
              hasClerkProFeature: caller.hasProLessons,
            });
            send(socket, {
              type: "navigate.result",
              requestId,
              ok: result.moved,
              ...(result.moved ? { lessonKey: result.lessonKey } : { message: result.message }),
            });
          } catch (error) {
            send(socket, { type: "navigate.result", requestId, ok: false, ...getError(error) });
          }
          return;
        }

        if (message.type === "end") {
          sessionEnded = true;
          try {
            await options.sessionManager.endSession({ attemptId, clerkUserId: caller.clerkUserId, finalStatus: "ended" });
            send(socket, { type: "session.ended" });
          } catch (error) {
            send(socket, { type: "error", ...getError(error) });
          } finally {
            socket.close(1000, "Voice session ended");
          }
          return;
        }

        send(socket, { type: "error", code: "INVALID_REQUEST", message: "Unknown voice control message." });
      }).catch((error) => {
        send(socket, { type: "error", ...getError(error) });
      });
    });

    socket.on("close", () => {
      if (caller && sessionStarted && !sessionEnded) {
        sessionEnded = true;
        void options.sessionManager.endSession({
          attemptId,
          clerkUserId: caller.clerkUserId,
          finalStatus: "ended",
        }).catch(() => {});
      }
    });
  });
}
