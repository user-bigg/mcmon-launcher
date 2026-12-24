import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSceneClock } from './scene-clock';

describe('the clock of a scene', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stands until it is started and during a pause, then goes on from the same time', () => {
    let time = 1000;
    const clock = createSceneClock(() => time);
    const begin = clock.now();
    time += 500;
    expect(clock.now()).toBe(begin);
    clock.setRunning(true);
    time += 200;
    expect(clock.now()).toBe(begin + 200);
    clock.setRunning(false);
    time += 900;
    expect(clock.now()).toBe(begin + 200);
    clock.setRunning(true);
    time += 50;
    expect(clock.now()).toBe(begin + 250);
  });

  it('puts animations on one time, running or paused', () => {
    let time = 1000;
    const clock = createSceneClock(() => time);
    const animation = { startTime: null, currentTime: null, pause: (): void => undefined };
    clock.setRunning(true);
    time += 300;
    clock.place(animation as unknown as Animation, 100);
    expect(time - Number(animation.startTime)).toBe(clock.now() - 100);
    clock.setRunning(false);
    clock.place(animation as unknown as Animation, 100);
    expect(animation.currentTime).toBe(clock.now() - 100);
  });

  it('an alarm waits out a pause and can be called off', () => {
    vi.useFakeTimers();
    const clock = createSceneClock(() => Date.now());
    const [act, dropped] = [vi.fn(), vi.fn()];
    clock.after(400, act);
    vi.advanceTimersByTime(1000);
    clock.setRunning(true);
    clock.after(300, dropped)();
    vi.advanceTimersByTime(300);
    clock.setRunning(false);
    vi.advanceTimersByTime(1000);
    clock.setRunning(true);
    vi.advanceTimersByTime(99);
    expect(act).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(act).toHaveBeenCalledOnce();
    clock.setRunning(false);
    clock.setRunning(true);
    vi.advanceTimersByTime(1000);
    expect(act).toHaveBeenCalledOnce();
    expect(dropped).not.toHaveBeenCalled();
  });
});
