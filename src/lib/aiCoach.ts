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

export async function requestAiZaojuCoach(
  sentence: string,
  targetWord: string,
  config: AiCoachConfig
): Promise<AiCoachResponse> {
  if (!config.endpoint || !config.apiKey) {
    throw new Error('Configure an OpenAI-compatible endpoint & API key in Settings first.');
  }

  const base = config.endpoint.replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;

  const response = await fetch(url, {
    method: 'POST',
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
  const rawContent = data.choices?.[0]?.message?.content ?? '{}';
  const parsed = JSON.parse(rawContent) as Partial<AiCoachResponse>;

  return {
    corrected: parsed.corrected || sentence,
    explanation: parsed.explanation || 'Sentence reviewed.',
    clozeTarget: parsed.clozeTarget,
  };
}
