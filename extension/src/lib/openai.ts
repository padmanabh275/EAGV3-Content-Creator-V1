import type { PageContext, PlatformPreset, SuggestionResult } from "../types";
import { SYSTEM, buildUserPrompt, parseSuggestionJson } from "./prompts";

export async function completeWithOpenAI(
  apiKey: string,
  model: string,
  page: PageContext,
  brandVoice: string | undefined,
  opts: { platformPreset?: PlatformPreset; variant?: boolean },
): Promise<SuggestionResult> {
  const temperature = opts.variant ? 0.72 : 0.45;
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        {
          role: "user",
          content: buildUserPrompt(page, brandVoice, {
            platformPreset: opts.platformPreset,
            variant: opts.variant,
          }),
        },
      ],
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try {
      const j = JSON.parse(text) as { error?: { message?: string } };
      detail = j.error?.message ?? text;
    } catch {
      /* keep text */
    }
    throw new Error(detail || `OpenAI error ${res.status}`);
  }

  const data = JSON.parse(text) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("Empty completion from OpenAI");
  }
  return parseSuggestionJson(content);
}
