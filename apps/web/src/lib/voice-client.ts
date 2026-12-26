"use client";

import {
  buildTranscriptTurns,
  type TranscriptFragment,
  type TranscriptTurn,
} from "@language-tutor/contracts";

const VOICE_SERVICE_URL = (
  process.env.NEXT_PUBLIC_VOICE_SERVICE_URL ?? "http://localhost:8787"
).replace(/\/$/, "");
const activeVoiceControls = new Map<string, WebSocket>();

function controlSocketUrl(attemptId: string) {
  const endpoint = new URL(
    `/v1/attempts/${encodeURIComponent(attemptId)}/voice/control`,
    VOICE_SERVICE_URL,
  );
  endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
  return endpoint.toString();
}

function socketError(message: unknown, fallback: string) {
  if (message && typeof message === "object" && "message" in message && typeof message.message === "string") {
    return message.message;
  }
  return fallback;
}

export type TokenProvider = (skipCache?: boolean) => Promise<string | null>;

export interface TextTutorMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export async function requestTutorAudioUrl(
  lessonKey: string,
  getApiToken: TokenProvider
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const endpoint = `${VOICE_SERVICE_URL}/v1/tutor-audio?lessonKey=${encodeURIComponent(lessonKey)}`;
  try {
    let token = await getApiToken(false);
    if (!token) return { ok: false, error: "Sign in to play audio." };

    let res = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      token = await getApiToken(true);
      if (!token) return { ok: false, error: "Sign in again to play audio." };
      res = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    }
    const body = (await res.json().catch(() => ({}))) as {
      url?: string;
      message?: string;
    };
    if (!res.ok || !body.url) {
      return {
        ok: false,
        error: body.message ?? "Could not load tutor audio.",
      };
    }
    return { ok: true, url: body.url };
  } catch {
    return { ok: false, error: "Voice service is unreachable." };
  }
}

export async function askTextTutor(
  lessonKey: string,
  history: Array<{ role: "user" | "assistant"; content: string }>,
  message: string,
  getApiToken: TokenProvider
): Promise<{ ok: true; reply: string } | { ok: false; error: string }> {
  const endpoint = `${VOICE_SERVICE_URL}/v1/lessons/${encodeURIComponent(lessonKey)}/chat`;
  const send = async (fresh: boolean) => {
    const token = await getApiToken(fresh);
    if (!token) return null;
    return fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          ...history.slice(-14).map((m) => ({
            role: m.role,
            content: m.content.slice(0, 1000),
          })),
          { role: "user", content: message },
        ],
      }),
    });
  };

  try {
    let res = await send(false);
    if (!res) return { ok: false, error: "Sign in again to message your tutor." };
    if (res.status === 401) {
      res = await send(true);
      if (!res || res.status === 401) {
        return { ok: false, error: "Sign in again to message your tutor." };
      }
    }
    const data = (await res.json().catch(() => ({}))) as {
      reply?: string;
      message?: string;
    };
    if (res.ok && data.reply?.trim()) {
      return { ok: true, reply: data.reply.trim() };
    }
    return {
      ok: false,
      error: data.message ?? "Couldn’t get a reply. Try again.",
    };
  } catch {
    return { ok: false, error: "Couldn’t reach your tutor. Try again." };
  }
}

export async function navigateVoiceLesson(
  attemptId: string,
  lessonKey: string,
  direction: "next" | "previous",
  getApiToken: TokenProvider
): Promise<{ ok: true } | { ok: false; error: string }> {
  const control = activeVoiceControls.get(attemptId);
  if (control?.readyState === WebSocket.OPEN) {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        control.removeEventListener("message", onMessage);
        resolve({ ok: false, error: "Could not switch lessons. Try again." });
      }, 15_000);
      const onMessage = (event: MessageEvent) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            requestId?: string;
            ok?: boolean;
            message?: string;
          };
          if (payload.type !== "navigate.result" || payload.requestId !== requestId) return;
          clearTimeout(timeout);
          control.removeEventListener("message", onMessage);
          resolve(payload.ok ? { ok: true } : { ok: false, error: payload.message ?? "Could not switch lessons. Try again." });
        } catch {
          // Ignore unrelated WebSocket events.
        }
      };
      control.addEventListener("message", onMessage);
      control.send(JSON.stringify({
        type: "navigate",
        requestId,
        fromLessonKey: lessonKey,
        direction,
      }));
    });
  }

  const endpoint = new URL(
    `/v1/attempts/${encodeURIComponent(attemptId)}/navigate`,
    VOICE_SERVICE_URL
  );
  endpoint.searchParams.set("lessonKey", lessonKey);
  endpoint.searchParams.set("direction", direction);

  const send = async (fresh: boolean) => {
    const token = await getApiToken(fresh);
    if (!token) return null;
    return fetch(endpoint.toString(), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
  };

  try {
    let res = await send(false);
    if (!res) return { ok: false, error: "Sign in again to switch lessons." };
    if (res.status === 401) res = await send(true);
    if (!res || !res.ok) {
      const body = (await res?.json().catch(() => ({}))) as {
        message?: string;
      };
      return {
        ok: false,
        error: body.message ?? "Could not switch lessons. Try again.",
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not switch lessons. Try again." };
  }
}

async function gatherVoiceOffer(connection: RTCPeerConnection): Promise<string> {
  await connection.setLocalDescription(await connection.createOffer());
  if (connection.iceGatheringState !== "complete") {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        connection.removeEventListener("icegatheringstatechange", onStateChange);
        reject(new Error("The voice connection timed out while gathering network candidates."));
      }, 10_000);

      function onStateChange() {
        if (connection.iceGatheringState !== "complete") return;
        clearTimeout(timeout);
        connection.removeEventListener("icegatheringstatechange", onStateChange);
        resolve();
      }

      connection.addEventListener("icegatheringstatechange", onStateChange);
      onStateChange();
    });
  }
  const sdp = connection.localDescription?.sdp;
  if (!sdp) throw new Error("The browser did not create a voice connection offer.");
  return sdp;
}

