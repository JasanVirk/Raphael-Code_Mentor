import * as vscode from 'vscode';
import { fallbackProvider } from '../ai';
import { resolveProvider } from '../ai/resolveProvider';
import { SecretManager } from '../ai/secretManager';
import { tutorSession } from '../tutor/tutorSession';
import { TutorViewProvider } from '../ui/tutorViewProvider';

export async function giveHintCommand(
    tutorProvider?: TutorViewProvider,
    secretManager?: SecretManager
): Promise<void> {
    const diagnostic = tutorSession.getCurrentDiagnostic();
    if (!diagnostic) {
        vscode.window.showInformationMessage('CodeMentor: No active diagnostic. Run "CodeMentor: Explain Error" first.');
        return;
    }

    if (!tutorSession.canRequestNextHint()) {
        vscode.window.showInformationMessage('CodeMentor: You have already reached the maximum hint level (Level 3 of 3).');
        return;
    }

    // The level only advances once a hint has actually been produced, so cancel/failure leaves state unchanged.
    const nextLevel = tutorSession.getHintLevel() + 1;
    const previousHint = tutorSession.getPreviousHint();
    const previousResponse = tutorSession.getCurrentResponse();

    if (tutorProvider) {
        tutorProvider.setLoading(`Preparing Hint Level ${nextLevel} of 3...`);
    }

    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `CodeMentor: Unlocking Hint Level ${nextLevel} of 3...`,
            cancellable: true,
        },
        async (_progress, token) => {
            const abortController = new AbortController();
            token.onCancellationRequested(() => abortController.abort());

            const restorePrevious = () => {
                if (tutorProvider && previousResponse) {
                    tutorProvider.updateTutorResponse(previousResponse, diagnostic, tutorSession.getHintLevel());
                }
            };

            const ai = await resolveProvider(secretManager);
            const contextSnippet = tutorSession.getCurrentContextSnippet();
            const request = {
                diagnostic,
                context: contextSnippet,
                mode: 'hint' as const,
                hintLevel: nextLevel,
                previousHint,
            };

            let hintResponse;
            try {
                hintResponse = await ai.explain({ ...request, signal: abortController.signal });
            } catch (err: unknown) {
                if (token.isCancellationRequested) {
                    restorePrevious();
                    return;
                }
                console.error('CodeMentor giveHint error:', err);
                hintResponse = await fallbackProvider.explain(request);
            }

            if (token.isCancellationRequested) {
                restorePrevious();
                return;
            }

            tutorSession.incrementHintLevel();
            tutorSession.updateResponse(hintResponse);

            if (tutorProvider) {
                tutorProvider.updateTutorResponse(hintResponse, diagnostic, nextLevel);
            }
        }
    );
}
