export interface MediaAsset {
  id: string;
  path: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  hasVideo: boolean;
  thumbnail: string | null;
  size: number;
}

export interface Clip {
  id: string;
  mediaId: string;
  start: number;
  inSec: number;
  outSec: number;
}

export interface Track {
  id: string;
  kind: 'video' | 'audio';
  name: string;
  clips: Clip[];
}

export interface Project {
  version: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  createdAt: string;
  updatedAt: string;
  tracks: Track[];
  media: MediaAsset[];
}

export declare function uid(prefix?: string): string;
export declare function createProject(opts?: { name?: string; width?: number; height?: number; fps?: number }): Project;
export declare function touch(project: Project): Project;
export declare function addMedia(project: Project, asset: MediaAsset): { project: Project; asset: MediaAsset };
export declare function findMedia(project: Project, idOrPath: string): MediaAsset | null;
export declare function findClip(project: Project, clipId: string): { track: Track; clip: Clip } | null;
export declare function clipDuration(clip: Clip): number;
export declare function clipEnd(clip: Clip): number;
export declare function projectDuration(project: Project): number;
export declare function trackOf(project: Project, trackId: string): Track | null;
export declare function addClip(project: Project, opts: { mediaId: string; trackId?: string; start?: number; inSec?: number; outSec?: number }): { project: Project; clip: Clip };
export declare function moveClip(project: Project, clipId: string, start: number, targetTrackId?: string): { project: Project; clip: Clip };
export declare function trimClip(project: Project, clipId: string, edge: 'in' | 'out', deltaSec: number): { project: Project; clip: Clip };
export declare function splitClip(project: Project, clipId: string, atTime: number): { project: Project; left: Clip; right: Clip };
export declare function deleteClip(project: Project, clipId: string): Project;
export declare function deleteMedia(project: Project, mediaId: string): Project;
export declare function addTrack(project: Project, kind: 'video' | 'audio'): { project: Project; track: Track };
export declare function removeTrack(project: Project, trackId: string): Project;
export declare function validateProject(input: unknown): Project;
