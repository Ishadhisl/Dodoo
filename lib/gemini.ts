/**
 * Minimal Gemini client (REST, no SDK). Configure GEMINI_API_KEY (server-side only) and optionally GEMINI_MODEL.
 * Photos are sent to Gemini for this one answer and are not stored by Dodoo.
 */
import { SYSTEM_PROMPT, type ChatTurn, type ImagePart } from "@/lib/assistant-shared";

export type { ChatTurn, ImagePart };

export function geminiConfigured() {
  return !!process.env.GEMINI_API_KEY;
}

export async function askGemini(message: string, history: ChatTurn[], images: ImagePart[]): Promise<string> {
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash";
  const contents = [
    ...history.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
    { role: "user", parts: [{ text: message }, ...images.map((img) => ({ inline_data: { mime_type: img.mimeType, data: img.data } }))] }
  ];
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 2048 }
    }),
    signal: AbortSignal.timeout(25_000)
  });
  if (!response.ok) {
    // Google's own error text (never contains the key) so the host's log shows the real reason, e.g. bad key, quota or unsupported location.
    const detail = await response.json().then((j: { error?: { message?: string } }) => j.error?.message ?? "", () => "");
    throw new Error(`Gemini request failed (${response.status}). ${detail.slice(0, 200)}`.trim());
  }
  const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini returned no answer.");
  return text;
}
