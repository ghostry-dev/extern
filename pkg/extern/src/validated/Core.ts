import type { Config } from "../Config.ts";
import { ExternError } from "../Error.ts";
import { approximately } from "../Mocking.ts";
import { produce } from "../Production.ts";
import type { Execution } from "../Spy.ts";
import type { StandardSchemaV1 } from "../StandardSchema.ts";
import { notMocked } from "../Strict.ts";
import type { Params } from "../Types.ts";

export const will = async <$Out, $In>(
  config: Config,
  schema: StandardSchemaV1<$Out>,
  params: Params.ForValue<$In>,
  fn: () => Promise<$Out>,
): Promise<$Out> => {
  const context = config.scope.current();

  /**
   * If not in an explicit testing block, run the original function and validate
   * the result.
   */
  if (!context) {
    const result = await schema["~standard"].validate(await fn());
    if (result.issues)
      throw new ExternError.InvalidDataTypeError(schema, result.issues);
    return result.value;
  }

  const spy = context.spies.get(schema)?.find(approximately(params));

  /**
   * No implicit-production branch here, unlike `typed`: a `validated` block's
   * identity is a Standard Schema, which no extension lambda can widen this
   * signature to accept. A `produce()` mock is still reachable through a plain
   * JavaScript caller, so the strategy is still dispatched below.
   */
  if (!spy) throw notMocked(context, will, "validated", params.named);

  const record = (outcome: Execution.Outcome): void => {
    spy.executions.push({ ...params, mode: "validated", outcome });
  };

  const dispatch = async (): Promise<$Out> => {
    switch (spy.strategy.kind) {
      case "passthrough": {
        return fn();
      }
      case "substitute": {
        return spy.strategy.value as $Out;
      }
      case "produce": {
        return produce(
          context,
          schema,
          params.named,
          spy.strategy.using,
        ) as $Out;
      }
    }
  };

  /**
   * `await`ed inside the `try`, not returned from it: a rejected promise
   * returned unawaited would settle after this frame has exited, and the
   * rejection would be recorded as a `"returned"` promise rather than as
   * `"threw"`. See `typed/Core.ts` for why both paths record.
   */
  try {
    const value = await dispatch();
    record({ kind: "returned", value });
    return value;
  } catch (error) {
    record({ kind: "threw", error });
    throw error;
  }
};
