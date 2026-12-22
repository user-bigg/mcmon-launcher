import { computed, ref, shallowRef, type Ref } from 'vue';
import type { Scene, SceneTime } from '@shared/scenes';
import {
  pickScene,
  type LayerRef,
  type LayerSource,
  type ScenePick,
  type ScenePlace,
} from '../lib/landscape';
import {
  BUILTIN_SCENE,
  BUILTIN_SCENE_KEY,
  builtinLayerUrl,
  STAND_IN_AFTER_MS,
} from '../lib/builtin-scene';
import { demoScenes } from '../mock/scenes-demo';
import type { LauncherContext } from './context';
import { useStores } from './context';
import type { LoadStatus } from './resource';

export interface ScenesStore {
  status: Ref<LoadStatus>;
  base: LayerSource;
  scene: (key: string) => Scene | undefined;
  sceneFor: (place: ScenePlace, at?: Date) => ScenePick | undefined;
  prefetch: (pick: ScenePick | undefined) => void;
  ready: (pick: ScenePick) => boolean;
  load: () => Promise<void>;
  dispose: () => void;
}

type FolderFiles = Record<string, string>;

const RETRY_MS = 30_000;
const RETRY_MAX_MS = 10 * 60_000;
const UNKNOWN_SCENE_PAUSE_MS = 10 * 60_000;
// Asking again changes nothing about these answers, unlike a dead network.
const REFUSALS: readonly string[] = ['not-found', 'invalid-response', 'invalid-request'];

function retryDelay(failures: number): number {
  return Math.min(RETRY_MS * 2 ** Math.max(failures - 1, 0), RETRY_MAX_MS);
}

function whenOnlineOrAfter(ms: number, run: () => void): () => void {
  const events = typeof window === 'undefined' ? undefined : window;
  let timer: ReturnType<typeof setTimeout> | undefined = undefined;
  const cancel = (): void => {
    clearTimeout(timer);
    events?.removeEventListener('online', fire);
  };
  const fire = (): void => {
    cancel();
    run();
  };
  timer = setTimeout(fire, ms);
  events?.addEventListener('online', fire);
  return cancel;
}

function folderOf(scene: string, time: SceneTime): string {
  return `${scene}-${time}`;
}

