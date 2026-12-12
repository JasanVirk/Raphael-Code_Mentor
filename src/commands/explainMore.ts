import * as vscode from 'vscode';
import { SecretManager } from '../ai/secretManager';
import { tutorSession } from '../tutor/tutorSession';
import { TutorViewProvider } from '../ui/tutorViewProvider';
import { requestLesson } from './tutoring';

/** Gives a fuller explanation at the current hint level without unlocking the next hint. */
export async function explainMoreCommand(
    tutorProvider?: TutorViewProvider,
    secretManager?: SecretManager
): Promise<void> {
    if (!tutorSession.getCurrentDiagnostic()) {
        vscode.window.showInformationMessage('CodeMentor: No active diagnostic. Run "CodeMentor: Explain Error" first.');
        return;
    }
    await requestLesson({
        tutorProvider,
        secretManager,
        title: 'CodeMentor: Explaining in more detail...',
        loadingMessage: 'Preparing a more detailed explanation...',
        mode: 'explain',
        hintLevel: tutorSession.getHintLevel(),
    });
}
