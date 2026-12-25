declare module 'node:fs' {
  export function readFileSync(path: URL | string, encoding: 'utf8'): string
  export function readFileSync(path: URL): Uint8Array
  export function existsSync(path: URL): boolean
}
