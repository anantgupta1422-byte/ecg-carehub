// Read-only chat transcript bubble list — shared by the patient Copilot page and the doctor console.
import { Bot, User } from "lucide-react";
import { formatDateTime } from "@/lib/labels";
import type { ChatMessage } from "@/lib/types";

export function ChatBubble({ role, content, when, streaming }: { role: "user" | "assistant"; content: string; when?: string; streaming?: boolean }) {
  const mine = role === "user";
  return (
    <div className={`flex gap-3 ${mine ? "flex-row-reverse" : ""}`} data-testid={`chat-bubble-${role}`}>
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          mine ? "bg-lead/15 text-lead" : "bg-ecg/10 text-ecg"
        }`}
      >
        {mine ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </div>
      <div className={`max-w-[80%] space-y-1 ${mine ? "items-end text-right" : ""}`}>
        <div
          className={`whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-left text-sm leading-relaxed ${
            mine ? "rounded-tr-sm bg-primary text-primary-foreground" : "rounded-tl-sm border border-border bg-monitor text-foreground"
          }`}
        >
          {content}
          {streaming && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-ecg align-middle" />}
        </div>
        {when && <p className="font-mono text-[10px] text-muted-foreground">{formatDateTime(when)}</p>}
      </div>
    </div>
  );
}

export default function ChatTranscript({ messages, emptyText }: { messages: ChatMessage[]; emptyText: string }) {
  if (messages.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground" data-testid="chat-transcript-empty">
        {emptyText}
      </p>
    );
  }
  return (
    <div className="space-y-4" data-testid="chat-transcript">
      {messages.map((m) => (
        <ChatBubble key={m.id} role={m.role} content={m.content} when={m.created_at} />
      ))}
    </div>
  );
}
