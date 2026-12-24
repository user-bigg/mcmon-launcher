import { effectScope, ref, type EffectScope, type Ref } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Scene, ScenePoint, TapLayer, TapZone, TrackAnimation } from '@shared/scenes';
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
    useSceneTap({
      scene: () => scene,
      time: () => 'day',
      live: () => live.value,
      now: () => 0,
      after: () => (): void => undefined,
    }),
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
      state.hit({ pointIn: () => [10, 20], inView: () => true });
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

describe('taps on zones', () => {
  const zones: TapZone[] = [
    { layer: 'farm', box: [0, 0, 20, 20] },
    { layer: 'mine', box: [10, 0, 20, 20] },
    { layer: 'port', box: [100, 0, 20, 20] },
  ];
  const zoneParts: TapLayer[] = [
    { ...base, name: 'chips', role: 'burst', at: [0, 0], anim: track(1) },
    { ...base, name: 'cow', role: 'react', zone: 'farm', anim: track(9) },
    { ...base, name: 'hen', role: 'react', zone: 'farm', anim: track(1) },
    { ...base, name: 'cart', role: 'react', zone: 'mine', anim: track(1) },
    { ...base, name: 'boat', role: 'react', zone: 'port', anim: track(1) },
    { ...base, name: 'lamp', role: 'lit', zone: 'farm' },
    { ...base, name: 'half', role: 'lit', on: [2] },
    { ...base, name: 'feast', role: 'react', on: [3], anim: track(3) },
  ];
  const [farm, both, mine, port, nowhere]: ScenePoint[] = [
    [5, 5],
    [15, 5],
    [25, 5],
    [105, 5],
    [200, 5],
  ] as const;

  function zoned(
    unseen: string[] = [],
    live = ref(true),
  ): {
    click: (at: ScenePoint | undefined) => void;
    end: (name: string) => void;
    seen: () => string[];
    id: (name: string) => string | undefined;
  } {
    const layers = { day: zoneParts, sunset: zoneParts, night: zoneParts };
    const scene = { key: 'isles', tap: { steps: 3, zones, layers } } as unknown as Scene;
    scope = effectScope();
    const state = scope.run(() =>
      useSceneTap({
        scene: () => scene,
        time: () => 'day',
        live: () => live.value,
        now: () => 0,
        after: () => (): void => undefined,
      }),
    );
    if (state === undefined) {
      throw new Error('no scope');
    }
    const shown = (): TapSprite[] => state.sprites.value.filter((item) => !item.hidden);
    const find = (name: string): TapSprite | undefined =>
      shown().find((item) => item.layer.name === name);
    return {
      click: (at): void => {
        state.hit({
          pointIn: () => at ?? null,
          inView: (zone) => !unseen.includes(zone.layer),
        });
      },
      end: (name): void => {
        find(name)?.done();
      },
      seen: () => shown().map((item) => item.layer.name),
      id: (name) => find(name)?.key,
    };
  }

  it('past the zones only the burst answers', () => {
    const { click, seen } = zoned();
    click(nowhere);
    expect(seen()).toEqual(['chips']);
  });

  it('where zones overlap the last one answers', () => {
    const { click, seen } = zoned();
    click(both);
    expect(seen()).toEqual(['chips', 'cart']);
  });

  it('a zone answers anew only when all of its answer has ended, and it is not a step', () => {
    const { click, end, id, seen } = zoned();
    click(farm);
    const [cow, chips] = [id('cow'), id('chips')];
    end('hen');
    click(farm);
    expect(id('cow')).toBe(cow);
    expect(id('chips')).not.toBe(chips);
    expect(seen()).toEqual(['chips', 'cow', 'lamp']);
    end('cow');
    click(farm);
    expect(seen()).toEqual(['chips', 'cow', 'hen', 'lamp']);
    click(mine);
    expect(seen()).toContain('half');
  });

  it('the finale is held by a react without a zone; zones answer in it and then go out', () => {
    const { click, end, id, seen } = zoned();
    for (const at of [farm, mine, port]) {
      click(at);
    }
    const [cow, feast] = [id('cow'), id('feast')];
    click(farm);
    expect([id('cow'), id('feast')]).toEqual([cow, feast]);
    end('cow');
    end('hen');
    click(farm);
    expect(id('cow')).not.toBe(cow);
    expect(seen()).toEqual(['chips', 'cow', 'hen', 'cart', 'boat', 'lamp', 'feast']);
    end('feast');
    expect(seen()).toEqual(['chips', 'cow', 'hen', 'cart', 'boat']);
    click(farm);
    expect(seen()).not.toContain('lamp');
    end('cow');
    end('hen');
    click(farm);
    expect(seen()).toContain('lamp');
    expect(seen()).not.toContain('feast');
  });

  it('zones out of view are not waited for', () => {
    const { click, seen } = zoned(['port']);
    click(farm);
    expect(seen()).not.toContain('feast');
    click(mine);
    expect(seen()).toContain('feast');
  });

  it('a second click ends the wait when the last zone has gone out of view', () => {
    const unseen: string[] = [];
    const { click, seen } = zoned(unseen);
    click(farm);
    click(mine);
    expect(seen()).not.toContain('feast');
    unseen.push('port');
    click(mine);
    expect(seen()).toContain('feast');
  });

  it('switched off, they forget what was pressed', () => {
    const live = ref(true);
    const { click, seen } = zoned([], live);
    click(farm);
    live.value = false;
    live.value = true;
    expect(seen()).toEqual([]);
    click(mine);
    expect(seen()).toEqual(['chips', 'cart']);
  });
});

