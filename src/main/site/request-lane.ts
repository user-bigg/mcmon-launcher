interface Waiter {
  start: () => void;
  fail: (error: unknown) => void;
}

// Newest first: the server a player has just opened does not wait for a long list of favorites.
export class RequestLane {
  private active = 0;
  private waiting: Waiter[] = [];

  constructor(
    private readonly limit: number,
    private readonly stopsAll: (error: unknown) => boolean,
  ) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.enter();
    try {
      return await task();
    } catch (error) {
      if (this.stopsAll(error)) {
        this.failWaiting(error);
      }
      throw error;
    } finally {
      this.leave();
    }
  }

  private async enter(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1;
      return;
    }
    await new Promise<void>((start, fail) => {
      this.waiting.push({ start, fail });
    });
  }

  private leave(): void {
    const next = this.waiting.pop();
    if (next === undefined) {
      this.active -= 1;
    } else {
      next.start();
    }
  }

  private failWaiting(error: unknown): void {
    const stopped = this.waiting;
    this.waiting = [];
    for (const waiter of stopped) {
      waiter.fail(error);
    }
  }
}
