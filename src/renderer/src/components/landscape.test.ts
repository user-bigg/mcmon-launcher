// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayerAnimation, Scene, SceneLayer, TapLayer, TrackAnimation } from '@shared/scenes';
import { CONTEXT_KEY } from '../composables/context';
import {
  BUILTIN_SCENE,
  builtinLayerUrl,
  builtinSinkRows,
  STAND_IN_AFTER_MS,
  STAND_IN_HOLD_MS,
} from '../lib/builtin-scene';
import PixelLandscape from './PixelLandscape.vue';

const BASE = 'https://cdn.example/landscapes';

function anim(patch: Partial<LayerAnimation> & Pick<LayerAnimation, 'type'>): LayerAnimation {
  return { dur: 3, delay: 0, amp: 2, dir: 1, still: 1, ...patch };
}

function pulseScene(day: SceneLayer[]): Scene {
  return {
    key: 'pulse21',
    name: 'Деревня',
    pack: 'pulse',
    purpose: 'pulse',
    focus: 0.5,
    skies: { day: '#0a1232', sunset: '#0a1232', night: '#0a1232' },
    layers: { day, sunset: day, night: day },
  };
}

const layers: SceneLayer[] = [
  { name: 'sky', depth: 0 },
  { name: 'snow', depth: 0.2, anim: anim({ type: 'drift', dur: 60, dir: -1 }) },
  { name: 'rain', depth: 0.6, anim: anim({ type: 'fall', dur: 0.8, delay: 0.4 }) },
  { name: 'lamp', depth: 0.45, anim: anim({ type: 'pulse', dur: 3, delay: 1.5 }) },
  { name: 'stars', depth: 0.1, anim: anim({ type: 'blip', dur: 7, still: 0 }) },
  { name: 'odd', depth: 0.3, anim: anim({ type: 'still', dur: 0, still: 0.4 }) },
  { name: 'ground', depth: 1 },
];

let wrapper: VueWrapper | undefined;

