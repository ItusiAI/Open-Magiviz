import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import { notifyVideoSuccess } from '@/lib/pusher'
import { failGenerationTask } from '@/lib/generation-callback'
import { saveSceneVideo } from '@/lib/video-generation-result'

// Webhook HMAC Key - 通用视频回调
const WEBHOOK_HMAC_KEY = process.env.KIE_WEBHOOK_HMAC_KEY!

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
 * POST /api/ai/kie/video-webhook
 *
 * 通用视频生成回调处理 - 支持多种视频模型
 *
 * Webhook 配置：
 * - Veo 3.1: 使用 KIE_VEO_WEBHOOK_URL（专用）
 * - Kling 4.0 / Flash / Seedance 2.5 / Seedance 2.5 Flash / Seedance 2.0 Fast / Seedance 2.0 Mini / Wan 3.0 / Wan 3.0 Prime / HappyHorse / Gemini Omni 1.2 Flash: 使用 KIE_VIDEO_WEBHOOK_URL 或 KIE_KLING_WEBHOOK_URL（共用，Gemini 仅视频输入）
 *
 * 支持的模型：
 * 1. Veo 3.1 - https://docs.kie.ai/cn/veo3-api/generate-veo-3-video-callbacks（使用专用 webhook）
 * 2. Seedance 2.5 - bytedance/seedance-2-5（9积分/s，audio on，720p，4-30s）
 * 2b. Seedance 2.5 Flash - bytedance/seedance-2-5-flash（6积分/s，audio on，720p，4-30s）
 * 3. Seedance 2.0 - bytedance/seedance-2（3积分/s，audio off，480p）
 * 4. Seedance 2.0 Fast - bytedance/seedance-2-fast（2积分/s，audio on，720p）
 * 5. Seedance 2.0 Mini - bytedance/seedance-2-mini（1.5积分/s，audio on，720p）
 * 6. Kling 4.0 - kling-4.0/reference-to-video（4积分/s，3-30s，720p，支持图片/视频/音频参考）
 * 6b. Kling 4.0 Flash - kling-4.0/flash-reference-to-video（3积分/s，3-20s，720p，支持图片/视频参考，不支持独立音频）
 * 7. Veo 3.1 - veo3_fast（2积分/s）
 * 8. Wan 3.0 - wan/3-0-video（3积分/s，2-30s，默认 720p，audio on）
 * 9. Wan 3.0 Prime - wan/3-0-video-prime（4积分/s，2-30s，默认 720p，audio on）
 * 10. HappyHorse - happyhorse-1-1/image-to-video（2积分/s，默认 720p，API 调用 HappyHorse 1.1 接口）
 * 11. Gemini Omni 1.2 Flash - google/gemini-omni-flash-1-2（2积分/s，3-15s 默认 720p，首尾帧 3-10s，支持单视频改编，不支持音频）
 *
 * 回调格式 (Veo 3.1):
 * {
 *   "code": 200,
 *   "msg": "Veo3.1 视频生成成功",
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
 *
 * 回调格式 (Kling 4.0 / Seedance 2.5 / Seedance 2.5 Flash / Seedance 2.0 Fast / HappyHorse):
 * {
 *   "code": 200,
 *   "msg": "视频生成成功",
 *   "data": {
 *     "taskId": "task_...",
 *     "status": "success",
 *     "result": {
 *       "videoUrl": "...",
 *       "duration": "5"
 *     }
 *   }
 * }
 *
 * 回调格式 (Gemini Omni):
 * {
 *   "code": 200,
 *   "msg": "视频生成成功",
 *   "data": {
 *     "taskId": "task_...",
 *     "status": "success",
 *     "result": {
 *       "videoUrl": "..."
 *     }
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
      console.error('[Video Webhook] 解析失败:', parseError)
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    console.log('[Video Webhook] 收到原始回调:', JSON.stringify(bodyData, null, 2))

    // 3. 解析回调数据
    const code = bodyData?.code
    const msg = bodyData?.msg
    const data = bodyData?.data
    
    // 获取 taskId - 兼容不同格式
    const taskId = data?.taskId || data?.task_id
    if (!taskId) {
      console.error('[Video Webhook] 缺少 taskId')
      return NextResponse.json({ error: 'Missing taskId' }, { status: 400 })
    }

    // 4. 验证签名（如果配置了 HMAC Key）
    if (WEBHOOK_HMAC_KEY && timestamp && receivedSignature) {
      const isValid = verifySignature(taskId, timestamp, receivedSignature, WEBHOOK_HMAC_KEY)
      
      if (!isValid) {
        console.error('[Video Webhook] 签名验证失败:', { taskId })
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
      }
      
      console.log('[Video Webhook] 签名验证通过:', { taskId })
    } else if (WEBHOOK_HMAC_KEY && (!timestamp || !receivedSignature)) {
      console.error('[Video Webhook] 验证失败: 缺少签名头')
      return NextResponse.json({ error: 'Missing signature headers' }, { status: 401 })
    }

    // 5. 根据 code 判断状态
    // 200 = 成功
    // 400 = 客户端错误
    // 422 = 托底失败 (Veo)
    // 500 = 内部错误
    // 501 = 失败
    
    console.log('[Video Webhook] 回调状态:', { 
      taskId, 
      code, 
      msg,
      duration: Date.now() - startTime
    })

    if (code === 200) {
      return await handleSuccessCallback(taskId, data, startTime)
    } else if (code === 400) {
      return await handleFailCallback(taskId, msg || '客户端错误', 'CLIENT_ERROR', startTime)
    } else if (code === 422) {
      // 托底失败 (Veo)
      return await handleFailCallback(taskId, msg || '托底失败', 'FALLBACK_FAILED', startTime)
    } else if (code === 500) {
      return await handleFailCallback(taskId, msg || '内部错误', 'INTERNAL_ERROR', startTime)
    } else if (code === 501) {
      return await handleFailCallback(taskId, msg || '视频生成失败', 'GENERATION_FAILED', startTime)
    }

    console.warn('[Video Webhook] 未知状态码:', code)
    return NextResponse.json({ status: 'received', taskId, code }, { status: 200 })

  } catch (error) {
    console.error('[Video Webhook] 处理错误:', error)
    return NextResponse.json({ error: 'Failed to save generation result' }, { status: 500 })
  }
}

/**
 * 处理成功回调 - 兼容多种格式
 */
async function handleSuccessCallback(taskId: string, data: any, startTime: number) {
  // 解析 resultJson（Kie.ai 实际返回的 resultUrls 在这个 JSON 字符串里）
  let parsedResult: any = {}
  if (data?.resultJson) {
    try {
      parsedResult = JSON.parse(data.resultJson)
    } catch (e) {
      console.warn('[Video Webhook] 解析 resultJson 失败:', e)
    }
  }

  // Kling 4.0 格式（resultJson 里的字段）
  let resultUrls: string[] = parsedResult?.resultUrls || []
  let originUrls: string[] = parsedResult?.originUrls || []
  let duration: string | undefined = parsedResult?.duration || data?.result?.duration
  let aspectRatio: string | undefined = parsedResult?.aspectRatio || data?.result?.aspectRatio
  let resolution: string | undefined = data?.info?.resolution

  // Veo 格式 (兼容)
  if (data?.info) {
    resultUrls = data.info?.resultUrls || resultUrls
    originUrls = data.info?.originUrls || originUrls
    resolution = data.info?.resolution || resolution
  }

  // HappyHorse 格式: data.result.videoUrl (单个 URL)
  if (data?.result?.videoUrl && resultUrls.length === 0) {
    resultUrls = [data.result.videoUrl]
  }

  const videoUrl = resultUrls[0] || ''

  const videoInfo = {
    taskId,
    resultUrls,
    originUrls,
    duration,
    aspectRatio,
    resolution,
  }

  console.log('[Video Webhook] ✅ 视频生成成功:', {
    taskId,
    resultUrlCount: resultUrls.length,
    duration,
    aspectRatio,
    resolution,
    duration_ms: Date.now() - startTime
  })

  if (resultUrls.length > 0) {
    console.log('[Video Webhook] 视频地址示例:', resultUrls[0])
  }

  if (typeof videoUrl !== 'string' || !videoUrl.trim()) {
    await failGenerationTask(taskId, '生成结果缺少视频地址')
    return NextResponse.json({ error: 'Empty video URL' }, { status: 400 })
  }
  const version = await saveSceneVideo(taskId, videoUrl)

  // 通过 Pusher 推送到前端
  const pusherSuccess = await notifyVideoSuccess({
    taskId,
    videoUrl,
    resultUrls,
    originUrls,
    resolution,
    duration,
    ...version,
  })

  if (!pusherSuccess) {
    console.warn('[Video Webhook] Pusher 推送失败，但回调仍会返回成功:', { taskId })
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
  console.error('[Video Webhook] ❌ 视频生成失败:', {
    taskId,
    failMsg,
    errorCode,
    duration_ms: Date.now() - startTime
  })

  // 内容审核错误提示
  const isContentPolicyError = errorCode.includes('CONTENT_POLICY') ||
    errorCode.includes('CLIENT_ERROR') ||
    failMsg.toLowerCase().includes('content policy') ||
    failMsg.includes('内容政策')

  if (isContentPolicyError) {
    console.warn('[Video Webhook] 内容审核失败 - 请修改提示词:', { taskId, failMsg })
  }

  // 托底失败
  const isFallbackError = errorCode === 'FALLBACK_FAILED'
  if (isFallbackError) {
    console.warn('[Video Webhook] 托底失败:', { taskId, failMsg })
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
 * GET /api/ai/kie/video-webhook
 * 
 * 健康检查端点
 */
export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'Video Webhook (Universal)',
    supportedModels: ['kling-4.0/reference-to-video', 'kling-4.0/flash-reference-to-video', 'veo-3.1', 'seedance-2', 'seedance-2-fast', 'seedance-2-mini', 'seedance-2-5', 'seedance-2-5-flash', 'wan-3.0', 'wan-3-0-video-prime', 'happyhorse-1-1', 'google/gemini-omni-flash-1-2'],
    timestamp: new Date().toISOString()
  }, { status: 200 })
}
