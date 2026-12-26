import type { Config } from "../Config.ts";
import type { Context } from "../Context.ts";
import { ExternError } from "../Error.ts";
import type { TypeLambda } from "../Extension.ts";
import { mocking, type Mocker } from "../Mocking.ts";
import type { IdentityMap, Spy } from "../Spy.ts";
import { Violations } from "../Strict.ts";
import { never } from "../Types.ts";
import { isThenable } from "../Util.ts";

export type Testing<$Lambda extends TypeLambda = never> = <$Return>(
  fn: (mocker: Mocker<$Lambda>) => $Return,
) => $Return;

/**
 * What `extern.strict` provides: testing blocks in which every extern block
 * needs a mock.
 */
export interface Strict<$Lambda extends TypeLambda = never> {
  /**
   * Run a supplied function in a testing context, as `extern.testing` does, but
   * require a mock for every extern block that runs.
   *
   * An effect block without a mock throws instead of being skipped, and so does
   * a block whose identity an extension could produce a value for. Each one is
   * also reported when the testing block ends, so code that catches the error
   * can't hide it.
   */
  readonly testing: Testing<$Lambda>;
}

/**
 * Deliberately no `try`/`catch` around the body. A synchronous throw reports at
 * the user's own line on bun — the same property harness works to preserve. The
 * unused-mock check is skipped when the body throws (the throw happens first),
 * which matches the previous `await` path.
 */
export const testing =
  (
    config: Config,
    { strict }: { readonly strict: boolean },
  ): Testing<TypeLambda> =>
  <$Return>(fn: (mocker: Mocker<TypeLambda>) => $Return): $Return => {
    const { mock, spies } = mocking();
    const violations = strict ? new Violations() : undefined;
    const context: Context = {
      spies,
      productions: new Map(),
      ...(violations && { violations }),
    };

    const run = () => config.scope.run(context, () => fn(mock));

    /**
     * Skipped entirely when no extension was configured, so a suite that never
     * wires one up never enters an extension's scope — and can never be subject
     * to whatever constraints that scope imposes on the block it wraps.
     */
    const open = () =>
      config.extensions.all.length === 0
        ? run()
        : config.extensions.scope((produce) => {
            /**
             * Assigned _before_ `scope.run`, so it is already in place by the
             * time any test code — or a producible block reached from it — can
             * read it.
             */
            context.produce = produce;
            return run();
          });

    const result = violations ? violations.observe(open) : open();

    /**
     * Violations first: an unmocked block often stops the code that would have
     * used the other mocks.
     */
    const check = () => {
      violations?.disallow();
      disallowUnusedMocks(spies);
    };

    if (isThenable(result)) {
      return result.then((value) => {
        check();
        return value;
      }) as $Return;
    }

    check();
    return result;
  };

const disallowUnusedMocks = (spyMap: IdentityMap) => {
  const unused: Array<Spy> = [];

  const check = (spy: Spy) => {
    switch (spy.options.unused) {
      case "allow":
        return;
      case undefined:
      case "error":
        if (spy.executions.length === 0) unused.push(spy);
        return;
      default:
        never(spy.options.unused);
    }
  };

  spyMap.effects.forEach(check);
  spyMap.forEach((spies) => spies.forEach(check));

  if (unused.length > 0) {
    throw new ExternError.UnusedMocksError(unused);
  }
};
