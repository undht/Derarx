export type Gender = 'M' | 'F' | 'U';

export type DateQualifier = 'exact' | 'about' | 'before' | 'after' | 'decade';

export interface FuzzyDate {
  qualifier: DateQualifier;
  year?: number;
  month?: number; // 1-12
  day?: number;   // 1-31
  raw?: string;   // fallback text e.g. "весна 1943"
}

export type UnionType = 'marriage' | 'civil' | 'divorced' | 'widowed' | 'other';

export interface Person {
  id: string;
  lastName: string;          // Фамилия
  firstName: string;         // Имя
  patronymic: string;        // Отчество
  birthLastName: string;     // Фамилия при рождении
  gender: Gender;
  isLiving: boolean;
  birthDate?: FuzzyDate;
  birthPlace: string;
  deathDate?: FuzzyDate;
  deathPlace: string;
  note: string;              // Короткое примечание (до 140 символов)
  biography: string;         // Подробная биография
  avatarMediaId?: string;    // Ссылка на MediaItem в IndexedDB
  isRoot?: boolean;          // «Я» / главная персона по умолчанию
  createdAt: number;
  updatedAt: number;
}

/**
 * Bipartite Graph Union node:
 * Supports unlimited spouses/wives simultaneously or sequentially,
 * and allows marrying any two existing people in the tree (pedigree collapse).
 */
export interface Union {
  id: string;
  partnerIds: string[];      // 1 (single parent) or 2+ partners
  childIds: string[];        // Children belonging to this union
  type: UnionType;
  startDate?: FuzzyDate;
  endDate?: FuzzyDate;
  place: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export type EventCategory =
  | 'birth'
  | 'death'
  | 'marriage'
  | 'education'
  | 'work'
  | 'military'     // Военная служба / призыв
  | 'relocation'   // Переезд
  | 'award'        // Награда
  | 'story'        // Семейная история
  | 'other';

export interface LifeEvent {
  id: string;
  personId: string;
  category: EventCategory;
  title: string;
  date?: FuzzyDate;
  place: string;
  description: string;
  mediaIds: string[];
  createdAt: number;
}

export type MediaKind = 'photo' | 'audio' | 'document';

/**
 * Lightweight media metadata kept in memory & IndexedDB `media` table.
 * Actual binary payload lives in IndexedDB `mediaBlobs` table and is loaded on demand
 * so JS heap RAM stays tiny even with hundreds of megabytes of photos/audio/scans.
 */
export interface MediaItem {
  id: string;
  personIds: string[];       // Can be tagged to multiple people (e.g. group photo)
  kind: MediaKind;
  title: string;
  category?: string;         // e.g. "Военный билет", "Призывной лист", "Голосовая запись"
  mimeType: string;
  fileName: string;
  size: number;
  hasThumb?: boolean;        // True if a lightweight 128px thumbnail exists in mediaBlobs
  transcription?: string;    // Searchable text transcription for scans or voice memos
  dateTaken?: FuzzyDate;
  createdAt: number;
}

/** Separate IndexedDB table for binary payloads and tiny avatar thumbnails */
export interface MediaBlobRecord {
  id: string;
  blob: Blob;
  thumbBlob?: Blob;
}

export interface TreeMeta {
  id: string;                // Always 'main'
  title: string;
  focalPersonId?: string;
  updatedAt: number;
}

export type BloodlineFilter =
  | 'all'
  | 'blood_with_partners'
  | 'blood_only'
  | 'direct_with_partners';

export interface ViewFilters {
  focalPersonId: string | null;
  maxGenerations: number; // 1..7 (7 = 7+)
  bloodline: BloodlineFilter;
  showPhotos: boolean;
  showDates: boolean;
  showMediaBadges: boolean;
}

export interface ExportedTreePayload {
  schemaVersion: 1;
  exportedAt: string;
  mode: 'structure' | 'full_archive';
  meta: TreeMeta;
  people: Person[];
  unions: Union[];
  events: LifeEvent[];
  mediaManifest: Array<MediaItem & { archivePath?: string }>;
}
