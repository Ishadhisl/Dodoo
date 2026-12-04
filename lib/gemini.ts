/**
 * Minimal Gemini client (REST, no SDK). Configure GEMINI_API_KEY (server-side only) and optionally GEMINI_MODEL.
 * Photos are sent to Gemini for this one answer and are not stored by Dodoo.
 */
export type ChatTurn = { role: "user" | "assistant"; text: string };
export type ImagePart = { mimeType: string; data: string }; // base64

const SYSTEM_PROMPT = `You are Dodoo's pet health guide for pet owners in Sri Lanka.
Rules:
- You are not a veterinarian and you never diagnose. Give general, practical information and say when to see a vet.
- If anything could be an emergency (breathing trouble, collapse, seizures, heavy bleeding, possible poisoning, swollen belly, can't stand or urinate, trauma, snake bite, heat stroke), tell them to contact an emergency vet now, first.
- Never give medicine doses or recommend human medicines.
- Reply in the user's language (English or Sinhala). Keep it short: at most 6 sentences or a short list.
- If photos are attached, describe only what is visible and say a photo cannot replace an examination.
- Politely decline questions that are not about pet care.`;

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
