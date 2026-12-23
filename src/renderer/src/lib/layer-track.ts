import type { ObjectDirective } from 'vue';
import type { ShownPoint, TrackAnimation, TrackPoint } from '@shared/scenes';
import type { SceneClock } from './scene-clock';
import type { Clip } from './scene-tap';
import { SCENE_HEIGHT, SCENE_WIDTH } from './landscape';

const HELD = 'step-end';

export interface TrackPlayback {
  anim: TrackAnimation | null;
  clock: SceneClock;
  running: boolean;
}

export function shift(columns: number, rows: number): string {
  return `translate(${String((columns * 100) / SCENE_WIDTH)}%, ${String((rows * 100) / SCENE_HEIGHT)}%)`;
}

export function moveKeyframes(path: readonly TrackPoint[]): Keyframe[] {
  return path.map(([offset, column, row, steps]) => ({
    offset,
    transform: shift(column, row),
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

interface Playing {
  animations: Animation[];
  start: number;
}

const playing = new WeakMap<HTMLElement, Playing>();

function cancel(element: HTMLElement): void {
  for (const animation of playing.get(element)?.animations ?? []) {
    animation.cancel();
  }
  playing.delete(element);
}

function start(element: HTMLElement, { anim, clock }: TrackPlayback): void {
  cancel(element);
  if (anim !== null) {
    playing.set(element, { animations: play(element, anim), start: 0 });
    place(element, clock);
  }
}

function place(element: HTMLElement, clock: SceneClock): void {
  const { animations, start: since } = playing.get(element) ?? { animations: [], start: 0 };
  for (const animation of animations) {
    clock.place(animation, since);
  }
}

export interface ClipPlayback {
  clip: Clip;
  clock: SceneClock;
  running: boolean;
  done: () => void;
}

export const vPlayOnce: ObjectDirective<HTMLElement, ClipPlayback> = {
  mounted(element, { value: { clip, clock, done } }) {
    const animations = clip.tracks.map((keyframes) =>
      element.animate(keyframes, { duration: clip.ms, fill: 'both' }),
    );
    playing.set(element, { animations, start: clip.start });
    animations[0]?.addEventListener('finish', done, { once: true });
    place(element, clock);
  },
  updated(element, { value, oldValue }) {
    if (value.running !== oldValue?.running) {
      place(element, value.clock);
    }
  },
  beforeUnmount(element) {
    cancel(element);
  },
};

export const vLayerTrack: ObjectDirective<HTMLElement, TrackPlayback> = {
  mounted(element, { value }) {
    start(element, value);
  },
  updated(element, { value, oldValue }) {
    if (value.anim !== oldValue?.anim) {
      start(element, value);
    } else if (value.running !== oldValue.running) {
      place(element, value.clock);
    }
  },
  beforeUnmount(element) {
    cancel(element);
  },
};
