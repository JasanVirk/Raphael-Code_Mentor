import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import { diagnosticParser } from './diagnosticParser';
import { CompilationResult, ExecutionResult, JavaEnvironment } from './types';

const execFileAsync = promisify(execFile);

export class JavaRunner {
    private cachedEnvironment: JavaEnvironment | null = null;
    public readonly defaultRuntimeTimeoutMs = 10000; // 10 seconds per plan

    /**
     * Verifies that java and javac are available in PATH and caches the result.
     */
    public async checkEnvironment(forceRefresh = false): Promise<JavaEnvironment> {
        if (this.cachedEnvironment && !forceRefresh) {
            return this.cachedEnvironment;
        }

        let isJavaAvailable = false;
        let isJavacAvailable = false;
        let javaVersion: string | undefined;
        let javacVersion: string | undefined;
        let error: string | undefined;

        try {
            const { stdout, stderr } = await execFileAsync('java', ['-version'], { timeout: 5000 });
            isJavaAvailable = true;
            const output = stdout || stderr;
            const versionMatch = output.match(/version\s+"([^"]+)"/i);
            javaVersion = versionMatch ? versionMatch[1] : output.split('\n')[0].trim();
        } catch (e: unknown) {
            isJavaAvailable = false;
            error = e instanceof Error ? e.message : String(e);
        }

        try {
            const { stdout, stderr } = await execFileAsync('javac', ['-version'], { timeout: 5000 });
            isJavacAvailable = true;
            const output = stdout || stderr;
            javacVersion = output.trim();
        } catch (e: unknown) {
            isJavacAvailable = false;
            if (!error) {
                error = e instanceof Error ? e.message : String(e);
            }
        }

        if (!isJavaAvailable || !isJavacAvailable) {
            error = 'Java/JDK could not be found. Install a JDK and make sure java and javac are available in PATH.';
        }

        this.cachedEnvironment = {
            isJavaAvailable,
            isJavacAvailable,
            javaVersion,
            javacVersion,
            error,
        };

