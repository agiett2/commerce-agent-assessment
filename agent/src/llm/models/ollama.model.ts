/** Wire types for Ollama's /api/chat. */

export interface IOllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
}

export interface IOllamaTool {
  type: 'function';
  function: { name: string; description: string; parameters: unknown };
}

export interface IOllamaChunk {
  message?: Pick<IOllamaMessage, 'content' | 'tool_calls'>;
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

/** The part of /api/show that says how much context a model supports. */
export interface IOllamaModelInfo {
  model_info?: Record<string, unknown>;
}


export interface IOllamaLlmOptions {
  baseUrl: string;
  model: string;
  think: boolean;
  contextTokens: number;
}