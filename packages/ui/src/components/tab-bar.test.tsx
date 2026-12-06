import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TabBar, TabBarItem } from './tab-bar';

describe('TabBar', () => {
  it('is a named navigation landmark with one link per view', () => {
    render(
      <TabBar label="Student record">
        <TabBarItem>
          <a href="/overview" aria-current="page">
            Overview
          </a>
        </TabBarItem>
        <TabBarItem>
          <a href="/profile">Profile</a>
        </TabBarItem>
      </TabBar>,
    );
    const nav = screen.getByRole('navigation', { name: 'Student record' });
    expect(within(nav).getAllByRole('link')).toHaveLength(2);
    expect(within(nav).getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('keeps the link the caller passed, with its address', () => {
    render(
      <TabBar label="Student record">
        <TabBarItem>
          <a href="/profile">Profile</a>
        </TabBarItem>
      </TabBar>,
    );
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile');
  });
});