export function createScenes(context: LauncherContext): ScenesStore {
  const scenes = shallowRef<Scene[]>(context.demo ? demoScenes : []);
  const byKey = shallowRef<ReadonlyMap<string, Scene>>(new Map());
  const status = ref<LoadStatus>(context.demo ? 'ready' : 'loading');
  const files = ref<Record<string, FolderFiles>>({});
  const requested = new Set<string>();
  const failed = new Map<string, { scene: string; time: SceneTime }>();
  let folderFailures = 0;
  let folderRetryPending = false;
  let disposed = false;
  const pendingRetries = new Set<() => void>();
  // A manifest that is not there in time, or failed, is stood in for by the built-in scene,
  // until the real one comes.
  const late = ref(false);
  const lateTimer = context.demo
    ? undefined
    : setTimeout(() => {
        late.value = true;
      }, STAND_IN_AFTER_MS);
  const standIn = computed(() => late.value && scenes.value.length === 0);

  function retry(ms: number, run: () => void): void {
    if (disposed) {
      return;
    }
    const cancel = whenOnlineOrAfter(ms, () => {
      pendingRetries.delete(cancel);
      run();
    });
    pendingRetries.add(cancel);
  }

  function retryFolders(): void {
    if (folderRetryPending) {
      return;
    }
    folderRetryPending = true;
    folderFailures += 1;
    retry(retryDelay(folderFailures), () => {
      folderRetryPending = false;
      const pending = [...failed.values()];
      failed.clear();
      for (const item of pending) {
        void ensure(item.scene, item.time);
      }
    });
  }

  async function ensure(scene: string, time: SceneTime): Promise<void> {
    const folder = folderOf(scene, time);
    const result = await context.api.site.ensureScene(scene, time);
    if (result.ok) {
      files.value = { ...files.value, [folder]: result.value.layers };
      if (failed.size === 0 && !folderRetryPending) {
        folderFailures = 0;
      }
      return;
    }
    failed.set(folder, { scene, time });
    retryFolders();
  }

  function base(layer: LayerRef): string {
    if (layer.scene === BUILTIN_SCENE_KEY) {
      return builtinLayerUrl(layer);
    }
    const folder = folderOf(layer.scene, layer.time);
    const ready = files.value[folder];
    if (ready === undefined && !requested.has(folder)) {
      requested.add(folder);
      queueMicrotask(() => {
        void ensure(layer.scene, layer.time);
      });
    }
    return ready?.[layer.layer] ?? '';
  }

  let listRetryPending = false;

  function retryLater(): void {
    if (listRetryPending) {
      return;
    }
    listRetryPending = true;
    retry(RETRY_MS, () => {
      listRetryPending = false;
      void load();
    });
  }

  const askedAt = new Map<string, number>();
  const asking = new Set<string>();
  let listing: Promise<boolean> | null = null;

  // A cover drawn for one server need not be in the common list, and the list itself is read
  // once at the start: a scene it does not know is asked for by its key.
  function askUnknown(key: string): void {
    const now = context.now().getTime();
    const asked = askedAt.get(key);
    if (
      context.demo ||
      scenes.value.length === 0 ||
      asking.has(key) ||
      (asked !== undefined && Math.abs(now - asked) < UNKNOWN_SCENE_PAUSE_MS)
    ) {
      return;
    }
    askedAt.set(key, now);
    asking.add(key);
    queueMicrotask(() => {
      void askSite(key, 0);
    });
  }

  async function askSite(key: string, failures: number): Promise<void> {
    if (disposed || (await answered(key))) {
      asking.delete(key);
      return;
    }
    retry(retryDelay(failures + 1), () => {
      void askSite(key, failures + 1);
    });
  }

  // A site that cannot give one scene by its key answers "not found" to all of them, so the
  // common list is asked past its day-long cache before the scene is given up.
  async function answered(key: string): Promise<boolean> {
    const result = await context.api.site.scene(key);
    if (result.ok) {
      byKey.value = new Map([...byKey.value, [key, result.value]]);
      return true;
    }
    return REFUSALS.includes(result.error.code) && (await readListAgain());
  }

  function readListAgain(): Promise<boolean> {
    listing ??= load(true).finally(() => {
      listing = null;
    });
    return listing;
  }

  function find(key: string): Scene | undefined {
    const known = scenes.value.find((scene) => scene.key === key) ?? byKey.value.get(key);
    if (known === undefined) {
      askUnknown(key);
    }
    return known;
  }

  // Tells whether the site itself has answered: an old list is given out when it is silent.
  async function load(revalidate = false): Promise<boolean> {
    if (context.demo) {
      return true;
    }
    const result = await context.api.site.scenes(revalidate);
    clearTimeout(lateTimer);
    if (result.ok) {
      scenes.value = result.value;
    } else if (scenes.value.length === 0) {
      retryLater();
    }
    late.value = scenes.value.length === 0;
    status.value = result.ok ? 'ready' : 'error';
    return result.ok && !result.stale;
  }

  return {
    status,
    base,
    scene: (key) => find(key) ?? (standIn.value ? BUILTIN_SCENE : undefined),
    sceneFor: (place, at = context.now()) =>
      pickScene(scenes.value, place, at) ??
      (standIn.value ? { scene: BUILTIN_SCENE, time: 'day', holiday: false } : undefined),
    prefetch: (pick): void => {
      if (pick === undefined || pick.scene.key === BUILTIN_SCENE_KEY) {
        return;
      }
      const folder = folderOf(pick.scene.key, pick.time);
      if (!requested.has(folder)) {
        requested.add(folder);
        void ensure(pick.scene.key, pick.time);
      }
    },
    ready: (pick): boolean =>
      pick.scene.key === BUILTIN_SCENE_KEY ||
      files.value[folderOf(pick.scene.key, pick.time)] !== undefined,
    load: async (): Promise<void> => {
      await load();
    },
    dispose: (): void => {
      disposed = true;
      clearTimeout(lateTimer);
      for (const cancel of pendingRetries) {
        cancel();
      }
      pendingRetries.clear();
    },
  };
}

export function useScenes(): ScenesStore {
  return useStores().scenes;
}
