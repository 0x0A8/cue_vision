/** Home menu entries. Each points at a real screen; entries are added as screens ship. */
export interface MenuEntry {
  readonly to: string;
  readonly label: string;
  readonly hint: string;
  readonly primary?: boolean;
}

export const MENU: readonly MenuEntry[] = [
  { to: '/sim', label: 'Sim', hint: 'Lay out balls, get the best shot', primary: true },
  { to: '/players', label: 'Players', hint: 'Profiles, colours, aim precision' },
  { to: '/markers', label: 'Markers', hint: 'Print and place the 4 calibration cards' },
  { to: '/settings', label: 'Settings', hint: 'Table size, pockets, camera, backup' },
];
