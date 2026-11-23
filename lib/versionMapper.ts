import { and, desc, eq, isNotNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from './db'
import { aiGenerationTasks, projectData, videoProjects } from './schema'

type VersionStep = 'script' | 'character' | 'storyboard' | 'scene_video' | 'final_video'
type VersionOverrides = Partial<Pick<typeof projectData.$inferInsert,
  'scriptTitle' | 'scriptDescription' | 'scriptScenes' | 'characterData' | 'storyboardData' |
  'sceneVideoData' | 'finalVideoUrl' | 'finalVideoThumbnail' | 'finalVideoDuration' | 'finalVideoSize'>>

async function findGroup(projectId: string, versionGroupId: string) {
  const [row] = await db.select({ id: projectData.id, version: projectData.version })
    .from(projectData)
    .where(and(eq(projectData.projectId, projectId), eq(projectData.versionGroupId, versionGroupId)))
    .orderBy(desc(projectData.version), desc(projectData.createdAt), desc(projectData.id))
    .limit(1)
  return row
}

export async function createNewVersion(
  projectId: string, oldVersionId?: string, versionGroupId?: string | null,
  currentStep?: VersionStep, overrides: VersionOverrides = {},
) {
  const sourceFilter = oldVersionId
    ? and(eq(projectData.projectId, projectId), eq(projectData.id, oldVersionId))
    : eq(projectData.projectId, projectId)
  const [source] = await db.select().from(projectData).where(sourceFilter)
    .orderBy(desc(projectData.version), desc(projectData.createdAt), desc(projectData.id)).limit(1)
  if (oldVersionId && !source) throw new Error('找不到指定的源版本')

  const copyFinal = currentStep === undefined
  const data = {
    scriptTitle: source?.scriptTitle, scriptDescription: source?.scriptDescription,
    scriptScenes: source?.scriptScenes, characterData: source?.characterData,
    storyboardData: source?.storyboardData, sceneVideoData: source?.sceneVideoData,
    finalVideoUrl: copyFinal ? source?.finalVideoUrl : null,
    finalVideoThumbnail: copyFinal ? source?.finalVideoThumbnail : null,
    finalVideoDuration: copyFinal ? source?.finalVideoDuration : null,
    finalVideoSize: copyFinal ? source?.finalVideoSize : null,
  }
  for (const key of Object.keys(data) as (keyof VersionOverrides)[]) {
    if (overrides[key] !== undefined) Object.assign(data, { [key]: overrides[key] })
  }
  const id = nanoid()
  const candidate = JSON.stringify(data)
  // Neon HTTP batches execute in a single READ COMMITTED transaction. The group check
  // and MAX(version) must run in a separate statement AFTER acquiring the project lock.
  await db.batch([
    db.select({ id: videoProjects.id }).from(videoProjects).where(eq(videoProjects.id, projectId)).for('update'),
    db.execute(sql`
      INSERT INTO ${projectData} (id, "projectId", version_group_id, version, "isActive",
        "scriptTitle", "scriptDescription", "scriptScenes", "characterData", "storyboardData",
        "sceneVideoData", "finalVideoUrl", "finalVideoThumbnail", "finalVideoDuration", "finalVideoSize", "updatedAt")
      SELECT ${id}, ${projectId}, ${versionGroupId ?? null},
        (SELECT COALESCE(MAX(version), 0) + 1 FROM ${projectData} WHERE "projectId" = ${projectId}), true,
        v."scriptTitle", v."scriptDescription", v."scriptScenes", v."characterData", v."storyboardData",
        v."sceneVideoData", v."finalVideoUrl", v."finalVideoThumbnail", v."finalVideoDuration", v."finalVideoSize", now()
      FROM jsonb_populate_record(NULL::project_data, ${candidate}::jsonb) AS v
      WHERE NOT EXISTS (SELECT 1 FROM ${projectData} WHERE "projectId" = ${projectId} AND version_group_id = ${versionGroupId ?? null})`),
    db.update(projectData).set({ isActive: false }).where(and(
      eq(projectData.projectId, projectId), eq(projectData.isActive, true),
      sql`${projectData.id} <> ${id} AND EXISTS (SELECT 1 FROM project_data WHERE id = ${id})`,
    )),
  ])
  const row = versionGroupId ? await findGroup(projectId, versionGroupId)
    : (await db.select().from(projectData).where(eq(projectData.id, id)).limit(1))[0]
  if (!row) throw new Error('版本保存失败')
  return { newVersionId: row.id, newVersionNumber: row.version, created: row.id === id }
}

export async function resolveTargetVersion(
  projectId: string, versionGroupId: string | null | undefined,
  taskVersionId: string | null | undefined, currentStep?: VersionStep,
) {
  if (versionGroupId) {
    const existing = await findGroup(projectId, versionGroupId)
    if (existing) return { targetVersionId: existing.id, newVersion: existing.version, isNewVersion: false }
    // 兼容早期只在任务映射里保留目标版本的记录。
    const [legacy] = await db.select({ id: projectData.id, version: projectData.version })
      .from(aiGenerationTasks).innerJoin(projectData, eq(projectData.id, aiGenerationTasks.newVersionId))
      .where(and(eq(aiGenerationTasks.projectId, projectId), eq(projectData.projectId, projectId),
        eq(aiGenerationTasks.versionGroupId, versionGroupId), isNotNull(aiGenerationTasks.newVersionId))).limit(1)
    if (legacy) return { targetVersionId: legacy.id, newVersion: legacy.version, isNewVersion: false }
    const row = await createNewVersion(projectId, taskVersionId ?? undefined, versionGroupId, currentStep)
    return { targetVersionId: row.newVersionId, newVersion: row.newVersionNumber, isNewVersion: row.created }
  }

  const [row] = await db.select({ id: projectData.id, version: projectData.version }).from(projectData)
    .where(and(eq(projectData.projectId, projectId), taskVersionId ? eq(projectData.id, taskVersionId) : undefined))
    .orderBy(desc(projectData.version), desc(projectData.createdAt), desc(projectData.id)).limit(1)
  if (!row) throw new Error('找不到任务所属版本')
  return { targetVersionId: row.id, newVersion: row.version, isNewVersion: false }
}
