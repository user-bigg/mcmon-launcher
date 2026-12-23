import { effectScope, ref, type EffectScope, type Ref } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';
import type { Scene, TapLayer, TrackAnimation } from '@shared/scenes';
import { useSceneTap, type TapSprite } from './useSceneTap';

function track(dur: number): TrackAnimation {
  return {
    type: 'track',
    dur,
    delay: 0,
    amp: 2,
    dir: 1,
    still: 0,
    track: {
      path: [
        [0, 0, 0, 0],
        [1, 0, 0, 0],
      ],
    },
  };
}

const base = { depth: 1, after: 'sky' };
const parts: TapLayer[] = [
  { ...base, name: 'chips', role: 'burst', at: [0, 0], anim: track(1) },
  { ...base, name: 'ore', role: 'item', at: [0, 0] },
  { ...base, name: 'puff', role: 'react', anim: track(1) },
  { ...base, name: 'works', role: 'react', on: [2], anim: track(3) },
  { ...base, name: 'gauge', role: 'lit', on: [1, 2] },
];
const toss = { floor: 160, goal: 200, speed: 40, gravity: 200 };

let scope: EffectScope | undefined;

interface Setup {
  live: Ref<boolean>;
  played: (name: string) => TapSprite[];
  click: () => void;
  end: (name: string) => void;
  gauge: () => boolean;
}

function setup(layers = parts, tossed = true): Setup {
  const live = ref(true);
  const scene = {
    key: 'quark',
    tap: {
      steps: 2,
      ...(tossed ? { toss } : {}),
      layers: { day: layers, sunset: layers, night: layers },
    },
  } as unknown as Scene;
  scope = effectScope();
  const state = scope.run(() =>
    useSceneTap({ scene: () => scene, time: () => 'day', live: () => live.value, now: () => 0 }),
  );
  if (state === undefined) {
    throw new Error('no scope');
  }
  const played = (name: string): TapSprite[] =>
    state.sprites.value.filter((item) => item.layer.name === name && item.clip !== null);
  return {
    live,
    played,
    click: (): void => {
      state.hit(() => [10, 20]);
    },
    end: (name: string): void => {
      played(name)[0]?.done();
    },
    gauge: (): boolean =>
      state.sprites.value.some((item) => item.layer.name === 'gauge' && !item.hidden),
  };
}

afterEach(() => {
  scope?.stop();
});

describe('taps on a scene', () => {
  it('nothing is seen before the first click', () => {
    const { played, gauge } = setup();
    expect(parts.flatMap((layer) => played(layer.name))).toEqual([]);
    expect(gauge()).toBe(false);
  });

  it('a step is made when the item arrives, not when it is tossed', () => {
    const { click, end, gauge, played } = setup();
    click();
    expect([played('chips').length, played('ore').length, gauge()]).toEqual([1, 1, false]);
    end('ore');
    expect([played('ore').length, played('puff').length, gauge()]).toEqual([0, 1, true]);
    expect(played('works')).toHaveLength(0);
  });

  it('the last step holds until its longest react ends; items arriving meanwhile do not count', () => {
    const { click, end, gauge, played } = setup();
    for (let at = 0; at < 3; at += 1) {
      click();
    }
    end('ore');
    end('ore');
    expect(played('works')).toHaveLength(1);
    end('ore');
    end('puff');
    expect(gauge()).toBe(true);
    end('works');
    expect(gauge()).toBe(false);
    click();
    end('ore');
    expect(gauge()).toBe(true);
  });

  it('six items at once; the seventh click only starts the burst again', () => {
    const { click, played } = setup();
    for (let at = 0; at < 6; at += 1) {
      click();
    }
    const before = played('chips')[0]?.key;
    click();
    expect(played('ore')).toHaveLength(6);
    expect(played('chips')).toHaveLength(1);
    expect(played('chips')[0]?.key).not.toBe(before);
  });

  it('without toss the click itself is a step', () => {
    const { click, gauge } = setup(
      parts.filter((layer) => layer.role !== 'item'),
      false,
    );
    click();
    expect(gauge()).toBe(true);
  });

  it('switched off, it forgets the step and the items', () => {
    const { click, end, gauge, live, played } = setup();
    click();
    click();
    end('ore');
    live.value = false;
    live.value = true;
    expect(gauge()).toBe(false);
    expect(played('ore')).toHaveLength(0);
  });
});
