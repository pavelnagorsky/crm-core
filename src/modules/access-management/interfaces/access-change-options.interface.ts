export interface AccessChangeOptions {
  /** Users whose own access changed; filled by the operation, read after the commit. */
  affectedUserIds?: string[];
  /** The change affects everyone with access to the brand (policy change). */
  invalidateBrand?: boolean;
}