async function connectVoiceAnswer(
  connection: RTCPeerConnection,
  channel: RTCDataChannel,
  sdp: string
): Promise<void> {
  let onMessage: (event: MessageEvent) => void = () => {};
  let onClose: () => void = () => {};
  let timeout: ReturnType<typeof setTimeout> | undefined;

  const started = new Promise<void>((resolve, reject) => {
    onMessage = ({ data }) => {
      try {
        if (JSON.parse(String(data)).type === "session.started") resolve();
      } catch {
        // Ignore non-JSON frames
      }
    };
    onClose = () =>
      reject(new Error("GPT-Live disconnected before the session started."));
    channel.addEventListener("message", onMessage);
    channel.addEventListener("close", onClose);
    timeout = setTimeout(
      () => reject(new Error("GPT-Live did not start in time.")),
      15_000
    );
  });

  try {
    await Promise.all([
      started,
      connection.setRemoteDescription({ type: "answer", sdp }),
    ]);
  } finally {
    clearTimeout(timeout);
    channel.removeEventListener("message", onMessage);
    channel.removeEventListener("close", onClose);
  }
}

export class WebVoiceSession {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private remoteAudio: HTMLAudioElement | null = null;
  private controlSocket: WebSocket | null = null;
  private controlAttemptId: string | null = null;
  private fragments: TranscriptFragment[] = [];
  private muted = false;

