import { spanShown, type TimeFilter, TimeSpans } from './time-range'

const scratch = new TimeSpans()

export function memberTimeShown(
  read: ((datum: unknown) => unknown) | null,
  datum: unknown,
  filter: TimeFilter,
): boolean {
  if (!read) return true
  const value = read(datum)
  const single = spanShown(value, filter)
  if (single !== null) return single
  scratch.read(0, value)
  const shown = scratch.shown(0, filter)
  scratch.clear(0)
  return shown
}
