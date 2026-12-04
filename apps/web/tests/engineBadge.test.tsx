import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EngineBadge } from '@/components/shared/EngineBadge';

describe('EngineBadge', () => {
  it('renders "Runs in your browser" for browser engine', () => {
    render(<EngineBadge engine="browser" />);
    expect(screen.getByText('Runs in your browser')).toBeInTheDocument();
  });

  it('renders "Uses our server" for server engine', () => {
    render(<EngineBadge engine="server" />);
    expect(screen.getByText('Uses our server')).toBeInTheDocument();
  });

  it('notes the old formats a browser tool sends to the server', () => {
    render(<EngineBadge engine="browser" serverFallback={['doc']} />);
    expect(screen.getByText('Old .doc files use our server.')).toBeInTheDocument();
  });

  it('renders "Best effort" badge when specified', () => {
    render(<EngineBadge engine="server" badge="best-effort" />);
    expect(screen.getByText(/best effort/i)).toBeInTheDocument();
  });
});
