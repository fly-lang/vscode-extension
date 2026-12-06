import * as fs     from 'fs';
import * as os     from 'os';
import * as path   from 'path';
import * as vscode from 'vscode';
import { fallbackLibDir } from '../core/toolchain';

/**
 * The manifest file names the driver accepts, in the order it tries them
 * (`Manifest.fly` is what `fly init` writes; the lowercase spelling is a
 * fallback). On Linux the case matters, so both are checked explicitly.
 */
export const MANIFEST_NAMES = ['Manifest.fly', 'manifest.fly'];

/** Glob selecting a project manifest, for DocumentSelector patterns. */
export const MANIFEST_GLOB = '**/{Manifest,manifest}.fly';

/** True when this document is a project manifest (by file name). */
export function isManifest(document: vscode.TextDocument): boolean {
    return MANIFEST_NAMES.includes(path.basename(document.uri.fsPath));
}

/**
 * Resolve the `fly` binary. There is no separate package-manager binary any
 * more: the compiler IS the package manager (`fly build`, `fly run`, …), so
 * this is just `fly.compilerPath`.
 */
export function resolveFlyPath(): string {
    const cfg      = vscode.workspace.getConfiguration('fly');
    const explicit = cfg.get<string>('compilerPath', '').trim();
    if (explicit) return explicit;
    return os.platform() === 'win32' ? 'fly.exe' : 'fly';
}

/** True when `p` is an existing directory. */
export function isDirectory(p: string): boolean {
    try {
        return fs.statSync(p).isDirectory();
    } catch {
        return false;
    }
}

/**
 * The lib/ to hand to `program` (fly or fly-lsp): `fly.libPath`, only when the
 * program has no lib/ of its own (`<dir>/lib`, then `<dir>/../lib`).
 */
export function libDirFor(program: string): string | undefined {
    const libPath = vscode.workspace.getConfiguration('fly').get<string>('libPath', '');
    return fallbackLibDir(program, libPath, isDirectory);
}

/**
 * Arguments that give a direct compile (`fly --entry …`) the lib/ of
 * `fly.libPath`: `--runtime-lib-dir`, which fly also reads the std headers
 * from when it has no lib/ of its own. Empty when fly has its own.
 */
export function compilerLibArgs(): string[] {
    const lib = libDirFor(resolveFlyPath());
    return lib === undefined ? [] : ['--runtime-lib-dir', lib];
}

/**
 * The environment of a project command (`fly build`, `run`, `test`): `fly
 * build` hands `FLYLANG_LIB` to every compile it runs as `--runtime-lib-dir`.
 * Undefined when fly has its own lib/.
 */
export function projectLibEnv(): { [key: string]: string } | undefined {
    const lib = libDirFor(resolveFlyPath());
    return lib === undefined ? undefined : { FLYLANG_LIB: lib };
}

/**
 * Walk up from startDir looking for a manifest.
 * Returns the directory containing it, or undefined.
 *
 * The driver itself only looks in the CURRENT directory, so every command is
 * run with a `cd` into the directory found here.
 */
export function findManifestDir(startDir: string): string | undefined {
    let dir = startDir;
    for (;;) {
        for (const name of MANIFEST_NAMES) {
            if (fs.existsSync(path.join(dir, name))) return dir;
        }
        const parent = path.dirname(dir);
        if (parent === dir) return undefined;   // reached the filesystem root
        dir = parent;
    }
}

/** The text of the manifest in `dir`, or "" when it cannot be read. */
export function readManifest(dir: string): string {
    for (const name of MANIFEST_NAMES) {
        try {
            return fs.readFileSync(path.join(dir, name), 'utf8');
        } catch {
            // try the next spelling
        }
    }
    return '';
}

/** Best-effort project root: manifest dir above the active file > workspace root. */
export function resolveManifestDir(): string | undefined {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
        const found = findManifestDir(path.dirname(editor.document.uri.fsPath));
        if (found) return found;
    }
    const folders = vscode.workspace.workspaceFolders;
    if (folders && folders.length > 0) {
        const found = findManifestDir(folders[0].uri.fsPath);
        if (found) return found;
    }
    return undefined;
}
