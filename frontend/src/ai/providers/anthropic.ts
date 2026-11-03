// anthropic adapter (Messages API, byok.providers.v1): headers, body, and the text read back. The browser header
// is required for a direct call from a page (without it the API refuses the CORS request, A4 measurement).
// The key goes in x-api-key (a legacy header Anthropic still supports; the A4-measured CORS path, RG1-V-02).
import type { ChatMessage, ChatReply } from './chat';
import { readUsage, isRec, type Rec } from './read';

export function anthropicHeaders(key: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-api-key': key,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

/** System messages go to the top-level `system` field; the Messages API takes only user/assistant turns. */
export function anthropicBody(model: string, messages: readonly ChatMessage[], maxTokens: number, tokenParam: string): Rec {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content);
  const turns = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
  return { model, [tokenParam]: maxTokens, ...(system.length > 0 ? { system: system.join('\n\n') } : {}), messages: turns };
}

/** Only `type: 'text'` blocks are joined: a thinking block can come first, so content[0].text is not the answer. */
export function readAnthropic(json: unknown): ChatReply {
  const content = isRec(json) ? json.content : undefined;
  let text = '';
  if (Array.isArray(content)) {
    for (const block of content as unknown[]) if (isRec(block) && block.type === 'text' && typeof block.text === 'string') text += block.text;
  }
  return { text, usage: readUsage(json, 'input_tokens', 'output_tokens') };
}
