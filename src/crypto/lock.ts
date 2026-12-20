/** Idle lock: fires after `idleMs` without activity. Clock and timers injectable for tests. */
export class IdleLock {
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly idleMs: number, private readonly onLock: () => void,
    private readonly timers: { set: typeof setTimeout; clear: typeof clearTimeout } = { set: setTimeout, clear: clearTimeout }) {}
  arm(): void { this.disarm(); this.timer = this.timers.set(() => { this.timer = null; this.onLock(); }, this.idleMs); }
  activity(): void { if (this.timer) this.arm(); }
  disarm(): void { if (this.timer) this.timers.clear(this.timer); this.timer = null; }
  get armed(): boolean { return this.timer !== null; }
}
