import type { LayerLook, LayerNear } from '@shared/scenes';
import { SCENE_HEIGHT, SCENE_WIDTH } from './landscape';

const EASING = 0.12;
const SETTLED = 0.3;
const IDLE_MS = 5000;
const GLANCE_MS = { least: 1600, most: 3800 };
const LEVELS = 5;
const FULL_LIGHT = 1.5;

type Pair = readonly [across: number, down: number];

export interface CoverFrame {
  width: number;
  height: number;
  pixel: number;
  shift: number;
}

function reachToward(limit: number, distance: number, range: number): number {
  return limit * Math.max(-1, Math.min(1, distance / range));
}

export function lookShift({ at, reach, range }: LayerLook, [column, row]: Pair): Pair {
  return [
    reachToward(reach[0], column - at[0], range[0]),
    reachToward(reach[1], row - at[1], range[1]),
  ];
}

export function nearLevel({ at, radius }: LayerNear, [column, row]: Pair): number {
  const share = 1 - Math.hypot(column - at[0], row - at[1]) / radius;
  return Math.max(0, Math.min(1, Math.ceil(share * FULL_LIGHT * LEVELS) / LEVELS));
}

export function glancePoint({ width, height }: CoverFrame, [across, down]: Pair): Pair {
  return [width * (0.06 + across * 0.88), height * (0.15 + down * 0.8)];
}

export function scenePoint({ width, height, pixel, shift }: CoverFrame, [x, y]: Pair): Pair {
  const left = (width - SCENE_WIDTH * pixel) / 2 + shift;
  const top = height - SCENE_HEIGHT * pixel;
  return [(x - left) / pixel, (y - top) / pixel];
}

interface SceneLookInput {
  frame: () => CoverFrame;
  requestFrame: () => void;
}

export interface SceneLook {
  start: () => void;
  stop: () => void;
  follow: (point: Pair) => void;
  step: () => boolean;
  point: () => Pair | null;
}

export function createSceneLook({ frame, requestFrame }: SceneLookInput): SceneLook {
  let target: Pair | null = null;
  let current: Pair | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function aim(point: Pair, nextGlanceMs: number): void {
    target = point;
    current ??= point;
    clearTimeout(timer);
    timer = setTimeout(glance, nextGlanceMs);
    requestFrame();
  }

  function glance(): void {
    const pause = GLANCE_MS.least + Math.random() * (GLANCE_MS.most - GLANCE_MS.least);
    aim(glancePoint(frame(), [Math.random(), Math.random()]), pause);
  }

  return {
    start: (): void => {
      clearTimeout(timer);
      timer = setTimeout(glance, IDLE_MS);
    },
    stop: (): void => {
      clearTimeout(timer);
      target = null;
      current = null;
    },
    follow: (point): void => {
      aim(point, IDLE_MS);
    },
    step: (): boolean => {
      if (target === null || current === null) {
        return false;
      }
      current = [
        current[0] + (target[0] - current[0]) * EASING,
        current[1] + (target[1] - current[1]) * EASING,
      ];
      return Math.hypot(target[0] - current[0], target[1] - current[1]) > SETTLED;
    },
    point: () => (current === null ? null : scenePoint(frame(), current)),
  };
}
