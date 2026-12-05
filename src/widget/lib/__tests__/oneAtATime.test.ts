import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { OneAtATime } from "src/widget/lib/oneAtATime";

/** A request whose wallet prompt stays open until the test answers it. */
function openPrompt<Result>() {
  let resolve!: (result: Result) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Result>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

// Swap mode's useCompanionWallet asks the wallet to switch to its companion
// through this. Its effect reruns whenever the pair key changes or a switch
// settles, and each rerun calls `run` for the key it holds then.
describe("OneAtATime", () => {
  it("starts a request when none is pending and passes its result on", async () => {
    const requests = new OneAtATime();
    const started = requests.run(async () => "switched");
    assert.notEqual(started, null);
    assert.equal(await started, "switched");
  });

  it("refuses a second request while the first is pending, without calling it", async () => {
    const requests = new OneAtATime();
    const prompt = openPrompt<string>();
    let secondCalls = 0;

    const first = requests.run(() => prompt.promise);
    const second = requests.run(async () => {
      secondCalls += 1;
      return "second";
    });

    assert.equal(second, null);
    assert.equal(secondCalls, 0);
    prompt.resolve("first");
    assert.equal(await first, "first");
    assert.equal(secondCalls, 0);
  });

  it("asks for the new account only after the pending request settles", async () => {
    // The user changes account while the companion's prompt is open: the
    // pair key goes from A to B, and the effect reruns with B.
    const requests = new OneAtATime();
    const promptForA = openPrompt<string>();
    const events: string[] = [];

    const requestA = requests.run(() => {
      events.push("ask A");
      return promptForA.promise;
    });
    assert.ok(requestA, "the first request was refused");
    const settledA = requestA.then((result) =>
      events.push(`settled ${result}`)
    );

    const askForB = () =>
      requests.run(async () => {
        events.push("ask B");
        return "B";
      });

    assert.equal(askForB(), null);
    assert.deepEqual(events, ["ask A"]);

    promptForA.resolve("A");
    await settledA;
    // Settling reruns the effect, which now holds B.
    const requestB = askForB();
    assert.notEqual(requestB, null);
    assert.equal(await requestB, "B");
    assert.deepEqual(events, ["ask A", "settled A", "ask B"]);
  });

  it("is free again after a request rejects, and the rejection reaches the caller", async () => {
    const requests = new OneAtATime();
    const prompt = openPrompt<string>();

    const failing = requests.run(() => prompt.promise);
    assert.equal(
      requests.run(async () => "blocked"),
      null
    );
    prompt.reject(new Error("wallet extension crashed"));
    await assert.rejects(failing ?? Promise.resolve(), {
      message: "wallet extension crashed",
    });

    assert.equal(await requests.run(async () => "next"), "next");
  });

  it("is free again after a request throws before returning a promise", async () => {
    const requests = new OneAtATime();
    const throwing = requests.run((): Promise<string> => {
      throw new Error("no provider");
    });
    await assert.rejects(throwing ?? Promise.resolve(), {
      message: "no provider",
    });

    assert.equal(await requests.run(async () => "next"), "next");
  });

  it("never has two requests open, whatever order asks and answers come in", async () => {
    // A seeded generator, so a failure names a sequence that replays.
    let seed = 0x2f6e2b1;
    const nextRandom = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };

    for (let sequence = 0; sequence < 200; sequence += 1) {
      const requests = new OneAtATime();
      let open: ReturnType<typeof openPrompt<number>> | null = null;
      let openCount = 0;
      let started = 0;
      let refused = 0;
      let asked = 0;

      for (let step = 0; step < 40; step += 1) {
        if (nextRandom() < 0.6) {
          asked += 1;
          const wasOpen = open !== null;
          const prompt = openPrompt<number>();
          const request = requests.run(() => {
            openCount += 1;
            started += 1;
            assert.equal(
              openCount,
              1,
              `sequence ${sequence}, step ${step}: ${openCount} requests open at once`
            );
            return prompt.promise.finally(() => {
              openCount -= 1;
            });
          });
          if (wasOpen) {
            assert.equal(
              request,
              null,
              `sequence ${sequence}, step ${step}: started while one was open`
            );
            refused += 1;
          } else {
            assert.notEqual(
              request,
              null,
              `sequence ${sequence}, step ${step}: refused while none was open`
            );
            open = prompt;
            // A rejected prompt is an answer too, and is expected here.
            request?.catch(() => undefined);
          }
        } else if (open) {
          const answered = open;
          open = null;
          if (nextRandom() < 0.5) answered.resolve(step);
          else answered.reject(new Error(`refused at step ${step}`));
          // Let the settle reach `finally` before the next step asks.
          await new Promise((resolve) => setImmediate(resolve));
        }
      }

      assert.equal(started + refused, asked, `sequence ${sequence}`);
    }
  });
});
