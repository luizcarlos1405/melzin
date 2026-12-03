// htmlboard ships JavaScript without types; the tests compare Melzin's reading of HTML designs with its own.
declare module 'htmlboard' {
  export function loadDesignsManifest(baseDir: string, rootDir?: string): unknown
  export function inferCategory(file: string, width?: number, height?: number): string | null
  export function parseDesignMeta(html: string): unknown
  export function componentPreview(designsDir: string, file: string): string | null
  export function startServer(options: { dir: string; root?: string; port?: number; open?: boolean; watch?: boolean; quiet?: boolean }): Promise<{ url: string; close(): Promise<void> }>
}
