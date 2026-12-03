import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { MAX_RECORDING_SECONDS, formatRecordingTime } from "../../../../convex/ai/voice.lib";
import { Button } from "@/components/ui/button";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { cn } from "@/lib/utils";

type Phase = "idle" | "recording" | "transcribing";

function preferredMimeType() {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
}

function micErrorMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone access is blocked. Allow the microphone for this site in your browser's address bar, then try again.";
  }
  if (name === "NotFoundError") return "No microphone was found on this device.";
  return "Couldn't start the microphone. Please try again.";
}

/**
 * Hold-free voice input: tap to record (up to 2 minutes), tap again to stop. The speech is turned into
 * text with Whisper (via OpenRouter) and placed in the message box so the user can check it first.
 */
export function VoiceInputButton({
  onTranscript,
  disabled,
}: {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}) {
  const transcribe = useAction(api.ai.voice.transcribe);
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    setSupported(typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined");
    return () => cleanup();
  }, []);

  function cleanup() {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = preferredMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => void finish(recorder.mimeType || mimeType || "audio/webm");
      recorderRef.current = recorder;
      recorder.start();
      setSeconds(0);
      setPhase("recording");
      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        setSeconds(elapsed);
        if (elapsed >= MAX_RECORDING_SECONDS) stop();
      }, 250);
    } catch (error) {
      cleanup();
      setPhase("idle");
      toast.error("Voice input unavailable", { description: micErrorMessage(error) });
    }
  }

  function stop() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    cleanup();
  }

  async function finish(mimeType: string) {
    const blob = new Blob(chunksRef.current, { type: mimeType });
    chunksRef.current = [];
    recorderRef.current = null;
    if (blob.size === 0) {
      setPhase("idle");
      return;
    }
    setPhase("transcribing");
    try {
      const { text } = await transcribe({ audio: await blob.arrayBuffer(), mimeType });
      onTranscript(text);
    } catch (error) {
      toast.error("Couldn't use that recording", {
        description: readableErrorMessage(error, "Please try again or type your message."),
      });
    } finally {
      setPhase("idle");
    }
  }

  if (!supported) return null;

  if (phase === "recording") {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={stop}
        className="h-8 gap-1.5 rounded-full border-destructive/40 px-2.5 text-xs text-destructive"
        aria-label="Stop recording"
      >
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-destructive opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-destructive" />
        </span>
        {formatRecordingTime(seconds)}
        <Square className="h-3 w-3 fill-current" />
      </Button>
    );
  }

  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      onClick={() => void start()}
      disabled={disabled || phase === "transcribing"}
      className={cn("h-8 w-8 rounded-full", phase === "transcribing" && "text-primary")}
      aria-label={phase === "transcribing" ? "Turning speech into text" : "Speak your message"}
      title={phase === "transcribing" ? "Turning speech into text…" : "Speak your message"}
    >
      {phase === "transcribing" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
    </Button>
  );
}
