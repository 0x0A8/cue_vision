/** Home menu entries. Each points at a real screen; entries are added as screens ship. */
export interface MenuEntry {
  readonly to: string;
  readonly label: string;
  readonly hint: string;
  readonly primary?: boolean;
}

export const MENU: readonly MenuEntry[] = [
  { to: '/new', label: 'New session', hint: '1-8 players, turns, standings', primary: true },
  { to: '/sim', label: 'Sim', hint: 'Lay out balls, get the best shot' },
  { to: '/stats', label: 'Stats', hint: 'Pot %, shape, run-outs, head to head' },
  { to: '/review', label: 'Review', hint: 'Replay every shot, fix mistakes' },
  { to: '/players', label: 'Players', hint: 'Profiles, colours, aim precision' },
  { to: '/calibrate', label: 'Calibrate', hint: 'Camera over the table, find the 4 markers' },
  { to: '/markers', label: 'Markers', hint: 'Print and place the 4 calibration cards' },
  { to: '/settings', label: 'Settings', hint: 'Table size, pockets, camera, backup' },
];
