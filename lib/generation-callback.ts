import { and, eq, ne, sql, type SQL } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from './db'
import { aiGenerationTasks, pointsHistory, projectData, users, videoProjects } from './schema'
import { notifyTaskFail } from '@/lib/pusher'

export async function getGenerationTask(taskId: string) {
  const [task] = await db.select().from(aiGenerationTasks).where(eq(aiGenerationTasks.taskId, taskId)).limit(1)
  if (!task) throw new Error('生成任务映射尚未保存')
  return task
}

export async function failGenerationTask(taskId: string, error: string, errorCode?: string) {
  const changed = await db.update(aiGenerationTasks).set({ status: 'failed', updatedAt: new Date() })
    .where(and(eq(aiGenerationTasks.taskId, taskId), ne(aiGenerationTasks.status, 'success')))
    .returning({ id: aiGenerationTasks.id })
  if (changed.length) await notifyTaskFail({ taskId, error, errorCode })
}

type Task = typeof aiGenerationTasks.$inferSelect
type Step = 'character' | 'storyboard' | 'scene_video' | 'final_video'

const actions = {
  character: ['generate_character', 'Generate character'],
  storyboard: ['generate_storyboard', 'Generate storyboard'],
  scene_video: ['generate_story_video', 'Generate story video'],
  final_video: ['generate_final_video', 'Generate final video'],
}

// A Neon batch is a transaction. Lock before the result statement so a duplicate delivery
// sees the committed task and concurrent callbacks share the current balance and JSON arrays.
export async function saveGenerationResult(task: Task, step: Step, targetId: string | null,
  assetUpdate: SQL, projectUpdate: SQL = sql`"currentStep" = ${step}`) {
  const cost = step === 'final_video' ? 0 : task.pointsAmount
  const [action, description] = actions[step]
  const savedAsset = targetId
    ? sql`UPDATE ${projectData} SET ${assetUpdate}, "updatedAt" = now()
          WHERE id = ${targetId} AND "projectId" = ${task.projectId} AND EXISTS (SELECT 1 FROM eligible)
          RETURNING id`
    : sql`SELECT id FROM eligible`
  const [, , , outcome] = await db.batch([
    db.select({ id: videoProjects.id }).from(videoProjects).where(eq(videoProjects.id, task.projectId ?? '')).for('update'),
    db.select({ id: aiGenerationTasks.id }).from(aiGenerationTasks).where(eq(aiGenerationTasks.id, task.id)).for('update'),
    db.select({ id: users.id }).from(users).where(eq(users.id, task.userId)).for('update'),
    db.execute(sql`
      WITH eligible AS (
        SELECT t.id, t."pointsDeducted" FROM ${aiGenerationTasks} t JOIN ${users} u ON u.id = t."userId"
        WHERE t.id = ${task.id} AND t.status <> 'success'
          AND (t."pointsDeducted" OR COALESCE(u.points, 0) >= ${cost})
      ), saved AS (${savedAsset}),
      debit AS (
        UPDATE ${users} SET points = COALESCE(points, 0) - ${cost}, "updatedAt" = now()
        WHERE id = ${task.userId} AND EXISTS (SELECT 1 FROM saved)
          AND EXISTS (SELECT 1 FROM eligible WHERE NOT "pointsDeducted") RETURNING id
      ), receipt AS (
        INSERT INTO ${pointsHistory} (id, "userId", points, "pointsType", action, description)
        SELECT ${nanoid()}, id, ${-cost}::integer, 'purchased', ${action}, ${description} FROM debit
      ), progress AS (
        UPDATE ${videoProjects} SET ${projectUpdate}, "updatedAt" = now()
        WHERE id = ${task.projectId} AND EXISTS (SELECT 1 FROM saved)
          AND ${targetId} = (SELECT id FROM ${projectData} WHERE "projectId" = ${task.projectId}
                            ORDER BY version DESC, "createdAt" DESC, id DESC LIMIT 1)
      ), finished AS (
        UPDATE ${aiGenerationTasks} SET status = 'success', "pointsDeducted" = true,
          new_version_id = ${targetId}, "updatedAt" = now()
        WHERE id = ${task.id} AND EXISTS (SELECT 1 FROM saved) RETURNING id
      )
      SELECT EXISTS(SELECT 1 FROM finished) AS saved,
        EXISTS(SELECT 1 FROM ${aiGenerationTasks} WHERE id = ${task.id} AND status = 'success') AS duplicate
    `),
  ])
  const result = outcome.rows[0]
  if (!result?.saved && !result?.duplicate) throw new Error('版本写入失败或任务积分不足')
  return Boolean(result.saved)
}
