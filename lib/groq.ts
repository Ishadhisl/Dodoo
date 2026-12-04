/**
 * Minimal Groq client (REST, no SDK; Groq speaks the OpenAI "chat completions" format). Server-side only.
 *   GROQ_API_KEY       required. Without it the assistant skips Groq.
 *   GROQ_MODEL         chat model, default "qwen/qwen3.8-27b" (it reads Sinhala well and accepts photos).
 *   GROQ_VISION_MODEL  optional: the model used when photos are attached (defaults to GROQ_MODEL).
 *                      Set it only if GROQ_MODEL is a text-only model.
 * Photos are sent for this one answer and are not stored by Dodoo.
 */
import { SYSTEM_PROMPT, type ChatTurn, type ImagePart } from "@/lib/assistant-shared";

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "qwen/qwen3.8-27b";

export function groqConfigured() {
  return !!process.env.GROQ_API_KEY;
}

/** Reasoning models put their thinking before the answer; keep only the answer. */
function clean(text: string) {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

export async function askGroq(message: string, history: ChatTurn[], images: ImagePart[]): Promise<string> {
  const textModel = process.env.GROQ_MODEL || DEFAULT_MODEL;
  const model = images.length > 0 ? process.env.GROQ_VISION_MODEL || textModel : textModel;
  const last =
    images.length > 0
      ? { role: "user", content: [{ type: "text", text: message }, ...images.map((img) => ({ type: "image_url", image_url: { url: `data:${img.mimeType};base64,${img.data}` } }))] }
      : { role: "user", content: message };
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...history.map((t) => ({ role: t.role, content: t.text })), last],
      temperature: 0.4,
      // The limit counts a reasoning model's thinking too, so it is generous; the prompt already keeps answers short.
      max_completion_tokens: 2048,
      // gpt-oss models accept a reasoning effort; "low" keeps answers fast.
      ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {})
    }),
    signal: AbortSignal.timeout(25_000)
  });
  if (!response.ok) {
    // Groq's own error text (never contains the key) so the host's log shows the real reason, e.g. bad key, quota or a retired model.
    const detail = await response.json().then((j: { error?: { message?: string } }) => j.error?.message ?? "", () => "");
    throw new Error(`Groq request failed (${response.status}). ${detail.slice(0, 200)}`.trim());
  }
  const json = (await response.json()) as { choices?: { message?: { content?: string | null } }[] };
  const text = clean(json.choices?.[0]?.message?.content ?? "");
  if (!text) throw new Error("Groq returned no answer.");
  return text;
}