describe('a queue of answers in a zone', () => {
  const inZone = { ...base, zone: 'block' };
  const cubes: TapLayer[] = [
    { ...inZone, name: 'glow', role: 'lit', turn: [2] },
    { ...inZone, name: 'ore', role: 'lit', turn: [1] },
    { ...inZone, name: 'crack', role: 'react', anim: track(1) },
    { ...inZone, name: 'gem', role: 'react', turn: [2], anim: track(1) },
    { ...base, name: 'feast', role: 'react', on: [2], anim: track(3) },
  ];

  function queued(
    swap?: number,
    random = false,
  ): {
    click: (column?: number) => void;
    end: (name: string) => void;
    seen: () => string[];
    delays: number[];
    swapNow: (count?: number) => void;
    waiting: ReadonlySet<() => void>;
  } {
    const zones: TapZone[] = [
      {
        layer: 'block',
        box: [0, 0, 20, 20],
        turns: 3,
        random,
        ...(swap === undefined ? {} : { swap }),
      },
      { layer: 'farm', box: [100, 0, 20, 20] },
    ];
    const layers = { day: cubes, sunset: cubes, night: cubes };
    const scene = { key: 'isles', tap: { steps: 2, zones, layers } } as unknown as Scene;
    const waiting = new Set<() => void>();
    const delays: number[] = [];
    scope = effectScope();
    const state = scope.run(() =>
      useSceneTap({
        scene: () => scene,
        time: () => 'day',
        live: () => true,
        now: () => 0,
        after: (ms, act) => {
          delays.push(ms);
          waiting.add(act);
          return (): void => {
            waiting.delete(act);
          };
        },
      }),
    );
    if (state === undefined) {
      throw new Error('no scope');
    }
    const shown = (): TapSprite[] => state.sprites.value.filter((item) => !item.hidden);
    return {
      click: (column = 5): void => {
        state.hit({ pointIn: () => [column, 5], inView: () => true });
      },
      end: (name): void => {
        shown()
          .find((item) => item.layer.name === name)
          ?.done();
      },
      seen: () => shown().map((item) => item.layer.name),
      delays,
      swapNow: (count = waiting.size): void => {
        for (const act of [...waiting].slice(0, count)) {
          waiting.delete(act);
          act();
        }
      },
      waiting,
    };
  }

  it('goes round by the clicks that were answered', () => {
    const { click, end, seen } = queued();
    click();
    expect(seen()).toEqual(['ore', 'crack']);
    click();
    expect(seen()).toEqual(['ore', 'crack']);
    end('crack');
    click();
    expect(seen()).toEqual(['glow', 'crack', 'gem']);
    end('crack');
    end('gem');
    click();
    expect(seen()).toEqual(['crack']);
    end('crack');
    click();
    expect(seen()).toEqual(['ore', 'crack']);
  });

  it('with a swap the lit layers change later than the answer starts', () => {
    const { click, delays, end, seen, swapNow } = queued(0.42);
    click();
    expect(seen()).toEqual(['crack']);
    swapNow();
    expect(seen()).toEqual(['ore', 'crack']);
    end('crack');
    click();
    expect(seen()).toEqual(['ore', 'crack', 'gem']);
    swapNow();
    expect(seen()).toEqual(['glow', 'crack', 'gem']);
    expect(delays).toEqual([420, 420]);
  });

  it('starts from the first answer after the finale, and a late swap is dropped', () => {
    const { click, end, seen, swapNow } = queued(0.42);
    click();
    end('crack');
    click();
    click(105);
    end('feast');
    end('crack');
    end('gem');
    swapNow();
    expect(seen()).toEqual([]);
    click();
    swapNow();
    expect(seen()).toEqual(['ore', 'crack']);
  });

  it('every swap comes in its time, even when the next answer has begun', () => {
    const { click, delays, end, seen, swapNow } = queued(0.42);
    click();
    end('crack');
    click();
    swapNow(1);
    expect(seen()).toEqual(['ore', 'crack', 'gem']);
    swapNow();
    expect(seen()).toEqual(['glow', 'crack', 'gem']);
    expect(delays).toHaveLength(2);
  });

  it('a swap still waiting is dropped when the cover goes away', () => {
    const { click, waiting } = queued(0.42);
    click();
    expect(waiting.size).toBe(1);
    scope?.stop();
    expect(waiting.size).toBe(0);
  });

  it('at random any answer may come, the same one twice too', () => {
    const { click, end, seen } = queued(undefined, true);
    const dice = vi.spyOn(Math, 'random');
    const answers = [0.4, 0.5, 0, 0.99].map((value) => {
      dice.mockReturnValueOnce(value);
      click();
      const now = seen();
      end('crack');
      end('gem');
      return now;
    });
    dice.mockRestore();
    expect(answers).toEqual([
      ['glow', 'crack', 'gem'],
      ['glow', 'crack', 'gem'],
      ['ore', 'crack'],
      ['crack'],
    ]);
  });
});
