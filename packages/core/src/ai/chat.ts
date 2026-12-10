/**
 * The assistant conversation, in a form that does not depend on any AI
 * provider. The web app keeps the transcript and runs the tools; the server
 * turns it into the provider's own request format for each model turn.
 */
import { CATEGORIES } from '../catalog/categories';
import { CONNECTORS } from '../catalog/connectors';

export interface ChatToolCall {
  /** Provider call id, or a local one (prefix "sf_") when the provider gives none. */
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ChatToolResult {
  id: string;
  name: string;
  content: string;
  isError?: boolean;
}

export interface ChatUserMessage {
  role: 'user';
  text: string;
  /** Hidden context sent with the message (the project snapshot). */
  context?: string;
}

export interface ChatAssistantMessage {
  role: 'assistant';
  text: string;
  calls: ChatToolCall[];
  /** The provider's own copy of this turn, sent back unchanged on the next turn (it can carry reasoning signatures). */
  raw?: unknown;
}

export interface ChatToolMessage {
  role: 'tool';
  results: ChatToolResult[];
}

export type ChatMessage = ChatUserMessage | ChatAssistantMessage | ChatToolMessage;

/** Why a turn ended. */
export type ChatFinish = 'stop' | 'tool_calls' | 'max_tokens' | 'blocked';

export interface ChatTurnResult {
  message: ChatAssistantMessage;
  finish: ChatFinish;
  model: string;
}

/**
 * Category and connector ids as text, for prompts. These lists are too long to
 * send as schema enums to every provider, so they go in the instructions and
 * answers are mapped back with resolveCategoryId / resolveConnectorId.
 */
export function catalogueIdsText(): string {
  return [
    `Category ids: ${CATEGORIES.map((c) => c.id).join(', ')}`,
    `Connector ids (plug = male/plug, socket/jack = female/panel): ${CONNECTORS.map((c) => c.id).join(', ')}`,
  ].join('\n');
}
