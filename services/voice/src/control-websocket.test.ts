import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { attachVoiceControlWebSocket } from "./control-websocket.js";

describe("voice control websocket", () => {
  const servers: Array<ReturnType<typeof createServer>> = [];

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  });

  it("keeps the voice session bound to its control connection through end", async () => {
    const manager = {
      startSession: vi.fn().mockResolvedValue({
        sdpAnswer: "answer-sdp",
        providerSessionId: "provider-session",
        maxDurationSeconds: 180,
      }),
      navigateSession: vi.fn().mockResolvedValue({ moved: true, lessonKey: "fr-cafe-02" }),
      endSession: vi.fn().mockResolvedValue(undefined),
    };
    const authenticate = vi.fn().mockResolvedValue({ clerkUserId: "user_1", hasProLessons: true });
    const server = createServer();
    servers.push(server);
    attachVoiceControlWebSocket(server, {
      sessionManager: manager as never,
      authenticate: authenticate as never,
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind a port.");

    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/v1/attempts/attempt_1/voice/control`);
    await once(socket, "open");
    const started = once(socket, "message");
    socket.send(JSON.stringify({ type: "start", token: "clerk-token", sdpOffer: "test-sdp-offer" }));
    const [startFrame] = await started;
    expect(JSON.parse(startFrame.toString())).toMatchObject({
      type: "session.started",
      sdpAnswer: "answer-sdp",
      providerSessionId: "provider-session",
    });
    expect(authenticate).toHaveBeenCalledOnce();

    const ended = once(socket, "message");
    const closed = once(socket, "close");
    socket.send(JSON.stringify({ type: "end" }));
    const [endFrame] = await ended;
    await closed;
    expect(JSON.parse(endFrame.toString())).toEqual({ type: "session.ended" });
    expect(manager.endSession).toHaveBeenCalledWith({
      attemptId: "attempt_1",
      clerkUserId: "user_1",
      finalStatus: "ended",
    });
  });
});
