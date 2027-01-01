import type { LockfilePackage, PyodideAPI } from "pyodide";

export interface ArchiveCompilerOptions {
  readonly installPrefix: string;
  readonly omitDevelopmentFiles?: boolean;
  readonly omitExtensions?: readonly string[];
  readonly extraFiles?: Readonly<Record<string, Uint8Array>>;
}

export interface ArchiveCompiler {
  readonly runtime: PyodideAPI;
  compile(source: Uint8Array, options: ArchiveCompilerOptions): Uint8Array;
}

export function resolvePyodidePackages(
  packages: Readonly<Record<string, { readonly depends: readonly string[] }>>,
  roots: readonly string[],
): string[];

export function localWheelName(pyprojectPath: string): Promise<string>;

export function createArchiveCompiler(): Promise<ArchiveCompiler>;

export function writeBundle(options: {
  readonly outDir: string;
  readonly lockInfo: object;
  readonly stdlib: Uint8Array;
  readonly packages: readonly {
    readonly entry: Pick<LockfilePackage, "name" | "file_name">;
    readonly bytes: Uint8Array;
  }[];
}): Promise<string>;

export function buildPyodideBundle(projectRoot: string): Promise<string>;
