import * as vscode from 'vscode';
import { fallbackProvider } from '../ai';
import { resolveProvider } from '../ai/resolveProvider';
import { SecretManager } from '../ai/secretManager';
import { TutorMode } from '../ai/schema';
import { tutorSession } from '../tutor/tutorSession';
import { TutorViewProvider } from '../ui/tutorViewProvider';

export interface LessonRequestOptions {
    tutorProvider?: TutorViewProvider;
    secretManager?: SecretManager;
    title: string;
    loadingMessage: string;
    mode: TutorMode;
    hintLevel: number;
    /** Advance the session's hint level once the response has been produced. */
    advanceLevel?: boolean;
    solution?: boolean;
}

/**
 * Re-renders the current lesson for the active session (used after cancel and style changes).
 */
export function renderCurrentLesson(tutorProvider?: TutorViewProvider): void {
    const response = tutorSession.getCurrentResponse();
    const diagnostic = tutorSession.getCurrentDiagnostic();
    if (tutorProvider && response && diagnostic) {
        tutorProvider.updateTutorResponse(
            response,
            diagnostic,
            tutorSession.getHintLevel(),
            tutorSession.getStyle(),
            tutorSession.isSolutionShown()
        );
    }
}

/**
 * Shared flow for follow-up requests (next hint, explain more, solution). Session state only changes on success,
 * so cancelling or failing leaves the previous lesson intact.
 */
export async function requestLesson(options: LessonRequestOptions): Promise<boolean> {
    const diagnostic = tutorSession.getCurrentDiagnostic();
    if (!diagnostic) {
        vscode.window.showInformationMessage('CodeMentor: No active diagnostic. Run "CodeMentor: Explain Error" first.');
        return false;
    }

    const { tutorProvider, secretManager } = options;
    const previousHint = tutorSession.getPreviousHint();
    if (tutorProvider) {
        tutorProvider.setLoading(options.loadingMessage);
    }

    return vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: options.title, cancellable: true },
        async (_progress, token) => {
            const abortController = new AbortController();
            token.onCancellationRequested(() => abortController.abort());

            const ai = await resolveProvider(secretManager, tutorSession.getCurrentFile());
            const request = {
                diagnostic,
                context: tutorSession.getCurrentContextSnippet(),
                mode: options.mode,
                hintLevel: options.hintLevel,
                previousHint,
            };

            let response;
            try {
                response = await ai.explain({ ...request, signal: abortController.signal });
            } catch (err: unknown) {
                if (token.isCancellationRequested) {
                    renderCurrentLesson(tutorProvider);
                    return false;
                }
                console.error('CodeMentor request error:', err);
                response = await fallbackProvider.explain(request);
            }

            if (token.isCancellationRequested) {
                renderCurrentLesson(tutorProvider);
                return false;
            }

            if (options.advanceLevel) {
                tutorSession.incrementHintLevel();
            }
            if (options.solution) {
                tutorSession.setSolutionShown(true);
            }
            tutorSession.updateResponse(response);
            renderCurrentLesson(tutorProvider);
            return true;
        }
    );
}
