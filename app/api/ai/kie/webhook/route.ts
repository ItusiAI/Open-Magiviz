import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'

import { failGenerationTask, getGenerationTask } from '@/lib/generation-callback'
import { notifyImageSuccess, notifyVideoSuccess } from '@/lib/pusher'
import { saveGeneratedImage } from '@/lib/image-generation-result'
import { saveSceneVideo } from '@/lib/video-generation-result'

/**
 * Kie.ai 图片/视频统一 webhook。
 *
 * 流程：验签 -> 解析 taskId -> 判断状态 -> 查任务类型 -> 保存结果 -> Pusher 推送。
 * 任务类型来自 ai_generation_tasks.taskType，不再依赖回调打到哪个 URL。
 */

const WEBHOOK_HMAC_KEY = process.env.KIE_WEBHOOK_HMAC_KEY!

type CallbackStatus = 'success' | 'failed' | 'ignored'

function generateSignature(taskId: string, timestampSeconds: string, secret: string): string {
  const dataToSign = `${taskId}.${timestampSeconds}`
  return crypto.createHmac('sha256', secret).update(dataToSign).digest('base64')
}

function verifySignature(taskId: string, timestampSeconds: string, receivedSignature: string, secret: string): boolean {
  const expectedSignature = generateSignature(taskId, timestampSeconds, secret)
  if (expectedSignature.length !== receivedSignature.length) return false
  return crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(receivedSignature))
}

async function parseBody(request: NextRequest): Promise<any> {
  const arrayBuffer = await request.arrayBuffer()
  const rawBody = new TextDecoder('utf-8').decode(arrayBuffer)
  return JSON.parse(rawBody)
}

function extractTaskId(body: any): string | undefined {
  const data = body?.data
  return data?.taskId || data?.task_id || body?.taskId || body?.task_id
}

function errorCodeFromCode(code: unknown): string | undefined {
  if (code === 400) return 'CLIENT_ERROR'
  if (code === 422) return 'FALLBACK_FAILED'
  if (code === 500) return 'INTERNAL_ERROR'
  if (code === 501) return 'GENERATION_FAILED'
  return undefined
}

function getStatus(body: any): CallbackStatus {
  const data = body?.data
  const state = String(data?.state ?? data?.status ?? body?.status ?? '').toLowerCase()
  const code = body?.code

  // 先判断失败：部分回调会同时带 code=200 和失败的 state/status。
  if (errorCodeFromCode(code) || ['fail', 'failed', 'error', 'canceled', 'cancelled'].includes(state)) return 'failed'
  if (code === 200 || ['success', 'succeeded', 'completed'].includes(state)) return 'success'
  return 'ignored'
}

function isVideoTaskType(taskType: string): boolean {
  return taskType.includes('_video')
    || taskType === 'generate_story_video'
    || taskType === 'generate_final_video'
}

function parseResultJson(data: any): any {
  if (!data?.resultJson) return {}
  if (typeof data.resultJson === 'object') return data.resultJson
  try {
    return JSON.parse(data.resultJson)
  } catch {
    return {}
  }
}

function getImageUrls(body: any): string[] {
  const data = body?.data
  const result = parseResultJson(data)
  const urls = result.resultUrls || data?.resultUrls || data?.result?.imageUrls || []
  if (Array.isArray(urls)) {
    const valid = urls.filter((url): url is string => typeof url === 'string' && Boolean(url.trim()))
    if (valid.length) return valid
  }
  const single = data?.result?.imageUrl || data?.imageUrl
  return typeof single === 'string' && single.trim() ? [single] : []
}

function getVideoInfo(body: any) {
  const data = body?.data
  const result = parseResultJson(data)

  const resultUrls: string[] = Array.isArray(result.resultUrls)
    ? result.resultUrls.filter((url: unknown): url is string => typeof url === 'string' && Boolean(url.trim()))
    : []
  const originUrls: string[] = Array.isArray(result.originUrls)
    ? result.originUrls.filter((url: unknown): url is string => typeof url === 'string' && Boolean(url.trim()))
    : []

  if (!resultUrls.length && typeof data?.result?.videoUrl === 'string' && data.result.videoUrl.trim()) {
    resultUrls.push(data.result.videoUrl)
  }
  if (!resultUrls.length && typeof data?.videoUrl === 'string' && data.videoUrl.trim()) {
    resultUrls.push(data.videoUrl)
  }

  return {
    resultUrls,
    originUrls,
    duration: result.duration || data?.result?.duration,
    aspectRatio: result.aspectRatio || data?.result?.aspectRatio,
    resolution: data?.result?.resolution,
  }
}

