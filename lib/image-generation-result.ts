import { getGenerationTask, saveGenerationResult } from './generation-callback'
import { db } from '@/lib/db'
import { projectData } from '@/lib/schema'
import { jsonbUpsertArrayElement, jsonbUpsertArrayElementById } from '@/lib/jsonb-atomic'
import { eq, sql } from 'drizzle-orm'
import {
  triggerCharacterImageMigration,
  triggerStoryboardImageMigration,
} from '@/trigger/migrate-assets'
import { resolveTargetVersion } from '@/lib/versionMapper'

export async function saveGeneratedImage(taskId: string, imageUrl: string) {
  if (typeof imageUrl !== 'string' || !imageUrl.trim()) throw new Error('生成结果缺少有效的素材地址')
  const task = await getGenerationTask(taskId)
  const { projectId, itemId, taskType, versionGroupId } = task
  const character = taskType === 'generate_character'
  const step = character ? 'character' : 'storyboard'
  const frameType: 'first' | 'last' | undefined = taskType === 'generate_storyboard_frame' && itemId
    ? (itemId.endsWith('_last') ? 'last' : 'first') : undefined
  let targetVersionId: string | undefined
  let newVersion: number | undefined
  if (projectId) {
    const version = await resolveTargetVersion(projectId, versionGroupId, task.versionId, step)
    targetVersionId = version.targetVersionId
    newVersion = version.newVersion
    const [row] = await db.select().from(projectData).where(eq(projectData.id, targetVersionId)).limit(1)
    if (!row) throw new Error('找不到目标版本')
    const raw = character ? row.characterData : row.storyboardData
    const items: any[] = (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? []
    const patch = character ? { imageUrl, thumbnailUrl: imageUrl, generationError: null } : { imageUrl, url: imageUrl, generationError: null }
    let item
    let update
    if (frameType && itemId) {
      const sceneId = itemId.replace(/_(first|last)$/, '')
      const scenes = typeof row.scriptScenes === 'string' ? JSON.parse(row.scriptScenes) : row.scriptScenes
      const sceneIndex = Array.isArray(scenes) ? scenes.findIndex(scene => String(scene.id ?? scene.sceneId) === sceneId) : -1
      const baseSceneIndex = sceneIndex >= 0 ? sceneIndex : Number(sceneId) - 1
      item = { ...items.find(entry => entry && String(entry.id) === itemId), id: itemId,
        sceneId: `scene_${baseSceneIndex + 1}_${frameType}`, baseSceneIndex, frameType, isFrameOnly: true, ...patch }
      update = sql`"storyboardData" = ${jsonbUpsertArrayElementById(projectData.storyboardData, itemId, item, patch)}`
    } else {
      let index = itemId
        ? items.findIndex(entry => entry && (String(entry.id) === itemId || (!character && String(entry.sceneId) === itemId)))
        : Math.max(0, items.findIndex(entry => entry && !entry.imageUrl))
      if (index < 0 && !character && itemId && /^\d+$/.test(itemId)) index = Number(itemId)
      if (index < 0 || index >= items.length) throw new Error('目标图片条目不存在')
      item = { ...items[index], ...patch }
      const column = character ? projectData.characterData : projectData.storyboardData
      update = sql`${sql.identifier(column.name)} = ${jsonbUpsertArrayElement(column, index, patch)}`
    }
    if (await saveGenerationResult(task, step, targetVersionId, update)) {
      const migrate = character ? triggerCharacterImageMigration : triggerStoryboardImageMigration
      migrate(projectId, targetVersionId, [item]).catch(error => console.error('图片搬运失败:', error))
    }
  } else {
    await saveGenerationResult(task, step, null, sql``)
  }

  return {
    characterId: character ? itemId ?? undefined : undefined,
    sceneId: character ? undefined : itemId?.replace(/_first$|_last$/, '') ?? undefined,
    projectId: projectId ?? undefined, versionId: targetVersionId, version: newVersion,
    versionGroupId: versionGroupId ?? undefined, frameType,
  }
}
