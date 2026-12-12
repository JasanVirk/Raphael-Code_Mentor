import { AiProvider } from './aiProvider';
import { fallbackProvider } from './fallbackProvider';
import { promptBuilder } from './promptBuilder';
import { responseParser } from './responseParser';
import { TutorRequest, TutorResponse } from './schema';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export class GeminiAiProvider implements AiProvider {
    public readonly providerName = 'GeminiAiProvider';
    private readonly timeoutMs = 15000;
    private readonly maxAttempts = 2;
    private readonly retryDelayMs = 1000;

    constructor(
        private readonly apiKey: string,
        private readonly modelName: string = DEFAULT_GEMINI_MODEL
    ) {}

    public async explain(request: TutorRequest): Promise<TutorResponse> {
        if (!this.apiKey || this.apiKey.trim().length === 0) {
            return fallbackProvider.explain(request);
        }

        const systemPrompt = promptBuilder.buildSystemPrompt();
        const userPrompt = promptBuilder.buildUserPrompt(request);
        const model = this.modelName && this.modelName.trim().length > 0 ? this.modelName.trim() : DEFAULT_GEMINI_MODEL;
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

        const requestBody = {
            systemInstruction: {
                parts: [{ text: systemPrompt }],
            },
            contents: [
                {
                    role: 'user',
                    parts: [{ text: userPrompt }],
                },
            ],
            generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.2,
                maxOutputTokens: 2048,
            },
        };

        let lastError: Error | null = null;
        for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
            if (request.signal?.aborted) {
                throw new Error('Request was cancelled.');
            }

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);
            const abortListener = () => controller.abort();
            request.signal?.addEventListener('abort', abortListener);

            let retryable = true;
            try {
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': this.apiKey.trim(),
                    },
                    body: JSON.stringify(requestBody),
                    signal: controller.signal,
                });

                if (!response.ok) {
                    // Auth errors will not succeed on retry; never include the response body (may echo request details).
                    retryable = response.status !== 400 && response.status !== 401 && response.status !== 403 && response.status !== 404;
                    throw new Error(`Gemini API error (HTTP ${response.status})`);
                }

                const data = (await response.json()) as {
                    candidates?: Array<{
                        content?: {
                            parts?: Array<{ text?: string }>;
                        };
                    }>;
                };

                const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text;
                if (!candidateText) {
                    throw new Error('Empty response from Gemini API.');
                }

                // Malformed JSON throws here and is retried once by the loop.
                return responseParser.parse(candidateText, request);
            } catch (err: unknown) {
                if (request.signal?.aborted) {
                    throw new Error('Request was cancelled.');
                }
                lastError = err instanceof Error ? err : new Error(String(err));
                if (!retryable) {
                    break;
                }
                if (attempt < this.maxAttempts) {
                    await new Promise((r) => setTimeout(r, this.retryDelayMs));
                }
            } finally {
                clearTimeout(timeoutId);
                request.signal?.removeEventListener('abort', abortListener);
            }
        }

        console.warn('Gemini API call failed, falling back to offline provider:', lastError?.message);
        return fallbackProvider.explain(request);
    }
}
