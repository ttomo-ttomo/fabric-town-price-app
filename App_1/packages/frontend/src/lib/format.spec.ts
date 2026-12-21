import { describe, expect, it } from 'vitest';

import { percent, toNum } from './format';

describe('format', () => {
  it('reads numbers that arrive as strings', () => {
    expect(toNum('12.50')).toBe(12.5);
    expect(toNum(null)).toBeNull();
    expect(toNum('')).toBeNull();
    expect(toNum('x')).toBeNull();
  });
  it('formats percentages', () => {
    expect(percent(61.234)).toBe('61.2%');
    expect(percent('5')).toBe('5.0%');
    expect(percent(null)).toBe('—');
  });
});
