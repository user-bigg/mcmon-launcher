import type { ObjectDirective } from 'vue';
import type { ShownPoint, TrackAnimation, TrackPoint } from '@shared/scenes';
import { SCENE_HEIGHT, SCENE_WIDTH } from './landscape';

const HELD = 'step-end';

export interface TrackPlayback {
  anim: TrackAnimation | null;
  running: boolean;
}

export function moveKeyframes(path: readonly TrackPoint[]): Keyframe[] {
  return path.map(([offset, column, row, steps]) => ({
    offset,
    transform: `translate(${String((column * 100) / SCENE_WIDTH)}%, ${String((row * 100) / SCENE_HEIGHT)}%)`,
    easing: steps > 0 ? `steps(${String(steps)})` : HELD,
  }));
}

export function shownKeyframes(shown: readonly ShownPoint[]): Keyframe[] {
  return shown.map(([offset, opacity]) => ({ offset, opacity, easing: HELD }));
}

// Two animations, not one: the easing of a keyframe applies to all its properties, so steps(n)
// of the path would fade a pose through half-transparent frames instead of switching it.
function play(element: HTMLElement, { dur, delay, track }: TrackAnimation): Animation[] {
  const timing = { duration: dur * 1000, delay: delay * 1000, iterations: Infinity };
  return [
    element.animate(moveKeyframes(track.path), timing),
    ...(track.shown === undefined ? [] : [element.animate(shownKeyframes(track.shown), timing)]),
  ];
}

const playing = new WeakMap<HTMLElement, Animation[]>();

function cancel(element: HTMLElement): void {
  for (const animation of playing.get(element) ?? []) {
    animation.cancel();
  }
  playing.delete(element);
}

function start(element: HTMLElement, { anim, running }: TrackPlayback): void {
  cancel(element);
  if (anim !== null) {
    playing.set(element, play(element, anim));
    setRunning(element, running);
  }
}

function setRunning(element: HTMLElement, running: boolean): void {
  for (const animation of playing.get(element) ?? []) {
    if (running) {
      animation.play();
    } else {
      animation.pause();
    }
  }
}

export const vLayerTrack: ObjectDirective<HTMLElement, TrackPlayback> = {
  mounted(element, { value }) {
    start(element, value);
  },
  updated(element, { value, oldValue }) {
    if (value.anim !== oldValue?.anim) {
      start(element, value);
    } else if (value.running !== oldValue.running) {
      setRunning(element, value.running);
    }
  },
  beforeUnmount(element) {
    cancel(element);
  },
};
