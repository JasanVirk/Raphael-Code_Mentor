import * as vscode from 'vscode';
import { SecretManager } from '../ai/secretManager';
import { tutorSession } from '../tutor/tutorSession';
import { TutorViewProvider } from '../ui/tutorViewProvider';
import { requestLesson } from './tutoring';

export async function giveHintCommand(
    tutorProvider?: TutorViewProvider,
    secretManager?: SecretManager
): Promise<void> {
    if (!tutorSession.getCurrentDiagnostic()) {
        vscode.window.showInformationMessage('CodeMentor: No active diagnostic. Run "CodeMentor: Explain Error" first.');
        return;
    }

    if (!tutorSession.canRequestNextHint()) {
        vscode.window.showInformationMessage('CodeMentor: You have already reached the maximum hint level (Level 3 of 3).');
        return;
    }

    // The level only advances once a hint has actually been produced, so cancel/failure leaves state unchanged.
    const nextLevel = tutorSession.getHintLevel() + 1;
    await requestLesson({
        tutorProvider,
        secretManager,
        title: `CodeMentor: Unlocking Hint Level ${nextLevel} of 3...`,
        loadingMessage: `Preparing Hint Level ${nextLevel} of 3...`,
        mode: tutorSession.getStyle(),
        hintLevel: nextLevel,
        advanceLevel: true,
    });
}
