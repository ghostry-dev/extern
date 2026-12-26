import type { Produce } from "./Extension.ts";
import type { IdentityMap } from "./Spy.ts";
import type { Violations } from "./Strict.ts";
import type { AnyIdentity } from "./Types.ts";

export interface Context {
  readonly spies: IdentityMap;

  /**
   * Present only when the testing block is strict, and what makes it so: every
   * block without a mock then throws and is recorded here.
   */
  readonly violations?: Violations;

  /**
   * Routes to whichever configured extension claims a given identity — set
   * once, synchronously, before this context is ever handed to
   * `config.scope.run`, so it is always present by the time any test code (or a
   * producible block reached from it) can read it. Absent only when no
   * extension was configured at all; present, but claiming nothing, when the
   * configured extensions all decline to produce.
   */
  produce?: Produce;

  /**
   * Per-block production cache, keyed outer by `identity` (a generic helper
   * wrapping `by()` can serve several schemas from one block, so the identity
   * must stay in the key) and inner by `named ?? ""`.
   *
   * Load-bearing, not an optimization. An extension is free to derive a value
   * from state that advances per construction — a seeded stream's ordinal, say
   * — in which case asking it twice for the same identity yields two different
   * values. This cache is what makes reading the same block twice within one
   * test agree.
   */
  readonly productions: Map<AnyIdentity, Map<string, unknown>>;
}
