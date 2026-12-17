import { create } from 'zustand';
import type { PlayerId } from '../../../engine/index.ts';
import * as repo from '../../../data/repos/players.ts';
import type { PlayerProfile } from '../../../data/types.ts';

interface PlayersState {
  readonly players: readonly PlayerProfile[];
  readonly archived: readonly PlayerProfile[];
  readonly loaded: boolean;
  load(): Promise<void>;
  create(name: string): Promise<PlayerProfile>;
  update(id: PlayerId, patch: Parameters<typeof repo.updatePlayer>[1]): Promise<void>;
  archive(id: PlayerId, archived: boolean): Promise<void>;
  merge(fromId: PlayerId, intoId: PlayerId): Promise<void>;
  byId(id: PlayerId): PlayerProfile | undefined;
}

export const usePlayers = create<PlayersState>()((set, get) => {
  const refresh = async (): Promise<void> => {
    const all = await repo.listPlayers({ includeArchived: true });
    set({
      players: all.filter((p) => p.archivedAt === null),
      archived: all.filter((p) => p.archivedAt !== null),
      loaded: true,
    });
  };
  return {
    players: [],
    archived: [],
    loaded: false,
    load: refresh,
    create: async (name) => {
      const p = await repo.createPlayer(name);
      await refresh();
      return p;
    },
    update: async (id, patch) => {
      await repo.updatePlayer(id, patch);
      await refresh();
    },
    archive: async (id, archived) => {
      await repo.setArchived(id, archived);
      await refresh();
    },
    merge: async (fromId, intoId) => {
      await repo.mergePlayers(fromId, intoId);
      await refresh();
    },
    byId: (id) => get().players.find((p) => p.id === id) ?? get().archived.find((p) => p.id === id),
  };
});
