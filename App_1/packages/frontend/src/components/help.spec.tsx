import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Help } from './help';

describe('Help', () => {
  it('fits inside a narrow screen (max width), not a fixed width only', () => {
    render(<Help label="説明">中身</Help>);
    fireEvent.click(screen.getByRole('button', { name: '説明' }));
    expect((screen.getByText('中身') as HTMLElement).className).toContain('max-w-[calc(100vw-2rem)]');
  });

  it('opens with the button, and closes with Esc and with a click outside, but stays open for a click inside', () => {
    render(
      <div>
        <Help label="説明">中身</Help>
        <p>外</p>
      </div>,
    );
    const btn = screen.getByRole('button', { name: '説明' });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('中身')).not.toBeVisible();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    fireEvent.pointerDown(screen.getByText('中身'));
    expect(screen.getByText('中身')).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByText('中身')).not.toBeVisible();
    expect(btn).toHaveFocus();
    fireEvent.click(btn);
    fireEvent.pointerDown(screen.getByText('外'));
    expect(screen.getByText('中身')).not.toBeVisible();
  });

  it('can sit inside a paragraph: it uses no details or summary', () => {
    const { container } = render(
      <p>
        文 <Help label="説明">中身</Help>
      </p>,
    );
    expect(container.querySelector('details, summary, div')).toBeNull();
  });
});
