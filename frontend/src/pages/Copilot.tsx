// Cardio Copilot — patient's private AI chat grounded in their own ECG history.
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Send, Sparkles, Trash2 } from "lucide-react";

import { apiGet } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { bpm, formatRelative, QUALITY_BADGE, SOURCE_BADGE } from "@/lib/labels";
import { useMe } from "@/lib/session";
import { useCopilotChat } from "@/hooks/useCopilotChat";
import ChatTranscript, { ChatBubble } from "@/components/chat/ChatTranscript";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type { ChatLanguage, RecordingSummary } from "@/lib/types";
const LANGS: { value: ChatLanguage; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "en", label: "English" },
  { value: "hi", label: "हिंदी" },
];

const SUGGESTIONS: Record<ChatLanguage, string[]> = {
  auto: [
    "Explain my latest ECG in simple words",
    "Compare my latest reading with my previous ones",
    "Is my data from a real sensor or simulated?",
    "Mera heart rate normal hai kya?",
  ],
  en: [
    "Explain my latest ECG in simple words",
    "Compare my latest reading with my previous ones",
    "What does signal quality mean for my reading?",
    "What are P wave, QRS and T wave?",
  ],
  hi: [
    "मेरी नवीनतम ECG आसान भाषा में समझाइए",
    "मेरी पिछली रीडिंग से तुलना कीजिए",
    "क्या मेरा डेटा असली सेंसर से है?",
    "मेरी हृदय गति सामान्य है क्या?",
  ],
};

export default function Copilot() {
  const { data: me } = useMe();
  const { chatQ, messages, input, setInput, language, setLanguage, pendingUser, streamText, streaming, send, clear, clearing } =
    useCopilotChat();
  const endRef = useRef<HTMLDivElement | null>(null);
  const recQ = useQuery({ queryKey: ["recordings", "mine"], queryFn: () => apiGet<RecordingSummary[]>("/recordings/mine") });
  const latest = recQ.data?.[0] ?? null;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamText, pendingUser]);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Chat */}
      <Card className="flex h-[calc(100svh-7.5rem)] min-h-[480px] flex-col border-border bg-panel lg:col-span-8" data-testid="copilot-chat-card">
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-lead">AI Cardiac Copilot</p>
            <CardTitle className="mt-1 font-heading text-2xl">Ask about your ECG</CardTitle>
            <CardDescription>
              Answers use only {me?.full_name ? `${me.full_name}'s` : "your"} own recordings — latest and previous.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-border p-0.5" data-testid="copilot-language-toggle">
              {LANGS.map((l) => (
                <button
                  key={l.value}
                  type="button"
                  onClick={() => setLanguage(l.value)}
                  data-testid={`copilot-lang-${l.value}`}
                  className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                    language === l.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              title="Clear conversation"
              disabled={streaming || clearing || messages.length === 0}
              onClick={clear}
              data-testid="copilot-clear-button"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto rounded-lg border border-border bg-background/40 p-4" data-testid="copilot-messages">
            {chatQ.isError ? (
              <p className="text-sm text-err">Couldn't load your conversation — {apiErrorMessage(chatQ.error)}</p>
            ) : messages.length === 0 && !pendingUser && !streaming ? (
              <div className="space-y-4 py-6" data-testid="copilot-empty">
                <div className="flex items-center gap-2 text-ecg">
                  <Sparkles className="h-5 w-5" />
                  <span className="font-heading text-lg">Hi{me ? `, ${me.full_name.split(" ")[0]}` : ""}! Ask me anything about your ECG.</span>
                </div>
                <p className="text-sm text-muted-foreground">
                  I can explain your heart rate, waveform and signal quality, compare your latest reading with earlier
                  ones, and tell you whether data came from your real sensor or the simulator — in English or Hindi.
                </p>
              </div>
            ) : (
              <ChatTranscript messages={messages} emptyText="" />
            )}
            {pendingUser && <ChatBubble role="user" content={pendingUser} />}
            {streaming && (
              <ChatBubble role="assistant" content={streamText || "Reading your ECG history…"} streaming />
            )}
            <div ref={endRef} />
          </div>

          <div className="flex shrink-0 gap-2 overflow-x-auto pb-1" data-testid="copilot-suggestions">
            {SUGGESTIONS[language].map((s, i) => (
              <button
                key={s}
                type="button"
                disabled={streaming}
                onClick={() => send(s)}
                data-testid={`copilot-suggestion-${i}`}
                className="shrink-0 whitespace-nowrap rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-lead/60 hover:text-foreground disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>

          <form
            className="flex shrink-0 items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
            data-testid="copilot-form"
          >
            <Textarea
              rows={2}
              maxLength={2000}
              placeholder={language === "hi" ? "अपना सवाल लिखें…" : "Ask about your heart rate, waveform, trends…"}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                // Hindi/IME keyboards use Enter to confirm a word — never send mid-composition.
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              className="min-h-12 flex-1 resize-none"
              data-testid="copilot-input"
            />
            <Button type="submit" disabled={streaming || !input.trim()} className="h-12 gap-2" data-testid="copilot-send-button">
              <Send className="h-4 w-4" />
              {streaming ? "Thinking…" : "Send"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Context + safety */}
      <div className="space-y-6 lg:col-span-4">
        <Card className="border-border bg-monitor" data-testid="copilot-context-card">
          <CardHeader>
            <CardTitle className="font-heading text-base">What the copilot sees</CardTitle>
            <CardDescription>Your latest recording plus up to 19 previous ones</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {latest ? (
              <>
                <div className="flex items-baseline gap-2" data-testid="copilot-latest-bpm">
                  <span className="font-mono text-3xl text-ecg">{bpm(latest.avg_bpm)}</span>
                  <span className="font-mono text-xs text-muted-foreground">avg bpm · {formatRelative(latest.recorded_at)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline" className={QUALITY_BADGE[latest.quality].className}>{QUALITY_BADGE[latest.quality].label}</Badge>
                  <Badge variant="outline" className={SOURCE_BADGE[latest.source].className}>{SOURCE_BADGE[latest.source].label}</Badge>
                </div>
                <p className="font-mono text-xs text-muted-foreground" data-testid="copilot-recording-count">
                  {recQ.data?.length ?? 0} recordings on file
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No recordings yet — capture one on My monitor so the copilot has data to discuss.</p>
            )}
          </CardContent>
        </Card>

        <Card className="border-amber-700/40 bg-panel" data-testid="copilot-safety-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-heading text-base text-warn">
              <AlertTriangle className="h-4 w-4" /> Not a doctor
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            <p>The copilot explains your readings; it cannot diagnose or replace your clinician. A single-lead ECG has limits.</p>
            <p className="text-foreground">
              Chest pain, fainting, severe breathlessness or a racing heartbeat with dizziness? Call <span className="font-mono text-err">112</span> or go to the nearest emergency room now.
            </p>
            <p>Your conversation is private to you and the doctor assigned to you.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
