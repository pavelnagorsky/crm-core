/**
 * A kind of domain event: a fact in the past tense, `<module>.<fact>`. Declared in the module the fact belongs
 * to; subscribers import only this declaration. `version` grows with an incompatible change of `TData`.
 */
export interface DomainEventType<TData> {
  readonly type: string;
  readonly version: number;
  /** Carries `TData` for the compiler only. */
  readonly __data?: TData;
}

export type DomainEventData<E> = E extends DomainEventType<infer D> ? D : never;
