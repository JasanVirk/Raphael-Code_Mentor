import { TutorRequest, TutorResponse } from './schema';

export class ResponseParser {
    /**
     * Extracts and validates the TutorResponse JSON object from raw LLM text.
     * When a request is supplied, applies leak checks so normal tutoring never reveals the corrected code.
     */
    public parse(rawText: string, request?: Pick<TutorRequest, 'context' | 'mode'>): TutorResponse {
        const cleaned = this.extractJsonString(rawText);
        const parsed = JSON.parse(cleaned) as Partial<TutorResponse>;

        if (!parsed.errorSummary || !parsed.whatHappened || !parsed.hint) {
            throw new Error('AI response is missing required TutorResponse fields.');
        }

        const response: TutorResponse = {
            errorSummary: String(parsed.errorSummary),
            whatHappened: String(parsed.whatHappened),
            why: String(parsed.why || ''),
            location: parsed.location,
            concept: parsed.concept || { name: 'Java Concept', explanation: '' },
            hint: String(parsed.hint),
            example: parsed.example,
            learningQuestion: parsed.learningQuestion,
            nextHintAvailable: Boolean(parsed.nextHintAvailable),
        };

        if (request && request.mode !== 'solution') {
            response.example = this.sanitizeExample(response.example, request.context);
        }
        return response;
    }

    /**
     * Drops an example that copies a substantial part of the student's code (possible leaked solution).
     */
    public sanitizeExample(example: string | undefined, studentContext: string): string | undefined {
        if (typeof example !== 'string' || example.trim().length === 0) {
            return undefined;
        }
        const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
        const exampleNorm = normalize(example);
        const contextNorm = normalize(studentContext || '');

        if (exampleNorm.length >= 25 && contextNorm.includes(exampleNorm)) {
            return undefined;
        }

        // Any substantive student line reproduced verbatim inside the example counts as a copy.
        const studentLines = (studentContext || '')
            .split(/\r?\n/)
            .map(normalize)
            .filter((l) => l.length >= 20);
        for (const line of studentLines) {
            if (exampleNorm.includes(line)) {
                return undefined;
            }
        }
        return example;
    }

    private extractJsonString(text: string): string {
        const trimmed = text.trim();
        const jsonBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
        if (jsonBlockMatch) {
            return jsonBlockMatch[1].trim();
        }
        return trimmed;
    }
}

export const responseParser = new ResponseParser();
