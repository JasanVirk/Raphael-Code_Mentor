/**
 * Converts a simple glob (**, *, ?) to a RegExp that matches a full, slash-normalized path.
 */
export function globToRegExp(glob: string): RegExp {
    let re = '';
    for (let i = 0; i < glob.length; i++) {
        const c = glob[i];
        if (c === '*') {
            if (glob[i + 1] === '*') {
                // "**/" matches any number of directories (including none)
                if (glob[i + 2] === '/') {
                    re += '(?:.*/)?';
                    i += 2;
                } else {
                    re += '.*';
                    i += 1;
                }
            } else {
                re += '[^/]*';
            }
        } else if (c === '?') {
            re += '[^/]';
        } else {
            re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
        }
    }
    return new RegExp(`^${re}$`, 'i');
}

/**
 * True when the file path matches any exclusion glob. Patterns without a slash match the file name anywhere.
 */
export function isExcludedPath(filePath: string, patterns: string[] | undefined): boolean {
    if (!patterns || patterns.length === 0 || !filePath) {
        return false;
    }
    const normalized = filePath.replace(/\\/g, '/');
    return patterns.some((raw) => {
        const pattern = String(raw).trim().replace(/\\/g, '/');
        if (!pattern) {
            return false;
        }
        const effective = pattern.includes('/') ? pattern : `**/${pattern}`;
        return globToRegExp(effective).test(normalized) || globToRegExp(effective.startsWith('**/') ? effective : `**/${effective}`).test(normalized);
    });
}
