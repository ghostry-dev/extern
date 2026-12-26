import { attest, expect, test } from "./index.ts";
import * as S from "sury";
import * as Exports from "../src/index.ts";
import { ExternError, initialize } from "../src/index.ts";

/**
 * Every error's `name` is `"@ghostry/extern:<class>"`, so it identifies the
 * error where `instanceof` cannot. Each class is constructed directly, since
 * reaching some of them takes a runtime without `node:async_hooks` or a
 * misbehaving extension.
 */
const errors: ReadonlyArray<readonly [string, ExternError]> = [
  ["InvalidSchemaError", new ExternError.InvalidSchemaError()],
  ["InvalidDataTypeError", new ExternError.InvalidDataTypeError(S.string, [])],
  [
    "IllegalConcurrencyTestingError",
    new ExternError.IllegalConcurrencyTestingError(),
  ],
  ["AsyncScopeUnavailableError", new ExternError.AsyncScopeUnavailableError()],
  [
    "InvalidConfigError",
    new ExternError.InvalidConfigError("scope", "asnyc", ["async", "sync"]),
  ],
  ["DuplicateMockError", new ExternError.DuplicateMockError()],
  ["NotMockedError", new ExternError.NotMockedError("typed", undefined)],
  ["UnmockedBlocksError", new ExternError.UnmockedBlocksError([])],
  ["MockingUnavailableError", new ExternError.MockingUnavailableError()],
  ["ExtensionUnavailableError", new ExternError.ExtensionUnavailableError()],
  [
    "AmbiguousIdentityError",
    new ExternError.AmbiguousIdentityError(["a", "b"]),
  ],
  [
    "CleanupFailedError",
    new ExternError.CleanupFailedError([new Error("teardown")]),
  ],
  ["UnusedMocksError", new ExternError.UnusedMocksError([])],
  ["ExtensionFrameResultError", new ExternError.ExtensionFrameResultError("a")],
  [
    "ExtensionFrameSessionError",
    new ExternError.ExtensionFrameSessionError("a", "number"),
  ],
  ["ExtensionFrameYieldError", new ExternError.ExtensionFrameYieldError("a")],
];

test.each(errors)(
  "%s is named with the package prefix",
  ({ row: [name, error] }) => {
    expect(error).toBeInstanceOf(ExternError);
    expect(error.name).toBe(`@ghostry/extern:${name}`);
    expect(error.constructor.name).toBe(name);
  },
);

test("every subclass in the namespace is covered", () => {
  expect(errors.map(([name]) => name).sort()).toEqual(
    Object.keys(ExternError).sort(),
  );
});

/**
 * The types reject a misspelled `scope`, so only a caller without type checking
 * reaches this.
 */
test("an unknown scope throws InvalidConfigError naming it", () => {
  const error = attest.throws(ExternError.InvalidConfigError, () =>
    // @ts-expect-error `scope` accepts "async" or "sync"; the runtime check is under test
    initialize({ scope: "asnyc" }),
  );

  expect(error.option).toBe("scope");
  expect(error.value).toBe("asnyc");
  expect(error.message).toBe(
    'initialize() does not accept "asnyc" for "scope". Pass "async" or '
      + '"sync", or leave it unset.',
  );
});

/**
 * `String` would print an object as `[object Object]` and a function as its
 * source, and `JSON.stringify` throws on a bigint.
 */
const shown: ReadonlyArray<readonly [unknown, string]> = [
  [{}, "an object"],
  [[], "an array"],
  [() => "async", "a function"],
  [null, "null"],
  [5n, "5n"],
];

test.each(shown)(
  "an unknown value %p is shown as %s",
  ({ row: [value, text] }) => {
    const error = new ExternError.InvalidConfigError("scope", value, ["async"]);
    expect(error.message).toContain(
      `initialize() does not accept ${text} for "scope".`,
    );
  },
);

const unmocked: ReadonlyArray<readonly [ExternError.NotMockedError, string]> = [
  [
    new ExternError.NotMockedError("typed", undefined),
    "A typed block was not mocked.",
  ],
  [
    new ExternError.NotMockedError("validated", "today"),
    'A validated block named "today" was not mocked.',
  ],
  [
    new ExternError.NotMockedError("effect", "track"),
    '`mock.effect.named("track")`',
  ],
  [
    new ExternError.NotMockedError("effect", undefined),
    "`extern.effect.named(name)`",
  ],
];

test.each(unmocked)(
  "NotMockedError says which block it was: %p",
  ({ row: [error, text] }) => {
    expect(error.message).toContain(text);
  },
);

test("no error class is exported outside the namespace", () => {
  const exported = Object.keys(Exports);

  for (const name of Object.keys(ExternError)) {
    expect(exported).not.toContain(name);
  }
});
