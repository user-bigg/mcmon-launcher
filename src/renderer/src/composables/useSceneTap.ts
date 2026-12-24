import { computed, ref, shallowRef, watch, type ComputedRef } from 'vue';
import type {
  Scene,
  SceneLayer,
  ScenePoint,
  SceneTime,
  TapItem,
  TapLayer,
  TapReact,
  TapZone,
} from '@shared/scenes';
import { isInZone, tossClip, trackClip, type Clip } from '../lib/scene-tap';

const MAX_FLIGHTS = 6;

export interface TapSprite {
  key: string;
  layer: SceneLayer;
  after: string;
  hidden: boolean;
  clip: Clip | null;
  done: () => void;
}

interface Playing {
  id: number;
  layer: TapLayer;
  clip: Clip;
}

interface SceneTapInput {
  scene: () => Scene;
  time: () => SceneTime;
  live: () => boolean;
  now: () => number;
}

export interface TapClick {
  pointIn: (layer: string) => ScenePoint | null;
  inView: (zone: TapZone) => boolean;
}

interface SceneTapState {
  sprites: ComputedRef<TapSprite[]>;
  hit: (click: TapClick) => void;
}

function isOn(layer: { on?: number[] }, step: number): boolean {
  return step > 0 && (layer.on?.includes(step) ?? true);
}

function noop(): void {
  return undefined;
}

export function useSceneTap(input: SceneTapInput): SceneTapState {
  const step = ref(0);
  const pressed = ref<ReadonlySet<string>>(new Set());
  const playing = shallowRef<readonly Playing[]>([]);
  let lastId = 0;
  let finale: number | null = null;

  const tap = computed(() => (input.live() ? input.scene().tap : undefined));
  const layers = computed(() => tap.value?.layers[input.time()] ?? []);

  function restart(): void {
    finale = null;
    step.value = 0;
    pressed.value = new Set();
  }

  function play(layer: TapLayer, clip: Clip): number {
    lastId += 1;
    const others =
      layer.role === 'item'
        ? playing.value
        : playing.value.filter((item) => item.layer.name !== layer.name);
    playing.value = [...others, { id: lastId, layer, clip }];
    return lastId;
  }

  function finish({ id, layer }: Playing): void {
    if (!playing.value.some((item) => item.id === id)) {
      return;
    }
    playing.value = playing.value.filter((item) => item.id !== id);
    if (layer.role === 'item') {
      reach(step.value + 1);
    }
    if (id === finale) {
      restart();
    }
  }

  function reactsOf(zone?: string): TapReact[] {
    return layers.value.filter(
      (layer): layer is TapReact => layer.role === 'react' && layer.zone === zone,
    );
  }

  function reach(next: number): void {
    if (tap.value === undefined || finale !== null) {
      return;
    }
    step.value = next;
    const reacts = reactsOf()
      .filter((layer) => isOn(layer, next))
      .map((layer) => ({
        id: play(layer, trackClip(layer.anim, input.now())),
        dur: layer.anim.dur,
      }));
    if (next < tap.value.steps) {
      return;
    }
    const longest = reacts.toSorted((a, b) => b.dur - a.dur)[0];
    if (longest === undefined) {
      restart();
    } else {
      finale = longest.id;
    }
  }

  function isAnswering(zone: TapZone): boolean {
    return playing.value.some(({ layer }) => layer.role === 'react' && layer.zone === zone.layer);
  }

  function press(zones: readonly TapZone[], { pointIn, inView }: TapClick): void {
    const zone = zones.findLast((item) => {
      const point = pointIn(item.layer);
      return point !== null && isInZone(item, point);
    });
    if (tap.value === undefined || zone === undefined) {
      return;
    }
    if (!isAnswering(zone)) {
      for (const layer of reactsOf(zone.layer)) {
        play(layer, trackClip(layer.anim, input.now()));
      }
    }
    const before = pressed.value.size;
    const after = new Set([...pressed.value, zone.layer]);
    pressed.value = after;
    // A narrow window hides the outer zones, and the finale must not wait for them.
    if (zones.every((item) => after.has(item.layer) || !inView(item))) {
      reach(tap.value.steps);
    } else if (after.size > before) {
      reach(after.size);
    }
  }

  function toss({ pointIn }: TapClick): void {
    const items = layers.value.filter((layer): layer is TapItem => layer.role === 'item');
    const item = items[Math.floor(Math.random() * items.length)];
    const flying = playing.value.filter(({ layer }) => layer.role === 'item').length;
    const from = item === undefined ? null : pointIn(item.name);
    if (item === undefined || from === null || flying >= MAX_FLIGHTS || !tap.value?.toss) {
      return;
    }
    play(item, tossClip(tap.value.toss, input.now(), item.at, from));
  }

  function hit(click: TapClick): void {
    for (const layer of layers.value) {
      const point = layer.role === 'burst' ? click.pointIn(layer.name) : null;
      if (layer.role === 'burst' && point !== null) {
        play(layer, trackClip(layer.anim, input.now(), layer.at, point));
      }
    }
    if (tap.value?.zones !== undefined) {
      press(tap.value.zones, click);
    } else if (tap.value?.toss === undefined) {
      reach(step.value + 1);
    } else {
      toss(click);
    }
  }

  function isLit(layer: TapLayer): boolean {
    if (layer.role !== 'lit') {
      return false;
    }
    return layer.zone === undefined ? isOn(layer, step.value) : pressed.value.has(layer.zone);
  }

  // Each picture also stands hidden, so that it is loaded before the first click needs it.
  function waiting(layer: TapLayer): TapSprite {
    const drawn = { name: layer.name, depth: layer.depth };
    return {
      key: layer.name,
      layer: layer.role === 'lit' && layer.anim ? { ...drawn, anim: layer.anim } : drawn,
      after: layer.after,
      hidden: !isLit(layer),
      clip: null,
      done: noop,
    };
  }

  function played(item: Playing): TapSprite {
    const { id, layer, clip } = item;
    return {
      key: `${layer.name}#${String(id)}`,
      layer: { name: layer.name, depth: layer.depth },
      after: layer.after,
      hidden: false,
      clip,
      done: (): void => {
        finish(item);
      },
    };
  }

  const sprites = computed(() =>
    layers.value.flatMap((layer) => [
      waiting(layer),
      ...playing.value.filter((item) => item.layer.name === layer.name).map(played),
    ]),
  );

  watch(
    [input.scene, input.time, input.live],
    () => {
      restart();
      playing.value = [];
    },
    { flush: 'sync' },
  );

  return { sprites, hit };
}
