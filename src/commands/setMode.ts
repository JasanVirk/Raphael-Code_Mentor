import { tutorSession, TutorStyle } from '../tutor/tutorSession';
import { TutorViewProvider } from '../ui/tutorViewProvider';
import { renderCurrentLesson } from './tutoring';

export const TUTOR_STYLES: readonly TutorStyle[] = ['hint', 'explain', 'guided'];

/** Sets the style used for the next hint request. Ignores unknown values (the webview is untrusted input). */
export function setModeCommand(tutorProvider: TutorViewProvider | undefined, style: unknown): void {
    if (typeof style !== 'string' || !(TUTOR_STYLES as readonly string[]).includes(style)) {
        return;
    }
    tutorSession.setStyle(style as TutorStyle);
    renderCurrentLesson(tutorProvider);
}