        return this.cachedEnvironment;
    }

    /**
     * Finds the top-level class in the source file that declares `public static void main(String[] ...)`
     * and has a compiled .class file in tempDir. Prefers the class named after the file.
     */
    public async findMainClassName(sourceFile: string, tempDir: string): Promise<string | null> {
        try {
            const content = await fs.promises.readFile(sourceFile, 'utf-8');
            const candidates = this.findClassesWithMain(content).filter((cls) =>
                fs.existsSync(path.join(tempDir, `${cls}.class`))
            );
            if (candidates.length === 0) {
                return null;
            }
            const baseName = path.basename(sourceFile, '.java');
            return candidates.includes(baseName) ? baseName : candidates[0];
        } catch {
            // Ignore inspection errors and return null
        }

        return null;
    }

    /**
     * Returns names of top-level types whose own body (not nested types) declares a static main method.
     */
    public findClassesWithMain(source: string): string[] {
        const text = this.stripCommentsAndLiterals(source);
        const result: string[] = [];
        const declRegex = /\b(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/y;

        let depth = 0;
        let pending: string | null = null;
        let current: string | null = null;
        let ownBody = '';

        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (depth === 0 && /[cier]/.test(ch) && (i === 0 || /[^\w$]/.test(text[i - 1]))) {
                declRegex.lastIndex = i;
                const m = declRegex.exec(text);
                if (m) {
                    pending = m[1];
                    i += m[0].length - 1;
                    continue;
                }
            }
            if (ch === '{') {
                depth++;
                if (depth === 1 && pending) {
                    current = pending;
                    pending = null;
                    ownBody = '';
                    continue;
                }
            } else if (ch === '}') {
                depth--;
                if (depth === 0 && current) {
                    if (/\bstatic\s+void\s+main\s*\(\s*(?:final\s+)?String\s*(?:\[\s*\]|\.\.\.)\s*\w+\s*\)|\bstatic\s+void\s+main\s*\(\s*(?:final\s+)?String\s+\w+\s*\[\s*\]\s*\)/.test(ownBody)) {
                        result.push(current);
                    }
                    current = null;
                }
                if (depth < 0) {
                    depth = 0;
                }
                continue;
            }
            if (depth === 1 && current) {
                ownBody += ch;
            }
        }
        return result;
    }

    /**
     * Blanks out comments, string/char literals and text blocks while preserving length.
     */
    private stripCommentsAndLiterals(src: string): string {
        const out: string[] = [];
        let i = 0;
        const blank = (c: string) => (c === '\n' || c === '\r' ? c : ' ');
        while (i < src.length) {
            const two = src.substr(i, 2);
            const three = src.substr(i, 3);
            if (two === '//') {
                while (i < src.length && src[i] !== '\n') {
                    out.push(' ');
                    i++;
                }
            } else if (two === '/*') {
                out.push(' ', ' ');
                i += 2;
                while (i < src.length && src.substr(i, 2) !== '*/') {
                    out.push(blank(src[i]));
                    i++;
                }
                if (i < src.length) {
                    out.push(' ', ' ');
                    i += 2;
                }
            } else if (three === '"""') {
                out.push(' ', ' ', ' ');
                i += 3;
                while (i < src.length && src.substr(i, 3) !== '"""') {
                    out.push(blank(src[i]));
                    i++;
                }
                if (i < src.length) {
                    out.push(' ', ' ', ' ');
                    i += 3;
                }
            } else if (src[i] === '"' || src[i] === "'") {
                const quote = src[i];
                out.push(' ');
                i++;
                while (i < src.length && src[i] !== quote && src[i] !== '\n') {
                    if (src[i] === '\\') {
                        out.push(' ');
                        i++;
                    }
                    if (i < src.length) {
                        out.push(blank(src[i]));
                        i++;
                    }
                }
                if (i < src.length && src[i] === quote) {
                    out.push(' ');
                    i++;
                }
            } else {
                out.push(src[i]);
                i++;
            }
        }
        return out.join('');
    }

    /**
     * Compiles a Java file to a sandboxed temporary directory to prevent polluting user project with .class files.
     * Uses cwd set to file directory to avoid Windows encoding issues with non-ASCII path characters.
     */
    public async compile(filePath: string, signal?: AbortSignal): Promise<CompilationResult> {
        const env = await this.checkEnvironment();
        if (!env.isJavacAvailable) {
            return {
                success: false,
                output: env.error || 'JDK compiler (javac) is not available.',
                diagnostics: [
                    {
                        kind: 'compile',
                        file: filePath,
                        line: 1,
                        message: env.error || 'JDK compiler (javac) is not available.',
                        severity: 'error',
                    },
                ],
            };
        }

        // Create temporary compilation directory
        const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'codementor-compile-'));
        const fileDir = path.dirname(filePath);
        const fileName = path.basename(filePath);

        try {
            const args = ['-Xlint:all', '-d', tempDir, fileName];
            const { stdout, stderr } = await execFileAsync('javac', args, {
                cwd: fileDir,
                timeout: 15000,
                signal,
            });

            // Successful compiles can still emit -Xlint warnings on stderr.
            const warningOutput = `${stdout || ''}\n${stderr || ''}`.trim();
            return {
                success: true,
                output: warningOutput,
                tempDir,
                diagnostics: diagnosticParser.parseCompilerOutput(warningOutput, filePath),
            };
        } catch (err: unknown) {
            // javac returns non-zero exit code when compilation fails with errors
            const execError = err as { stdout?: string; stderr?: string; message?: string };
            const combinedOutput = `${execError.stdout || ''}\n${execError.stderr || ''}`.trim();
            const diagnostics = diagnosticParser.parseCompilerOutput(combinedOutput, filePath);
            const output = combinedOutput || execError.message || 'Compilation failed.';

            // If javac failed but we could not parse any error, surface the raw output instead of hiding the failure.
            if (!diagnostics.some((d) => d.severity === 'error')) {
                diagnostics.unshift({
                    kind: 'compile',
                    file: filePath,
                    line: 1,
                    message: output.split(/\r?\n/).find((l) => l.trim().length > 0) || 'Compilation failed.',
                    severity: 'error',
                });
            }

            return {
                success: false,
                output,
                tempDir,
                diagnostics,
            };
        }
    }

    /**
     * Cleans up a temporary compilation directory.
     */
    public async cleanupTempDir(tempDir?: string): Promise<void> {
        if (tempDir && fs.existsSync(tempDir)) {
            try {
                await fs.promises.rm(tempDir, { recursive: true, force: true });
            } catch {
                // Ignore cleanup errors
            }
        }
    }

    /**
     * Executes a compiled Java class with safety timeout, cancellation support, and output limit.
     */
    public async execute(
        className: string,
        classDir: string,
        timeoutMs: number = this.defaultRuntimeTimeoutMs,
        fallbackFile?: string,
        signal?: AbortSignal
    ): Promise<ExecutionResult> {
        const env = await this.checkEnvironment();
        if (!env.isJavaAvailable) {
            return {
                success: false,
                stdout: '',
                stderr: env.error || 'Java runtime is not available.',
                exitCode: 1,
                timedOut: false,
                diagnostics: [],
            };
        }

        try {
            const pending = execFileAsync('java', ['-cp', '.', className], {
                cwd: classDir,
                timeout: timeoutMs,
                maxBuffer: 1024 * 1024, // 1MB output limit
                signal,
            });
            // No interactive stdin: close it so Scanner(System.in) sees EOF instead of hanging until the timeout.
            pending.child.stdin?.on('error', () => undefined);
            pending.child.stdin?.end();
            const { stdout, stderr } = await pending;

            return {
                success: true,
                stdout,
                stderr,
                exitCode: 0,
                timedOut: false,
                diagnostics: [],
            };
        } catch (err: unknown) {
            const execError = err as {
                killed?: boolean;
                code?: number | string;
                stdout?: string;
                stderr?: string;
                message?: string;
                name?: string;
            };

            const outputLimitExceeded = execError.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
            const aborted = execError.name === 'AbortError' || execError.code === 'ABORT_ERR';
            const timedOut =
                !outputLimitExceeded &&
                !aborted &&
                Boolean(execError.killed || (execError.message && execError.message.includes('timed out')));
            const stderr = execError.stderr || '';
            const stdout = execError.stdout || '';

            let diagnostics = diagnosticParser.parseRuntimeOutput(stderr, fallbackFile);

            if (timedOut) {
                diagnostics = [
                    {
                        kind: 'runtime',
                        file: fallbackFile || className,
                        line: 1,
                        message: 'Execution timed out. The program may contain an infinite loop or took too long to complete.',
                        exceptionType: 'TimeoutException',
                        severity: 'error',
                    },
                ];
            }

            if (outputLimitExceeded && diagnostics.length === 0) {
                diagnostics = [
                    {
                        kind: 'runtime',
                        file: fallbackFile || className,
                        line: 1,
                        message: 'Program output exceeded the 1MB limit and was stopped. Check for a loop that prints forever.',
                        exceptionType: 'OutputLimitExceeded',
                        severity: 'error',
                    },
                ];
            }

            return {
                success: false,
                stdout,
                stderr: stderr || execError.message || '',
                exitCode: typeof execError.code === 'number' ? execError.code : 1,
                timedOut,
                outputLimitExceeded,
                diagnostics,
            };
        }
    }
}

export const javaRunner = new JavaRunner();
