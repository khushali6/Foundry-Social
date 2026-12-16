/**
 * Who wears which body. One table for the app's office and the landing page, so both always show the same people
 * (Microsoft Rocketbox "Adults" avatars, MIT; see public/assets/LICENSES.md).
 */
export const PEOPLE: Record<string, { file: string; gender: 'f' | 'm' }> = {
  mira: { file: 'Female_Adult_01', gender: 'f' }, noah: { file: 'Male_Adult_08', gender: 'm' },
  ava: { file: 'Female_Adult_03', gender: 'f' }, leo: { file: 'Male_Adult_02', gender: 'm' },
};
