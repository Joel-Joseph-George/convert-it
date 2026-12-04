import type * as React from 'react';
import type { ToolDefinition } from '@/features/registry/types';

/** A lazily loaded page component that receives the tool's registry entry. */
export type CustomPages = Record<string, React.LazyExoticComponent<React.ComponentType<{ tool: ToolDefinition }>>>;
