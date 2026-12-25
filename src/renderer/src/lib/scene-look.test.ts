import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSceneLook, lookShift, nearLevel, scenePoint } from './scene-look';

const frame = { width: 800, height: 200, pixel: 3, shift: -40 };

describe('a layer that looks at the pointer', () => {
  const look = { at: [200, 150], reach: [4, 2], range: [90, 60] } as const;

  it('goes toward it in proportion and stops at its reach', () => {
    expect(lookShift(look, [200, 150])).toEqual([0, 0]);
    expect(lookShift(look, [245, 120])).toEqual([2, -1]);
    expect(lookShift(look, [-500, 900])).toEqual([-4, 2]);
  });

  it('counts the pointer in pixels of the picture at rest', () => {
    expect(scenePoint(frame, [-216, -328])).toEqual([0, 0]);
    expect(scenePoint(frame, [936, 200])).toEqual([384, 176]);
  });
});

describe('a layer seen near the pointer', () => {
  it('is full close by and fades to its radius in five steps', () => {
    const near = { at: [100, 100], radius: 60 } as const;
    const levels = [0, 20, 21, 30, 40, 50, 59, 60, 300].map((away) =>
      nearLevel(near, [100 + away, 100]),
    );
    expect(levels).toEqual([1, 1, 1, 0.8, 0.6, 0.4, 0.2, 0, 0]);
  });
});

describe('the look of a scene', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts at the pointer at once, then follows it smoothly until it settles', () => {
    const requestFrame = vi.fn();
    const look = createSceneLook({ frame: () => frame, requestFrame });
    expect([look.step(), look.point()]).toEqual([false, null]);
    look.follow([-216, -328]);
    expect(look.point()).toEqual([0, 0]);
    look.follow([84, -328]);
    expect(look.step()).toBe(true);
    expect(look.point()?.[0]).toBeCloseTo(12);
    let frames = 1;
    while (look.step()) {
      frames += 1;
    }
    expect(frames).toBeLessThan(80);
    expect(look.point()?.[0]).toBeCloseTo(100, 0);
    expect(requestFrame).toHaveBeenCalledTimes(2);
  });

  it('looks around by itself when the pointer has stood for five seconds', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const requestFrame = vi.fn();
    const look = createSceneLook({ frame: () => frame, requestFrame });
    look.start();
    vi.advanceTimersByTime(4000);
    look.follow([0, 0]);
    vi.advanceTimersByTime(4999);
    expect(requestFrame).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(requestFrame).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2700);
    expect(requestFrame).toHaveBeenCalledTimes(3);
    look.stop();
    vi.advanceTimersByTime(60_000);
    expect(requestFrame).toHaveBeenCalledTimes(3);
    expect(look.point()).toBeNull();
  });
});
