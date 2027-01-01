import type { FastifyInstance } from 'fastify';
import type { ToolSummary } from '@supertools/shared';
import { bookmarksTool } from './bookmarks/index.ts';
import { chatTool } from './chat/index.ts';
import { emsTool } from './ems/index.ts';
import { notesTool } from './notes/index.ts';
import { projectsTool } from './projects/index.ts';
import { todosTool } from './todos/index.ts';
import { vaultTool } from './vault/index.ts';

/**
 * A backend tool module. Each tool lives in its own folder under
 * `src/tools/<id>/` and is registered under `/api/tools/<id>`.
 */
export interface ToolModule extends ToolSummary {
  register(app: FastifyInstance): void | Promise<void>;
}

/**
 * Registered tools. Add entries here as tools are built.
 */
export const tools: readonly ToolModule[] = [
  todosTool,
  notesTool,
  emsTool,
  bookmarksTool,
  vaultTool,
  chatTool,
  projectsTool,
];

export function listTools(): ToolSummary[] {
  return tools.map(({ id, name, description }) => ({ id, name, description }));
}

export async function registerTools(app: FastifyInstance): Promise<void> {
  for (const tool of tools) {
    await app.register(
      async (scope) => {
        await tool.register(scope);
      },
      { prefix: `/api/tools/${tool.id}` },
    );
  }
}
