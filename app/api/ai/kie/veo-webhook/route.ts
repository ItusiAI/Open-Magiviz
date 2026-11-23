import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import { notifyVideoSuccess } from '@/lib/pusher'
import { failGenerationTask } from '@/lib/generation-callback'
import { saveSceneVideo } from '@/lib/video-generation-result'

// Webhook HMAC Key - 从环境变量获取
const WEBHOOK_HMAC_KEY = process.env.KIE_VEO_WEBHOOK_HMAC_KEY!

/**
 * 生成 webhook 签名
 */
function generateSignature(taskId: string, timestampSeconds: string, secret: string): string {
  const dataToSign = `${taskId}.${timestampSeconds}`
  const hmac = crypto.createHmac('sha256', secret)
  hmac.update(dataToSign)
  return hmac.digest('base64')
}

/**
 * 安全的签名比较（防止时序攻击）
 */
function verifySignature(taskId: string, timestampSeconds: string, receivedSignature: string, secret: string): boolean {
  const expectedSignature = generateSignature(taskId, timestampSeconds, secret)
  
  if (expectedSignature.length !== receivedSignature.length) {
    return false
  }
  
  return crypto.timingSafeEqual(
    Buffer.from(expectedSignature),
    Buffer.from(receivedSignature)
  )
}

/**
 * 从请求体获取原始 JSON（不解析）
 */
async function getRawBody(req: NextRequest): Promise<string> {
  const arrayBuffer = await req.arrayBuffer()
  const decoder = new TextDecoder('utf-8')
  return decoder.decode(arrayBuffer)
}

/**
 * POST /api/ai/kie/veo-webhook
 * 
 * Kie.ai VEO 视频生成回调处理（适配官方文档格式）
 * 官方文档: https://docs.kie.ai/cn/veo3-api/generate-veo-3-video-callbacks
 * 
 * 回调格式（官方）:
 * {
 *   "code": 200,
 *   "msg": "Veo3.1 视频生成成功。",
 *   "data": {
 *     "taskId": "veo_task_...",
 *     "info": {
 *       "resultUrls": ["..."],
 *       "originUrls": ["..."],
 *       "resolution": "1080p"
 *     },
 *     "fallbackFlag": false
 *   }
 * }
 */
