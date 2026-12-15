import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Footer } from '@/components/layout/Footer';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

describe('Footer', () => {
  it('renders "Made for personal use"', () => {
    render(<Footer />);
    expect(screen.getByText(/made for personal use/i)).toBeInTheDocument();
  });

  it('renders GitHub link', () => {
    render(<Footer />);
    const link = screen.getByRole('link', { name: /convertit on github/i });
    expect(link).toHaveAttribute('href', 'https://github.com/Joel-Joseph-George/convert-it');
  });

  it('links to the help page for opening files from other apps', () => {
    render(<Footer />);
    expect(screen.getByRole('link', { name: 'Open with ConvertIt' })).toHaveAttribute('href', '/help/open-files');
  });
});
