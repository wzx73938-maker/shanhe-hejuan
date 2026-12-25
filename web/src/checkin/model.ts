import type { AttractionType } from 'travel-map-shared';

export const MAX_CHECKIN_PHOTOS = 6;
export const MAX_PHOTO_EDGE = 1600;
export const MAX_PHOTO_BYTES = 450000;

export interface CheckinPhoto {
  id: string;
  width: number;
  height: number;
  caption: string;
}

export interface CheckinPhotoDraft extends CheckinPhoto {
  dataUrl: string;
}

/** Saved attraction reference only. The visitor's precise location is never persisted. */
export interface CheckinLandmark {
  id: string;
  name: string;
  type: AttractionType;
  location: [number, number];
  regionAdcode: string;
}

export interface CheckinRecord {
  id: string;
  landmark: CheckinLandmark;
  visitedOn: string;
  createdAt: number;
  kind: 'nearby' | 'manual';
  note: string;
  title?: string;
  photos?: CheckinPhoto[];
  verification?: {
    distanceMeters: number;
    accuracyMeters: number;
    radiusMeters: number;
    verifiedAt: number;
    coordinateMethod: 'wgs84-to-gcj02-approx';
  };
}

export interface SaveCheckinInput {
  landmark: CheckinLandmark;
  visitedOn: string;
  note: string;
  title?: string;
  photos?: CheckinPhotoDraft[];
  verification?: CheckinRecord['verification'];
}

export interface UpdateCheckinInput {
  title: string;
  note: string;
  photos: CheckinPhotoDraft[];
}

export function localDay(timestamp = Date.now()): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) throw new Error('日期无效');
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
