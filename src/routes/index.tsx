import { createFileRoute } from '@tanstack/react-router'

// Placeholder shell for the scaffold gate (T1). The dashboard is wired in here at T22
// (see tasks.md — Phase 3, "Dashboard route wiring").
export const Route = createFileRoute('/')({
  component: Home,
})

function Home() {
  return <div>Finthesis MVP</div>
}
