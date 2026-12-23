import { computed, ref, shallowRef, watch, type ComputedRef } from 'vue';
import type {
  Scene,
  SceneLayer,
  ScenePoint,
  SceneTime,
  TapItem,
  TapLayer,
  TapReact,
} from '@shared/scenes';
import { tossClip, trackClip, type Clip } from '../lib/scene-tap';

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

interface SceneTapState {
  sprites: ComputedRef<TapSprite[]>;
  hit: (pointIn: (layer: string) => ScenePoint | null) => void;
}

function isOn(layer: { on?: number[] }, step: number): boolean {
  return step > 0 && (layer.on?.includes(step) ?? true);
}

function noop(): void {
  return undefined;
}

export function useSceneTap(input: SceneTapInput): SceneTapState {
  const step = ref(0);
  const playing = shallowRef<readonly Playing[]>([]);
  let lastId = 0;
  let finale: number | null = null;

  const tap = computed(() => (input.live() ? input.scene().tap : undefined));
  const layers = computed(() => tap.value?.layers[input.time()] ?? []);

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
      advance();
    }
    if (id === finale) {
      finale = null;
      step.value = 0;
    }
  }

  function advance(): void {
    if (tap.value === undefined || finale !== null) {
      return;
    }
    step.value += 1;
    const reacts = layers.value
      .filter((layer): layer is TapReact => layer.role === 'react' && isOn(layer, step.value))
      .map((layer) => ({
        id: play(layer, trackClip(layer.anim, input.now())),
        dur: layer.anim.dur,
      }));
    if (step.value < tap.value.steps) {
      return;
    }
    const longest = reacts.toSorted((a, b) => b.dur - a.dur)[0];
    if (longest === undefined) {
      step.value = 0;
    } else {
      finale = longest.id;
    }
  }

  function toss(pointIn: (layer: string) => ScenePoint | null): void {
    const items = layers.value.filter((layer): layer is TapItem => layer.role === 'item');
    const item = items[Math.floor(Math.random() * items.length)];
    const flying = playing.value.filter(({ layer }) => layer.role === 'item').length;
    const from = item === undefined ? null : pointIn(item.name);
    if (item === undefined || from === null || flying >= MAX_FLIGHTS || !tap.value?.toss) {
      return;
    }
    play(item, tossClip(tap.value.toss, input.now(), item.at, from));
  }

  function hit(pointIn: (layer: string) => ScenePoint | null): void {
    for (const layer of layers.value) {
      const point = layer.role === 'burst' ? pointIn(layer.name) : null;
      if (layer.role === 'burst' && point !== null) {
        play(layer, trackClip(layer.anim, input.now(), layer.at, point));
      }
    }
    if (tap.value?.toss === undefined) {
      advance();
    } else {
      toss(pointIn);
    }
  }

  // Each picture also stands hidden, so that it is loaded before the first click needs it.
  function waiting(layer: TapLayer): TapSprite {
    const drawn = { name: layer.name, depth: layer.depth };
    return {
      key: layer.name,
      layer: layer.role === 'lit' && layer.anim ? { ...drawn, anim: layer.anim } : drawn,
      after: layer.after,
      hidden: layer.role !== 'lit' || !isOn(layer, step.value),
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
      step.value = 0;
      finale = null;
      playing.value = [];
    },
    { flush: 'sync' },
  );

  return { sprites, hit };
}
