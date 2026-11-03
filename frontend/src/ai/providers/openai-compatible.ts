// openaiCompatible adapter (openai, gemini, local — byok.providers.v1): request headers and body, and the text and
// token usage read back from a Chat Completions response. Pure mapping; the request itself is chat.ts.
import type { ChatMessage, ChatReply } from './chat';
import { readUsage, isRec, type Rec } from './read';

/** Bearer key, only when there is one (local may run without a key). */
export function openAiHeaders(key: string): Record<string, string> {
  return key === '' ? { 'content-type': 'application/json' } : { 'content-type': 'application/json', authorization: `Bearer ${key}` };
}

export function openAiBody(model: string, messages: readonly ChatMessage[], maxTokens: number, tokenParam: string): Rec {
  return { model, messages: messages.map((m) => ({ role: m.role, content: m.content })), [tokenParam]: maxTokens };
}

/**
 * choices[0].message.content: a string, or an array of parts whose text parts are joined. Anything else is ''
 * (the bot or coach parser then reports E-LLM-PARSE; no decision is invented here).
 */
export function readOpenAi(json: unknown): ChatReply {
  const choices = isRec(json) ? json.choices : undefined;
  const first: unknown = Array.isArray(choices) ? choices[0] : undefined;
  const message = isRec(first) ? first.message : undefined;
  const content = isRec(message) ? message.content : undefined;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    for (const part of content as unknown[]) if (isRec(part) && part.type === 'text' && typeof part.text === 'string') text += part.text;
  }
  return { text, usage: readUsage(json, 'prompt_tokens', 'completion_tokens') };
}
