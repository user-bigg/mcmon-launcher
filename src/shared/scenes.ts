import type { CoverTime } from './catalog';

export type SceneTime = Exclude<CoverTime, 'auto'>;

export const SCENE_PURPOSES = ['library', 'pulse', 'holiday', 'mood', 'studio'] as const;
export type ScenePurpose = (typeof SCENE_PURPOSES)[number];

export const SCENE_MOODS = ['calm', 'waiting', 'night', 'welcome'] as const;
export type SceneMood = (typeof SCENE_MOODS)[number];

export const LAYER_ANIMATIONS = [
  'alt',
  'blip',
  'bob',
  'burst',
  'drift',
  'fall',
  'flash',
  'flicker',
  'ignite',
  'launch',
  'liftoff',
  'meteor',
  'puff',
  'pulse',
  'quarter',
  'rise',
  'shed',
  'sway',
  'track',
  'twinkle',
] as const;
export type LayerAnimationType = (typeof LAYER_ANIMATIONS)[number];

export type TrackPoint = readonly [share: number, column: number, row: number, steps: number];
export type ShownPoint = readonly [share: number, opacity: number];

export interface LayerTrack {
  path: TrackPoint[];
  shown?: ShownPoint[];
}

export interface LayerAnimation {
  type: LayerAnimationType | 'still';
  dur: number;
  delay: number;
  amp: number;
  dir: 1 | -1;
  still: number;
  steps?: number;
  track?: LayerTrack;
}

export interface TrackAnimation extends LayerAnimation {
  track: LayerTrack;
}

export interface LayerLook {
  at: readonly [column: number, row: number];
  reach: readonly [columns: number, rows: number];
  range: readonly [columns: number, rows: number];
}

export interface LayerNear {
  at: readonly [column: number, row: number];
  radius: number;
}

export interface SceneLayer {
  name: string;
  depth: number;
  anim?: LayerAnimation;
  look?: LayerLook;
  near?: LayerNear;
}

interface TapLayerBase {
  name: string;
  depth: number;
  after: string;
}

export type ScenePoint = readonly [column: number, row: number];

export interface TapBurst extends TapLayerBase {
  role: 'burst';
  at: ScenePoint;
  anim: TrackAnimation;
}

export interface TapItem extends TapLayerBase {
  role: 'item';
  at: ScenePoint;
}

export interface TapReact extends TapLayerBase {
  role: 'react';
  anim: TrackAnimation;
  on?: number[];
  zone?: string;
  turn?: number[];
}

export interface TapLit extends TapLayerBase {
  role: 'lit';
  anim?: LayerAnimation;
  on?: number[];
  zone?: string;
  turn?: number[];
}

export type TapLayer = TapBurst | TapItem | TapReact | TapLit;

export interface TapToss {
  floor: number;
  goal: number;
  speed: number;
  gravity: number;
}

export interface TapZone {
  layer: string;
  box: readonly [column: number, row: number, columns: number, rows: number];
  turns?: number;
  random?: boolean;
  swap?: number;
}

export interface SceneTap {
  steps: number;
  toss?: TapToss;
  zones?: TapZone[];
  layers: Record<SceneTime, TapLayer[]>;
}

export interface SceneDates {
  from: string;
  to: string;
}

export interface SceneClock {
  from: string;
  to: string;
}

export interface Scene {
  key: string;
  name: string;
  pack: string;
  purpose: ScenePurpose;
  focus: number;
  skies: Record<SceneTime, string>;
  layers: Record<SceneTime, SceneLayer[]>;
  in_library?: boolean;
  hour?: number;
  dates?: SceneDates;
  time?: SceneClock;
  priority?: number;
  moods?: SceneMood[];
  tap?: SceneTap;
}

export const SCENE_TIMES: readonly SceneTime[] = ['day', 'sunset', 'night'];
export const SCENE_KEY_PATTERN = /^[a-z0-9-]{1,32}$/;
export const LAYER_NAME_PATTERN = /^[a-z0-9_-]{1,32}$/;
