// Patient copilot conversation state + streaming send — shared by the Copilot page
// and the AI Health Assistant panel on the analytics dashboard (same query key → same thread).
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiDelete, apiGet, apiStream } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import type { ChatLanguage, ChatMessage, ChatStreamEvent } from "@/lib/types";

export const CHAT_KEY = ["chat", "mine"] as const;

export function useCopilotChat() {
  const qc = useQueryClient();
  const [input, setInput] = useState("");
  const [language, setLanguage] = useState<ChatLanguage>("auto");
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [streamText, setStreamText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const chatQ = useQuery({ queryKey: CHAT_KEY, queryFn: () => apiGet<ChatMessage[]>("/chat/messages") });

  useEffect(() => () => abortRef.current?.abort(), []);

  const clearMut = useMutation({
    mutationFn: () => apiDelete("/chat/messages"),
    onSuccess: () => {
      qc.setQueryData(CHAT_KEY, []);
      toast.success("Conversation cleared");
    },
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || streaming) return;
    setInput("");
    setPendingUser(text);
    setStreamText("");
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let failed = false;
    let gotReply = false;
    try {
      await apiStream<ChatStreamEvent>(
        "/chat/stream",
        { message: text, language },
        (ev) => {
          if (ev.type === "user") {
            qc.setQueryData<ChatMessage[]>(CHAT_KEY, (old) => [...(old ?? []), ev.message]);
            setPendingUser(null);
          } else if (ev.type === "delta") {
            setStreamText((t) => t + ev.content);
          } else if (ev.type === "done") {
            gotReply = true;
            qc.setQueryData<ChatMessage[]>(CHAT_KEY, (old) => [...(old ?? []), ev.message]);
            setStreamText("");
          } else if (ev.type === "error") {
            failed = true;
            toast.error(ev.detail);
          }
        },
        ctrl.signal,
      );
      if (!gotReply && !failed) {
        failed = true;
        toast.error("The copilot's reply was interrupted — please try again.");
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        failed = true;
        toast.error(apiErrorMessage(err, "The AI copilot is unavailable right now — please try again."));
      }
    } finally {
      setStreaming(false);
      setPendingUser(null);
      setStreamText("");
      if (failed) {
        setInput((cur) => cur || text); // keep the question so it can be resent
        qc.invalidateQueries({ queryKey: CHAT_KEY });
      }
    }
  };

  return {
    chatQ,
    messages: chatQ.data ?? [],
    input,
    setInput,
    language,
    setLanguage,
    pendingUser,
    streamText,
    streaming,
    send,
    clear: () => clearMut.mutate(),
    clearing: clearMut.isPending,
  };
}
