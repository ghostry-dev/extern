import type { Context } from "./Context.ts";
import { ExternError } from "./Error.ts";
import type { Mode } from "./Types.ts";
import { callerStack, isThenable } from "./Util.ts";

/**
 * The unmocked blocks that ran during one strict testing block.
 *
 * Recorded as well as thrown, because the code under test may catch the throw:
 * a retry loop or a job queue would otherwise hide it.
 */
export class Violations {
  /**
   * Keyed by message and stack, so that a block run in a loop is one entry with
   * a count. A long-running testing block can then neither grow this without
   * bound nor bury the distinct entries in the report.
   */
  private readonly entries = new Map<
    string,
    {
      -readonly [
        $K in keyof ExternError.UnmockedBlock
      ]: ExternError.UnmockedBlock[$K];
    }
  >();

  public readonly record = (
    error: ExternError.NotMockedError,
    stack: string,
  ): void => {
    const key = `${error.message}\n${stack}`;
    const existing = this.entries.get(key);

    if (existing) existing.count++;
    else this.entries.set(key, { error, stack, count: 1 });
  };

  /**
   * Run `block`, logging what was recorded if it fails.
   *
   * Logged rather than thrown so the block's own error reaches the reporter
   * untouched, but not dropped: a swallowed violation is often what caused that
   * error.
   *
   * Never a `catch` that rethrows, which bun would report at the rethrow
   * instead of the user's own line. A `finally` can't see the error, so for a
   * synchronous block the log also lists a violation that is itself what failed
   * it.
   */
  public readonly observe = <$Return>(block: () => $Return): $Return => {
    let result: $Return;
    let returned = false;

    try {
      result = block();
      returned = true;
    } finally {
      if (!returned) this.log();
    }

    /** Observed on the side: the caller gets the original rejection. */
    if (isThenable(result)) result.then(undefined, this.log);

    return result;
  };

  public readonly disallow = (): void => {
    if (this.entries.size > 0)
      throw new ExternError.UnmockedBlocksError([...this.entries.values()]);
  };

  /** `thrown`, when known, is left out: the reporter already shows it. */
  private readonly log = (thrown?: unknown): void => {
    const hidden = [...this.entries.values()].filter(
      ({ error }) => error !== thrown,
    );

    if (hidden.length > 0)
      console.error(new ExternError.UnmockedBlocksError(hidden));
  };
}

/**
 * Build the error for a block that has no mock, recording it when the testing
 * block is strict.
 *
 * `block` is the function the reported stack starts below, which keeps extern's
 * own frames from using up the engine's frame limit.
 */
export const notMocked = (
  context: Context,
  block: Function,
  mode: Mode,
  named: string | undefined,
): ExternError.NotMockedError => {
  const error = new ExternError.NotMockedError(mode, named);
  context.violations?.record(error, callerStack(block));
  return error;
};