async function mountScene(props: Record<string, unknown> = {}): Promise<VueWrapper> {
  wrapper = mount(PixelLandscape, {
    props: { scene: pulseScene(layers), base: BASE, time: 'day', height: 64, ...props },
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}

function picture(view: VueWrapper, layer: string): HTMLElement {
  const node = view.find(`[data-layer="${layer}"]`).element.firstElementChild;
  if (!(node instanceof HTMLElement)) {
    throw new Error(`layer ${layer} missing`);
  }
  return node;
}

function reducedMotion(reduce: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: reduce && query.includes('reduce'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
}

beforeEach(() => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  reducedMotion(false);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('layer animations', () => {
  it('a layer with anim gets keyframes and dur, delay and step variables', async () => {
    const view = await mountScene();
    const lamp = picture(view, 'lamp');
    expect(lamp.classList).toContain('landscape-anim-pulse');
    expect(lamp.style.getPropertyValue('--lx-anim-dur')).toBe('3s');
    expect(lamp.style.getPropertyValue('--lx-anim-delay')).toBe('1.5s');
    expect(lamp.style.opacity).toBe('1');
    const rain = picture(view, 'rain');
    expect(rain.classList).toContain('landscape-anim-fall');
    expect(rain.style.getPropertyValue('--lx-anim-timing')).toBe('steps(88)');
    expect(rain.style.getPropertyValue('--lx-anim-delay')).toBe('0.4s');
  });

  it('drift — a strip of three copies along X, fall — of two along Y', async () => {
    const view = await mountScene();
    const snow = picture(view, 'snow');
    expect(snow.classList).toContain('landscape-strip');
    expect(snow.classList).toContain('landscape-anim-drift-back');
    expect(snow.style.getPropertyValue('--lx-anim-timing')).toBe('steps(384)');
    expect(snow.querySelectorAll('img')).toHaveLength(3);
    expect(view.find('[data-layer="snow"]').attributes('data-drifts')).toBe('');
    const rain = picture(view, 'rain');
    expect(rain.classList).toContain('landscape-strip-y');
    expect(rain.querySelectorAll('img')).toHaveLength(2);
    expect(view.find('[data-layer="rain"]').attributes('data-drifts')).toBeUndefined();
  });

  it('a layer without anim and with an unknown type is not animated', async () => {
    const view = await mountScene();
    expect(picture(view, 'ground').className).toBe('landscape-image');
    const odd = picture(view, 'odd');
    expect(odd.className).toBe('landscape-image');
    expect(odd.style.opacity).toBe('0.4');
  });

  it('thumbnail is still: a layer with still 0 is hidden, no strips', async () => {
    const view = await mountScene({ still: true });
    expect(view.findAll('.landscape-anim')).toHaveLength(0);
    expect(view.findAll('[data-drifts]')).toHaveLength(0);
    expect(view.findAll('.landscape-strip-y')).toHaveLength(0);
    expect(picture(view, 'stars').style.opacity).toBe('0');
    expect(picture(view, 'lamp').style.opacity).toBe('1');
  });

  it('with prefers-reduced-motion there are no animations, a still frame', async () => {
    reducedMotion(true);
    const view = await mountScene();
    expect(view.findAll('.landscape-anim')).toHaveLength(0);
    expect(picture(view, 'stars').style.opacity).toBe('0');
  });

  it('animations are paused in a hidden window', async () => {
    const view = await mountScene();
    const root = view.find('.landscape');
    expect(root.classes()).toContain('is-running');
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    expect(root.classes()).not.toContain('is-running');
    expect(view.findAll('.landscape-anim').length).toBeGreaterThan(0);
  });

  it('animations are paused off-screen', async () => {
    let report: IntersectionObserverCallback | undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();

        constructor(callback: IntersectionObserverCallback) {
          report = callback;
        }
      },
    );
    const view = await mountScene();
    report?.([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
    await flushPromises();
    expect(view.find('.landscape').classes()).not.toContain('is-running');
  });
});

describe('a layer on a track', () => {
  interface FakeAnimation {
    layer: string | undefined;
    keyframes: Keyframe[];
    timing: KeyframeAnimationOptions;
    state: string;
    startTime?: number;
  }

  let animations: FakeAnimation[] = [];

  function beast(shown?: [number, number][]): LayerAnimation {
    return anim({
      type: 'track',
      dur: 4,
      delay: 0.5,
      still: 0,
      track: {
        path: [
          [0, 0, 0, 2],
          [0.5, 96, -44, 0],
          [1, 0, 0, 0],
        ],
        ...(shown === undefined ? {} : { shown }),
      },
    });
  }

  const tracked = pulseScene([
    {
      name: 'stand',
      depth: 1,
      anim: beast([
        [0, 1],
        [0.5, 0],
        [1, 1],
      ]),
    },
    { name: 'bird', depth: 1, anim: beast() },
    { name: 'ground', depth: 1 },
  ]);

  const states = (): string[] => animations.map((item) => item.state);

  beforeEach(() => {
    animations = [];
    HTMLElement.prototype.animate = function (this: HTMLElement, keyframes, timing): Animation {
      const item: FakeAnimation = {
        layer: this.parentElement?.dataset.layer,
        keyframes: keyframes as Keyframe[],
        timing: timing as KeyframeAnimationOptions,
        state: 'running',
      };
      animations.push(item);
      return {
        set startTime(value: number) {
          item.startTime = value;
          item.state = 'running';
        },
        pause: () => (item.state = 'paused'),
        cancel: () => (item.state = 'cancelled'),
      } as unknown as Animation;
    };
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  });

  it('moves and switches by two animations: steps never fade a pose', async () => {
    const view = await mountScene({ scene: tracked });
    expect(animations.map((item) => item.layer)).toEqual(['stand', 'stand', 'bird']);
    expect(animations[0]?.keyframes).toEqual([
      { offset: 0, transform: 'translate(0%, 0%)', easing: 'steps(2)' },
      { offset: 0.5, transform: 'translate(25%, -25%)', easing: 'step-end' },
      { offset: 1, transform: 'translate(0%, 0%)', easing: 'step-end' },
    ]);
    expect(animations[1]?.keyframes).toEqual([
      { offset: 0, opacity: 1, easing: 'step-end' },
      { offset: 0.5, opacity: 0, easing: 'step-end' },
      { offset: 1, opacity: 1, easing: 'step-end' },
    ]);
    expect(animations[0]?.timing).toEqual({ duration: 4000, delay: 500, iterations: Infinity });
    expect(picture(view, 'stand').className).toBe('landscape-image');
  });

  it('without shown a layer is seen all the way, even with still 0', async () => {
    const view = await mountScene({ scene: tracked });
    expect(picture(view, 'bird').style.opacity).toBe('1');
    await view.setProps({ still: true });
    expect(picture(view, 'bird').style.opacity).toBe('0');
    expect(states()).toEqual(['cancelled', 'cancelled', 'cancelled']);
  });

  it('pauses while the window is not in focus and goes on from the same place', async () => {
    await mountScene({ scene: tracked });
    window.dispatchEvent(new Event('blur'));
    await flushPromises();
    expect(states()).toEqual(['paused', 'paused', 'paused']);
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(states()).toEqual(['running', 'running', 'running']);
  });

  it('all tracks keep one start, also after a pause', async () => {
    await mountScene({ scene: tracked });
    const starts = (): number => new Set(animations.map((item) => item.startTime)).size;
    expect(starts()).toBe(1);
    window.dispatchEvent(new Event('blur'));
    await flushPromises();
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(starts()).toBe(1);
    expect(animations[0]?.startTime).toBeTypeOf('number');
  });

  it('starts paused in a window that is not in focus', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    await mountScene({ scene: tracked });
    expect(states()).toEqual(['paused', 'paused', 'paused']);
  });

  it('does not start over when the layers load', async () => {
    const view = await mountScene({ scene: tracked });
    for (const image of view.findAll('img')) {
      await image.trigger('load');
    }
    expect(states()).toEqual(['running', 'running', 'running']);
  });

  it('a new scene drops the old track, and so does leaving the screen', async () => {
    const view = await mountScene({ scene: tracked });
    await view.setProps({
      scene: {
        ...tracked,
        key: 'other',
        layers: pulseScene([{ name: 'stand', depth: 1, anim: beast() }]).layers,
      },
    });
    expect(states()).toEqual(['cancelled', 'cancelled', 'cancelled', 'running']);
    view.unmount();
    expect(states().at(-1)).toBe('cancelled');
  });

  it('a thumbnail and reduced motion show the still frame', async () => {
    const view = await mountScene({ scene: tracked, still: true });
    expect(picture(view, 'stand').style.opacity).toBe('0');
    view.unmount();
    reducedMotion(true);
    await mountScene({ scene: tracked });
    expect(animations.filter((item) => item.state !== 'cancelled')).toEqual([]);
  });
});

describe('layer loading', () => {
  it('the scene reveals only once all layers have loaded', async () => {
    const view = await mountScene();
    const root = view.find<HTMLElement>('.landscape');
    const images = view.findAll('img');
    expect(root.classes()).not.toContain('is-ready');
    for (const image of images.slice(0, -1)) {
      await image.trigger('load');
    }
    expect(root.classes()).not.toContain('is-ready');
    await images.at(-1)?.trigger('load');
    expect(root.classes()).toContain('is-ready');
  });

  it('a layer that failed to load is not a drawn one: the built-in scene comes at once and stays', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = await mountScene();
    const images = view.findAll('img');
    for (const image of images.slice(0, -1)) {
      await image.trigger('load');
    }
    await images.at(-1)?.trigger('error');
    const root = view.find<HTMLElement>('.landscape');
    expect(root.classes()).not.toContain('is-ready');
    expect(root.classes()).toContain('is-stand-in');
    expect(view.findAll('[data-layer^="builtin-"]')).not.toHaveLength(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(root.classes()).toContain('is-stand-in');
  });

  it('where nothing stands in, a failed layer does not hold the rest back', async () => {
    const view = await mountScene({ standIn: false });
    for (const image of view.findAll('img')) {
      await image.trigger('error');
    }
    expect(view.find('.landscape').classes()).toContain('is-ready');
  });
});

describe('landscape clock', () => {
  it("'auto' time starts the clock after mounting and changes with the hour", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let now = new Date('2026-10-03T20:30:00Z');
    wrapper = mount(PixelLandscape, {
      props: { scene: pulseScene(layers), base: BASE, time: 'day', height: 64 },
      attachTo: document.body,
      global: { provide: { [CONTEXT_KEY as symbol]: { now: (): Date => now } } },
    });
    await flushPromises();
    const root = (): string | undefined => wrapper?.find('[data-scene]').attributes('data-scene');
    expect(root()).toBe('pulse21-day');
    await wrapper.setProps({ time: 'auto' });
    expect(root()).toBe('pulse21-night');
    now = new Date('2026-10-04T09:00:00Z');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(root()).toBe('pulse21-day');
  });
});

describe('the built-in scene standing in', () => {
  function builtin(view: VueWrapper): string[] {
    return view
      .findAll('[data-layer^="builtin-"]')
      .map((layer) => layer.attributes('data-layer') ?? '');
  }

  async function loadOwn(view: VueWrapper): Promise<void> {
    for (const image of view.findAll('.is-pending img')) {
      await image.trigger('load');
    }
  }

  it('is drawn when the layers of the scene are not there in time, with the same parallax', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = await mountScene();
    expect(builtin(view)).toEqual([]);
    await vi.advanceTimersByTimeAsync(STAND_IN_AFTER_MS);
    expect(builtin(view)).toEqual(BUILTIN_SCENE.layers.day.map((layer) => `builtin-${layer.name}`));
    const root = view.find<HTMLElement>('.landscape');
    expect(root.classes()).toContain('is-stand-in');
    expect(root.classes()).not.toContain('is-ready');
    expect(root.element.style.getPropertyValue('--lx-scene-sky')).toBe(BUILTIN_SCENE.skies.day);
    expect(view.find('[data-layer="builtin-ground"]').attributes('data-depth')).toBe('1');
    expect(view.find('[data-layer="builtin-ground"]').classes()).not.toContain('is-pending');
    expect(view.find('[data-layer="ground"]').classes()).toContain('is-pending');
    expect(picture(view, 'builtin-clouds').classList).toContain('landscape-anim-drift');
  });

  it('gives way to the scene when it comes: the scene fades in over it, then it is removed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = await mountScene();
    await vi.advanceTimersByTimeAsync(STAND_IN_AFTER_MS);
    await loadOwn(view);
    const root = view.find<HTMLElement>('.landscape');
    expect(root.classes()).toContain('is-ready');
    expect(view.findAll('.is-pending')).toHaveLength(0);
    expect(builtin(view)).not.toEqual([]);
    expect(root.element.style.getPropertyValue('--lx-scene-sky')).toBe('#0a1232');
    await vi.advanceTimersByTimeAsync(STAND_IN_HOLD_MS);
    expect(builtin(view)).toEqual([]);
    expect(root.classes()).not.toContain('is-stand-in');
  });

  it('is never drawn for a scene whose layers come in time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = await mountScene();
    const seen = [builtin(view).length];
    await vi.advanceTimersByTimeAsync(STAND_IN_AFTER_MS - 1);
    seen.push(builtin(view).length);
    await loadOwn(view);
    seen.push(builtin(view).length);
    await vi.advanceTimersByTimeAsync(60_000);
    seen.push(builtin(view).length);
    expect(seen).toEqual([0, 0, 0, 0]);
  });

  it('keeps standing while a scene it replaced is still loading', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = await mountScene({ scene: BUILTIN_SCENE, base: builtinLayerUrl });
    expect(builtin(view)).toEqual([]);
    await view.setProps({ scene: pulseScene(layers), base: BASE });
    await flushPromises();
    expect(builtin(view)).not.toEqual([]);
    expect(view.find('.landscape').classes()).toContain('is-stand-in');
  });

  it('stands still with reduced motion and is not used where it is switched off', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    reducedMotion(true);
    const view = await mountScene();
    await vi.advanceTimersByTimeAsync(STAND_IN_AFTER_MS);
    expect(builtin(view)).not.toEqual([]);
    expect(view.findAll('.landscape-anim')).toHaveLength(0);
    expect(view.find('.landscape').classes()).not.toContain('is-moving');
    view.unmount();
    const plain = await mountScene({ standIn: false });
    await vi.advanceTimersByTimeAsync(STAND_IN_AFTER_MS * 2);
    expect(builtin(plain)).toEqual([]);
  });
});

