import { sql } from 'drizzle-orm'
import { projectData, videoProjects } from './schema'

// Historical projects can have several rows marked active, or no active row for the latest edit.
export const latestProjectVersionJoin = sql`${projectData.id} = (
  SELECT candidate.id FROM ${projectData} AS candidate
  WHERE candidate."projectId" = ${videoProjects.id}
  ORDER BY candidate.version DESC, candidate."createdAt" DESC, candidate.id DESC
  LIMIT 1
)`
