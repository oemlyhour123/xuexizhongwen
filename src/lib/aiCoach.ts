export interface AiCoachConfig {
  endpoint: string;
  apiKey: string;
  model: string;
}

export interface AiCoachResponse {
  corrected: string;
  explanation: string;
  clozeTarget?: string;
}

export interface RequestAiCoachOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function requestAiZaojuCoach(
  sentence: string,
  targetWord: string,
  config: AiCoachConfig,
  opts?: RequestAiCoachOptions
): Promise<AiCoachResponse> {
  if (!config.endpoint || !config.apiKey) {
    throw new Error('Configure an OpenAI-compatible endpoint & API key in Settings first.');
  }

  const base = config.endpoint.replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const timeoutMs = opts?.timeoutMs ?? 20000;
  const controller = new AbortController();
  let timedOut = false;

  const abortFromCaller = () => controller.abort(opts?.signal?.reason);
  if (opts?.signal) {
    if (opts.signal.aborted) {
      throw new DOMException('AI request cancelled.', 'AbortError');
    }
    opts.signal.addEventListener('abort', abortFromCaller, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model || 'gpt-4o-mini',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You are a concise Mandarin tutor for Zhongwen Book 5. Respond ONLY in JSON: {"corrected":"natural Chinese sentence","explanation":"1-2 short English sentences explaining grammar/measure words/collocations","clozeTarget":"single key word fixed"}.',
          },
          {
            role: 'user',
            content: `Target word: ${targetWord}\nStudent sentence: ${sentence}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`AI Coach HTTP ${response.status}: ${errText.slice(0, 140)}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content;
    if (typeof rawContent !== 'string' || !rawContent.trim()) {
      throw new Error('AI Coach returned an empty response.');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      throw new Error('AI Coach returned invalid JSON.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('AI Coach response format was unexpected.');
    }
    const obj = parsed as Record<string, unknown>;
    const corrected = typeof obj.corrected === 'string' && obj.corrected.trim() ? obj.corrected.trim() : sentence;
    const explanation =
      typeof obj.explanation === 'string' && obj.explanation.trim()
        ? obj.explanation.trim()
        : 'Sentence reviewed.';
    const clozeTarget =
      typeof obj.clozeTarget === 'string' && obj.clozeTarget.trim()
        ? obj.clozeTarget.trim()
        : undefined;

    return {
      corrected,
      explanation,
      clozeTarget,
    };
  } catch (err) {
    if (timedOut) {
      throw new Error('AI Coach request timed out. Please try again.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (opts?.signal) {
      opts.signal.removeEventListener('abort', abortFromCaller);
    }
  }
}
