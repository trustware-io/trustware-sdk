/**
 * Runs one request at a time. `run` starts a request only while none is
 * pending, and the next can start as soon as that one settles, whether it
 * resolved or rejected. A request that was refused is never queued: the
 * caller asks again once the pending one has settled.
 */
export class OneAtATime {
  private pending = false;

  /**
   * Starts `request` and returns its promise, or returns null when another
   * request is still pending. `request` is not called in that case.
   */
  run<Result>(request: () => Promise<Result>): Promise<Result> | null {
    if (this.pending) return null;
    this.pending = true;
    // The executor turns a synchronous throw into a rejection, so `pending`
    // is released on every way `request` can end.
    return new Promise<Result>((resolve) => resolve(request())).finally(() => {
      this.pending = false;
    });
  }
}
