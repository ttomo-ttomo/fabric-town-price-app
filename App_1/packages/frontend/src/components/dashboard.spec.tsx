import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/town-map', () => ({
  TownMap: () => <div role="region" aria-label="地図" />,
}));

import { MapPanel } from './dashboard';
import type { TownHit } from '@/lib/search';

const towns = [{ id: '1', town_code: 'A', exposure_class: '区域にかかる' }] as TownHit[];

describe('MapPanel', () => {
  it('lays the search box over the top left and the card over the right of the map', () => {
    render(
      <MapPanel towns={towns} town={null} trace={null} run={0} animate onSelect={() => undefined} overlay={<input aria-label="検索" />} card={<section aria-label="流域全体" />} />,
    );
    const frame = screen.getByRole('region', { name: '地図と関係をたどる' });
    expect(frame).toContainElement(screen.getByRole('region', { name: '地図' }));
    expect(screen.getByLabelText('検索').closest('.left-2')).not.toBeNull();
    const card = screen.getByTestId('map-card');
    expect(card).toHaveClass('right-2', 'w-[22rem]', 'overflow-y-auto');
    expect(card).toContainElement(screen.getByRole('region', { name: '流域全体' }));
  });

  it('町を選んだら（side あり）、地図と右の欄を左右に並べ、カードは地図に重ねない（specs/010）', () => {
    render(
      <MapPanel towns={towns} town={towns[0]} trace={null} run={0} animate onSelect={() => undefined} overlay={<input aria-label="検索" />} card={<section aria-label="流域全体" />} side={<aside aria-label="町の欄" />} />,
    );
    const frame = screen.getByRole('region', { name: '地図と関係をたどる' });
    expect(frame).toHaveAttribute('data-split', 'true');
    expect(frame).toHaveClass('grid', 'lg:grid-cols-[minmax(0,1fr)_clamp(24rem,38vw,34rem)]');
    expect(screen.queryByTestId('map-card')).toBeNull();
    const side = screen.getByRole('complementary', { name: '町の欄' });
    expect(side.parentElement).toHaveClass('lg:h-[max(70vh,480px)]');
    expect(screen.getByRole('region', { name: '地図' }).compareDocumentPosition(side) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has no card slot when there is nothing to show', () => {
    render(<MapPanel towns={towns} town={null} trace={null} run={0} animate onSelect={() => undefined} />);
    expect(screen.queryByTestId('map-card')).toBeNull();
  });
});