describe('the frame of the built-in scene', () => {
  it.each([
    [165, 0],
    [140, 5],
    [64, 0],
    [56, 0],
    [52, 3],
    [42, 6],
  ])('a frame of %i rows lowers the scene by %i', (rows, sink) => {
    expect(builtinSinkRows(rows)).toBe(sink);
  });

  it('lowers only its own layers, by whole pixels of the scene', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(104);
    const view = await mountScene({ scene: BUILTIN_SCENE, base: builtinLayerUrl, height: 52 });
    const root = view.find<HTMLElement>('.landscape');
    expect(root.element.style.getPropertyValue('--lx-builtin-sink')).toBe('6px');
    expect(view.findAll('.landscape-layer.is-builtin')).toHaveLength(
      BUILTIN_SCENE.layers.day.length,
    );
    await view.setProps({ scene: pulseScene(layers), base: BASE });
    expect(view.find('[data-layer="ground"]').classes()).not.toContain('is-builtin');
  });
});

describe('a click on the cover', () => {
  const once = anim({
    type: 'track',
    still: 0,
    track: {
      path: [
        [0, 0, 0, 0],
        [1, 0, 0, 0],
      ],
    },
  }) as TrackAnimation;
  const chips: TapLayer = {
    name: 'chips',
    depth: 1,
    after: 'sky',
    role: 'burst',
    at: [0, 0],
    anim: once,
  };
  const tapped: Scene = {
    ...pulseScene([{ name: 'sky', depth: 0 }]),
    tap: { steps: 1, layers: { day: [chips], sunset: [chips], night: [chips] } },
  };

  const names = (view: VueWrapper): (string | undefined)[] =>
    view.findAll('[data-layer]').map((node) => node.attributes('data-layer'));

  const cover = (view: VueWrapper): Element => view.find('.landscape').element;

  function click(target: Element, clientY = 10): void {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY }));
  }

  beforeEach(() => {
    HTMLElement.prototype.animate = (): Animation =>
      ({
        play: vi.fn(),
        pause: vi.fn(),
        cancel: vi.fn(),
        addEventListener: vi.fn(),
      }) as unknown as Animation;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 768, 104),
    );
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  });

  async function loaded(props: Record<string, unknown> = {}): Promise<VueWrapper> {
    const view = await mountScene({ scene: tapped, tappable: true, ...props });
    for (const layer of ['sky', 'chips']) {
      await view.find(`[data-layer="${layer}"] img`).trigger('load');
    }
    return view;
  }

  it('waits for its pictures, which do not hold back the cover', async () => {
    const view = await mountScene({ scene: tapped, tappable: true });
    expect(names(view)).toEqual(['sky']);
    await view.find('[data-layer="sky"] img').trigger('load');
    expect(view.find('.landscape').classes()).toContain('is-ready');
    expect(names(view)).toEqual(['sky', 'chips']);
    click(cover(view));
    await flushPromises();
    expect(names(view)).toEqual(['sky', 'chips']);
    await view.find('[data-layer="chips"] img').trigger('load');
    click(cover(view));
    await flushPromises();
    expect(names(view)).toEqual(['sky', 'chips', 'chips']);
  });

  it('does not take clicks on a button, outside the cover or in a window without focus', async () => {
    const view = await loaded();
    const button = document.createElement('button');
    cover(view).after(button);
    click(button);
    click(cover(view), 200);
    await flushPromises();
    expect(names(view)).toEqual(['sky', 'chips']);
    window.dispatchEvent(new Event('blur'));
    await flushPromises();
    click(cover(view));
    await flushPromises();
    expect(names(view)).toEqual(['sky', 'chips']);
  });

  it('a tap layer named clouds is played, not drawn as a drifting strip', async () => {
    const clouds = [{ ...chips, name: 'clouds' }];
    const scene = {
      ...tapped,
      tap: { steps: 1, layers: { day: clouds, sunset: clouds, night: clouds } },
    };
    const view = await mountScene({ scene, tappable: true });
    await view.find('[data-layer="sky"] img').trigger('load');
    await view.find('[data-layer="clouds"] img').trigger('load');
    click(cover(view));
    await flushPromises();
    expect(names(view)).toEqual(['sky', 'clouds', 'clouds']);
    expect(view.findAll('.landscape-strip')).toHaveLength(0);
  });

  it.each([
    ['in view holds the finale back', [300, 120, 10, 10], ['chips', 'cow']],
    ['above the cover does not', [300, 0, 10, 10], ['chips', 'cow', 'feast']],
  ] as const)(
    'a zone is found on its own moved layer; another zone %s',
    async (_case, box, seen) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(768);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        return new DOMRect(this.dataset.layer === 'isle' ? -100 : 0, 0, 768, 104);
      });
      const react = { depth: 1, after: 'sky', role: 'react', anim: once } as const;
      const parts: TapLayer[] = [
        chips,
        { ...react, name: 'cow', zone: 'isle' },
        { ...react, name: 'feast', on: [2] },
      ];
      const scene: Scene = {
        ...pulseScene([
          { name: 'sky', depth: 0 },
          { name: 'isle', depth: 1 },
        ]),
        tap: {
          steps: 2,
          zones: [
            { layer: 'isle', box: [50, 120, 10, 20] },
            { layer: 'sky', box },
          ],
          layers: { day: parts, sunset: parts, night: parts },
        },
      };
      const view = await mountScene({ scene, tappable: true });
      for (const layer of ['sky', 'isle', 'chips', 'cow', 'feast']) {
        await view.find(`[data-layer="${layer}"] img`).trigger('load');
      }
      const played = (): (string | undefined)[] =>
        view.findAll('[data-tap]:not(.is-hidden)').map((node) => node.attributes('data-layer'));
      click(cover(view), 60);
      await flushPromises();
      expect(played()).toEqual(['chips']);
      click(cover(view));
      await flushPromises();
      expect(played()).toEqual(seen);
    },
  );

  it('is off with reduced motion and where it was not asked for', async () => {
    const off = await mountScene({ scene: tapped });
    await off.find('[data-layer="sky"] img').trigger('load');
    expect(names(off)).toEqual(['sky']);
    off.unmount();
    reducedMotion(true);
    const reduced = await mountScene({ scene: tapped, tappable: true });
    await reduced.find('[data-layer="sky"] img').trigger('load');
    expect(names(reduced)).toEqual(['sky']);
  });
});

