import { create } from 'zustand';
import type { CvCapabilities } from '../../../vision/protocol.ts';

export type VisionStatus =
  | { readonly state: 'idle' }
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly caps: CvCapabilities; readonly initMs: number }
  | { readonly state: 'error'; readonly message: string };

interface SystemState {
  readonly vision: VisionStatus;
  setVision(v: VisionStatus): void;
}

export const useSystemStore = create<SystemState>()((set) => ({
  vision: { state: 'idle' },
  setVision: (vision) => {
    set({ vision });
  },
}));
