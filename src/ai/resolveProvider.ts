import * as vscode from 'vscode';
import { AiProvider } from './aiProvider';
import { isExcludedPath } from './excludePatterns';
import { fallbackProvider } from './fallbackProvider';
import { createAiProvider } from './index';
import { SecretManager } from './secretManager';

/**
 * Chooses Gemini when AI is enabled, a key exists and the user consented; otherwise the offline provider.
 * Consent is only requested when a key exists, so users without a key are never prompted.
 */
export async function resolveProvider(secretManager?: SecretManager, filePath?: string | null): Promise<AiProvider> {
    if (!secretManager) {
        return fallbackProvider;
    }

    const config = vscode.workspace.getConfiguration('codementor');
    if (config.get<boolean>('enableAI', true) === false) {
        return fallbackProvider;
    }

    if (filePath && isExcludedPath(filePath, config.get<string[]>('excludePatterns', []))) {
        return fallbackProvider;
    }

    const apiKey = await secretManager.getApiKey();
    if (!apiKey || apiKey.trim().length === 0) {
        return fallbackProvider;
    }

    const hasConsent = await secretManager.requestConsentIfNeeded();
    if (!hasConsent) {
        return fallbackProvider;
    }

    const model = config.get<string>('model');
    return createAiProvider(apiKey, model && model.trim().length > 0 ? model : undefined);
}
