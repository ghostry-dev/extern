import { attest, describe, expect, it, spyOn } from "../index.ts";
import * as S from "sury";
import { ExternError, initialize } from "../../src/index.ts";
import { isThenable } from "../../src/Util.ts";
import { boxed, boxedExtension } from "../fixtures/extension.ts";

const unreachable = (): never => {
  throw new Error("the original function must not run");
};

/** Stands in for code under test that hides the error a block threw. */
const swallow = (fn: () => unknown): void => {
  try {
    fn();
  } catch {}
};

/** What `run` logs to `console.error`, kept out of the test output. */
const logged = async (run: () => unknown): Promise<unknown[]> => {
  const spy = spyOn(console, "error").mockImplementation(() => {});

  try {
    await run();
    return spy.mock.calls.map(([first]) => first);
  } finally {
    spy.mockRestore();
  }
};

describe("`extern.strict.testing`", () => {
  const extern = initialize({ extensions: [boxedExtension()] });

  const Id = extern.T<number>();
  const Boxed = boxed<string>("a");

  const typed = () => extern.typed.by(Id).will((): number => unreachable());
  const claimed = () =>
    extern.typed.by(Boxed).will((): string => unreachable());
  const validated = () =>
    extern.validated
      .by(S.string)
      .named("v")
      .will(async (): Promise<string> => unreachable());
  const effect = () => extern.effect.named("e").will((): void => unreachable());
  const unnamed = () => extern.effect.will((): void => unreachable());

  describe("a block without a mock", () => {
    const blocks = [
      ["typed", undefined, typed],
      ["typed", undefined, claimed],
      ["effect", "e", effect],
      ["effect", undefined, unnamed],
    ] as const;

    it.each(blocks)(
      "throws from a %s block named %p",
      async ({ row: [mode, named, block] }) => {
        await logged(() => {
          const error = attest.throws(ExternError.NotMockedError, () =>
            extern.strict.testing(() => block()),
          );

          expect(error.mode).toBe(mode);
          expect(error.named).toBe(named);
        });
      },
    );

    it("rejects from a validated block", async () => {
      const error = await extern.strict
        .testing(() => validated())
        .then(unreachable, (error: unknown) => error);

      expect(error).toBeInstanceOf(ExternError.NotMockedError);
      expect(error).toMatchObject({ mode: "validated", named: "v" });
    });
  });

  it("passes when every block has a mock", async () => {
    await extern.strict.testing(async (mock) => {
      mock(Id).with(1);
      mock(Boxed).produce();
      mock(S.string).with("x");
      const spy = mock.effect.named("e").observe();

      expect(typed()).toBe(1);
      expect(claimed()).toBe("a::1");
      expect(await validated()).toBe("x");
      effect();

      expect(spy.executions).toHaveLength(1);
    });
  });

  it("requires mocks for blocks inside a passthrough block", () => {
    expect(() =>
      extern.strict.testing((mock) => {
        mock(Id).passthrough();
        extern.typed.by(Id).will(() => {
          effect();
          return 1;
        });
      }),
    ).toThrow(ExternError.NotMockedError);
  });

  describe("when the code under test catches the error", () => {
    it("throws once a synchronous body finishes", () => {
      const error = attest.throws(ExternError.UnmockedBlocksError, () =>
        extern.strict.testing(() => {
          swallow(typed);
          swallow(effect);
        }),
      );

      expect(error.blocks.map(({ error }) => error.mode)).toEqual([
        "typed",
        "effect",
      ]);
      expect(error.message).toContain('An effect block named "e"');
      expect(error.message).toContain("strict.test.ts");
    });

    it("throws once an async body finishes", async () => {
      const result = extern.strict.testing(async () => {
        await Promise.resolve();
        await validated().catch(() => {});
      });

      await expect(result).rejects.toBeInstanceOf(
        ExternError.UnmockedBlocksError,
      );
    });

    it("counts repeats from one place as a single entry", () => {
      const error = attest.throws(ExternError.UnmockedBlocksError, () =>
        extern.strict.testing(() => {
          for (let i = 0; i < 5; i++) swallow(typed);
        }),
      );

      expect(error.blocks.map(({ count }) => count)).toEqual([5]);
      expect(error.message).toContain("ran 5 times");
    });

    it("reports the unmocked blocks ahead of unused mocks", () => {
      expect(() =>
        extern.strict.testing((mock) => {
          mock.effect.named("other").observe();
          swallow(typed);
        }),
      ).toThrow(ExternError.UnmockedBlocksError);
    });
  });

  describe("when the body fails", () => {
    const failure = new Error("from the body");

    const thrownBy = (fn: () => unknown): unknown => {
      try {
        fn();
      } catch (error) {
        return error;
      }
      return unreachable();
    };

    it("throws the body's error, and logs the blocks it hid", async () => {
      const errors = await logged(() => {
        const thrown = thrownBy(() =>
          extern.strict.testing(() => {
            swallow(typed);
            throw failure;
          }),
        );
        expect(thrown).toBe(failure);
      });

      expect(errors).toHaveLength(1);
      expect(errors[0]).toBeInstanceOf(ExternError.UnmockedBlocksError);
    });

    it("does the same for an async body", async () => {
      const errors = await logged(async () => {
        const thrown = await extern.strict
          .testing(async () => {
            swallow(typed);
            await Promise.resolve();
            throw failure;
          })
          .then(unreachable, (error: unknown) => error);
        expect(thrown).toBe(failure);
      });

      expect(errors).toHaveLength(1);
      expect(errors[0]).toBeInstanceOf(ExternError.UnmockedBlocksError);
    });

    it("logs nothing when the unmocked block is what failed an async body", async () => {
      const errors = await logged(async () => {
        const thrown = await extern.strict
          .testing(async () => typed())
          .then(unreachable, (error: unknown) => error);
        expect(thrown).toBeInstanceOf(ExternError.NotMockedError);
      });

      expect(errors).toEqual([]);
    });
  });

  it("throws UnusedMocksError for a mock that never runs", () => {
    expect(() =>
      extern.strict.testing((mock) => {
        mock.effect.named("e").observe();
      }),
    ).toThrow(ExternError.UnusedMocksError);
  });

  it("returns a synchronous body's value synchronously", () => {
    const result = extern.strict.testing(() => 1);

    expect(isThenable(result)).toBe(false);
    expect(result).toBe(1);
  });

  it("leaves `extern.testing` on the same instance as it was", () => {
    extern.testing(() => {
      effect();
      unnamed();
      expect(claimed()).toBe("a::1");
      swallow(typed);
    });
  });
});