  async start(params: {
    attemptId: string;
    getApiToken: TokenProvider;
    onTranscript: (turns: TranscriptTurn[]) => void;
    onDisconnect: () => void;
  }): Promise<
    | { ok: true }
    | { ok: false; micDenied: boolean; code?: string; error: string }
  > {
    this.cleanup();
    this.fragments = [];

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return {
        ok: false,
        micDenied: true,
        error: "Microphone API unavailable in this browser.",
      };
    }

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      return {
        ok: false,
        micDenied: true,
        error:
          "Microphone access was denied. Enable microphone permission in your browser settings, or use Listen and Mark complete.",
      };
    }

    let acceptedOffer = false;
    let usedToken = "";
    try {
      const pc = new RTCPeerConnection();
      this.pc = pc;

      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }

      const audio = document.createElement("audio");
      audio.autoplay = true;
      this.remoteAudio = audio;
      pc.ontrack = (ev) => {
        if (this.remoteAudio && ev.streams[0]) {
          this.remoteAudio.srcObject = ev.streams[0];
        }
      };
      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "disconnected"
        ) {
          params.onDisconnect();
        }
      };

      const dc = pc.createDataChannel("oai-events");
      this.dc = dc;
      dc.onmessage = (ev) => {
        if (this.dc !== dc) return;
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            delta?: string;
            transcript?: string;
            start_ms?: number;
            end_ms?: number;
          };
          const delta = msg.delta ?? msg.transcript;
          if (
            (msg.type === "session.output_transcript.delta" ||
              msg.type === "session.input_transcript.delta") &&
            typeof delta === "string" &&
            delta &&
            typeof msg.start_ms === "number" &&
            typeof msg.end_ms === "number"
          ) {
            this.fragments.push({
              type: msg.type,
              delta,
              start_ms: msg.start_ms,
              end_ms: msg.end_ms,
            });
            if (this.fragments.length > 2048) this.fragments.shift();
            params.onTranscript(buildTranscriptTurns(this.fragments));
          }
        } catch {
          // Ignore malformed event frames
        }
      };

      const sdpOffer = await gatherVoiceOffer(pc);

      const startOverControlSocket = async (token: string) => {
        const control = new WebSocket(controlSocketUrl(params.attemptId));
        const started = await new Promise<{
          socket: WebSocket;
          sdpAnswer?: string;
          code?: string;
          message?: string;
        }>((resolve, reject) => {
          control.onopen = () => control.send(JSON.stringify({ type: "start", token, sdpOffer }));
          control.onmessage = (event) => {
            try {
              const payload = JSON.parse(String(event.data)) as {
                type?: string;
                sdpAnswer?: string;
                code?: string;
                message?: string;
              };
              if (payload.type === "session.started" && payload.sdpAnswer) {
                resolve({ socket: control, sdpAnswer: payload.sdpAnswer });
              } else if (payload.type === "error") {
                resolve({ socket: control, code: payload.code, message: payload.message });
              }
            } catch {
              // Ignore malformed frames while the session starts.
            }
          };
          control.onerror = () => reject(new Error("Voice control connection failed."));
          control.onclose = (event) => {
            if (event.code !== 1000) reject(new Error("Voice control connection closed before the session started."));
          };
        });
        if (started.code) {
          started.socket.close();
          return started;
        }
        return started;
      };

      let token = await params.getApiToken(false);
      if (!token) {
        this.cleanup();
        return {
          ok: false,
          micDenied: false,
          code: "AUTH_EXPIRED",
          error: "Sign in again to continue voice practice.",
        };
      }
      usedToken = token;
      let started = await startOverControlSocket(token);
      if (started.code === "AUTH_EXPIRED") {
        token = await params.getApiToken(true);
        if (!token) {
          started.socket.close();
          this.cleanup();
          return {
            ok: false,
            micDenied: false,
            code: "AUTH_EXPIRED",
            error: "Sign in again to continue voice practice.",
          };
        }
        usedToken = token;
        started.socket.close();
        started = await startOverControlSocket(token);
      }

      if (started.code || !started.sdpAnswer) {
        this.cleanup();
        return {
          ok: false,
          micDenied: false,
          code: started.code ?? "VOICE_PROVIDER_UNAVAILABLE",
          error: started.message ?? "Could not connect to voice tutor.",
        };
      }

      acceptedOffer = true;
      this.controlSocket = started.socket;
      this.controlAttemptId = params.attemptId;
      activeVoiceControls.set(params.attemptId, started.socket);
      started.socket.onclose = () => {
        if (activeVoiceControls.get(params.attemptId) === started.socket) {
          activeVoiceControls.delete(params.attemptId);
          params.onDisconnect();
        }
      };
      await connectVoiceAnswer(pc, dc, started.sdpAnswer);
      return { ok: true };
    } catch (err) {
      const control = this.controlSocket;
      if (control && control.readyState === WebSocket.OPEN) {
        control.send(JSON.stringify({ type: "end" }));
      }
      this.cleanup();
      if (acceptedOffer && usedToken && !control) {
        await fetch(
          `${VOICE_SERVICE_URL}/v1/attempts/${encodeURIComponent(params.attemptId)}/end`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${usedToken}` },
          }
        ).catch(() => {});
      }
      return {
        ok: false,
        micDenied: false,
        code: "VOICE_PROVIDER_UNAVAILABLE",
        error: err instanceof Error ? err.message : "WebRTC connection failed.",
      };
    }
  }

  setMuted(next: boolean) {
    this.muted = next;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !this.muted;
      }
    }
  }

  async end(attemptId: string, getApiToken: TokenProvider) {
    const control = this.controlSocket;
    if (control?.readyState === WebSocket.OPEN) {
      control.send(JSON.stringify({ type: "end" }));
      this.cleanup();
      return;
    }
    this.cleanup();
    if (!attemptId) return;
    const token = await getApiToken(false).catch(() => null);
    await fetch(
      `${VOICE_SERVICE_URL}/v1/attempts/${encodeURIComponent(attemptId)}/end`,
      {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }
    ).catch(() => {});
  }

  cleanup() {
    const control = this.controlSocket;
    if (control) {
      if (this.controlAttemptId && activeVoiceControls.get(this.controlAttemptId) === control) {
        activeVoiceControls.delete(this.controlAttemptId);
      }
      this.controlSocket = null;
      this.controlAttemptId = null;
      if (control.readyState === WebSocket.OPEN || control.readyState === WebSocket.CONNECTING) {
        control.close();
      }
    }
    if (this.dc) {
      try {
        this.dc.close();
      } catch {}
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {}
      this.pc = null;
    }
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
      this.localStream = null;
    }
    if (this.remoteAudio) {
      try {
        this.remoteAudio.pause();
        this.remoteAudio.srcObject = null;
      } catch {}
      this.remoteAudio = null;
    }
    this.muted = false;
  }
}
