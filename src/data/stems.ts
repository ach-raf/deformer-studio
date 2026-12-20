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

export const STEMS: Record<StemName, StemMeta> = {
  drums: {
    name: 'drums',
    label: 'Drums',
    blurb: 'Kit, cymbals and the whole drum bus',
    color: '#FF6B35',
    icon: Drum,
    family: 'rhythm',
  },
  bass: {
    name: 'bass',
    label: 'Bass',
    blurb: 'Electric and synth low end',
    color: '#FFB703',
    icon: Waves,
    family: 'rhythm',
  },
  vocals: {
    name: 'vocals',
    label: 'Vocals',
    blurb: 'Lead voice and backing harmonies',
    color: '#FF477E',
    icon: MicVocal,
    family: 'lead',
  },
  piano: {
    name: 'piano',
    label: 'Piano',
    blurb: 'Acoustic and digital piano',
    color: '#F4DC5A',
    icon: Piano,
    family: 'harmony',
  },
  ac_guitar: {
    name: 'ac_guitar',
    label: 'Acoustic guitar',
    blurb: 'Strummed and fingerpicked acoustics',
    color: '#A7E05A',
    icon: Guitar,
    family: 'harmony',
  },
  e_guitar: {
    name: 'e_guitar',
    label: 'Electric guitar',
    blurb: 'Clean, crunch and lead guitars',
    color: '#2BD39B',
    icon: Zap,
    family: 'harmony',
  },
  wind: {
    name: 'wind',
    label: 'Wind',
    blurb: 'Brass, woodwinds and reeds',
    color: '#22D3C5',
    icon: Wind,
    family: 'lead',
  },
  pitched_perc: {
    name: 'pitched_perc',
    label: 'Pitched perc',
    blurb: 'Mallets, bells and tuned hits',
    color: '#4CC9F0',
    icon: Bell,
    family: 'rhythm',
  },
  keys: {
    name: 'keys',
    label: 'Keys',
    blurb: 'Synths, organ and electric piano',
    color: '#6C9BFF',
    icon: KeyboardMusic,
    family: 'harmony',
  },
  sitar: {
    name: 'sitar',
    label: 'Sitar',
    blurb: 'Plucked strings and resonant twang',
    color: '#F29E5B',
    icon: Sparkles,
    family: 'lead',
  },
  sfx: {
    name: 'sfx',
    label: 'SFX',
    blurb: 'Risers, textures and foley',
    color: '#C9D1D9',
    icon: AudioWaveform,
    family: 'texture',
  },
  strings: {
    name: 'strings',
    label: 'Strings',
    blurb: 'Solo and ensemble bowed strings',
    color: '#8EE6B8',
    icon: Activity,
    family: 'texture',
  },
};

export const STEM_LIST: StemMeta[] = STEM_ORDER.map((name) => STEMS[name]);

export interface StemPreset {
  id: string;
  label: string;
  hint: string;
  solo: StemName[];
}

export const STEM_PRESETS: StemPreset[] = [
  { id: 'full', label: 'Full mix', hint: 'Everything back in', solo: [] },
  {
    id: 'rhythm',
    label: 'Rhythm section',
    hint: 'Drums, bass, keys, pitched percussion',
    solo: ['drums', 'bass', 'keys', 'pitched_perc'],
  },
  {
    id: 'band',
    label: 'Band',
    hint: 'Drums, bass, guitars, keys, piano, vocals',
    solo: ['drums', 'bass', 'vocals', 'piano', 'ac_guitar', 'e_guitar', 'keys'],
  },
  {
    id: 'cinematic',
    label: 'Cinematic',
    hint: 'Strings, wind, piano, keys, SFX',
    solo: ['strings', 'wind', 'piano', 'keys', 'sfx'],
  },
  {
    id: 'voices',
    label: 'Voice + strings',
    hint: 'Vocals with strings and piano',
    solo: ['vocals', 'strings', 'piano'],
  },
];

export interface ModelMeta {
  id: EngineModelId;
  file: string;
  label: string;
  badge: string;
  params: string;
  size: string;
  csdr: string;
  noVdb: string;
  speed: string;
  blurb: string;
  recommended?: boolean;
}

export const MODEL_CATALOG: ModelMeta[] = [
  {
    id: 'deformer_m',
    file: 'deformer_m.pt',
    label: 'DeFormer-M',
    badge: 'Best quality',
    params: '152.5M',
    size: '582 MB',
    csdr: '7.88 dB',
    noVdb: '5.66 dB',
    speed: 'Best quality',
    blurb:
      'The strongest released checkpoint on the internal held-out set and MoisesDB. Two-stage trained at 152.5M parameters — best quality; roughly 3× slower per window than DeFormer-S on a 12 GB card.',
  },
  {
    id: 'deformer_s',
    file: 'deformer_s.pt',
    label: 'DeFormer-S',
    badge: 'Default · fastest',
    params: '46.0M',
    size: '176 MB',
    csdr: '7.36 dB',
    noVdb: '5.24 dB',
    speed: 'Default',
    blurb:
      'The default pick: a third of the size of DeFormer-M and still ahead of both paper checkpoints overall. About 3× faster per window than DeFormer-M, and the right choice for 8–12 GB GPUs, laptops, CPU runs and long songs.',
    recommended: true,
  },
  {
    id: 'deformer_paper',
    file: 'deformer_paper.pt',
    label: 'DeFormer paper',
    badge: 'Paper',
    params: '155.8M',
    size: '594 MB',
    csdr: '6.56 dB',
    noVdb: '4.08 dB',
    speed: 'Balanced',
    blurb:
      'The checkpoint reported in the DeFormer paper without adversarial fine-tuning. Useful for reproducing paper results and comparing separation behaviour.',
  },
  {
    id: 'deformer_paper_adv',
    file: 'deformer_paper_adv.pt',
    label: 'DeFormer paper + adv',
    badge: 'Paper',
    params: '155.8M',
    size: '594 MB',
    csdr: '6.96 dB',
    noVdb: '4.57 dB',
    speed: 'Balanced',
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
