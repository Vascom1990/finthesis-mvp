// The dashboard route — moved from frontend/src/App.tsx (tasks.md T22 / spec.md FE-01).
// The component itself lives in ./-Home so this file only exports `Route`, letting the
// router code-split it; the "-" prefix keeps -Home.tsx out of the route tree.
import { createFileRoute } from '@tanstack/react-router'
import { Home } from './-Home'

export const Route = createFileRoute('/')({
  component: Home,
})
