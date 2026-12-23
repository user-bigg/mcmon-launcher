// A step of a track must not fall on a frame of the screen: rounding would then put the same step
// of two layers into different frames, and the gap between them would tremble.
const OFF_FRAME_MS = 4;

export interface SceneClock {
  now: () => number;
  setRunning: (running: boolean) => void;
  place: (animation: Animation, start: number) => void;
}

export function timelineNow(): number {
  return Number(document.timeline.currentTime ?? 0);
}

export function createSceneClock(timeline: () => number = timelineNow): SceneClock {
  let held = OFF_FRAME_MS;
  let origin: number | null = null;

  const now = (): number => (origin === null ? held : timeline() - origin);

  return {
    now,
    setRunning: (running): void => {
      if (running === (origin !== null)) {
        return;
      }
      if (running) {
        origin = timeline() - held;
      } else {
        held = now();
        origin = null;
      }
    },
    place: (animation, start): void => {
      if (origin === null) {
        animation.pause();
        animation.currentTime = held - start;
      } else {
        animation.startTime = origin + start;
      }
    },
  };
}
