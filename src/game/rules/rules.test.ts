import { describe, expect, it } from 'vitest';
import { resolveRules, WPA_RULES } from './config.ts';
import { isMade, ruleEightBallShot, type ShotRulingInput } from './eightBall.ts';
import { groupFromPocketed, groupOfBall, legalBalls, otherGroup } from './legal.ts';
import { ruleSoloShot } from './solo.ts';

describe('config', () => {
  it('WPA defaults and overrides', () => {
    expect(WPA_RULES).toEqual({
      breakAssigns: false,
      openTableBothGroups: 'stayOpen',
      eightOnBreak: 'reRack',
      eightOnBreakWithFoul: 'reRack',
      scratchOnBreak: 'behindHeadString',
    });
    expect(resolveRules()).toEqual(WPA_RULES);
    expect(resolveRules({ eightOnBreak: 'respot' }).eightOnBreak).toBe('respot');
  });
});

describe('legal balls', () => {
  it('groups', () => {
    expect(groupOfBall(0)).toBeNull();
    expect(groupOfBall(8)).toBeNull();
    expect(groupOfBall(7)).toBe('solids');
    expect(groupOfBall(9)).toBe('stripes');
    expect(otherGroup('solids')).toBe('stripes');
    expect(otherGroup('stripes')).toBe('solids');
  });

  it('open table, group, cleared, solo', () => {
    expect(legalBalls([0, 1, 8, 9], null)).toEqual([1, 9]);
    expect(legalBalls([0, 1, 8, 9], 'stripes')).toEqual([9]);
    expect(legalBalls([0, 1, 8], 'stripes')).toEqual([8]);
    expect(legalBalls([0, 8], null)).toEqual([8]);
    expect(legalBalls([0, 1], 'stripes')).toEqual([]);
    expect(legalBalls([0, 1, 8, 9], null, true)).toEqual([1, 8, 9]);
  });

  it('group from an open-table shot', () => {
    expect(groupFromPocketed([], 'stayOpen')).toBeNull();
    expect(groupFromPocketed([2, 3], 'stayOpen')).toBe('solids');
    expect(groupFromPocketed([12], 'stayOpen')).toBe('stripes');
    expect(groupFromPocketed([1, 9], 'stayOpen')).toBeNull();
    expect(groupFromPocketed([1, 2, 9], 'stayOpen')).toBeNull();
    expect(groupFromPocketed([1, 2, 9], 'majority')).toBe('solids');
    expect(groupFromPocketed([1, 9, 10], 'majority')).toBe('stripes');
    expect(groupFromPocketed([1, 9], 'majority')).toBeNull();
  });
});

const base: ShotRulingInput = {
  isBreak: false,
  legalAtStart: [1, 2, 9],
  pocketed: [],
  fouls: [],
  openTable: true,
  eightOffTable: false,
  rules: WPA_RULES,
  eightOnBreakChoice: 'reRack',
};

describe('ruleEightBallShot', () => {
  it('made requires a legal ball and no foul', () => {
    expect(isMade([1], [1], [])).toBe(true);
    expect(isMade([1], [9], [])).toBe(false);
    expect(isMade([1], [1], ['noRail'])).toBe(false);
  });

  it('open-table make assigns and continues; foul does not assign', () => {
    expect(ruleEightBallShot({ ...base, pocketed: [9] })).toMatchObject({
      made: true,
      continues: true,
      assign: 'stripes',
      ballInHand: null,
    });
    expect(ruleEightBallShot({ ...base, pocketed: [9], fouls: ['scratch'] })).toMatchObject({
      made: false,
      continues: false,
      assign: null,
      ballInHand: { behindHeadString: false },
    });
  });

  it('8 outcomes', () => {
    const on8 = { ...base, legalAtStart: [8] as const, openTable: false, pocketed: [8] as const };
    expect(ruleEightBallShot(on8).end).toEqual({ result: 'win', reason: 'eightMade' });
    expect(ruleEightBallShot({ ...on8, fouls: ['scratch'] }).end).toEqual({
      result: 'loss',
      reason: 'scratchOnEight',
    });
    expect(ruleEightBallShot({ ...on8, fouls: ['wrongBallFirst'] }).end).toEqual({
      result: 'loss',
      reason: 'foulOnEight',
    });
    expect(ruleEightBallShot({ ...on8, eightOffTable: true }).end).toEqual({
      result: 'loss',
      reason: 'eightOffTable',
    });
    expect(ruleEightBallShot({ ...base, pocketed: [1, 8] }).end).toEqual({
      result: 'loss',
      reason: 'earlyEight',
    });
  });

  it('break variants', () => {
    const brk = { ...base, isBreak: true };
    expect(ruleEightBallShot({ ...brk, pocketed: [] })).toMatchObject({
      continues: false,
      ballInHand: null,
    });
    expect(ruleEightBallShot({ ...brk, pocketed: [1, 9] })).toMatchObject({
      continues: true,
      assign: null,
    });
    expect(
      ruleEightBallShot({ ...brk, pocketed: [1], rules: { ...WPA_RULES, breakAssigns: true } })
        .assign,
    ).toBe('solids');
    expect(ruleEightBallShot({ ...brk, pocketed: [1], fouls: ['scratch'] }).ballInHand).toEqual({
      behindHeadString: true,
    });
    expect(
      ruleEightBallShot({
        ...brk,
        fouls: ['scratch'],
        rules: { ...WPA_RULES, scratchOnBreak: 'anywhere' },
      }).ballInHand,
    ).toEqual({ behindHeadString: false });
    expect(ruleEightBallShot({ ...brk, fouls: ['other'] }).ballInHand).toEqual({
      behindHeadString: false,
    });
    expect(ruleEightBallShot({ ...brk, pocketed: [8] }).end).toEqual({
      result: 'reRack',
      incomingBreaks: false,
    });
    expect(ruleEightBallShot({ ...brk, pocketed: [8], fouls: ['scratch'] }).end).toEqual({
      result: 'reRack',
      incomingBreaks: true,
    });
    const respot = { ...brk, eightOnBreakChoice: 'respot' as const };
    expect(ruleEightBallShot({ ...respot, pocketed: [8] })).toMatchObject({
      continues: true,
      respotEight: true,
      end: null,
      ballInHand: null,
    });
    expect(ruleEightBallShot({ ...respot, pocketed: [8], fouls: ['scratch'] })).toMatchObject({
      continues: false,
      respotEight: true,
      ballInHand: { behindHeadString: true },
    });
  });
});

describe('ruleSoloShot', () => {
  it('always continues and ends when cleared', () => {
    const r = ruleSoloShot({
      isBreak: false,
      legalAtStart: [8],
      pocketed: [8],
      fouls: [],
      onTableAfter: [0],
      rules: WPA_RULES,
    });
    expect(r).toMatchObject({
      made: true,
      continues: true,
      end: { result: 'win', reason: 'soloCleared' },
    });
    const s = ruleSoloShot({
      isBreak: true,
      legalAtStart: [1, 2],
      pocketed: [],
      fouls: ['scratch'],
      onTableAfter: [1, 2],
      rules: WPA_RULES,
    });
    expect(s).toMatchObject({
      made: false,
      continues: true,
      end: null,
      ballInHand: { behindHeadString: true },
    });
  });
});
