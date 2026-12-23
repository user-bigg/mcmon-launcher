import type { ScenePoint, TapToss, TrackAnimation } from '@shared/scenes';
import { SCENE_HEIGHT, SCENE_WIDTH } from './landscape';
import { moveKeyframes, shift, shownKeyframes } from './layer-track';

export interface Clip {
  ms: number;
  tracks: Keyframe[][];
}

export function pointInLayer(
  click: { clientX: number; clientY: number },
  layer: { left: number; width: number; bottom: number },
  pixel: number,
): ScenePoint {
  const left = layer.left + (layer.width - SCENE_WIDTH * pixel) / 2;
  const top = layer.bottom - SCENE_HEIGHT * pixel;
  return [Math.floor((click.clientX - left) / pixel), Math.floor((click.clientY - top) / pixel)];
}

export function trackClip(anim: TrackAnimation, at?: ScenePoint, to?: ScenePoint): Clip {
  const { path, shown } = anim.track;
  const [columns, rows] =
    at === undefined || to === undefined ? [0, 0] : [to[0] - at[0], to[1] - at[1]];
  const moved = path.map(
    ([share, column, row, steps]) => [share, column + columns, row + rows, steps] as const,
  );
  return {
    ms: anim.dur * 1000,
    tracks: [moveKeyframes(moved), ...(shown === undefined ? [] : [shownKeyframes(shown)])],
  };
}

export function tossClip(toss: TapToss, at: ScenePoint, from: ScenePoint): Clip {
  const [column, clicked] = from;
  const start = Math.min(clicked, toss.floor);
  const drop = toss.floor - start;
  const ride = Math.abs(toss.goal - column);
  const fallMs = Math.sqrt((2 * drop) / toss.gravity) * 1000;
  const ms = fallMs + (ride / toss.speed) * 1000;
  const place = (x: number, y: number): string => shift(x - at[0], y - at[1]);
  if (ms === 0) {
    return { ms, tracks: [[{ transform: place(toss.goal, toss.floor) }]] };
  }
  const fall = Array.from({ length: drop }, (_, fallen) => ({
    offset: (fallMs * Math.sqrt(fallen / drop)) / ms,
    transform: place(column, start + fallen),
    easing: 'step-end',
  }));
  return {
    ms,
    tracks: [
      [
        ...fall,
        {
          offset: fallMs / ms,
          transform: place(column, toss.floor),
          easing: ride > 0 ? `steps(${String(ride)})` : 'step-end',
        },
        ...(ride > 0 ? [{ offset: 1, transform: place(toss.goal, toss.floor) }] : []),
      ],
    ],
  };
}

export function stackTap<L extends { name: string }, T extends { after: string }>(
  layers: readonly L[],
  tap: readonly T[],
): (L | T)[] {
  return layers.flatMap((layer) => [layer, ...tap.filter((item) => item.after === layer.name)]);
}
