const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export interface CommentaryInput {
  ply?: number;
  move?: string;
  persona?: string;
  tone?: string;
  theme?: string;
  evaluation?: {
    score?: number;
    loss?: number;
    bestText?: string;
    reply?: string;
  };
}

export function validateLoopbackUrl(raw: string): string {
  const url = new URL(String(raw).trim());
  if (
    url.protocol !== 'http:' ||
    url.username ||
    url.password ||
    !LOOPBACK_HOSTS.has(url.hostname)
  ) {
    throw new Error('Only plain HTTP loopback URLs without credentials are allowed: ' + raw);
  }
  return url.origin;
}

export async function generateOllamaCommentary(
  ollamaUrl: string,
  ollamaModel: string,
  req: CommentaryInput,
  signal: AbortSignal,
) {
  const origin = validateLoopbackUrl(ollamaUrl);
  const evalSummary = req.evaluation
    ? `評価値(先手視点): ${req.evaluation.score ?? 0}, 評価差: ${req.evaluation.loss ?? 0}, AI最善: ${req.evaluation.bestText ?? '不明'}, 応手候補: ${req.evaluation.reply || 'なし'}`
    : '評価値: 解析中';
  const prompt = [
    'あなたは将棋の大盤解説番組の台本作家です。事実（指し手と評価値）にのみ基づき、簡潔な日本語の掛け合い2〜3文をJSONで出力してください。',
    `スタイル: ${req.persona ?? 'tv'}, トーン: ${req.tone ?? 'live'}`,
    `手数: ${req.ply ?? 0}手目, 指し手: ${req.move ?? ''}, ${evalSummary}`,
    req.theme ? `局面メモ: ${req.theme}` : '',
    '出力形式: {"lines":[{"role":"listener","text":"..."},{"role":"commentator","text":"..."}]}',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await fetch(`${origin}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ollamaModel,
      stream: false,
      format: 'json',
      messages: [
        {
          role: 'system',
          content:
            'JSONのみを返してください。各セリフは80文字以内の自然な日本語の将棋解説にします。',
        },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(11000)]),
  });
  if (!response.ok) throw new Error('Ollama HTTP ' + response.status);
  const payload = (await response.json()) as { message?: { content?: string } };
  const content = String(payload?.message?.content ?? '').trim();
  const jsonText = content.replace(/^```(?:json)?\s*|\s*```$/g, '');
  return JSON.parse(jsonText) as { lines: Array<{ role: string; text: string }> };
}
