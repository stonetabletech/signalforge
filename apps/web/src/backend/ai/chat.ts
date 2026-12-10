/**
 * Design-assistant chat. The browser owns the conversation (in the
 * provider-neutral ChatMessage form) and executes the project tools against
 * its live store, so every AI edit is undoable; chatTurn runs exactly one
 * model turn and streams its text back through callbacks.
 */
import { ASSISTANT_SYSTEM_PROMPT, ASSISTANT_TOOLS, catalogueIdsText, type ChatFinish, type ChatMessage, type ChatToolCall, type ChatTurnResult } from '@signalforge/core';
import { aiErrorMessage, generate, type Content, type FunctionDecl, type Part } from './gemini';

const SYSTEM = `${ASSISTANT_SYSTEM_PROMPT}\n\n${catalogueIdsText()}`;
const FUNCTIONS: FunctionDecl[] = ASSISTANT_TOOLS.map((t) => ({ name: t.name, description: t.description, schema: t.input_schema }));

/** Accepted by Gemini in place of a reasoning signature it did not issue (a turn written by another model). */
const NO_SIGNATURE = 'skip_thought_signature_validator';

const isLocalId = (id: string) => id.startsWith('sf_');

/** The transcript as Gemini contents, for the model that will answer. */
export function toContents(messages: ChatMessage[], model: string): Content[] {
  const out: Content[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', parts: [...(m.context ? [{ text: m.context }] : []), { text: m.text }] });
    } else if (m.role === 'assistant') {
      const raw = m.raw as { model?: string; content?: Content } | undefined;
      if (raw?.model === model && raw.content?.parts?.length) {
        out.push({ role: 'model', parts: raw.content.parts });
        continue;
      }
      const parts: Part[] = [
        ...(m.text ? [{ text: m.text }] : []),
        ...m.calls.map((c) => ({ functionCall: { ...(isLocalId(c.id) ? {} : { id: c.id }), name: c.name, args: c.args }, thoughtSignature: NO_SIGNATURE })),
      ];
      if (parts.length) out.push({ role: 'model', parts });
    } else {
      out.push({
        role: 'user',
        parts: m.results.map((r) => ({
          functionResponse: { ...(isLocalId(r.id) ? {} : { id: r.id }), name: r.name, response: r.isError ? { error: r.content } : { result: r.content } },
        })),
      });
    }
  }
  return out;
}

/** Light shape check of what the browser sent. */
export function validMessages(x: unknown): x is ChatMessage[] {
  return (
    Array.isArray(x) &&
    x.length > 0 &&
    x.every(
      (m) =>
        m &&
        typeof m === 'object' &&
        ((m.role === 'user' && typeof m.text === 'string') ||
          (m.role === 'assistant' && typeof m.text === 'string' && Array.isArray(m.calls)) ||
          (m.role === 'tool' && Array.isArray(m.results))),
    )
  );
}

export interface ChatHandlers {
  onText: (delta: string) => void;
  onProgress: (note: string) => void;
}

/** One model turn. Throws an Error with a plain-language message on failure. */
export async function chatTurn(messages: ChatMessage[], on: ChatHandlers, signal: AbortSignal): Promise<ChatTurnResult> {
  try {
    const r = await generate({
      system: SYSTEM,
      contents: (model) => toContents(messages, model),
      functions: FUNCTIONS,
      maxOutputTokens: 8192,
      signal,
      onText: on.onText,
      onProgress: on.onProgress,
    });
    if (!r.content.parts.length) throw new Error(`Gemini sent an empty reply${r.finish ? ` (${r.finish})` : ''}. Please try rephrasing.`);
    const stamp = Date.now().toString(36);
    const calls: ChatToolCall[] = r.calls.map((c, i) => ({ id: c.id || `sf_${stamp}_${i}`, name: c.name, args: c.args ?? {} }));
    const finish: ChatFinish = calls.length ? 'tool_calls' : r.finish === 'MAX_TOKENS' ? 'max_tokens' : /SAFETY|BLOCK|PROHIBITED|RECITATION|SPII/.test(r.finish) ? 'blocked' : 'stop';
    const result: ChatTurnResult = { message: { role: 'assistant', text: r.text, calls, raw: { model: r.model, content: r.content } }, finish, model: r.model };
    return result;
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Error(aiErrorMessage(e).message);
  }
}
