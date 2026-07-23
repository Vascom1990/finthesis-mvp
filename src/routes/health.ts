import { createFileRoute } from '@tanstack/react-router'

// Health check for the deployed long-lived Node process (tasks.md T5 / spec.md SCAF-02).
export const Route = createFileRoute('/health')({
  server: {
    handlers: {
      GET: async () => Response.json({ status: 'ok' }),
    },
  },
})
