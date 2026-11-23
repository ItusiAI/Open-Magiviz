import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { assetMigrations } from './schema'

type VersionAssets = {
  projectId: string
  characterData?: unknown
  storyboardData?: unknown
  sceneVideoData?: unknown
  finalVideoUrl?: string | null
  finalVideoThumbnail?: string | null
}

// Older versions can contain the provider URL even after the corresponding asset was migrated.
export async function resolveVersionAssetUrls<T extends VersionAssets>(rows: T[]): Promise<T[]> {
  if (!rows.length) return rows
  const ids = [...new Set(rows.map(row => row.projectId))]
  const mappings = await db.select({
    projectId: assetMigrations.projectId,
    source: assetMigrations.sourceUrl,
    permanent: assetMigrations.permanentUrl,
  }).from(assetMigrations).where(and(
    inArray(assetMigrations.projectId, ids),
    eq(assetMigrations.status, 'completed'),
  ))
  const urlsByProject = new Map<string, Map<string, string>>()
  for (const { projectId, source, permanent } of mappings) {
    if (!permanent) continue
    const urls = urlsByProject.get(projectId) ?? new Map<string, string>()
    urls.set(source, permanent)
    urlsByProject.set(projectId, urls)
  }
  return rows.map(row => {
    const urls = urlsByProject.get(row.projectId)

    const resolved = { ...row }
    for (const key of ['finalVideoUrl', 'finalVideoThumbnail'] as const) {
      const url = row[key]
      if (url && urls?.has(url)) resolved[key] = urls.get(url)
    }
    for (const key of ['characterData', 'storyboardData', 'sceneVideoData'] as const) {
      const raw = row[key]
      const items = typeof raw === 'string' ? JSON.parse(raw) : raw
      if (!Array.isArray(items)) continue
      resolved[key] = items.map(item => {
        if (!item || typeof item !== 'object') return item
        const asset = { ...item }
        for (const field of ['url', 'imageUrl', 'videoUrl', 'thumbnailUrl', 'firstFrameUrl', 'lastFrameUrl']) {
          const permanent = urls?.get(asset[field])
          if (permanent) asset[field] = permanent
        }
        return asset
      })
    }
    return resolved
  })
}
