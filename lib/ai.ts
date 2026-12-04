/**
 * The health assistant's AI back end. Providers are tried in order: Groq (GROQ_API_KEY), then Gemini (GEMINI_API_KEY).
 * The first one that answers wins. If none is configured or all fail, the caller falls back to the built-in rule-based guidance.
 * (Google blocks some hosting-provider IP addresses, so a second provider keeps the assistant alive.)
 */
import { askGemini, geminiConfigured } from "@/lib/gemini";
import { askGroq, groqConfigured } from "@/lib/groq";
import type { ChatTurn, ImagePart } from "@/lib/assistant-shared";

export type AiAnswer = { text: string; source: "groq" | "gemini" };

export const aiConfigured = () => groqConfigured() || geminiConfigured();

const reason = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

export async function askAssistant(message: string, history: ChatTurn[], images: ImagePart[]): Promise<AiAnswer> {
  if (groqConfigured()) {
    try {
      return { text: await askGroq(message, history, images), source: "groq" };
    } catch (error) {
      // Logged so the host's log page shows why a provider was skipped. Never logs a key or the user's message.
      console.error("[assistant] Groq unavailable:", reason(error));
    }
  }
  if (geminiConfigured()) {
    try {
      return { text: await askGemini(message, history, images), source: "gemini" };
    } catch (error) {
      console.error("[assistant] Gemini unavailable:", reason(error));
    }
  }
  throw new Error("No AI provider answered.");
}