describe('a cover that watches the pointer', () => {
  const watched = pulseScene([
    { name: 'sky', depth: 0 },
    { name: 'face', depth: 0, look: { at: [192, 130], reach: [4, 2], range: [90, 60] } },
    { name: 'lamp', depth: 0, near: { at: [192, 130], radius: 60 } },
  ]);

  const layer = (view: VueWrapper, name: string): HTMLElement =>
    view.find<HTMLElement>(`[data-layer="${name}"]`).element;

  async function frames(count: number): Promise<void> {
    for (let at = 0; at < count; at += 1) {
      await new Promise((done) => requestAnimationFrame(done));
    }
  }

  function point(clientX: number, clientY: number): void {
    window.dispatchEvent(new PointerEvent('pointermove', { clientX, clientY }));
  }

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(768);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(104);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 768, 104),
    );
  });

  it('turns to it anywhere in the window, lights up near it and rests without focus', async () => {
    const view = await mountScene({ scene: watched });
    expect(layer(view, 'lamp').classList).toContain('is-near');
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('');
    point(384, 12);
    await frames(2);
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('1');
    point(384, 5000);
    await frames(60);
    expect(layer(view, 'face').style.transform).toBe('translate3d(0px, 4px, 0)');
    expect(layer(view, 'sky').style.transform).toBe('translate3d(0px, 0px, 0)');
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('0');
    window.dispatchEvent(new Event('blur'));
    await flushPromises();
    expect(layer(view, 'face').style.transform).toBe('');
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('');
    point(384, 12);
    await frames(2);
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('');
  });

  it('adds the look to the parallax of the layer', async () => {
    const look = { at: [0, 0], reach: [10, 0], range: [1, 1] } as const;
    const scene = pulseScene([
      { name: 'body', depth: 1 },
      { name: 'face', depth: 1, look },
      { name: 'sky', depth: 0 },
    ]);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700);
    const view = await mountScene({ scene });
    layer(view, 'sky').dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, clientX: 600, clientY: 50 }),
    );
    await frames(120);
    const across = (name: string): number =>
      Number.parseFloat(layer(view, name).style.transform.slice('translate3d('.length));
    expect(across('body')).toBeLessThan(0);
    expect(across('face') - across('body')).toBe(20);
  });

  it('does not follow a finger, and a scene that does not look lets the pointer go', async () => {
    const view = await mountScene({ scene: watched });
    window.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 384, clientY: 12, pointerType: 'touch' }),
    );
    await frames(2);
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('');
    const dropped = vi.spyOn(window, 'removeEventListener');
    await view.setProps({ scene: { ...pulseScene([{ name: 'sky', depth: 0 }]), key: 'plain' } });
    expect(dropped).toHaveBeenCalledWith('pointermove', expect.any(Function));
    await view.setProps({ scene: watched });
    point(384, 12);
    await frames(2);
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('1');
  });

  it('rests with reduced motion', async () => {
    reducedMotion(true);
    const view = await mountScene({ scene: watched });
    point(384, 12);
    await frames(2);
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('');
  });

  it.each([{ still: true }, { parallax: false }])('rests with %o', async (props) => {
    const view = await mountScene({ scene: watched, ...props });
    point(384, 5000);
    await frames(2);
    expect(layer(view, 'face').style.transform).toBe('');
    expect(layer(view, 'lamp').style.getPropertyValue('--lx-near')).toBe('');
  });
});
