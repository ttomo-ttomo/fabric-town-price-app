import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { YEAR_DEFAULT, YearSlider } from './year-slider';

describe('YearSlider', () => {
  it('2016〜2026 年を 1 年ずつ。既定は 2025 年', () => {
    const onChange = vi.fn();
    render(<YearSlider year={YEAR_DEFAULT} onChange={onChange} />);
    const s = screen.getByRole('slider', { name: '年' });
    expect(s).toHaveAttribute('min', '2016');
    expect(s).toHaveAttribute('max', '2026');
    expect(s).toHaveValue('2025');
    expect(screen.getByRole('region', { name: '年のスライド' })).not.toHaveTextContent('未確定');
    fireEvent.change(s, { target: { value: '2019' } });
    expect(onChange).toHaveBeenCalledWith(2019);
  });

  it('2026 年は未確定と書く', () => {
    render(<YearSlider year={2026} onChange={() => undefined} />);
    expect(screen.getByRole('region', { name: '年のスライド' })).toHaveTextContent('2026 年は未確定');
  });
});
