import { createHash } from 'node:crypto';

/** Numbers that depend only on the words they are made from: the same salon and day always give the same day. */
export class Random {
  private state: number;

  constructor(...seed: (string | number)[]) {
    this.state = createHash('sha256').update(seed.join('|')).digest().readUInt32LE(0);
  }

  /** mulberry32, [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }

  weighted<T>(rows: readonly (readonly [T, number])[]): T {
    let left = this.next() * rows.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [value, weight] of rows) if ((left -= weight) < 0) return value;
    return rows[rows.length - 1][0];
  }
}

/** A key that stays the same between runs and computers, in the form of a UUID. */
export function stableKey(...parts: (string | number)[]): string {
  const hex = createHash('sha256').update(parts.join('|')).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
