import type { ScenePoint, TapToss, TapZone, TrackAnimation } from '@shared/scenes';
import { SCENE_HEIGHT, SCENE_WIDTH } from './landscape';
import { moveKeyframes, shift, shownKeyframes } from './layer-track';

export interface Clip {
  start: number;
  ms: number;
  tracks: Keyframe[][];
}

interface LayerBox {
  left: number;
  width: number;
  bottom: number;
}

function pictureCorner(layer: LayerBox, pixel: number): readonly [left: number, top: number] {
  return [
    layer.left + (layer.width - SCENE_WIDTH * pixel) / 2,
    layer.bottom - SCENE_HEIGHT * pixel,
  ];
}

export function pointInLayer(
  click: { clientX: number; clientY: number },
  layer: LayerBox,
  pixel: number,
): ScenePoint {
  const [left, top] = pictureCorner(layer, pixel);
  return [Math.floor((click.clientX - left) / pixel), Math.floor((click.clientY - top) / pixel)];
}

export function isInZone({ box }: TapZone, [column, row]: ScenePoint): boolean {
  const [left, top, columns, rows] = box;
  return column >= left && column < left + columns && row >= top && row < top + rows;
}

export function zoneCentre(
  { box }: TapZone,
  layer: LayerBox,
  pixel: number,
): { clientX: number; clientY: number } {
  const [left, top] = pictureCorner(layer, pixel);
  const [column, row, columns, rows] = box;
  return {
    clientX: left + (column + columns / 2) * pixel,
    clientY: top + (row + rows / 2) * pixel,
  };
}

export function trackClip(
  anim: TrackAnimation,
  start: number,
  at?: ScenePoint,
  to?: ScenePoint,
): Clip {
  const { path, shown } = anim.track;
  const [columns, rows] =
    at === undefined || to === undefined ? [0, 0] : [to[0] - at[0], to[1] - at[1]];
  const moved = path.map(
    ([share, column, row, steps]) => [share, column + columns, row + rows, steps] as const,
  );
  return {
    start,
    ms: anim.dur * 1000,
    tracks: [moveKeyframes(moved), ...(shown === undefined ? [] : [shownKeyframes(shown)])],
  };
}

// An item leaves the place it fell to on a whole tick of the scene's clock, as the belt does:
// items that step in different frames would tremble against each other.
function departure(landed: number, speed: number): number {
  const tick = 1000 / speed;
  return Math.max(landed, Math.ceil(landed / tick) * tick);
}

export function tossClip(toss: TapToss, now: number, at: ScenePoint, from: ScenePoint): Clip {
  const [column, clicked] = from;
  const top = Math.min(clicked, toss.floor);
  const drop = toss.floor - top;
  const ride = Math.abs(toss.goal - column);
  const fallMs = Math.sqrt((2 * drop) / toss.gravity) * 1000;
  const departMs = ride > 0 ? departure(now + fallMs, toss.speed) - now : fallMs;
  const ms = departMs + (ride / toss.speed) * 1000;
  const place = (x: number, y: number): string => shift(x - at[0], y - at[1]);
  if (ms === 0) {
    return { start: now, ms, tracks: [[{ transform: place(toss.goal, toss.floor) }]] };
  }
  const fall = Array.from({ length: drop }, (_, fallen) => ({
    offset: (fallMs * Math.sqrt(fallen / drop)) / ms,
    transform: place(column, top + fallen),
    easing: 'step-end',
  }));
  return {
    start: now,
    ms,
    tracks: [
      [
        ...fall,
        ...(departMs > fallMs
          ? [
              {
                offset: fallMs / ms,
                transform: place(column, toss.floor),
                easing: 'step-end',
              },
            ]
          : []),
        {
          offset: departMs / ms,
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
