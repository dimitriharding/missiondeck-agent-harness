"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useMutation, useQuery } from "convex/react";
import { Streamdown } from "streamdown";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

// Use the harness's own /api/chat endpoint which proxies to Hermes
const AGENT_URL = "/api";
const AGENT_API_KEY = process.env.NEXT_PUBLIC_MISSIONDECK_API_KEY ?? "";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ChatMsg {
  id: string;
  role: "user" | "assistant" | "system";
  body: string;
  delegations: string[];
  isStreaming: boolean;
  isError: boolean;
  isPartial?: boolean;
}

interface AgentInfo {
  _id: string;
  name: string;
  role: string;
  status: string;
  avatarUrl?: string | null;
}

// ---------------------------------------------------------------------------
// TypingIndicator — Bouncing dots
// ---------------------------------------------------------------------------

function TypingIndicator() {
  return (
    <div className="flex items-center gap-1 px-1 py-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 rounded-full bg-zinc-400"
          style={{
            animation: "typing-bounce 1.2s ease-in-out infinite",
            animationDelay: `${i * 0.15}s`,
          }}
        />
      ))}
      <style>{`
        @keyframes typing-bounce {
          0%, 60%, 100% { opacity: 0.3; transform: translateY(0); }
          30% { opacity: 1; transform: translateY(-3px); }
        }
      `}</style>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ActivityBar — Shows what the agent is currently doing
// ---------------------------------------------------------------------------

