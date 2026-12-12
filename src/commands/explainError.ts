import * as vscode from 'vscode';
import { fallbackProvider } from '../ai';
import { resolveProvider } from '../ai/resolveProvider';
import { SecretManager } from '../ai/secretManager';
import { contextBuilder } from '../context/contextBuilder';
import { DiagnosticService } from '../java/diagnosticService';
import { javaRunner } from '../java/javaRunner';
import { JavaDiagnostic } from '../java/types';
import { tutorSession } from '../tutor/tutorSession';
import { TutorViewProvider } from '../ui/tutorViewProvider';

let activeCts: vscode.CancellationTokenSource | null = null;
let activeSequence = 0;

/** The first error is the root cause; later errors are often cascades. Warnings are never primary. */
export function pickPrimaryDiagnostic(diagnostics: JavaDiagnostic[]): JavaDiagnostic | undefined {
    return diagnostics.find((d) => d.severity === 'error');
}

export async function explainErrorCommand(
    tutorProvider?: TutorViewProvider,
    diagnosticService?: DiagnosticService,
    secretManager?: SecretManager,
    targetEditor?: vscode.TextEditor
): Promise<void> {
    const editor = targetEditor || vscode.window.activeTextEditor;
    if (!editor) {
        vscode.window.showInformationMessage('CodeMentor: Please open a Java file to analyze.');
        return;
    }

    if (!editor.document.fileName.endsWith('.java')) {
        vscode.window.showWarningMessage('CodeMentor: Currently only Java files (.java) are supported.');
        return;
    }

    // Edge case: empty Java file
    if (editor.document.getText().trim().length === 0) {
        const emptyMsg = 'This Java file is empty. Write a class or method to get started.';
        if (tutorProvider) {
            tutorProvider.showError(emptyMsg);
        }
        vscode.window.showInformationMessage(`CodeMentor: ${emptyMsg}`);
        return;
    }

    // Save document if dirty to ensure javac compiles the latest code
    if (editor.document.isDirty) {
        await editor.document.save();
    }

    const documentVersion = editor.document.version;
    const documentUri = editor.document.uri;

    // Cancellation: Abort previous running analysis if any
    if (activeCts) {
        activeCts.cancel();
        activeCts.dispose();
    }
    activeCts = new vscode.CancellationTokenSource();
    const currentCts = activeCts;
    const currentSeq = ++activeSequence;

    const abortController = new AbortController();
    currentCts.token.onCancellationRequested(() => {
        abortController.abort();
    });

    const isStale = () => currentCts.token.isCancellationRequested || currentSeq !== activeSequence;

    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: 'CodeMentor: Analyzing Java file...',
            cancellable: true,
        },
        async (progress, token) => {
            token.onCancellationRequested(() => {
                currentCts.cancel();
                abortController.abort();
            });

            /**
             * Shows a diagnostic in the editor and generates the tutoring lesson (AI, or offline fallback on failure).
             */
            const presentDiagnostic = async (
                primary: JavaDiagnostic,
                allDiagnostics: JavaDiagnostic[],
                label: string
            ): Promise<void> => {
                if (diagnosticService) {
                    diagnosticService.setDiagnostics(editor.document, allDiagnostics);
                }

                const targetLine = Math.max(0, primary.line - 1);
                const range = new vscode.Range(targetLine, 0, targetLine, 0);
                editor.revealRange(range, vscode.TextEditorRevealType.InCenter);

                const fileContent = editor.document.getText();
                const selection = editor.selection.isEmpty ? undefined : editor.document.getText(editor.selection);
                const codeContext = contextBuilder.buildContext(fileContent, primary, selection);

                progress.report({ message: 'Generating tutoring explanation...' });
                if (tutorProvider) {
                    tutorProvider.setLoading('Generating personalized tutoring explanation...');
                }

                const ai = await resolveProvider(secretManager, editor.document.fileName);
                const request = {
                    diagnostic: primary,
                    context: codeContext.sourceCodeSnippet,
                    mode: 'explain' as const,
                    hintLevel: 1,
                    userSelection: selection,
                };

                let tutorResponse;
                try {
                    tutorResponse = await ai.explain({ ...request, signal: abortController.signal });
                } catch (err: unknown) {
                    if (isStale()) {
                        return;
                    }
                    console.error(`CodeMentor ${label} explanation failed:`, err);
                    tutorResponse = await fallbackProvider.explain(request);
                }

                if (isStale()) {
                    return;
                }

                tutorSession.startSession(editor.document.fileName, primary, tutorResponse, codeContext.sourceCodeSnippet);
                if (tutorProvider) {
                    tutorProvider.updateTutorResponse(tutorResponse, primary, 1, tutorSession.getStyle(), false);
                }
                vscode.window.showInformationMessage(
                    `CodeMentor: Detected ${label} error on line ${primary.line}: ${primary.message}`
                );
            };

            // Notify UI of loading state
            if (tutorProvider) {
                tutorProvider.setLoading('Analyzing your Java code with compiler and runtime checks...');
            }

            // Step 1: Check Java environment
            progress.report({ message: 'Verifying Java environment...' });
            const env = await javaRunner.checkEnvironment();

            if (isStale()) {
                return;
            }

            if (!env.isJavacAvailable || !env.isJavaAvailable) {
                const errorMsg = 'Java/JDK could not be found. Please ensure both java and javac are available in PATH.';
                if (tutorProvider) {
                    tutorProvider.showError(errorMsg);
                }
                vscode.window.showErrorMessage(`CodeMentor: ${errorMsg}`);
                return;
            }

            // Step 2: Compile Java file in sandboxed temporary directory
            progress.report({ message: 'Compiling with javac...' });
            const compileResult = await javaRunner.compile(editor.document.fileName, abortController.signal);

            if (isStale()) {
                await javaRunner.cleanupTempDir(compileResult.tempDir);
                return;
            }

            // Check if document was modified while compilation was executing
            if (editor.document.version !== documentVersion) {
                await javaRunner.cleanupTempDir(compileResult.tempDir);
                if (tutorProvider) {
                    tutorProvider.setLoading('Code modified. Click Try Again to re-analyze.');
                }
                return;
            }

            // Compilation failed: report diagnostics and generate a tutoring lesson for the first error
            if (!compileResult.success) {
                await javaRunner.cleanupTempDir(compileResult.tempDir);
                const primary = pickPrimaryDiagnostic(compileResult.diagnostics);
                if (!primary) {
                    const msg = `Compilation failed: ${compileResult.output || 'unknown error'}`;
                    if (tutorProvider) {
                        tutorProvider.showError(msg);
                    }
                    vscode.window.showErrorMessage(`CodeMentor: ${msg}`);
                    return;
                }
                await presentDiagnostic(primary, compileResult.diagnostics, 'compilation');
                return;
            }

            // Step 3: Compilation succeeded; run only if the file has a main method
            const warnings = compileResult.diagnostics;
            try {
                progress.report({ message: 'Checking for main method...' });
                const mainClassName = compileResult.tempDir
                    ? await javaRunner.findMainClassName(editor.document.fileName, compileResult.tempDir)
                    : null;

                if (!mainClassName) {
                    publishCleanOrWarnings(diagnosticService, editor.document, documentUri, warnings);
                    tutorSession.reset();
                    if (tutorProvider) {
                        tutorProvider.showSuccess('Compiled successfully! (Note: No main method found to execute as a program).');
                    }
                    vscode.window.showInformationMessage('CodeMentor: Program compiled successfully with no errors!');
                    return;
                }

                progress.report({ message: `Executing ${mainClassName}...` });
                if (tutorProvider) {
                    tutorProvider.setLoading('Executing Java program to check for runtime issues...');
                }

                const execResult = await javaRunner.execute(
                    mainClassName,
                    compileResult.tempDir as string,
                    javaRunner.defaultRuntimeTimeoutMs,
                    editor.document.fileName,
                    abortController.signal
                );

                if (isStale()) {
                    return;
                }

                const runtimePrimary = pickPrimaryDiagnostic(execResult.diagnostics);
                if (!execResult.success && runtimePrimary) {
                    await presentDiagnostic(runtimePrimary, [...warnings, ...execResult.diagnostics], 'runtime');
                    return;
                }
            } finally {
                await javaRunner.cleanupTempDir(compileResult.tempDir);
            }

            // Step 4: No compiler or runtime errors detected -> Success state
            publishCleanOrWarnings(diagnosticService, editor.document, documentUri, warnings);
            tutorSession.reset();

            if (tutorProvider) {
                tutorProvider.showSuccess('No errors found! Your Java program compiled and executed cleanly.');
            }

            vscode.window.showInformationMessage('CodeMentor: Program compiled and ran successfully with no errors!');
        }
    );
}

function publishCleanOrWarnings(
    diagnosticService: DiagnosticService | undefined,
    document: vscode.TextDocument,
    uri: vscode.Uri,
    warnings: JavaDiagnostic[]
): void {
    if (!diagnosticService) {
        return;
    }
    if (warnings.length > 0) {
        diagnosticService.setDiagnostics(document, warnings);
    } else {
        diagnosticService.clearDiagnostics(uri);
    }
}
