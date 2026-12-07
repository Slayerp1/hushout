/**
 * Adds/removes the hushout hooks in a Claude Code settings.json.
 * Idempotent, preserves all other settings, refuses to touch invalid JSON,
 * and writes a one-time backup next to the file.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
export const MARKER = 'hushout';
const isOurs = (h) => typeof h.command === 'string' && h.command.includes(MARKER) && / hook\b/.test(h.command);
function load(path) {
    if (!existsSync(path))
        return {};
    const text = readFileSync(path, 'utf8');
    if (!text.trim())
        return {};
    try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
            throw new Error('not an object');
        return parsed;
    }
    catch (e) {
        throw new Error(`${path} is not valid JSON (${e.message}); not modifying it.`);
    }
}
/**
 * Write settings. Only install backs up, and only a file that hushout hasn't touched yet, so the backup is always the user's own
 * settings (uninstall used to back up the file it was cleaning, leaving a "backup" that contained hushout's hooks).
 */
function save(path, settings, backupOriginal = false) {
    mkdirSync(dirname(path), { recursive: true });
    const backup = `${path}.hushout-backup`;
    if (backupOriginal && existsSync(path) && !existsSync(backup))
        copyFileSync(path, backup);
    writeFileSync(path, JSON.stringify(settings, null, 2) + '\n', 'utf8');
}
/** Events hushout registers, with the tools each applies to and its timeout in seconds. */
export const EVENTS = {
    PostToolUse: { matcher: '*', timeout: 30 },
    PostToolUseFailure: { matcher: '*', timeout: 30 },
    PreToolUse: { matcher: 'Write|Edit|MultiEdit|NotebookEdit', timeout: 10 },
};
const EVENT_NAMES = Object.keys(EVENTS);
function strip(settings) {
    let removed = 0;
    for (const event of EVENT_NAMES) {
        const groups = settings.hooks?.[event];
        if (!groups)
            continue;
        for (const g of groups) {
            const before = g.hooks?.length ?? 0;
            g.hooks = (g.hooks ?? []).filter((h) => !isOurs(h));
            removed += before - g.hooks.length;
        }
        settings.hooks[event] = groups.filter((g) => (g.hooks?.length ?? 0) > 0);
        if (settings.hooks[event].length === 0)
            delete settings.hooks[event];
    }
    if (settings.hooks && Object.keys(settings.hooks).length === 0)
        delete settings.hooks;
    return removed;
}
export function install(path, command) {
    const settings = load(path);
    const existed = strip(settings) > 0;
    const original = !existed;
    settings.hooks ??= {};
    for (const event of EVENT_NAMES) {
        // Generous timeout: Claude Code discards a timed-out hook's output, which would let the original through.
        const { matcher, timeout } = EVENTS[event];
        (settings.hooks[event] ??= []).push({ matcher, hooks: [{ type: 'command', command, timeout }] });
    }
    save(path, settings, original);
    return existed ? 'updated' : 'installed';
}
export function uninstall(path) {
    if (!existsSync(path))
        return 0;
    const settings = load(path);
    const removed = strip(settings);
    if (removed)
        save(path, settings);
    return removed;
}
