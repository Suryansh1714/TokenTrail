import { getGeminiModel, isGeminiConfigured } from "./env";

export interface GeminiCallOptions {
  prompt: string;
  systemInstruction?: string;
  model?: string;
  temperature?: number;
  responseMimeType?: "text/plain" | "application/json";
}

export type GeminiResult =
  | {
      ok: true;
      text: string;
      model: string;
      inputTokens: number;
      outputTokens: number;
      latencyMs: number;
    }
  | {
      ok: false;
      code: "MISSING_GEMINI_KEY" | "GEMINI_API_ERROR";
      error: string;
      latencyMs: number;
    };

export async function callGemini(options: GeminiCallOptions): Promise<GeminiResult> {
  if (!isGeminiConfigured()) {
    return {
      ok: false,
      code: "MISSING_GEMINI_KEY",
      error:
        "GEMINI_API_KEY is missing. Add your Gemini API key in .env.local to enable live model calls and AI features.",
      latencyMs: 0,
    };
  }

  const apiKey = process.env.GEMINI_API_KEY!.trim();
  const requestedModel = options.model?.trim();
  const model =
    requestedModel && requestedModel.startsWith("gemini-")
      ? requestedModel
      : getGeminiModel();

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload: Record<string, unknown> = {
    contents: [
      {
        role: "user",
        parts: [{ text: options.prompt }],
      },
    ],
    generationConfig: {
      temperature: options.temperature ?? 0.2,
      ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
    },
  };

  if (options.systemInstruction) {
    payload.systemInstruction = {
      parts: [{ text: options.systemInstruction }],
    };
  }

  const startedAt = Date.now();
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const latencyMs = Date.now() - startedAt;
      const json = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
        };
        error?: { message?: string };
      };

      if (!response.ok) {
        const isTransient =
          response.status === 429 || response.status >= 500;
        if (isTransient && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        return {
          ok: false,
          code: "GEMINI_API_ERROR",
          error: json.error?.message ?? `Gemini API returned HTTP ${response.status}`,
          latencyMs,
        };
      }

      const text =
        json.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("")
          .trim() ?? "";

      return {
        ok: true,
        text,
        model,
        inputTokens: json.usageMetadata?.promptTokenCount ?? Math.ceil(options.prompt.length / 4),
        outputTokens: json.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
        latencyMs,
      };
    } catch (err) {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      return {
        ok: false,
        code: "GEMINI_API_ERROR",
        error: err instanceof Error ? err.message : "Failed to reach Gemini API",
        latencyMs: Date.now() - startedAt,
      };
    }
  }

  return {
    ok: false,
    code: "GEMINI_API_ERROR",
    error: "Failed to reach Gemini API",
    latencyMs: Date.now() - startedAt,
  };
}
