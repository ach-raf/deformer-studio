import {
  Activity,
  AudioWaveform,
  Bell,
  Drum,
  Guitar,
  KeyboardMusic,
  MicVocal,
  Piano,
  Sparkles,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { EngineModelId, StemName } from '../types';

export interface StemMeta {
  name: StemName;
  label: string;
  /** Short mixer label used on narrow channel strips and the stem legend. */
  short: string;
  /** Three-letter channel code printed on the strip cap. */
  code: string;
  blurb: string;
  color: string;
  icon: LucideIcon;
  family: 'rhythm' | 'harmony' | 'lead' | 'texture';
}

// Output order is the DeFormer checkpoint order. Keep this array in sync with engine/server.py.
export const STEM_ORDER: StemName[] = [
  'drums',
  'bass',
  'vocals',
  'piano',
  'ac_guitar',
  'e_guitar',
  'wind',
  'pitched_perc',
  'keys',
  'sitar',
  'sfx',
  'strings',
];

// DM-12 channel-cap colours. Twelve distinct inks that stay legible under dark text on the cap.
export const STEMS: Record<StemName, StemMeta> = {
  drums: {
    name: 'drums',
    label: 'Drums',
    short: 'Drums',
    code: 'DRM',
    blurb: 'Kit, cymbals and the whole drum bus',
    color: '#FF5A1F',
    icon: Drum,
    family: 'rhythm',
  },
  bass: {
    name: 'bass',
    label: 'Bass',
    short: 'Bass',
    code: 'BAS',
    blurb: 'Electric and synth low end',
    color: '#FFB000',
    icon: Waves,
    family: 'rhythm',
  },
  vocals: {
    name: 'vocals',
    label: 'Vocals',
    short: 'Vocals',
    code: 'VOX',
    blurb: 'Lead voice and backing harmonies',
    color: '#FF3D8A',
    icon: MicVocal,
    family: 'lead',
  },
  piano: {
    name: 'piano',
    label: 'Piano',
    short: 'Piano',
    code: 'PNO',
    blurb: 'Acoustic and digital piano',
    color: '#F2DA3B',
    icon: Piano,
    family: 'harmony',
  },
  ac_guitar: {
    name: 'ac_guitar',
    label: 'Acoustic guitar',
    short: 'Ac. guitar',
    code: 'ACG',
    blurb: 'Strummed and fingerpicked acoustics',
    color: '#9EDB3F',
    icon: Guitar,
    family: 'harmony',
  },
  e_guitar: {
    name: 'e_guitar',
    label: 'Electric guitar',
    short: 'El. guitar',
    code: 'ELG',
    blurb: 'Clean, crunch and lead guitars',
    color: '#16C98D',
    icon: Zap,
    family: 'harmony',
  },
  wind: {
    name: 'wind',
    label: 'Wind',
    short: 'Wind',
    code: 'WND',
    blurb: 'Brass, woodwinds and reeds',
    color: '#10C7C0',
    icon: Wind,
    family: 'lead',
  },
  pitched_perc: {
    name: 'pitched_perc',
    label: 'Pitched perc',
    short: 'Pitched perc',
    code: 'PPC',
    blurb: 'Mallets, bells and tuned hits',
    color: '#36BDF2',
    icon: Bell,
    family: 'rhythm',
  },
  keys: {
    name: 'keys',
    label: 'Keys',
    short: 'Keys',
    code: 'KEY',
    blurb: 'Synths, organ and electric piano',
    color: '#5B86FF',
    icon: KeyboardMusic,
    family: 'harmony',
  },
  sitar: {
    name: 'sitar',
    label: 'Sitar',
    short: 'Sitar',
    code: 'SIT',
    blurb: 'Plucked strings and resonant twang',
    color: '#F08A3C',
    icon: Sparkles,
    family: 'lead',
  },
  sfx: {
    name: 'sfx',
    label: 'SFX',
    short: 'SFX',
    code: 'SFX',
    blurb: 'Risers, textures and foley',
    color: '#B9BEC9',
    icon: AudioWaveform,
    family: 'texture',
  },
  strings: {
    name: 'strings',
    label: 'Strings',
    short: 'Strings',
    code: 'STR',
    blurb: 'Solo and ensemble bowed strings',
    color: '#74E0A4',
    icon: Activity,
    family: 'texture',
  },
};

export const STEM_LIST: StemMeta[] = STEM_ORDER.map((name) => STEMS[name]);

export interface StemPreset {
  id: string;
  label: string;
  /** Short scene-key label that fits on the DM-12 hardware keys. */
  short: string;
  hint: string;
  solo: StemName[];
}

export const STEM_PRESETS: StemPreset[] = [
  { id: 'full', label: 'Full mix', short: 'Full mix', hint: 'Everything back in', solo: [] },
  {
    id: 'rhythm',
    label: 'Rhythm section',
    short: 'Rhythm',
    hint: 'Drums, bass, keys, pitched percussion',
    solo: ['drums', 'bass', 'keys', 'pitched_perc'],
  },
  {
    id: 'band',
    label: 'Band',
    short: 'Band',
    hint: 'Drums, bass, guitars, keys, piano, vocals',
    solo: ['drums', 'bass', 'vocals', 'piano', 'ac_guitar', 'e_guitar', 'keys'],
  },
  {
    id: 'cinematic',
    label: 'Cinematic',
    short: 'Cinematic',
    hint: 'Strings, wind, piano, keys, SFX',
    solo: ['strings', 'wind', 'piano', 'keys', 'sfx'],
  },
  {
    id: 'voices',
    label: 'Voice + strings',
    short: 'Voice + strings',
    hint: 'Vocals with strings and piano',
    solo: ['vocals', 'strings', 'piano'],
  },
];

export interface ModelMeta {
  id: EngineModelId;
  file: string;
  label: string;
  /** Short hardware-key label for the LOAD face checkpoint module. */
  keyLabel: string;
  /** One-character channel code for the checkpoint module and service rows. */
  key: string;
  badge: string;
  params: string;
  size: string;
  csdr: string;
  noVdb: string;
  speed: string;
  /** Short note shown beside the stats in the ENGINE panel. */
  note: string;
  blurb: string;
  recommended?: boolean;
}

export const MODEL_CATALOG: ModelMeta[] = [
  {
    id: 'deformer_m',
    file: 'deformer_m.pt',
    label: 'DeFormer-M',
    keyLabel: 'DeFormer-M',
    key: 'M',
    badge: 'Best quality',
    params: '152.5M',
    size: '582 MB',
    csdr: '7.88 dB',
    noVdb: '5.66 dB',
    speed: 'Best quality',
    note: 'Best quality · ~3× slower per window than S',
    blurb:
      'The strongest released checkpoint on the internal held-out set and MoisesDB. Two-stage trained at 152.5M parameters — best quality; roughly 3× slower per window than DeFormer-S on a 12 GB card.',
  },
  {
    id: 'deformer_s',
    file: 'deformer_s.pt',
    label: 'DeFormer-S',
    keyLabel: 'DeFormer-S',
    key: 'S',
    badge: 'Default · fastest',
    params: '46.0M',
    size: '176 MB',
    csdr: '7.36 dB',
    noVdb: '5.24 dB',
    speed: 'Default',
    note: 'Default · fastest · fits 8–12 GB GPUs and laptops',
    blurb:
      'The default pick: a third of the size of DeFormer-M and still ahead of both paper checkpoints overall. About 3× faster per window than DeFormer-M, and the right choice for 8–12 GB GPUs, laptops, CPU runs and long songs.',
    recommended: true,
  },
  {
    id: 'deformer_paper',
    file: 'deformer_paper.pt',
    label: 'DeFormer paper',
    keyLabel: 'Paper',
    key: 'P',
    badge: 'Paper',
    params: '155.8M',
    size: '594 MB',
    csdr: '6.56 dB',
    noVdb: '4.08 dB',
    speed: 'Balanced',
    note: 'Paper, no adversarial fine-tune',
    blurb:
      'The checkpoint reported in the DeFormer paper without adversarial fine-tuning. Useful for reproducing paper results and comparing separation behaviour.',
  },
  {
    id: 'deformer_paper_adv',
    file: 'deformer_paper_adv.pt',
    label: 'DeFormer paper + adv',
    keyLabel: 'Paper + adv',
    key: 'A',
    badge: 'Paper',
    params: '155.8M',
    size: '594 MB',
    csdr: '6.96 dB',
    noVdb: '4.57 dB',
    speed: 'Balanced',
    note: 'Paper after adversarial fine-tune',
    blurb:
      'The paper architecture after adversarial fine-tuning. Cleaner electric guitars and wind than the base paper model, and the checkpoint the paper compares against.',
  },
];

export const MODEL_BY_ID: Record<EngineModelId, ModelMeta> = Object.fromEntries(
  MODEL_CATALOG.map((m) => [m.id, m]),
) as Record<EngineModelId, ModelMeta>;

export const DEFAULT_MODEL: EngineModelId = 'deformer_s';

export const AUDIO_ACCEPT =
  '.wav,.mp3,.flac,.m4a,.aac,.ogg,.oga,.opus,.aiff,.aif,.wma,.mp4,.mov,.mkv,.webm,audio/*,video/*';

export const SUPPORTED_FORMAT_LABEL = 'WAV · FLAC · MP3 · M4A · AAC · OGG · AIFF · MP4 · MOV · MKV';
