export interface TextGenerationRequest {
  prompt: string;
  systemInstruction?: string;
  signal?: AbortSignal;
  maxOutputTokens?: number;
}

export interface TextGenerationResult {
  text: string;
  model: string;
}

export type TextGenerator = (
  request: TextGenerationRequest
) => Promise<TextGenerationResult>;

export type TextStreamer = (
  request: TextGenerationRequest,
  onDelta: (text: string) => void
) => Promise<TextGenerationResult>;
