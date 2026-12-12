import * as vscode from 'vscode';
import { SecretManager } from '../ai/secretManager';
import { tutorSession } from '../tutor/tutorSession';
import { TutorViewProvider } from '../ui/tutorViewProvider';
import { requestLesson } from './tutoring';

/** Explains the solution only after an explicit, confirmed request. It never edits the student's file. */
export async function showSolutionCommand(
    tutorProvider?: TutorViewProvider,
    secretManager?: SecretManager,
    skipConfirmation = false
): Promise<void> {
    if (!tutorSession.getCurrentDiagnostic()) {
        vscode.window.showInformationMessage('CodeMentor: No active diagnostic. Run "CodeMentor: Explain Error" first.');
        return;
    }

    if (!skipConfirmation) {
        const choice = await vscode.window.showWarningMessage(
            'Show the solution explanation? Working it out yourself helps you learn more. CodeMentor will not change your code.',
            { modal: true },
            'Show Solution'
        );
        if (choice !== 'Show Solution') {
            return;
        }
    }

    await requestLesson({
        tutorProvider,
        secretManager,
        title: 'CodeMentor: Preparing solution explanation...',
        loadingMessage: 'Preparing the solution explanation...',
        mode: 'solution',
        hintLevel: 3,
        solution: true,
    });
}
