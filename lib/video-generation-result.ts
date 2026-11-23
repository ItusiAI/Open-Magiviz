import { eq, sql } from 'drizzle-orm'
import { db } from './db'
import { projectData } from './schema'
import { jsonbUpsertArrayElement } from './jsonb-atomic'
import { getGenerationTask, saveGenerationResult } from './generation-callback'
import { resolveTargetVersion } from './versionMapper'
import { triggerSceneVideoMigration } from '@/trigger/migrate-assets'

export async function saveSceneVideo(taskId: string, videoUrl: string) {
  if (typeof videoUrl !== 'string' || !videoUrl.trim()) throw new Error('生成结果缺少有效的素材地址')
  const task = await getGenerationTask(taskId)
  if (!task.projectId) {
    await saveGenerationResult(task, 'scene_video', null, sql``)
    return {}
  }
  const sceneIndex = Number(task.itemId)
  if (!task.itemId || !Number.isInteger(sceneIndex) || sceneIndex < 0) throw new Error('缺少视频场景索引')
  const version = await resolveTargetVersion(task.projectId, task.versionGroupId, task.versionId, 'scene_video')
  const [row] = await db.select({ scenes: projectData.scriptScenes }).from(projectData)
    .where(eq(projectData.id, version.targetVersionId)).limit(1)
  if (!row) throw new Error('找不到视频版本')
  const scenes = typeof row.scenes === 'string' ? JSON.parse(row.scenes) : row.scenes
  const scene = Array.isArray(scenes) ? scenes[sceneIndex] : undefined
  const item = { sceneId: scene?.id ?? scene?.sceneId ?? null, videoUrl, sceneIndex, isTemporary: true, generationError: null }
  const saved = await saveGenerationResult(task, 'scene_video', version.targetVersionId,
    sql`"sceneVideoData" = ${jsonbUpsertArrayElement(projectData.sceneVideoData, sceneIndex, item)}`)
  if (saved) {
    triggerSceneVideoMigration(task.projectId, version.targetVersionId, [item])
      .catch(error => console.error('剧情视频搬运失败:', error))
  }
  return { sceneIndex, projectId: task.projectId, versionId: version.targetVersionId,
    version: version.newVersion, versionGroupId: task.versionGroupId ?? undefined }
}