async function handleImageSuccess(taskId: string, body: any) {
  const imageUrls = getImageUrls(body)
  if (!imageUrls.length) {
    await failGenerationTask(taskId, '生成结果缺少图片地址')
    return NextResponse.json({ error: 'Empty image URL' }, { status: 400 })
  }

  const imageUrl = imageUrls[0]
  const saved = await saveGeneratedImage(taskId, imageUrl)

  // 避免多个回调同时推送导致前端漏消息
  await new Promise((resolve) => setTimeout(resolve, 100))
  const pushed = await notifyImageSuccess({ taskId, imageUrl, resultUrls: imageUrls, ...saved })
  if (!pushed) console.warn('[KIE Webhook] 图片结果 Pusher 推送失败:', { taskId })

  return NextResponse.json({ status: 'received', taskId, imageUrl }, { status: 200 })
}

async function handleVideoSuccess(taskId: string, body: any) {
  const videoInfo = getVideoInfo(body)
  if (!videoInfo.resultUrls.length) {
    await failGenerationTask(taskId, '生成结果缺少视频地址')
    return NextResponse.json({ error: 'Empty video URL' }, { status: 400 })
  }

  const videoUrl = videoInfo.resultUrls[0]
  const version = await saveSceneVideo(taskId, videoUrl)
  const pushed = await notifyVideoSuccess({ taskId, videoUrl, ...videoInfo, ...version })
  if (!pushed) console.warn('[KIE Webhook] 视频结果 Pusher 推送失败:', { taskId })

  return NextResponse.json({ status: 'received', taskId, success: true, videoInfo }, { status: 200 })
}

async function handleFailed(taskId: string, body: any, status: CallbackStatus) {
  const data = body?.data
  const failMsg = data?.failMsg || data?.errorMsg || body?.msg || '生成失败'
  const errorCode = errorCodeFromCode(body?.code)
    || (status === 'failed' ? 'KIE_GENERATION_FAILED' : undefined)

  console.error('[KIE Webhook] 任务失败:', { taskId, failMsg, errorCode })
  await failGenerationTask(taskId, failMsg, errorCode)

  return NextResponse.json({
    status: 'received',
    taskId,
    success: false,
    failMsg,
    errorCode,
  }, { status: 200 })
}

export async function POST(request: NextRequest) {
  const startTime = Date.now()

  try {
    const timestamp = request.headers.get('X-Webhook-Timestamp')
    const receivedSignature = request.headers.get('X-Webhook-Signature')

    let body: any
    try {
      body = await parseBody(request)
    } catch (error) {
      console.error('[KIE Webhook] JSON 解析失败:', error)
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const taskId = extractTaskId(body)
    if (!taskId) {
      console.error('[KIE Webhook] 缺少 taskId')
      return NextResponse.json({ error: 'Missing taskId' }, { status: 400 })
    }

    if (WEBHOOK_HMAC_KEY && timestamp && receivedSignature) {
      if (!verifySignature(taskId, timestamp, receivedSignature, WEBHOOK_HMAC_KEY)) {
        console.error('[KIE Webhook] 签名验证失败:', { taskId })
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
      }
    } else if (WEBHOOK_HMAC_KEY) {
      console.error('[KIE Webhook] 缺少签名头:', { taskId })
      return NextResponse.json({ error: 'Missing signature headers' }, { status: 401 })
    }

    const status = getStatus(body)
    console.log('[KIE Webhook] 收到回调:', {
      taskId,
      code: body?.code,
      state: body?.data?.state ?? body?.data?.status,
      status,
      duration_ms: Date.now() - startTime,
    })

    if (status === 'ignored') {
      return NextResponse.json({ status: 'received', taskId, code: body?.code }, { status: 200 })
    }
    if (status === 'failed') {
      return handleFailed(taskId, body, status)
    }

    const task = await getGenerationTask(taskId)
    if (isVideoTaskType(task.taskType)) {
      return handleVideoSuccess(taskId, body)
    }
    return handleImageSuccess(taskId, body)
  } catch (error) {
    console.error('[KIE Webhook] 处理错误:', error)
    return NextResponse.json({ error: 'Failed to save generation result' }, { status: 500 })
  }
}

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'Kie Webhook (Universal)',
    supportedTasks: ['image', 'storyboard', 'video'],
    timestamp: new Date().toISOString(),
  })
}
