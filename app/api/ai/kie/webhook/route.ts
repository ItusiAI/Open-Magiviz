import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import { failGenerationTask } from '@/lib/generation-callback'

// 导入 Pusher 工具
import { notifyImageSuccess } from '@/lib/pusher'
import { saveGeneratedImage } from '@/lib/image-generation-result'

// Webhook HMAC Key - 从环境变量获取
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
 * POST /api/ai/kie/webhook
 * 
 * Kie.ai 回调处理 - 仅返回成功响应，不做其他处理
 */
export async function POST(request: NextRequest) {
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
      console.error('Kie.ai Webhook 解析失败:', parseError)
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    console.log('Kie.ai 收到回调:', JSON.stringify(bodyData).substring(0, 300))

    // 3. 解析回调数据
    const { data } = bodyData
    
    // 获取 taskId
    const taskId = data?.taskId || data?.task_id || bodyData.taskId
    if (!taskId) {
      console.error('Kie.ai Webhook: 缺少 taskId')
      return NextResponse.json({ error: 'Missing taskId' }, { status: 400 })
    }

    // 4. 验证签名（如果配置了 HMAC Key）
    if (WEBHOOK_HMAC_KEY && timestamp && receivedSignature) {
      const isValid = verifySignature(taskId, timestamp, receivedSignature, WEBHOOK_HMAC_KEY)
      
      if (!isValid) {
        console.error('Kie.ai Webhook 签名验证失败')
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
      }
      
      console.log('Kie.ai Webhook 签名验证通过:', { taskId })
    } else if (WEBHOOK_HMAC_KEY && (!timestamp || !receivedSignature)) {
      console.error('Kie.ai Webhook 验证失败: 缺少签名头')
      return NextResponse.json({ error: 'Missing signature headers' }, { status: 401 })
    }

    // 5. 检查任务状态
    const taskState = data?.state
    console.log('Kie.ai 任务状态:', { taskId, state: taskState })

    if (taskState !== 'success') {
      if (taskState === 'fail') {
        console.error('Kie.ai 任务失败:', { taskId, failMsg: data?.failMsg })

        await failGenerationTask(taskId, data?.failMsg || '生成失败', 'KIE_GENERATION_FAILED')
      }
      // 即使失败也返回 200，避免重复回调
      return NextResponse.json({ status: 'received', taskId, state: taskState }, { status: 200 })
    }

    // 6. 解析结果（提前提取，后面多次使用）
    const resultJson = data?.resultJson
    if (!resultJson) {
      console.error('Kie.ai 返回结果为空:', { taskId })
      return NextResponse.json({ error: 'Empty result' }, { status: 400 })
    }

    let resultData: any
    try {
      resultData = JSON.parse(resultJson)
    } catch (parseError) {
      console.error('解析 resultJson 失败:', parseError)
      return NextResponse.json({ error: 'Invalid result format' }, { status: 400 })
    }

    const resultUrls = resultData?.resultUrls || []
    const imageUrl = resultUrls[0] || ''

    if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
      await failGenerationTask(taskId, '生成结果缺少图片地址')
      return NextResponse.json({ error: 'Empty image URL' }, { status: 400 })
    }
    const saved = await saveGeneratedImage(taskId, imageUrl)

    // 7. 通过 Pusher 推送到前端（前端用此刷新 UI）
    // 添加小延迟避免多个 webhook 同时推送导致 Pusher 丢失消息
    await new Promise(resolve => setTimeout(resolve, 100))
    console.log(`[Webhook] 开始 Pusher 推送: taskId=${taskId}, frameType=${saved.frameType}`)
    const pusherSuccess = await notifyImageSuccess({
      taskId,
      imageUrl,
      resultUrls,
      ...saved,
    })
    console.log(`[Webhook] Pusher 推送完成: taskId=${taskId}, success=${pusherSuccess}`)

    if (!pusherSuccess) {
      console.warn('[Pusher] 推送失败，但回调仍会返回成功:', { taskId })
    }

    // 返回成功响应
    return NextResponse.json({
      status: 'received',
      taskId,
      imageUrl
    }, { status: 200 })

  } catch (error) {
    console.error('Kie.ai Webhook 处理错误:', error)
    return NextResponse.json({ error: 'Failed to save generation result' }, { status: 500 })
  }
}
