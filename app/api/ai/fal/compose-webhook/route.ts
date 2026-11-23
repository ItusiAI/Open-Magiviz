import { NextRequest, NextResponse } from "next/server"

import { failGenerationTask, getGenerationTask, saveGenerationResult } from '@/lib/generation-callback'
import { sql } from 'drizzle-orm'
import { triggerFinalVideoMigration } from '@/trigger/migrate-assets'
import { notifyComposeSuccess } from '@/lib/pusher'
import { resolveTargetVersion } from '@/lib/versionMapper'

/**
 * 获取文件大小（字节）
 */
async function getFileSize(url: string): Promise<number | null> {
  try {
    const response = await fetch(url, { method: 'HEAD' })
    if (response.ok) {
      const contentLength = response.headers.get('Content-Length')
      if (contentLength) {
        return parseInt(contentLength, 10)
      }
    }
    return null
  } catch {
    return null
  }
}

/**
 * POST /api/ai/fal/compose-webhook
 *
 * FAL FFmpeg Compose API 回调处理
 *
 * FAL webhook 格式：
 * {
 *   "request_id": "abc123",
 *   "status": "OK" | "ERROR",
 *   "payload": {
 *     "video_url": "...",
 *     "thumbnail_url": "..."
 *   },
 *   "error"?: "..."
 * }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    console.log('[FAL Compose Webhook] 收到回调:', JSON.stringify(body).substring(0, 300))

    const { request_id, status, payload, error } = body

    if (!request_id) {
      console.error('[FAL Compose Webhook] 缺少 request_id')
      return NextResponse.json({ error: 'Missing request_id' }, { status: 400 })
    }

    if (status === 'ERROR' || error) {
      await failGenerationTask(request_id, error || '视频合成失败')
      return NextResponse.json({ status: 'received' })
    }

    // 成功处理
    const videoUrl: string = payload?.video_url || ''
    const thumbnailUrl: string = payload?.thumbnail_url || ''

    if (typeof videoUrl !== 'string' || !videoUrl.trim()) {
      await failGenerationTask(request_id, '合成结果缺少视频地址')
      console.error('[FAL Compose Webhook] payload 缺少 video_url:', { request_id, payload })
      return NextResponse.json({ error: 'Missing video_url' }, { status: 400 })
    }

    console.log('[FAL Compose Webhook] ✅ 视频合成成功:', {
      request_id,
      videoUrl: videoUrl.substring(0, 80) + '...',
      thumbnailUrl: thumbnailUrl.substring(0, 80) + '...',
    })

    const task = await getGenerationTask(request_id)
    const { projectId, versionGroupId } = task
    const version = projectId ? await resolveTargetVersion(projectId, versionGroupId, task.versionId, 'final_video') : null
    const targetVersionId = version?.targetVersionId

    // 获取总时长和文件大小（供后续使用）
    const totalDuration = task.pointsAmount || null
    const fileSizeBytes = await getFileSize(videoUrl)
    const finalVideoSize = fileSizeBytes !== null ? `${(fileSizeBytes / 1024 / 1024).toFixed(2)} MB` : null

    const saved = await saveGenerationResult(task, 'final_video', targetVersionId ?? null,
      sql`"finalVideoUrl" = ${videoUrl}, "finalVideoThumbnail" = ${thumbnailUrl},
          "finalVideoSize" = ${finalVideoSize}, "finalVideoDuration" = ${totalDuration}`,
      sql`"currentStep" = 'final_video', status = 'completed',
          "thumbnailUrl" = COALESCE(NULLIF(${thumbnailUrl}, ''), "thumbnailUrl"), "completedAt" = now()`,
    )

    // 通过 Pusher 推送到前端（先推送，前端即可更新，后台继续搬运）
    const pusherSuccess = await notifyComposeSuccess({
      taskId: request_id,
      videoUrl,
      thumbnailUrl,
      duration: totalDuration || undefined,
      fileSize: finalVideoSize || undefined,
      projectId: projectId ?? undefined,
      versionId: targetVersionId,
      version: version?.newVersion,
      versionGroupId: versionGroupId ?? undefined,
    })

    if (!pusherSuccess) {
      console.warn('[FAL Compose Webhook] Pusher 推送失败，但回调仍会返回成功:', { request_id })
    }

    // 异步触发 R2 搬运（等 Pusher 推送后再开始，前端先用第三方临时链接展示）
    if (saved && targetVersionId && projectId) {
      triggerFinalVideoMigration(projectId, targetVersionId, videoUrl || null, thumbnailUrl || null).catch((err) => {
        console.error('[FAL Compose Webhook] 触发最终视频搬运失败:', err)
      })
    }

    return NextResponse.json({ status: 'received', request_id }, { status: 200 })

  } catch (error) {
    console.error('[FAL Compose Webhook] 处理错误:', error)
    return NextResponse.json({ error: 'Failed to save generation result' }, { status: 500 })
  }
}

/**
 * GET /api/ai/fal/compose-webhook
 *
 * 健康检查端点
 */
export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'FAL Compose Webhook',
    timestamp: new Date().toISOString()
  }, { status: 200 })
}
