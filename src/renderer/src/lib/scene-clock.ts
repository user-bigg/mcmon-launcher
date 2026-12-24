// A step of a track must not fall on a frame of the screen: rounding would then put the same step
// of two layers into different frames, and the gap between them would tremble.
const OFF_FRAME_MS = 4;

export interface SceneClock {
  now: () => number;
  setRunning: (running: boolean) => void;
  place: (animation: Animation, start: number) => void;
  after: (ms: number, act: () => void) => () => void;
}

interface Alarm {
  due: number;
  act: () => void;
  timer?: ReturnType<typeof setTimeout>;
}

export function timelineNow(): number {
  return Number(document.timeline.currentTime ?? 0);
}

export function createSceneClock(timeline: () => number = timelineNow): SceneClock {
  let held = OFF_FRAME_MS;
  let origin: number | null = null;
  const alarms = new Set<Alarm>();

  const now = (): number => (origin === null ? held : timeline() - origin);

  function arm(alarm: Alarm): void {
    alarm.timer = setTimeout(() => {
      alarms.delete(alarm);
      alarm.act();
    }, alarm.due - now());
  }

  return {
    now,
    setRunning: (running): void => {
      if (running === (origin !== null)) {
        return;
      }
      if (running) {
        origin = timeline() - held;
        alarms.forEach(arm);
      } else {
        held = now();
        origin = null;
        alarms.forEach((alarm) => {
          clearTimeout(alarm.timer);
        });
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
    after: (ms, act): (() => void) => {
      const alarm: Alarm = { due: now() + ms, act };
      alarms.add(alarm);
      if (origin !== null) {
        arm(alarm);
      }
      return (): void => {
        clearTimeout(alarm.timer);
        alarms.delete(alarm);
      };
    },
  };
}
