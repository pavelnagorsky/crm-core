/** A read tool runs on any connection; a write tool only on a WRITE connection. */
export enum ToolKind {
  READ = 'read',
  WRITE = 'write',
}