export async function POST(request: NextRequest) {
  const startTime = Date.now()
  
  try {
    // 1. 获取 header 字段
    const timestamp = request.headers.get('X-Webhook-Timestamp')
    const receivedSignature = request.headers.get('X-Webhook-Signature')
    
    // 2. 获取原始请求体用于验证
    const rawBody = await getRawBody(request)
    let bodyData: any
    
    try {
      bodyData = JSON.parse(rawBody)
    } catch (parseError) {
      console.error('[VEO Webhook] 解析失败:', parseError)
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    console.log('[VEO Webhook] 收到原始回调:', JSON.stringify(bodyData, null, 2))

    // 3. 解析回调数据 - 适配官方文档格式
    const code = bodyData?.code          // 状态码: 200=成功, 400=失败, 422=托底失败等
    const msg = bodyData?.msg            // 消息
    const data = bodyData?.data          // 数据对象
    
    // 获取 taskId
    const taskId = data?.taskId
    if (!taskId) {
      console.error('[VEO Webhook] 缺少 taskId')
      return NextResponse.json({ error: 'Missing taskId' }, { status: 400 })
    }

    // 4. 验证签名（如果配置了 HMAC Key）
    if (WEBHOOK_HMAC_KEY && timestamp && receivedSignature) {
      const isValid = verifySignature(taskId, timestamp, receivedSignature, WEBHOOK_HMAC_KEY)
      
      if (!isValid) {
        console.error('[VEO Webhook] 签名验证失败:', { taskId })
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
      }
      
      console.log('[VEO Webhook] 签名验证通过:', { taskId })
    } else if (WEBHOOK_HMAC_KEY && (!timestamp || !receivedSignature)) {
      console.error('[VEO Webhook] 验证失败: 缺少签名头')
      return NextResponse.json({ error: 'Missing signature headers' }, { status: 401 })
    }

    // 5. 根据官方文档的 code 判断状态
    // 200 = 成功
    // 400 = 客户端错误（内容政策等）
    // 422 = 托底失败
    // 500 = 内部错误
    // 501 = 失败
    
    console.log('[VEO Webhook] 回调状态:', { 
      taskId, 
      code, 
      msg,
      duration: Date.now() - startTime
    })

    if (code === 200) {
      return await handleSuccessCallback(taskId, data, startTime)
    } else if (code === 400) {
      return await handleFailCallback(taskId, msg || '提示词违反内容政策', 'CONTENT_POLICY', startTime)
    } else if (code === 422) {
      // 托底失败 - 从 msg 中提取原始错误信息
      const errorMatch = msg?.match(/rejected by Flow\((.+?)\)/)
      const originalError = errorMatch ? errorMatch[1] : msg
      return await handleFailCallback(taskId, msg || '托底失败', 'FALLBACK_FAILED', startTime)
    } else if (code === 500) {
      return await handleFailCallback(taskId, msg || '内部错误', 'INTERNAL_ERROR', startTime)
    } else if (code === 501) {
      return await handleFailCallback(taskId, msg || '视频生成失败', 'GENERATION_FAILED', startTime)
    }

    console.warn('[VEO Webhook] 未知状态码:', code)
    return NextResponse.json({ status: 'received', taskId, code }, { status: 200 })

  } catch (error) {
    console.error('[VEO Webhook] 处理错误:', error)
    return NextResponse.json({ error: 'Failed to save generation result' }, { status: 500 })
  }
}

/**
 * 处理成功回调
 * 
 * 官方格式:
 * {
 *   "data": {
 *     "taskId": "...",
 *     "info": {
 *       "resultUrls": ["video1.mp4", ...],
 *       "originUrls": ["original_video1.mp4", ...],
 *       "resolution": "1080p"
 *     },
 *     "fallbackFlag": false
 *   }
 * }
 */
async function handleSuccessCallback(taskId: string, data: any, startTime: number) {
  const info = data?.info
  if (!info) {
    console.error('[VEO Webhook] info 为空:', { taskId })
    return NextResponse.json({ error: 'Empty info' }, { status: 400 })
  }

  // 提取视频 URL（官方格式是直接数组）
  const resultUrls = info?.resultUrls || []
  const originUrls = info?.originUrls || []
  const resolution = info?.resolution

  const fallbackFlag = data?.fallbackFlag || false

  const videoInfo = {
    taskId,
    resultUrls,        // 生成的视频 URL 数组
    originUrls,        // 原始视频 URL 数组（仅非16:9时）
    resolution,        // 视频分辨率
    fallbackFlag,      // 是否使用托底模型
  }

  console.log('[VEO Webhook] ✅ 视频生成成功:', {
    taskId,
    resultUrlCount: resultUrls.length,
    originUrlCount: originUrls.length,
    resolution,
    fallbackFlag,
    duration_ms: Date.now() - startTime
  })

  if (resultUrls.length > 0) {
    console.log('[VEO Webhook] 视频地址示例:', resultUrls[0])
  }

  if (typeof resultUrls[0] !== 'string' || !resultUrls[0].trim()) {
    await failGenerationTask(taskId, '生成结果缺少视频地址')
    return NextResponse.json({ error: 'Empty video URL' }, { status: 400 })
  }
  const version = await saveSceneVideo(taskId, resultUrls[0])

  // 通过 Pusher 推送到前端（前端用此刷新 UI）
  const pusherSuccess = await notifyVideoSuccess({
    taskId,
    videoUrl: resultUrls[0] || '',
    resultUrls,
    originUrls,
    resolution,
    ...version,
  })

  if (!pusherSuccess) {
    console.warn('[VEO Webhook] Pusher 推送失败，但回调仍会返回成功:', { taskId })
  }

  return NextResponse.json({
    status: 'received',
    taskId,
    success: true,
    videoInfo,
    duration_ms: Date.now() - startTime
  }, { status: 200 })
}

/**
 * 处理失败回调
 */
async function handleFailCallback(taskId: string, failMsg: string, errorCode: string, startTime: number) {
  console.error('[VEO Webhook] ❌ 视频生成失败:', {
    taskId,
    failMsg,
    errorCode,
    duration_ms: Date.now() - startTime
  })

  // 内容审核错误提示
  const isContentPolicyError = errorCode.includes('content_policy') ||
    errorCode.includes('CONTENT_POLICY') ||
    failMsg.toLowerCase().includes('content policy') ||
    failMsg.includes('内容政策')

  if (isContentPolicyError) {
    console.warn('[VEO Webhook] 内容审核失败 - 请修改提示词:', { taskId, failMsg })
  }

  // 托底失败
  const isFallbackError = errorCode === 'FALLBACK_FAILED'
  if (isFallbackError) {
    console.warn('[VEO Webhook] 托底失败:', { taskId, failMsg })
  }

  await failGenerationTask(taskId, failMsg || '视频生成失败', errorCode)

  return NextResponse.json({
    status: 'received',
    taskId,
    success: false,
    failMsg,
    errorCode,
    duration_ms: Date.now() - startTime
  }, { status: 200 })
}

/**
 * GET /api/ai/kie/veo-webhook
 * 
 * 健康检查端点
 */
export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'VEO Webhook',
    timestamp: new Date().toISOString()
  }, { status: 200 })
}