function ActivityBar({ activity, agent }: { activity: string; agent: string }) {
  return (
    <div className="flex items-center gap-2 border-t border-white/5 px-4 py-1.5">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
      <span className="truncate text-[11px] text-zinc-500">
        <span className="font-medium text-zinc-400">{agent}</span>{" "}
        {activity}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ChatFAB — Floating action button
// ---------------------------------------------------------------------------

export function ChatFAB({ onClick, isOpen }: { onClick: () => void; isOpen: boolean }) {
  return (
    <button
      type="button"
      aria-label={isOpen ? "Close chat" : "Chat with an agent"}
      onClick={onClick}
      className={`fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full shadow-lg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
        isOpen
          ? "rotate-0 bg-zinc-700 hover:bg-zinc-600"
          : "bg-sky-500 hover:bg-sky-400"
      }`}
    >
      {isOpen ? (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <line x1="4" y1="4" x2="16" y2="16" />
          <line x1="16" y1="4" x2="4" y2="16" />
        </svg>
      ) : (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// AgentSelector — Dropdown to pick which agent to talk to
// ---------------------------------------------------------------------------

function AgentSelector({
  agents,
  selected,
  onSelect,
}: {
  agents: AgentInfo[];
  selected: string;
  onSelect: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const current = agents.find((a) => a.name.toLowerCase() === selected.toLowerCase());

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold text-zinc-100 transition hover:bg-white/10"
      >
        {current?.avatarUrl ? (
          <img src={current.avatarUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
        ) : null}
        {current?.name ?? selected}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className={`transition ${open ? "rotate-180" : ""}`}>
          <path d="M2 4l3 3 3-3" />
        </svg>
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 min-w-[200px] overflow-hidden rounded-lg border border-white/10 bg-[#0d1117] shadow-xl">
          {agents.map((agent) => (
            <button
              key={agent._id}
              type="button"
              onClick={() => {
                onSelect(agent.name);
                setOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition hover:bg-white/8 ${
                agent.name.toLowerCase() === selected.toLowerCase()
                  ? "bg-sky-500/15 text-sky-200"
                  : "text-zinc-300"
              }`}
            >
              <div className="relative shrink-0">
                {agent.avatarUrl ? (
                  <img src={agent.avatarUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
                ) : (
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[10px] font-bold text-zinc-400">
                    {agent.name.charAt(0)}
                  </div>
                )}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-[#0d1117] ${
                    agent.status === "online"
                      ? "bg-emerald-400"
                      : agent.status === "busy"
                        ? "bg-amber-400"
                        : "bg-zinc-600"
                  }`}
                />
              </div>
              <span className="font-medium">{agent.name}</span>
              <span className="ml-auto text-[11px] text-zinc-500">{agent.role}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ChatPanel — Full chat interface
// ---------------------------------------------------------------------------

export function ChatPanel({
  onClose,
  isMobile,
}: {
  onClose: () => void;
  isMobile?: boolean;
}) {
  // Agents from Convex (needs to be before conversation query since we use selectedAgent)
  const agentStatuses = useQuery(api.tasks.listAgentStatuses) as AgentInfo[] | undefined;
  const agents = (agentStatuses ?? []).filter((a) => a.role?.toLowerCase() !== "owner");

  // Local state
  const [localMessages, setLocalMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  // Default to first agent found, or "default"
  const [selectedAgent, setSelectedAgent] = useState(() => {
    return "";
  });

  // Auto-select first agent once loaded
  useEffect(() => {
    if (!selectedAgent && agents.length > 0) {
      setSelectedAgent(agents[0].name);
    }
  }, [agents, selectedAgent]);

  // Convex state — per-agent conversations
  const activeConversation = useQuery(api.chat.getActiveConversation, {
    channel: "web",
    agent: selectedAgent.toLowerCase(),
  });
  const conversationId = activeConversation?._id as Id<"conversations"> | undefined;
  const storedMessages = useQuery(
    api.chat.listChatMessages,
    conversationId ? { conversationId } : "skip"
  );

  const createConversation = useMutation(api.chat.createConversation);
  const sendChatMessage = useMutation(api.chat.sendChatMessage);
  const resetConversation = useMutation(api.chat.resetConversation);
  const clearChatMessagePartial = useMutation(api.chat.clearChatMessagePartial);
  const [isLoading, setIsLoading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);
  const [currentActivity, setCurrentActivity] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);

  // Sync sessionId from Convex — reset when switching agents
  useEffect(() => {
    sessionIdRef.current = activeConversation?.sessionId ?? null;
    setLocalMessages([]);
  }, [activeConversation?._id]);

  // Build display messages: Convex history + any in-flight local messages
  const historyMessages: ChatMsg[] = (storedMessages ?? []).map((m: { _id: string; role: "user" | "assistant" | "system"; body: string; delegations?: string[]; isPartial?: boolean }) => ({
    id: m._id,
    role: m.role,
    body: m.body,
    delegations: m.delegations ?? [],
    isStreaming: false,
    isError: false,
    isPartial: m.isPartial ?? false,
  }));

  const displayMessages = [...historyMessages, ...localMessages];

  // Last partial assistant message (for "Continue" prompt)
  const lastMsg = displayMessages.at(-1);
  const lastPartialMsg = !isLoading && lastMsg?.role === "assistant" && lastMsg.isPartial ? lastMsg : null;

  // Auto-scroll
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [displayMessages.length, scrollToBottom]);

  useEffect(() => {
    if (localMessages.some((m) => m.isStreaming)) {
      scrollToBottom();
    }
  }, [localMessages, scrollToBottom]);

  // Also scroll when activity changes
  useEffect(() => {
    if (currentActivity) scrollToBottom();
  }, [currentActivity, scrollToBottom]);

  // Textarea auto-resize
  function handleInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
    const ta = e.target;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  }

  // File handling
  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttachedFile(file);
    if (file.type.startsWith("image/")) {
      setFilePreview(URL.createObjectURL(file));
    } else {
      setFilePreview(null);
    }
  }

  function clearFile() {
    if (filePreview) URL.revokeObjectURL(filePreview);
    setAttachedFile(null);
    setFilePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // Stop current response
  function stopResponse() {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    // Finalize current streaming message
    setLocalMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
    setCurrentActivity(null);
    setIsLoading(false);
  }

  // Voice recording
  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
      audioChunksRef.current = [];
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch {
      // Microphone permission denied or unavailable
    }
  }

  async function stopRecordingAndSend() {
    const mediaRecorder = mediaRecorderRef.current;
    if (!mediaRecorder || mediaRecorder.state !== "recording") {
      setIsRecording(false);
      return;
    }

    return new Promise<void>((resolve) => {
      mediaRecorder.onstop = async () => {
        setIsRecording(false);
        setIsTranscribing(true);

        mediaRecorder.stream.getTracks().forEach((t) => t.stop());

        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        audioChunksRef.current = [];

        try {
          const formData = new FormData();
          formData.append("audio", audioBlob, "recording.webm");

          const headers: Record<string, string> = {};
          if (AGENT_API_KEY) headers["Authorization"] = `Bearer ${AGENT_API_KEY}`;

          const res = await fetch(`${AGENT_URL}/voice/transcribe`, {
            method: "POST",
            headers,
            body: formData,
          });

          if (!res.ok) throw new Error(`Transcribe error: ${res.status}`);
          const { text } = await res.json();

          if (text?.trim()) {
            setInput(text.trim());
            setIsTranscribing(false);
            setTimeout(() => {
              void sendWithText(text.trim());
            }, 0);
          } else {
            setIsTranscribing(false);
          }
        } catch {
          setIsTranscribing(false);
        }

        resolve();
      };

      mediaRecorder.stop();
    });
  }

  async function playTTS(text: string) {
    if (playingAudio) return;
    setPlayingAudio(true);

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (AGENT_API_KEY) headers["Authorization"] = `Bearer ${AGENT_API_KEY}`;

      const res = await fetch(`${AGENT_URL}/voice/tts`, {
        method: "POST",
        headers,
        body: JSON.stringify({ text, agent: selectedAgent.toLowerCase() }),
      });

      if (!res.ok) throw new Error("TTS failed");

      const arrayBuffer = await res.arrayBuffer();
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioContext();
      }
      const ctx = audioContextRef.current;
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      source.onended = () => setPlayingAudio(false);
      source.start();
    } catch {
      setPlayingAudio(false);
    }
  }

  // Space key for voice recording
  useEffect(() => {
    if (!voiceMode) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return;
      e.preventDefault();
      if (!isRecording && !isLoading && !isTranscribing) {
        void startRecording();
      }
    }

    function handleKeyUp(e: KeyboardEvent) {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return;
      e.preventDefault();
      if (isRecording) {
        void stopRecordingAndSend();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [voiceMode, isRecording, isLoading, isTranscribing]);

  async function sendWithText(text: string) {
    await sendMessage(text, null);
  }

  async function send() {
    const text = input.trim();
    const hasFile = !!attachedFile;
    if (!text && !hasFile) return;

    // If agent is currently working, abort it first
    if (isLoading && abortRef.current) {
      stopResponse();
    }

    const currentFile = attachedFile;
    const currentPreview = filePreview;
    setAttachedFile(null);
    setFilePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    await sendMessage(text, currentFile);
    if (currentPreview) URL.revokeObjectURL(currentPreview);
  }

  async function sendMessage(text: string, currentFile: File | null) {
    const hasFile = !!currentFile;
    if (!text && !hasFile) return;

    setIsLoading(true);
    setCurrentActivity("is thinking...");

    // Ensure conversation exists
    let convId = conversationId;
    if (!convId) {
      convId = await createConversation({ channel: "web", agent: selectedAgent.toLowerCase() });
    }

    // Persist user message to Convex
    await sendChatMessage({
      conversationId: convId,
      role: "user",
      body: text || (currentFile ? `[Attached: ${currentFile.name}]` : ""),
    });

    // Add local streaming placeholder
    const assistantLocalId = `local-${Date.now()}`;
    const assistantMsg: ChatMsg = {
      id: assistantLocalId,
      role: "assistant",
      body: "",
      delegations: [],
      isStreaming: true,
      isError: false,
    };
    setLocalMessages((prev) => [
      // Finalize any previous streaming messages
      ...prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
      assistantMsg,
    ]);

    // Stream from agents server
    const controller = new AbortController();
    abortRef.current = controller;

    let finalText = "";
    let finalDelegations: string[] = [];
    let finalSessionId = sessionIdRef.current;
    let hasReceivedText = false;
    let maxTurnsReached = false;

    try {
      const headers: Record<string, string> = {};
      if (AGENT_API_KEY) {
        headers["Authorization"] = `Bearer ${AGENT_API_KEY}`;
      }

      let res: Response;
      if (hasFile && currentFile) {
        const formData = new FormData();
        formData.append("file", currentFile);
        if (text) formData.append("message", text);
        if (sessionIdRef.current) formData.append("sessionId", sessionIdRef.current);
        formData.append("agent", selectedAgent.toLowerCase());

        res = await fetch(`${AGENT_URL}/chat/upload`, {
          method: "POST",
          headers: AGENT_API_KEY ? { Authorization: `Bearer ${AGENT_API_KEY}` } : {},
          body: formData,
          signal: controller.signal,
        });
      } else {
        headers["Content-Type"] = "application/json";
        res = await fetch(`${AGENT_URL}/chat`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            message: text,
            sessionId: sessionIdRef.current,
            agent: selectedAgent.toLowerCase(),
          }),
          signal: controller.signal,
        });
      }

      if (!res.ok) throw new Error(`Server error: ${res.status}`);

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (raw === "[DONE]") break;

          try {
            const payload = JSON.parse(raw);
            if (payload.sessionId) {
              sessionIdRef.current = payload.sessionId;
              finalSessionId = payload.sessionId;
            }
            if (payload.text) {
              if (!hasReceivedText) {
                hasReceivedText = true;
                setCurrentActivity("is responding...");
              }
              finalText += payload.text;
              setLocalMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantLocalId
                    ? { ...m, body: finalText, delegations: finalDelegations }
                    : m
                )
              );
            }
            if (payload.delegation) {
              finalDelegations = [...finalDelegations, payload.delegation];
              setCurrentActivity(payload.delegation);
              setLocalMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantLocalId
                    ? { ...m, delegations: finalDelegations }
                    : m
                )
              );
            }
            if (payload.ack) {
              setCurrentActivity(payload.ack);
            }
            if (payload.activity) {
              setCurrentActivity(payload.activity);
            }
            if (payload.maxTurnsReached) {
              maxTurnsReached = true;
              setCurrentActivity("reached max turns — tap Continue to keep going");
            }
          } catch {
            // skip malformed chunk
          }
        }
      }

      // Mark streaming done
      setLocalMessages((prev) =>
        prev.map((m) =>
          m.id === assistantLocalId
            ? { ...m, body: finalText, delegations: finalDelegations, isStreaming: false, isPartial: maxTurnsReached }
            : m
        )
      );

      // Assistant response is saved server-side by /api/chat after stream completes.
      // Clear local messages — Convex will re-render with persisted data.
      setLocalMessages([]);

      if (voiceMode && finalText) {
        void playTTS(finalText);
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        // Keep partial text visible if we have any
        if (finalText) {
          setLocalMessages((prev) =>
            prev.map((m) =>
              m.id === assistantLocalId
                ? { ...m, body: finalText + "\n\n*[interrupted]*", isStreaming: false }
                : m
            )
          );
        } else {
          setLocalMessages((prev) => prev.filter((m) => m.id !== assistantLocalId));
        }
      } else {
        setLocalMessages((prev) =>
          prev.map((m) =>
            m.id === assistantLocalId
              ? { ...m, body: `[error: ${(err as Error).message}]`, isStreaming: false, isError: true }
              : m
          )
        );
      }
    }

    abortRef.current = null;
    setCurrentActivity(null);
    setIsLoading(false);
    if (!voiceMode) textareaRef.current?.focus();
  }

  async function handleReset() {
    if (abortRef.current) abortRef.current.abort();
    setLocalMessages([]);
    setCurrentActivity(null);
    clearFile();
    sessionIdRef.current = null;
    if (conversationId) {
      await resetConversation({ conversationId });
    }
    setIsLoading(false);
  }

  async function handleContinue(messageId: string) {
    if (!messageId.startsWith("local-")) {
      await clearChatMessagePartial({ messageId: messageId as Id<"chatMessages"> });
    }
    await sendMessage("Please continue where you left off.", null);
  }

  // Panel sizing
  const panelClass = isMobile
    ? "flex h-full w-full flex-col bg-black/95"
    : isExpanded
      ? "fixed inset-y-0 right-0 z-50 flex h-full w-[50vw] flex-col overflow-hidden border-l border-white/10 bg-[#0a0e1a]/95 shadow-2xl backdrop-blur-xl"
      : "fixed bottom-24 right-6 z-50 flex h-[600px] w-[420px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0a0e1a]/95 shadow-2xl backdrop-blur-xl";

  const currentAgent = agents.find((a) => a.name.toLowerCase() === selectedAgent.toLowerCase());

  return (
    <div className={panelClass}>
      {/* Header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-white/10 px-4 py-3">
        {agents.length > 0 ? (
          <AgentSelector agents={agents} selected={selectedAgent} onSelect={setSelectedAgent} />
        ) : (
          <span className="text-sm font-semibold text-zinc-100">{selectedAgent}</span>
        )}
        <span
          className={`h-2 w-2 rounded-full ${
            currentAgent?.status === "online"
              ? "bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.6)]"
              : currentAgent?.status === "busy"
                ? "bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.6)]"
                : "bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.6)]"
          }`}
        />
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setVoiceMode((v) => !v)}
            title={voiceMode ? "Switch to text mode" : "Switch to voice mode"}
            className={`rounded-md px-1.5 py-1 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
              voiceMode ? "text-sky-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => void handleReset()}
            title="Clear context — start fresh but keep history"
            className="rounded-md px-2 py-1 text-xs text-zinc-400 transition hover:bg-white/10 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            Clear context
          </button>
          {!isMobile && (
            <button
              type="button"
              onClick={() => setIsExpanded((v) => !v)}
              title={isExpanded ? "Minimize" : "Expand to half screen"}
              className="rounded-md px-1.5 py-1 text-zinc-400 transition hover:bg-white/10 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              {isExpanded ? (
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <path d="M9 1h4v4" />
                  <path d="M5 13H1V9" />
                  <path d="M13 1L8.5 5.5" />
                  <path d="M1 13l4.5-4.5" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <path d="M1 5V1h4" />
                  <path d="M13 9v4H9" />
                  <path d="M1 1l4.5 4.5" />
                  <path d="M13 13L8.5 8.5" />
                </svg>
              )}
            </button>
          )}
          {!isMobile && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat"
              className="rounded-md px-1.5 py-1 text-zinc-400 transition hover:bg-white/10 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="2" y1="2" x2="12" y2="12" />
                <line x1="12" y1="2" x2="2" y2="12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4"
      >
        {displayMessages.length === 0 && !isLoading && (
          <div className="m-auto flex flex-col items-center gap-3 text-center">
            <p className="text-lg font-semibold text-zinc-200">{selectedAgent}</p>
            <p className="text-sm text-zinc-400">
              {currentAgent?.role
                ? `${currentAgent.role} — ready to help.`
                : "Your MissionDeck agent is ready. Ask anything."}
            </p>
          </div>
        )}
        {displayMessages.map((msg) =>
          msg.role === "system" ? (
            <div key={msg.id} className="flex items-center gap-3 py-2">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-[10px] uppercase tracking-widest text-zinc-500">
                New conversation
              </span>
              <div className="h-px flex-1 bg-white/10" />
            </div>
          ) : (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === "user"
                  ? "max-w-[80%] items-end self-end"
                  : "max-w-[85%] items-start self-start"
              }`}
            >
              <span className="mb-1 px-1 text-[10px] uppercase tracking-[0.12em] text-zinc-500">
                {msg.role === "user" ? "You" : selectedAgent}
              </span>

              {/* Typing indicator: streaming but no text yet */}
              {msg.isStreaming && !msg.body ? (
                <div className="rounded-xl rounded-bl-sm border border-white/10 bg-white/5 px-3 py-2.5 backdrop-blur">
                  <TypingIndicator />
                </div>
              ) : (
                <div
                  className={`rounded-xl px-3 py-2.5 text-sm leading-relaxed break-words ${
                    msg.isError
                      ? "border border-rose-500/30 bg-rose-500/15 text-rose-200"
                      : msg.role === "user"
                        ? "rounded-br-sm border border-sky-400 bg-sky-500/25 text-sky-50"
                        : "rounded-bl-sm border border-white/10 bg-white/5 text-zinc-200 backdrop-blur"
                  }`}
                >
                  {msg.role === "assistant" && !msg.isError ? (
                    <Streamdown isAnimating={msg.isStreaming}>{msg.body || "\u00A0"}</Streamdown>
                  ) : (
                    msg.body
                  )}
                </div>
              )}

              {/* Delegations as separate activity items */}
              {msg.delegations.map((d, i) => (
                <div
                  key={i}
                  className="mt-1.5 flex max-w-full items-center gap-1.5 self-start break-words rounded border-l-2 border-sky-400 bg-sky-500/8 px-2.5 py-1.5 font-mono text-[11px] text-sky-300"
                >
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                  {d}
                </div>
              ))}

              {/* Partial indicator + Continue button */}
              {msg.isPartial && !msg.isStreaming && (
                <div className="mt-1.5 flex items-center gap-2 self-start">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                  <span className="text-[10px] text-amber-400/80">reached max turns</span>
                  <button
                    onClick={() => void handleContinue(msg.id)}
                    disabled={isLoading}
                    className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300 transition hover:bg-amber-400/20 disabled:opacity-50"
                  >
                    Continue →
                  </button>
                </div>
              )}
            </div>
          )
        )}
      </div>

      {/* Activity bar — shows what agent is doing */}
      {isLoading && currentActivity && (
        <ActivityBar activity={currentActivity} agent={selectedAgent} />
      )}

      {/* File preview */}
      {attachedFile && (
        <div className="flex items-center gap-2 border-t border-white/5 px-4 py-2">
          {filePreview ? (
            <img src={filePreview} alt="Preview" className="h-10 w-10 rounded object-cover" />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded bg-white/10 text-xs text-zinc-400">
              {attachedFile.name.split(".").pop()?.toUpperCase()}
            </div>
          )}
          <span className="flex-1 truncate text-xs text-zinc-400">{attachedFile.name}</span>
          <button
            type="button"
            onClick={clearFile}
            className="rounded p-1 text-zinc-500 transition hover:bg-white/10 hover:text-zinc-300"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <line x1="2" y1="2" x2="10" y2="10" />
              <line x1="10" y1="2" x2="2" y2="10" />
            </svg>
          </button>
        </div>
      )}

      {/* Composer — always enabled */}
      <div className="flex shrink-0 items-end gap-2 border-t border-white/10 px-3 py-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,.pdf,.txt,.csv,.json,.md"
          onChange={handleFileSelect}
          className="hidden"
        />

        {voiceMode ? (
          <div className="flex flex-1 flex-col items-center gap-2">
            {isTranscribing ? (
              <div className="flex items-center gap-2 text-sm text-zinc-400">
                <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                Transcribing...
              </div>
            ) : isRecording ? (
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 animate-pulse rounded-full bg-red-500" />
                <span className="text-sm text-red-300">Recording... release Space to send</span>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {playingAudio && (
                  <span className="flex items-center gap-1.5 text-xs text-sky-300">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="animate-pulse">
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    </svg>
                    Playing...
                  </span>
                )}
                <span className="text-sm text-zinc-500">
                  {isLoading ? "Agent is working... hold Space to interrupt" : "Hold Space to talk"}
                </span>
              </div>
            )}
            <button
              type="button"
              onMouseDown={() => { if (!isTranscribing) void startRecording(); }}
              onMouseUp={() => { if (isRecording) void stopRecordingAndSend(); }}
              onTouchStart={(e) => { e.preventDefault(); if (!isTranscribing) void startRecording(); }}
              onTouchEnd={(e) => { e.preventDefault(); if (isRecording) void stopRecordingAndSend(); }}
              disabled={isTranscribing}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 disabled:cursor-not-allowed disabled:opacity-40 ${
                isRecording
                  ? "bg-red-500/30 text-red-300 ring-2 ring-red-500/50"
                  : "bg-white/10 text-zinc-300 hover:bg-white/15"
              }`}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach file"
              className={`shrink-0 rounded-lg border px-2.5 py-2.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                attachedFile
                  ? "border-sky-400/50 text-sky-400"
                  : "border-white/10 text-zinc-500 hover:border-white/20 hover:text-zinc-300"
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
              </svg>
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              placeholder={
                attachedFile
                  ? "Add a message (optional)..."
                  : isLoading
                    ? `Interrupt ${selectedAgent}...`
                    : `Message ${selectedAgent}...`
              }
              autoFocus
              className="field flex-1 resize-none rounded-lg px-3 py-2.5 text-sm text-zinc-100"
              style={{ maxHeight: "120px" }}
            />

            {isLoading ? (
              <button
                type="button"
                onClick={input.trim() ? () => void send() : stopResponse}
                className={`shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                  input.trim()
                    ? "bg-sky-500 text-white hover:bg-sky-400"
                    : "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                }`}
              >
                {input.trim() ? "Send" : "Stop"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void send()}
                disabled={!input.trim() && !attachedFile}
                className="shrink-0 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Send
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
