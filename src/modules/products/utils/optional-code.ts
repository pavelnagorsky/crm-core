export function optionalCode(value: string | null | undefined): string | null {
  return value?.trim().toUpperCase() || null;
}
