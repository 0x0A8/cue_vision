import { describe, expect, it } from 'vitest';
import type { RackState } from '../../../game/index.ts';
import { modeForShooter, rackStatus } from './gameMode.ts';

const rack = (over: Partial<RackState>): RackState => ({
  rackId: 'r',
  shotCount: 1,
  turnIndex: 0,
  breakPending: false,
  openTable: false,
  groupByPlayer: {},
  shooterId: 'a',
  legal: [1, 2],
  ballInHand: null,
  finished: false,
  winnerIds: [],
  winnerTeam: null,
  endReason: null,
  reRackBreakerId: null,
  endedAt: null,
  ignoredObservationIds: [],
  ...over,
});

describe('gameMode', () => {
  it('maps rack state to the shooter target mode', () => {
    expect(modeForShooter('solo', rack({}), 'a')).toBe('any');
    expect(modeForShooter('singles', rack({ openTable: true }), 'a')).toBe('open');
    expect(modeForShooter('singles', rack({}), null)).toBe('open');
    expect(modeForShooter('singles', rack({ groupByPlayer: { a: 'stripes' } }), 'a')).toBe(
      'stripes',
    );
    expect(modeForShooter('singles', rack({ legal: [8, 12] }), 'a')).toBe('stripes');
    expect(modeForShooter('singles', rack({ legal: [8] }), 'a')).toBe('solids');
  });
  it('describes the rack', () => {
    expect(rackStatus('singles', rack({ finished: true }), 3)).toBe('Rack over');
    expect(rackStatus('singles', rack({ breakPending: true }), 16)).toBe('Break');
    expect(rackStatus('solo', rack({}), 9)).toBe('9 balls left');
    expect(rackStatus('singles', rack({ openTable: true }), 9)).toBe('Open table');
    expect(rackStatus('singles', rack({ legal: [8] }), 9)).toBe('On the 8');
    expect(rackStatus('singles', rack({ legal: [9, 10] }), 9)).toBe('Stripes · 2 left');
    expect(rackStatus('singles', rack({}), 9)).toBe('Solids · 2 left');
  });
});
