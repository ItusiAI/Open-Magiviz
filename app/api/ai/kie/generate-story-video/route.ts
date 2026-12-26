import { NextRequest, NextResponse } from "next/server"
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { getUserPoints } from '@/lib/points'
import { saveSceneVideo } from '@/lib/video-generation-result'
import { db } from '@/lib/db'
import { aiGenerationTasks } from '@/lib/schema'
import { v4 as uuidv4 } from 'uuid'
import { getProvider, type VideoGenerationInput } from '@/lib/ai-providers'

/**
 * POST /api/ai/kie/generate-story-video
 *
 * Body (单个请求):
 * {
 *   imageUrl?: string,                   // 可选：分镜图 URL
 *   prompt: string,                      // 必需：视频生成提示词
 *   aspectRatio?: "16:9" | "9:16",       // 可选：画面比例，默认 16:9
 *   duration?: "4s" | "6s" | "8s",       // 可选：视频时长，默认 8s
 *   videoModel?: string,                 // 可选：视频模型（auto, seedance25, seedance25Flash, seedance2Fast, seedance2Mini, seedance2, kling3, kling4Flash, kling45Preview, happyHorse, wan30, wan30Prime, geminiOmni, minimaxH3）
 *                                              auto: 根据 videoStyle 路由（默认）
 *                                              seedance25: Seedance 2.5（9积分/s，720p，4-30s）
 *                                              seedance25Flash: Seedance 2.5 Flash（6积分/s，720p，4-30s）
 *                                              seedance2Fast: Seedance 2.0 Fast
 *                                              seedance2Mini: Seedance 2.0 Mini（1.5积分/s，720p）
 *                                              seedance2: Seedance 2.0
 *                                              kling3: Kling 4.0（4积分/s，3-30s，支持图片/视频/音频参考）
 *                                              kling4Flash: Kling 4.0 Flash（3积分/s，3-20s，支持图片/视频参考，不支持独立音频）
 *                                              kling45Preview: Kling 4.5 Preview（5积分/s，3-45s，480p/1080p，首帧必填，生成音频不可关闭）
 *                                              happyHorse: HappyHorse（2积分/s，默认 720p，调用 HappyHorse 1.1 接口）
 *                                              wan30: Wan 3.0（3积分/s，2-30s，默认 720p，支持首尾帧，audio on）
 *                                              wan30Prime: Wan 3.0 Prime（4积分/s，2-30s，默认 720p，支持首尾帧，audio on）
 *                                              minimaxH3: MiniMax H3（2.5积分/s，4-15s，支持首尾帧，768P）
 *   videoStyle?: string,                 // 可选：视频风格（auto, anime, ads, hollywood）
 *                                              anime: 动漫 → seedance2Fast（2pts/s）
 *                                              ads: 广告 → seedance2（3pts/s）
 *                                              hollywood: → kling3
 *   additionalImageUrls?: string[],        // 可选：额外的图片URL数组（用于首尾帧或参考图模式）
 *   webhookUrl?: string                  // 可选：自定义 webhook URL
 * }
 *
 * Body (批量请求):
 * {
 *   scenes: [
 *     { id: string, imageUrl?: string, prompt: string, aspectRatio?: "16:9" | "9:16", duration?: "4s" | "6s" | "8s", videoModel?: string, videoStyle?: string, additionalImageUrls?: string[], generationType?: string }
 *   ]
 * }
 *
 * 路由逻辑：
 * - videoModel === 'seedance25' -> Seedance 2.5（9积分/s，720p，4-30s）
 * - videoModel === 'seedance25Flash' -> Seedance 2.5 Flash（6积分/s，720p，4-30s）
 * - videoModel === 'seedance2Fast' -> Seedance 2.0 Fast（2积分/s）
 * - videoModel === 'seedance2Mini' -> Seedance 2.0 Mini（1.5积分/s，720p）
 * - videoModel === 'seedance2' -> Seedance 2.0（3积分/s）
 * - videoModel === 'kling3' -> Kling 4.0（4积分/s，3-30s，支持图片/视频/音频参考）
 * - videoModel === 'kling4Flash' -> Kling 4.0 Flash（3积分/s，3-20s，支持图片/视频参考，不支持独立音频）
 * - videoModel === 'kling45Preview' -> Kling 4.5 Preview（5积分/s，3-45s，480p/1080p，model=kling-4.5-preview/image-to-video，首帧必填，音频随视频生成）
 * - videoModel === 'happyHorse' -> HappyHorse（2积分/s，默认 720p，调用 HappyHorse 1.1 接口）
 * - videoModel === 'wan30' -> Wan 3.0（3积分/s，2-30s，默认 720p，audio on，model=wan/3-0-video）
 * - videoModel === 'wan30Prime' -> Wan 3.0 Prime（4积分/s，2-30s，默认 720p，audio on，model=wan/3-0-video-prime）
 * - videoModel === 'minimaxH3' -> MiniMax H3（2.5积分/s，4-15s，支持首尾帧，768P）
 * - videoStyle 仅用于增强 prompt（已选模型时）或决定路由（未选模型时）
 *
 *
 * 使用 webhook 模式或轮询模式获取结果
 */

// Kie.ai API Key（通用）
const KIE_API_KEY = process.env.KIE_API_KEY!

// Kie.ai Kling 4.0 API 配置（reference-to-video，model=kling-4.0/reference-to-video）
// Kling 4.5 Preview 使用同一 createTask / get 端点，仅 model 参数不同
const KIE_KLING_API_URL = "https://api.kie.ai/api/v1/jobs/createTask"
const KIE_KLING_DETAIL_URL = "https://api.kie.ai/api/v1/jobs/get"

// Kie.ai Seedance 2.0 Fast API 配置
const KIE_SEEDANCE_API_URL = "https://api.kie.ai/api/v1/jobs/createTask"
const KIE_SEEDANCE_DETAIL_URL = "https://api.kie.ai/api/v1/jobs/get"

// Kie.ai Wan 3.0 API 配置（wan 系列已从 2.7 升级至 3.0）
const KIE_WAN_API_URL = "https://api.kie.ai/api/v1/jobs/createTask"
const KIE_WAN_DETAIL_URL = "https://api.kie.ai/api/v1/jobs/get"

// Kie.ai HappyHorse API 配置
const KIE_HAPPYHORSE_API_URL = "https://api.kie.ai/api/v1/jobs/createTask"
const KIE_HAPPYHORSE_DETAIL_URL = "https://api.kie.ai/api/v1/jobs/get"

  // Kie.ai Gemini Omni API 配置
const KIE_GEMINI_OMNI_API_URL = "https://api.kie.ai/api/v1/jobs/createTask"
const KIE_GEMINI_OMNI_DETAIL_URL = "https://api.kie.ai/api/v1/jobs/get"

// Kie.ai MiniMax H3 API 配置
const KIE_MINIMAX_API_URL = "https://api.kie.ai/api/v1/jobs/createTask"
const KIE_MINIMAX_DETAIL_URL = "https://api.kie.ai/api/v1/jobs/get"
// MiniMax H3 输出分辨率固定 768P（文档可选 768P / 2K，默认 2K，这里按产品要求用 768P）
const MINIMAX_RESOLUTION = '768P'
// MiniMax H3 prompt 长度上限（文档：1-7000 字符）
const MINIMAX_MAX_PROMPT_LENGTH = 7000

// Kie.ai 统一 Webhook URL（图片/视频共用一个回调入口）
const KLING_WEBHOOK_URL = process.env.KIE_UNIFIED_WEBHOOK_URL || process.env.KIE_WEBHOOK_URL

/**
 * 生成单个剧情视频
 * videoModel 决定路由模型：
 *   - videoModel='seedance2Fast' -> Seedance 2.0 Fast（2积分/s，audio on，720p，model=bytedance/seedance-2-fast）
 *   - videoModel='seedance25' -> Seedance 2.5（9积分/s，audio on，720p，model=bytedance/seedance-2-5）
 *   - videoModel='seedance25Flash' -> Seedance 2.5 Flash（6积分/s，audio on，720p，model=bytedance/seedance-2-5-flash）
 *   - videoModel='seedance2Mini' -> Seedance 2.0 Mini（1.5积分/s，audio on，720p，model=bytedance/seedance-2-mini）
 *   - videoModel='seedance2' -> Seedance 2.0  (3积分/s，audio on，720p，model=bytedance/seedance-2）
 *   - videoModel='kling3'     -> Kling 4.0（4积分/s，3-30s，720p，model=kling-4.0/reference-to-video，支持图片/视频/音频参考）
 *   - videoModel='kling4Flash' -> Kling 4.0 Flash（3积分/s，3-20s，720p，model=kling-4.0/flash-reference-to-video，支持图片/视频参考，不支持独立音频）
 *   - videoModel='kling45Preview' -> Kling 4.5 Preview（5积分/s，3-45s，480p/1080p，model=kling-4.5-preview/image-to-video，仅首尾帧，音频随视频生成）
 *   - videoModel='wan30'      -> Wan 3.0（3积分/s，2-30s，默认 720p，audio on，model=wan/3-0-video）
 *   - videoModel='wan30Prime' -> Wan 3.0 Prime（4积分/s，2-30s，默认 720p，audio on，model=wan/3-0-video-prime）
 *   - videoModel='minimaxH3'  -> MiniMax H3（2.5积分/s，4-15s，支持首尾帧，768P）
 * videoStyle 回退路由（仅在 videoModel='auto' 时生效）：
 *   - anime -> seedance2Fast（2pts/s）
 *   - ads   -> seedance2（3pts/s）
 *   - hollywood/其他 -> seedance2Fast（2pts/s）
 */
async function generateWithKieVideo(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  videoModel?: string,
  videoStyle?: string,
  webhookUrl?: string,
  userId?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string,
  additionalImageUrls?: string[],
  generationType?: string,
  referenceVideoUrls?: string[],
  referenceAudioUrls?: string[],
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  // videoModel === 'auto' 或未传 → 根据 videoStyle 回退路由
  const effectiveModel = ['seedance25', 'seedance25Flash', 'seedance2Fast', 'seedance2Mini', 'seedance2', 'kling3', 'kling4Flash', 'kling45Preview', 'happyHorse', 'happyWan', 'happyWanPrime', 'wan30', 'wan30Prime', 'geminiOmni', 'minimaxH3'].includes(videoModel || '') ? videoModel : null
  const styleFallbackModel = !effectiveModel
    ? (videoStyle === 'anime' ? 'seedance2Fast' : (videoStyle === 'ads' ? 'seedance2' : (videoStyle && videoStyle !== 'auto' ? 'seedance2Fast' : null)))
    : null
  const routeTo = effectiveModel || styleFallbackModel || 'seedance2Fast'

  let taskType = 'generate_story_video'
  if (routeTo === 'seedance25') {
    taskType = 'seedance_2_5_video'
  } else if (routeTo === 'seedance25Flash') {
    taskType = 'seedance_2_5_flash_video'
  } else if (routeTo === 'seedance2') {
    taskType = 'seedance_2_0_video'
  } else if (routeTo === 'seedance2Fast') {
    taskType = 'seedance_2_0_fast_video'
  } else if (routeTo === 'seedance2Mini') {
    taskType = 'seedance_2_0_mini_video'
  } else if (routeTo === 'kling3') {
    taskType = 'kling_4_0_video'
  } else if (routeTo === 'kling4Flash') {
    taskType = 'kling_4_0_flash_video'
  } else if (routeTo === 'kling45Preview') {
    taskType = 'kling_4_5_preview_video'
  } else if (routeTo === 'happyWan') {
    taskType = 'happywan_video'
  } else if (routeTo === 'happyWanPrime') {
    taskType = 'happywan_prime_video'
  } else if (routeTo === 'wan30') {
    taskType = 'wan_3_0_video'
  } else if (routeTo === 'wan30Prime') {
    taskType = 'wan_3_0_prime_video'
  } else if (routeTo === 'happyHorse') {
    taskType = 'happyhorse_video'
  } else if (routeTo === 'geminiOmni') {
    taskType = 'gemini_omni_1_2_flash_video'
  } else if (routeTo === 'minimaxH3') {
    taskType = 'minimax_h3_video'
  }

  // 根据路由目标调用对应模型
  if (routeTo === 'seedance25' || routeTo === 'seedance25Flash' || routeTo === 'seedance2Fast' || routeTo === 'seedance2Mini' || routeTo === 'seedance2') {
    // Seedance 支持首尾帧模式
    const seedanceResult = await generateWithSeedance2(imageUrl, prompt, aspectRatio, duration, videoModel, videoStyle, webhookUrl, userId, routeTo, projectId, sceneIndex, sceneId, versionId, versionGroupId, additionalImageUrls, referenceVideoUrls, referenceAudioUrls)
    return seedanceResult
  }

  if (routeTo === 'kling3' || routeTo === 'kling4Flash' || routeTo === 'kling45Preview') {
    // Kling 4.0 reference-to-video：图片 + 参考视频 + 参考音频（Flash：图片 + 参考视频，不支持独立音频）
    // Kling 4.5 Preview：image-to-video，首帧必填，支持首尾帧，音频随视频生成
    const klingResult = await generateWithKling(imageUrl, prompt, aspectRatio, duration, routeTo, videoStyle, webhookUrl, userId, projectId, sceneIndex, sceneId, versionId, versionGroupId, additionalImageUrls, referenceVideoUrls, referenceAudioUrls)
    return klingResult
  }

  if (routeTo === 'happyWan' || routeTo === 'happyWanPrime') {
    return generateWithHappyWan(imageUrl, prompt, aspectRatio, duration, webhookUrl, userId, projectId, sceneIndex, sceneId, versionId, versionGroupId, additionalImageUrls, routeTo === 'happyWanPrime', referenceVideoUrls, referenceAudioUrls)
  }

  if (routeTo === 'wan30') {
    // Wan 3.0 支持首尾帧模式
    const wanResult = await generateWithWan(imageUrl, prompt, aspectRatio, duration, videoModel, videoStyle, webhookUrl, userId, undefined, projectId, sceneIndex, sceneId, versionId, versionGroupId, additionalImageUrls)
    return wanResult
  }

  if (routeTo === 'wan30Prime') {
    // Wan 3.0 Prime 支持首尾帧模式
    const wanPrimeResult = await generateWithWanPrime(imageUrl, prompt, aspectRatio, duration, videoModel, videoStyle, webhookUrl, userId, undefined, projectId, sceneIndex, sceneId, versionId, versionGroupId, additionalImageUrls)
    return wanPrimeResult
  }

  // HappyHorse - 2积分/s, 默认 720p（API 实际调用 HappyHorse 1.1 接口）
  if (routeTo === 'happyHorse') {
    const happyHorseResult = await generateWithHappyHorse(imageUrl, prompt, aspectRatio, duration, webhookUrl, userId, projectId, sceneIndex, sceneId, versionId, versionGroupId)
    return happyHorseResult
  }

  // Gemini Omni 1.2 Flash - 2积分/s, 3-15s（首尾帧 3-10s），720p，支持首尾帧 + 单视频改编，不支持音频输入
  if (routeTo === 'geminiOmni') {
    const geminiResult = await generateWithGeminiOmni(imageUrl, prompt, aspectRatio, duration, webhookUrl, userId, projectId, sceneIndex, sceneId, versionId, versionGroupId, additionalImageUrls, referenceVideoUrls, referenceAudioUrls, generationType)
    return geminiResult
  }

  // MiniMax H3 - 2.5积分/s, 4-15s, 支持首尾帧
  if (routeTo === 'minimaxH3') {
    const minimaxResult = await generateWithMinimaxH3(imageUrl, prompt, aspectRatio, duration, webhookUrl, userId, projectId, sceneIndex, sceneId, versionId, versionGroupId, additionalImageUrls)
    return minimaxResult
  }

  // 兜底返回错误（理论上不会执行到这里）
  return { success: false, error: `Unsupported model: ${routeTo}` }
}

/** 剧情视频生成入口：默认 Kie.ai，可通过环境变量切换到其它 provider。 */
async function generateSingleVideo(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  videoModel?: string,
  videoStyle?: string,
  webhookUrl?: string,
  userId?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string,
  additionalImageUrls?: string[],
  generationType?: string,
  referenceVideoUrls?: string[],
  referenceAudioUrls?: string[],
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  const provider = getProvider('video')
  if (provider.mode === 'kie-native') {
    return generateWithKieVideo(
      imageUrl, prompt, aspectRatio, duration, videoModel, videoStyle, webhookUrl,
      userId, projectId, sceneIndex, sceneId, versionId, versionGroupId,
      additionalImageUrls, generationType, referenceVideoUrls, referenceAudioUrls,
    )
  }

  const effectiveModel = ['seedance25', 'seedance25Flash', 'seedance2Fast', 'seedance2Mini', 'seedance2', 'kling3', 'kling4Flash', 'kling45Preview', 'happyHorse', 'happyWan', 'happyWanPrime', 'wan30', 'wan30Prime', 'geminiOmni', 'minimaxH3'].includes(videoModel || '') ? videoModel : null
  const routeTo = effectiveModel
    || (videoStyle === 'anime' ? 'seedance2Fast' : videoStyle === 'ads' ? 'seedance2' : videoStyle && videoStyle !== 'auto' ? 'seedance2Fast' : null)
    || 'seedance2Fast'
  const pointsPerSecond = routeTo === 'happyWanPrime' ? 4 : routeTo === 'happyWan' ? 3 : routeTo === 'seedance25Flash' ? 6 : routeTo === 'seedance25' ? 9 : routeTo === 'kling3' ? 4 : routeTo === 'kling4Flash' ? 3 : routeTo === 'kling45Preview' ? 5 : routeTo === 'seedance2Mini' ? 1.5 : routeTo === 'seedance2' ? 3 : routeTo === 'wan30' ? 3 : routeTo === 'wan30Prime' ? 4 : routeTo === 'happyHorse' ? 2 : routeTo === 'geminiOmni' ? 2 : routeTo === 'minimaxH3' ? 2.5 : 2
  const pointsAmount = Math.round(getDurationSeconds(duration) * pointsPerSecond)

  const input: VideoGenerationInput = {
    imageUrl,
    prompt,
    aspectRatio,
    duration,
    videoModel,
    videoStyle,
    webhookUrl,
    userId,
    projectId,
    sceneIndex,
    sceneId,
    versionId,
    versionGroupId,
    additionalImageUrls,
    generationType,
    referenceVideoUrls,
    referenceAudioUrls,
    pointsAmount,
    pointsDescription: 'Generate story video',
  }
  return provider.generateVideo!(input)
}

/**
 * 从 duration 字符串中提取秒数（例如 "4s" -> 4, "6s" -> 6, "8s" -> 8）
 */
function getDurationSeconds(duration?: string | number): number {
  if (duration == null) return 8
  const raw = typeof duration === 'number' ? `${duration}s` : duration
  if (typeof raw !== 'string') return 8
  const match = raw.match(/^(\d+)s?$/i)
  if (match) {
    const seconds = parseInt(match[1], 10)
    return seconds > 0 ? seconds : 8
  }
  return 8 // 默认 8 秒
}

/**
 * 使用 Kie.ai Seedance 生成视频（图生视频/首尾帧视频）
 * routeTo 决定具体版本：
 *   - seedance25:    Seedance 2.5   (9积分/s，audio on，720p，model=bytedance/seedance-2-5）
 *   - seedance25Flash: Seedance 2.5 Flash (6积分/s，audio on，720p，model=bytedance/seedance-2-5-flash）
 *   - seedance2Fast: Seedance 2.0 Fast（2积分/s，audio on，720p，model=bytedance/seedance-2-fast）
 *   - seedance2Mini: Seedance 2.0 Mini（1.5积分/s，audio on，720p，model=bytedance/seedance-2-mini）
 *   - seedance2:     Seedance 2.0     (3积分/s，audio on，720p，model=bytedance/seedance-2）
 * anime 风格使用 seedance2Fast，ads 风格使用 seedance2
 * 支持首尾帧模式：如果提供了 additionalImageUrls，会使用 first_frame_url + last_frame_url
 */
async function generateWithSeedance2(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  videoModel?: string,
  videoStyle?: string,
  webhookUrl?: string,
  userId?: string,
  routeTo?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string,
  additionalImageUrls?: string[],
  referenceVideoUrls?: string[],
  referenceAudioUrls?: string[],
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  if (!imageUrl || !imageUrl.trim()) {
    return { success: false, error: "Image URL is required" }
  }

  if (!prompt || !prompt.trim()) {
    return { success: false, error: "Prompt is required" }
  }

  const is25 = routeTo === 'seedance25'
  const is25Flash = routeTo === 'seedance25Flash'
  const isFast = routeTo === 'seedance2Fast'
  const isMini = routeTo === 'seedance2Mini'

  // Seedance 支持的画面比例
  const validAspectRatios = ['1:1', '4:3', '3:4', '16:9', '9:16', '21:9', 'adaptive']
  const aspectRatioParam = validAspectRatios.includes(aspectRatio || '') ? aspectRatio! : '16:9'

  // 验证时长 (4-30 for Seedance 2.5 / Flash, 4-15 for others)
  const durationSeconds = parseInt(String(duration || '5').replace(/s$/i, ''), 10)
  const isLongDuration = is25 || is25Flash
  const maxDuration = isLongDuration ? 30 : 15
  const durationParam = (!isNaN(durationSeconds) && durationSeconds >= 4 && durationSeconds <= maxDuration)
    ? durationSeconds
    : (isLongDuration ? 5 : 8)

  // 获取尾帧图片
  const lastFrameUrl = additionalImageUrls?.[0] || ''

  // 选模型 id：Seedance 2.5 走 bytedance/seedance-2-5，Flash 走 bytedance/seedance-2-5-flash，Mini 走 seedance-2-mini，Fast 走 seedance-2-fast，否则 seedance-2
  const kieModel = is25Flash
    ? 'bytedance/seedance-2-5-flash'
    : (is25
      ? 'bytedance/seedance-2-5'
      : (isMini
        ? 'bytedance/seedance-2-mini'
        : (isFast ? 'bytedance/seedance-2-fast' : 'bytedance/seedance-2')))

  const kieRequestBody: any = {
    model: kieModel,
    input: {
      prompt: prompt,
      first_frame_url: imageUrl,
      last_frame_url: lastFrameUrl || undefined,  // Seedance 支持尾帧
      generate_audio: true, // 默认开启声音
      resolution: "720p",  // 默认 720p
      aspect_ratio: aspectRatioParam,
      duration: durationParam,
      web_search: false,
      reference_video_urls: undefined as string[] | undefined,
      reference_audio_urls: undefined as string[] | undefined,
    }
  }

  // Seedance 2.0 多模态参考：把上传的视频/音频传给模型
  const refVideoUrls = (referenceVideoUrls || []).filter((u) => typeof u === "string" && u.trim().length > 0)
  const refAudioUrls = (referenceAudioUrls || []).filter((u) => typeof u === "string" && u.trim().length > 0)
  if (refVideoUrls.length > 0) {
    kieRequestBody.input.reference_video_urls = refVideoUrls.slice(0, 3)
  } else {
    delete kieRequestBody.input.reference_video_urls
  }
  if (refAudioUrls.length > 0) {
    kieRequestBody.input.reference_audio_urls = refAudioUrls.slice(0, 3)
  } else {
    delete kieRequestBody.input.reference_audio_urls
  }

  // 如果没有尾帧，移除该字段
  if (!lastFrameUrl) {
    delete kieRequestBody.input.last_frame_url
  }

  // 配置 webhook（与 Kling 共用环境变量，支持前端覆盖）
  const finalWebhookUrl = KLING_WEBHOOK_URL || webhookUrl
  if (finalWebhookUrl) {
    kieRequestBody.callBackUrl = finalWebhookUrl
  }

  const taskType = is25Flash
    ? 'seedance_2_5_flash_video'
    : (is25
      ? 'seedance_2_5_video'
      : (isMini
        ? 'seedance_2_0_mini_video'
        : (isFast ? 'seedance_2_0_fast_video' : 'seedance_2_0_video')))
  const pointsPerSecond = is25Flash ? 6 : (is25 ? 9 : (isMini ? 1.5 : (isFast ? 2 : 3)))
  const pointsAmount = Math.round(durationParam * pointsPerSecond)

  const modelLabel = is25Flash ? 'Seedance 2.5 Flash' : (is25 ? 'Seedance 2.5' : (isMini ? 'Seedance 2.0 Mini' : (isFast ? 'Seedance 2.0 Fast' : 'Seedance 2.0')))

  console.log(`[generate-story-video] [${modelLabel}] 创建视频任务:`, {
    imageUrl: imageUrl.substring(0, 50) + '...',
    lastFrameUrl: lastFrameUrl ? lastFrameUrl.substring(0, 50) + '...' : 'none',
    hasLastFrame: !!lastFrameUrl,
    referenceVideoUrls: refVideoUrls.length,
    referenceAudioUrls: refAudioUrls.length,
    promptLength: prompt.length,
    aspectRatio: aspectRatioParam,
    duration: durationParam,
    model: kieModel,
    pointsPerSecond,
    generateAudio: true,
    resolution: "720p",
    useWebhook: !!finalWebhookUrl
  })

  // 调用 Kie.ai Seedance 2.0 API
  const response = await fetch(KIE_SEEDANCE_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${KIE_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(kieRequestBody)
  })

  const responseText = await response.text()

  if (!response.ok) {
    console.error(`[generate-story-video] [${modelLabel}] API error:`, response.status, responseText)
    return { success: false, error: `API error: ${response.status}` }
  }

  let data: any
  try {
    data = JSON.parse(responseText)
  } catch (e) {
    console.error(`[generate-story-video] [${modelLabel}] 解析响应失败:`, responseText)
    return { success: false, error: "Invalid API response" }
  }

  console.log(`[generate-story-video] [${modelLabel}] API 响应:`, data)

  if (data.code !== 200) {
    console.error(`[generate-story-video] [${modelLabel}] 生成失败:`, data.msg)
    return { success: false, error: data.msg || "Video generation failed" }
  }

  const taskId = data.data?.taskId
  if (!taskId) {
    console.error(`[generate-story-video] [${modelLabel}] 未返回 taskId:`, data)
    return { success: false, error: "No task ID returned" }
  }

  console.log(`[generate-story-video] [${modelLabel}] 任务创建成功:`, { taskId })

  // 存储任务映射（用于 webhook 回调时扣除积分）
  if (userId) {
    try {
      await db.insert(aiGenerationTasks).values({
        id: uuidv4(),
        taskId: taskId,
        userId: userId,
        taskType: taskType,
        pointsAmount: pointsAmount,
        pointsDeducted: false,
        status: 'pending',
        projectId: projectId || null,
        versionId: versionId || null,
        itemId: sceneIndex == null ? null : String(sceneIndex),
        versionGroupId: versionGroupId || null,
        newVersionId: null,
      })
      console.log(`[generate-story-video] [${modelLabel}] 任务映射已存储:`, { taskId, userId, pointsAmount, projectId, sceneIndex, sceneId, versionId, versionGroupId })
    } catch (error) {
      console.error(`[generate-story-video] [${modelLabel}] 存储任务映射失败:`, error)
      throw error
    }
  }

  // 判断是否使用 webhook 模式
  if (finalWebhookUrl) {
    return { success: true, requestId: taskId }
  }

  // 轮询模式
  const result = await pollSeedanceVideoStatus(taskId, is25 || is25Flash, isFast, isMini)
  if (userId && result.success && result.videoUrl) await saveSceneVideo(taskId, result.videoUrl)
  return result
}

/**
 * 轮询查询 Seedance 视频状态
 */
async function pollSeedanceVideoStatus(
  taskId: string,
  is25?: boolean,
  isFast?: boolean,
  isMini?: boolean
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  const maxRetries = 180 // 15分钟超时
  let retryCount = 0
  const label = is25 ? 'Seedance 2.5 / Flash' : (isMini ? 'Seedance 2.0 Mini' : (isFast ? 'Seedance 2.0 Fast' : 'Seedance 2.0'))

  while (retryCount < maxRetries) {
    try {
      const queryResponse = await fetch(`${KIE_SEEDANCE_DETAIL_URL}?taskId=${taskId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${KIE_API_KEY}`,
          'Content-Type': 'application/json'
        }
      })

      if (!queryResponse.ok) {
        console.error(`[generate-story-video] [${label}] 查询失败:`, queryResponse.status)
        retryCount++
        await new Promise(resolve => setTimeout(resolve, 5000))
        continue
      }

      const queryData = await queryResponse.json()
      console.log(`[generate-story-video] [${label}] 查询状态:`, {
        taskId,
        code: queryData.code,
        task: queryData.data
      })

      if (queryData.code === 200 && queryData.data) {
        const taskData = queryData.data
        const taskStatus = taskData.taskStatus || taskData.task_status

        // 成功
        if (taskStatus === 'SUCCESS' || taskStatus === 'success') {
          const resultUrls = taskData.result?.resultUrls || []
          const videoUrl = resultUrls[0] || ''

          if (videoUrl) {
            console.log(`[generate-story-video] [${label}] 视频生成成功:`, { taskId, videoUrl })

            return { success: true, videoUrl, requestId: taskId }
          }
          return { success: false, error: "No video URL in result" }
        }

        // 失败
        if (taskStatus === 'FAILED' || taskStatus === 'fail') {
          const errorMsg = taskData.result?.failMsg || taskData.errorMessage || "Video generation failed"
          console.error(`[generate-story-video] [${label}] 视频生成失败:`, { taskId, errorMsg })
          return { success: false, error: errorMsg }
        }

        // 生成中
        if (taskStatus === 'PENDING' || taskStatus === 'PROCESSING' || taskStatus === 'pending') {
          console.log(`[generate-story-video] [${label}] 视频生成中...`, { taskId, status: taskStatus })
        }
      }

    } catch (queryError) {
      console.error(`[generate-story-video] [${label}] 查询出错:`, queryError)
    }

    await new Promise(resolve => setTimeout(resolve, 5000))
    retryCount++
  }

  console.error(`[generate-story-video] [${label}] 轮询超时:`, { taskId })
  return { success: false, error: "Video generation timeout" }
}


/**
 * 使用 Kie.ai Wan 3.0 生成视频（图生视频/首尾帧视频）
 * videoModel='wan30' 时使用此函数（3积分/s，2-30s，默认 720p，audio on）
 * 支持首尾帧模式：如果提供了 additionalImageUrls，会使用 first_frame_url + last_frame_url
 * API 文档: https://docs.kie.ai/cn/market/wan/3-0-video
 */
async function generateWithHappyWan(imageUrl: string, prompt: string, aspectRatio?: string, duration?: string, webhookUrl?: string, userId?: string, projectId?: string, sceneIndex?: number, sceneId?: string, versionId?: string, versionGroupId?: string, additionalImageUrls?: string[], isPrime = false, referenceVideoUrls?: string[], referenceAudioUrls?: string[]): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  if ((!imageUrl?.trim() && !(referenceVideoUrls?.length || referenceAudioUrls?.length)) || !prompt?.trim()) return { success: false, error: 'A prompt and image, video, or audio input are required' }
  const parsedDuration = parseInt(String(duration || '5').replace(/s$/i, ''), 10)
  const durationParam = Number.isInteger(parsedDuration) && parsedDuration >= 2 && parsedDuration <= 45 ? parsedDuration : 5
  const validRatios = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
  const refVideoUrls = (referenceVideoUrls || []).filter((url) => typeof url === 'string' && url.trim()).slice(0, 10)
  const refAudioUrls = (referenceAudioUrls || []).filter((url) => typeof url === 'string' && url.trim()).slice(0, 10)
  const hasRefMedia = refVideoUrls.length > 0 || refAudioUrls.length > 0
  const lastFrameUrl = hasRefMedia ? undefined : additionalImageUrls?.[0]
  if (hasRefMedia && (imageUrl?.trim() || lastFrameUrl)) return { success: false, error: 'Reference video/audio cannot be combined with first/last frame images' }
  const model = isPrime ? 'happywan/video-prime' : 'happywan/video'
  const modelLabel = isPrime ? 'HappyWan Prime' : 'HappyWan'
  const pointsPerSecond = isPrime ? 4 : 3
  const finalWebhookUrl = KLING_WEBHOOK_URL || webhookUrl
  const input: any = { prompt, ...(refVideoUrls.length ? { reference_video_urls: refVideoUrls } : {}), ...(refAudioUrls.length ? { reference_audio_urls: refAudioUrls } : {}), ...(imageUrl?.trim() ? { first_frame_url: imageUrl, ...(lastFrameUrl ? { last_frame_url: lastFrameUrl } : {}) } : {}), resolution: '1080P', aspect_ratio: validRatios.includes(aspectRatio || '') ? aspectRatio : 'adaptive', duration: durationParam, audio: true, nsfw_checker: false }
  if (refVideoUrls.length || refAudioUrls.length) input.reference_task_type = 'reference'
  const requestBody: any = { model, input }
  if (finalWebhookUrl) requestBody.callBackUrl = finalWebhookUrl
  const response = await fetch(KIE_WAN_API_URL, { method: 'POST', headers: { Authorization: `Bearer ${KIE_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(requestBody) })
  const responseText = await response.text()
  if (!response.ok) return { success: false, error: `API error: ${response.status}` }
  let data: any
  try { data = JSON.parse(responseText) } catch { return { success: false, error: 'Invalid API response' } }
  if (data.code !== 200) return { success: false, error: data.msg || 'Video generation failed' }
  const taskId = data.data?.taskId
  if (!taskId) return { success: false, error: 'No task ID returned' }
  if (userId) await db.insert(aiGenerationTasks).values({ id: uuidv4(), taskId, userId, taskType: isPrime ? 'happywan_prime_video' : 'happywan_video', pointsAmount: durationParam * pointsPerSecond, pointsDeducted: false, status: 'pending', projectId: projectId || null, versionId: versionId || null, itemId: sceneIndex == null ? null : String(sceneIndex), versionGroupId: versionGroupId || null, newVersionId: null })
  if (finalWebhookUrl) return { success: true, requestId: taskId }
  const result = await pollJobVideoStatus(taskId, KIE_WAN_DETAIL_URL, modelLabel)
  if (userId && result.success && result.videoUrl) await saveSceneVideo(taskId, result.videoUrl)
  return result
}

async function generateWithWan(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  videoModel?: string,
  videoStyle?: string,
  webhookUrl?: string,
  userId?: string,
  routeTo?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string,
  additionalImageUrls?: string[]
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  if (!imageUrl || !imageUrl.trim()) {
    return { success: false, error: "Image URL is required" }
  }

  if (!prompt || !prompt.trim()) {
    return { success: false, error: "Prompt is required" }
  }

  // Wan 3.0 支持的画面比例（API 期望小写，如 '16:9'，不支持 21:9）
  const validAspectRatios = ['1:1', '4:3', '3:4', '16:9', '9:16']
  const aspectRatioParam = validAspectRatios.includes(aspectRatio || '') ? aspectRatio! : '16:9'

  // 验证时长 (2-30)
  const durationSeconds = parseInt(String(duration || '5').replace(/s$/i, ''), 10)
  const durationParam = (!isNaN(durationSeconds) && durationSeconds >= 2 && durationSeconds <= 30)
    ? durationSeconds
    : 5

  // 获取尾帧图片
  const lastFrameUrl = additionalImageUrls?.[0] || ''

  const kieRequestBody: any = {
    model: "wan/3-0-video",
    input: {
      prompt: prompt,
      first_frame_url: imageUrl,
      last_frame_url: lastFrameUrl || undefined,  // Wan 支持尾帧
      resolution: "720P",                          // 默认 720P（用户要求）
      aspect_ratio: aspectRatioParam,              // Wan 3.0 字段名为 aspect_ratio
      duration: durationParam,
      audio: true,                                 // Wan 3.0 开启音频（audio: true）
      nsfw_checker: false,
    }
  }

  // 如果没有尾帧，移除该字段
  if (!lastFrameUrl) {
    delete kieRequestBody.input.last_frame_url
  }

  // 配置 webhook（与 Kling/Seedance 共用环境变量）
  const finalWebhookUrl = KLING_WEBHOOK_URL || webhookUrl
  if (finalWebhookUrl) {
    kieRequestBody.callBackUrl = finalWebhookUrl
  }

  const taskType = 'wan_3_0_video'
  const pointsPerSecond = 3
  const pointsAmount = durationParam * pointsPerSecond

  console.log(`[generate-story-video] [Wan 3.0] 创建视频任务:`, {
    imageUrl: imageUrl.substring(0, 50) + '...',
    lastFrameUrl: lastFrameUrl ? lastFrameUrl.substring(0, 50) + '...' : 'none',
    hasLastFrame: !!lastFrameUrl,
    promptLength: prompt.length,
    aspectRatio: aspectRatioParam,
    duration: durationParam,
    pointsPerSecond,
    resolution: '720P',
    audio: true,
    useWebhook: !!finalWebhookUrl
  })

  // 调用 Kie.ai Wan 3.0 API
  const response = await fetch(KIE_WAN_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${KIE_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(kieRequestBody)
  })

  const responseText = await response.text()

  if (!response.ok) {
    console.error(`[generate-story-video] [Wan 3.0] API error:`, response.status, responseText)
    return { success: false, error: `API error: ${response.status}` }
  }

  let data: any
  try {
    data = JSON.parse(responseText)
  } catch (e) {
    console.error(`[generate-story-video] [Wan 3.0] 解析响应失败:`, responseText)
    return { success: false, error: "Invalid API response" }
  }

  console.log(`[generate-story-video] [Wan 3.0] API 响应:`, data)

  if (data.code !== 200) {
    console.error(`[generate-story-video] [Wan 3.0] 生成失败:`, data.msg)
    return { success: false, error: data.msg || "Video generation failed" }
  }

  const taskId = data.data?.taskId
  if (!taskId) {
    console.error(`[generate-story-video] [Wan 3.0] 未返回 taskId:`, data)
    return { success: false, error: "No task ID returned" }
  }

  console.log(`[generate-story-video] [Wan 3.0] 任务创建成功:`, { taskId })

  // 存储任务映射（用于 webhook 回调时扣除积分）
  if (userId) {
    try {
      await db.insert(aiGenerationTasks).values({
        id: uuidv4(),
        taskId: taskId,
        userId: userId,
        taskType: taskType,
        pointsAmount: pointsAmount,
        pointsDeducted: false,
        status: 'pending',
        projectId: projectId || null,
        versionId: versionId || null,
        itemId: sceneIndex == null ? null : String(sceneIndex),
        versionGroupId: versionGroupId || null,
        newVersionId: null,
      })
      console.log(`[generate-story-video] [Wan 3.0] 任务映射已存储:`, { taskId, userId, pointsAmount, projectId, sceneIndex, sceneId, versionId, versionGroupId })
    } catch (error) {
      console.error(`[generate-story-video] [Wan 3.0] 存储任务映射失败:`, error)
      throw error
    }
  }

  // 判断是否使用 webhook 模式
  if (finalWebhookUrl) {
    return { success: true, requestId: taskId }
  }

  // 轮询模式
  const result = await pollWanVideoStatus(taskId)
  if (userId && result.success && result.videoUrl) await saveSceneVideo(taskId, result.videoUrl)
  return result
}

/**
 * 轮询查询 Wan 3.0 视频状态
 */
async function pollWanVideoStatus(
  taskId: string
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  const maxRetries = 180
  let retryCount = 0

  while (retryCount < maxRetries) {
    try {
      const queryResponse = await fetch(`${KIE_WAN_DETAIL_URL}?taskId=${taskId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${KIE_API_KEY}`,
          'Content-Type': 'application/json'
        }
      })

      if (!queryResponse.ok) {
        console.error(`[generate-story-video] [Wan 3.0] 查询失败:`, queryResponse.status)
        retryCount++
        await new Promise(resolve => setTimeout(resolve, 5000))
        continue
      }

      const queryData = await queryResponse.json()
      console.log(`[generate-story-video] [Wan 3.0] 查询状态:`, {
        taskId,
        code: queryData.code,
        task: queryData.data
      })

      if (queryData.code === 200 && queryData.data) {
        const taskData = queryData.data
        const taskStatus = taskData.taskStatus || taskData.task_status

        if (taskStatus === 'SUCCESS' || taskStatus === 'success') {
          const resultUrls = taskData.result?.resultUrls || []
          const videoUrl = resultUrls[0] || ''

          if (videoUrl) {
            console.log(`[generate-story-video] [Wan 3.0] 视频生成成功:`, { taskId, videoUrl })

            return { success: true, videoUrl, requestId: taskId }
          }
          return { success: false, error: "No video URL in result" }
        }

        if (taskStatus === 'FAILED' || taskStatus === 'fail') {
          const errorMsg = taskData.result?.failMsg || taskData.errorMessage || "Video generation failed"
          console.error(`[generate-story-video] [Wan 3.0] 视频生成失败:`, { taskId, errorMsg })
          return { success: false, error: errorMsg }
        }

        if (taskStatus === 'PENDING' || taskStatus === 'PROCESSING' || taskStatus === 'pending') {
          console.log(`[generate-story-video] [Wan 3.0] 视频生成中...`, { taskId, status: taskStatus })
        }
      }

    } catch (queryError) {
      console.error(`[generate-story-video] [Wan 3.0] 查询出错:`, queryError)
    }

    await new Promise(resolve => setTimeout(resolve, 5000))
    retryCount++
  }

  console.error(`[generate-story-video] [Wan 3.0] 轮询超时:`, { taskId })
  return { success: false, error: "Video generation timeout" }
}


/**
 * 使用 Kie.ai Wan 3.0 Prime 生成视频（图生视频/首尾帧视频）
 * videoModel='wan30Prime' 时使用此函数（4积分/s，2-30s，默认 720P，audio on）
 * 支持首尾帧模式：如果提供了 additionalImageUrls，会使用 first_frame_url + last_frame_url
 * API 文档: https://docs.kie.ai/cn/market/wan/3-0-video-prime
 */
async function generateWithWanPrime(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  videoModel?: string,
  videoStyle?: string,
  webhookUrl?: string,
  userId?: string,
  routeTo?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string,
  additionalImageUrls?: string[]
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  if (!imageUrl || !imageUrl.trim()) {
    return { success: false, error: "Image URL is required" }
  }

  if (!prompt || !prompt.trim()) {
    return { success: false, error: "Prompt is required" }
  }

  // Wan 3.0 Prime 支持的画面比例（支持 adaptive）
  const validAspectRatios = ['adaptive', '1:1', '4:3', '3:4', '16:9', '9:16']
  const aspectRatioParam = validAspectRatios.includes(aspectRatio || '') ? aspectRatio! : '16:9'

  // 验证时长 (2-30)
  const durationSeconds = parseInt(String(duration || '5').replace(/s$/i, ''), 10)
  const durationParam = (!isNaN(durationSeconds) && durationSeconds >= 2 && durationSeconds <= 30)
    ? durationSeconds
    : 5

  // 获取尾帧图片
  const lastFrameUrl = additionalImageUrls?.[0] || ''

  const kieRequestBody: any = {
    model: "wan/3-0-video-prime",
    input: {
      prompt: prompt,
      first_frame_url: imageUrl,
      last_frame_url: lastFrameUrl || undefined,  // Wan 3.0 Prime 支持尾帧
      resolution: "720P",                          // 默认 720P（用户要求）
      aspect_ratio: aspectRatioParam,              // 支持 adaptive
      duration: durationParam,
      audio: true,                                 // 开启音频
      nsfw_checker: false,
    }
  }

  // 如果没有尾帧，移除该字段
  if (!lastFrameUrl) {
    delete kieRequestBody.input.last_frame_url
  }

  // 配置 webhook（与 Kling/Seedance 共用环境变量）
  const finalWebhookUrl = KLING_WEBHOOK_URL || webhookUrl
  if (finalWebhookUrl) {
    kieRequestBody.callBackUrl = finalWebhookUrl
  }

  const taskType = 'wan_3_0_prime_video'
  const pointsPerSecond = 4
  const pointsAmount = durationParam * pointsPerSecond

  console.log(`[generate-story-video] [Wan 3.0 Prime] 创建视频任务:`, {
    imageUrl: imageUrl.substring(0, 50) + '...',
    lastFrameUrl: lastFrameUrl ? lastFrameUrl.substring(0, 50) + '...' : 'none',
    hasLastFrame: !!lastFrameUrl,
    promptLength: prompt.length,
    aspectRatio: aspectRatioParam,
    duration: durationParam,
    pointsPerSecond,
    resolution: '720P',
    audio: true,
    useWebhook: !!finalWebhookUrl
  })

  // 调用 Kie.ai Wan 3.0 Prime API
  const response = await fetch(KIE_WAN_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${KIE_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(kieRequestBody)
  })

  const responseText = await response.text()

  if (!response.ok) {
    console.error(`[generate-story-video] [Wan 3.0 Prime] API error:`, response.status, responseText)
    return { success: false, error: `API error: ${response.status}` }
  }

  let data: any
  try {
    data = JSON.parse(responseText)
  } catch (e) {
    console.error(`[generate-story-video] [Wan 3.0 Prime] 解析响应失败:`, responseText)
    return { success: false, error: "Invalid API response" }
  }

  console.log(`[generate-story-video] [Wan 3.0 Prime] API 响应:`, data)

  if (data.code !== 200) {
    console.error(`[generate-story-video] [Wan 3.0 Prime] 生成失败:`, data.msg)
    return { success: false, error: data.msg || "Video generation failed" }
  }

  const taskId = data.data?.taskId
  if (!taskId) {
    console.error(`[generate-story-video] [Wan 3.0 Prime] 未返回 taskId:`, data)
    return { success: false, error: "No task ID returned" }
  }

  console.log(`[generate-story-video] [Wan 3.0 Prime] 任务创建成功:`, { taskId })

  // 存储任务映射（用于 webhook 回调时扣除积分）
  if (userId) {
    try {
      await db.insert(aiGenerationTasks).values({
        id: uuidv4(),
        taskId: taskId,
        userId: userId,
        taskType: taskType,
        pointsAmount: pointsAmount,
        pointsDeducted: false,
        status: 'pending',
        projectId: projectId || null,
        versionId: versionId || null,
        itemId: sceneIndex == null ? null : String(sceneIndex),
        versionGroupId: versionGroupId || null,
        newVersionId: null,
      })
      console.log(`[generate-story-video] [Wan 3.0 Prime] 任务映射已存储:`, { taskId, userId, pointsAmount, projectId, sceneIndex, sceneId, versionId, versionGroupId })
    } catch (error) {
      console.error(`[generate-story-video] [Wan 3.0 Prime] 存储任务映射失败:`, error)
      throw error
    }
  }

  // 判断是否使用 webhook 模式
  if (finalWebhookUrl) {
    return { success: true, requestId: taskId }
  }

  // 轮询模式
  const result = await pollWanPrimeVideoStatus(taskId)
  if (userId && result.success && result.videoUrl) await saveSceneVideo(taskId, result.videoUrl)
  return result
}

/**
 * 轮询查询 Wan 3.0 Prime 视频状态
 */
async function pollWanPrimeVideoStatus(
  taskId: string
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  const maxRetries = 180
  let retryCount = 0

  while (retryCount < maxRetries) {
    try {
      const queryResponse = await fetch(`${KIE_WAN_DETAIL_URL}?taskId=${taskId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${KIE_API_KEY}`,
          'Content-Type': 'application/json'
        }
      })

      if (!queryResponse.ok) {
        console.error(`[generate-story-video] [Wan 3.0 Prime] 查询失败:`, queryResponse.status)
        retryCount++
        await new Promise(resolve => setTimeout(resolve, 5000))
        continue
      }

      const queryData = await queryResponse.json()
      console.log(`[generate-story-video] [Wan 3.0 Prime] 查询状态:`, {
        taskId,
        code: queryData.code,
        task: queryData.data
      })

      if (queryData.code === 200 && queryData.data) {
        const taskData = queryData.data
        const taskStatus = taskData.taskStatus || taskData.task_status

        if (taskStatus === 'SUCCESS' || taskStatus === 'success') {
          const resultUrls = taskData.result?.resultUrls || []
          const videoUrl = resultUrls[0] || ''

          if (videoUrl) {
            console.log(`[generate-story-video] [Wan 3.0 Prime] 视频生成成功:`, { taskId, videoUrl })

            return { success: true, videoUrl, requestId: taskId }
          }
          return { success: false, error: "No video URL in result" }
        }

        if (taskStatus === 'FAILED' || taskStatus === 'fail') {
          const errorMsg = taskData.result?.failMsg || taskData.errorMessage || "Video generation failed"
          console.error(`[generate-story-video] [Wan 3.0 Prime] 视频生成失败:`, { taskId, errorMsg })
          return { success: false, error: errorMsg }
        }

        if (taskStatus === 'PENDING' || taskStatus === 'PROCESSING' || taskStatus === 'pending') {
          console.log(`[generate-story-video] [Wan 3.0 Prime] 视频生成中...`, { taskId, status: taskStatus })
        }
      }

    } catch (queryError) {
      console.error(`[generate-story-video] [Wan 3.0 Prime] 查询出错:`, queryError)
    }

    await new Promise(resolve => setTimeout(resolve, 5000))
    retryCount++
  }

  console.error(`[generate-story-video] [Wan 3.0 Prime] 轮询超时:`, { taskId })
  return { success: false, error: "Video generation timeout" }
}


/**
 * 使用 Kie.ai HappyHorse 生成视频（图生视频）
 * videoModel='happyHorse' 时使用此函数（2积分/s，默认 720p，底层调用 HappyHorse 1.1 接口）
 * API文档: https://docs.kie.ai/cn/market/happyhorse-1-1
 */
async function generateWithHappyHorse(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  webhookUrl?: string,
  userId?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  if (!imageUrl || !imageUrl.trim()) {
    return { success: false, error: "Image URL is required" }
  }

  if (!prompt || !prompt.trim()) {
    return { success: false, error: "Prompt is required" }
  }

  // HappyHorse API 配置（使用顶部定义的常量）
  // 验证时长 (3-15秒)
  const durationSeconds = parseInt(String(duration || '5').replace(/s$/i, ''), 10)
  const durationParam = (!isNaN(durationSeconds) && durationSeconds >= 3 && durationSeconds <= 15)
    ? durationSeconds
    : 5

  // 构建 webhook URL
  const finalWebhookUrl = webhookUrl || KLING_WEBHOOK_URL || (process.env.NEXT_PUBLIC_APP_URL
    ? new URL('/api/ai/kie/webhook', process.env.NEXT_PUBLIC_APP_URL).href
    : undefined)

  // 构建请求体
  // HappyHorse：API 调用 HappyHorse 1.1 接口（happyhorse-1-1/image-to-video），默认 720p
  const kieRequestBody: any = {
    model: "happyhorse-1-1/image-to-video",
    callBackUrl: finalWebhookUrl,
    input: {
      prompt: prompt,
      image_urls: [imageUrl],
      resolution: "720p",
      duration: durationParam,
    }
  }

  const taskType = 'happyhorse_video'
  const pointsPerSecond = 2
  const pointsAmount = durationParam * pointsPerSecond

  console.log(`[generate-story-video] [HappyHorse] 创建视频任务:`, {
    imageUrl: imageUrl.substring(0, 50) + '...',
    promptLength: prompt.length,
    duration: durationParam,
    resolution: '720p',
    pointsPerSecond,
    useWebhook: !!finalWebhookUrl
  })

  // 调用 Kie.ai HappyHorse API
  const response = await fetch(KIE_HAPPYHORSE_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${KIE_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(kieRequestBody)
  })

  const responseText = await response.text()

  if (!response.ok) {
    console.error(`[generate-story-video] [HappyHorse] API error:`, response.status, responseText)
    return { success: false, error: `API error: ${response.status}` }
  }

  let data: any
  try {
    data = JSON.parse(responseText)
  } catch (e) {
    console.error(`[generate-story-video] [HappyHorse] 解析响应失败:`, responseText)
    return { success: false, error: "Invalid API response" }
  }

  console.log(`[generate-story-video] [HappyHorse] API 响应:`, data)

  if (data.code !== 200) {
    console.error(`[generate-story-video] [HappyHorse] 生成失败:`, data.msg)
    return { success: false, error: data.msg || "Video generation failed" }
  }

  const taskId = data.data?.taskId
  if (!taskId) {
    console.error(`[generate-story-video] [HappyHorse] 未返回 taskId:`, data)
    return { success: false, error: "No task ID returned" }
  }

  console.log(`[generate-story-video] [HappyHorse] 任务创建成功:`, { taskId })

  // 存储任务映射（用于 webhook 回调时扣除积分）
  if (userId) {
    try {
      await db.insert(aiGenerationTasks).values({
        id: uuidv4(),
        taskId: taskId,
        userId: userId,
        taskType: taskType,
        pointsAmount: pointsAmount,
        pointsDeducted: false,
        status: 'pending',
        projectId: projectId || null,
        versionId: versionId || null,
        itemId: sceneIndex == null ? null : String(sceneIndex),
        versionGroupId: versionGroupId || null,
        newVersionId: null,
      })
      console.log(`[generate-story-video] [HappyHorse] 任务映射已存储:`, { taskId, userId, pointsAmount, projectId, sceneIndex, sceneId, versionId, versionGroupId })
    } catch (error) {
      console.error(`[generate-story-video] [HappyHorse] 存储任务映射失败:`, error)
      throw error
    }
  }

  // 判断是否使用 webhook 模式
  if (finalWebhookUrl) {
    return { success: true, requestId: taskId }
  }

  // 轮询模式
  const result = await pollHappyHorseVideoStatus(taskId)
  if (userId && result.success && result.videoUrl) await saveSceneVideo(taskId, result.videoUrl)
  return result
}

/**
 * 轮询查询 HappyHorse 视频状态
 */
async function pollHappyHorseVideoStatus(
  taskId: string
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  const maxRetries = 180
  let retryCount = 0

  while (retryCount < maxRetries) {
    try {
      const queryResponse = await fetch(`${KIE_HAPPYHORSE_DETAIL_URL}?taskId=${taskId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${KIE_API_KEY}`,
          'Content-Type': 'application/json'
        }
      })

      if (!queryResponse.ok) {
        console.error(`[generate-story-video] [HappyHorse] 查询失败:`, queryResponse.status)
        retryCount++
        await new Promise(resolve => setTimeout(resolve, 5000))
        continue
      }

      const queryData = await queryResponse.json()
      console.log(`[generate-story-video] [HappyHorse] 查询状态:`, {
        taskId,
        code: queryData.code,
        task: queryData.data
      })

      if (queryData.code === 200 && queryData.data) {
        const taskData = queryData.data
        const taskStatus = taskData.taskStatus || taskData.status

        if (taskStatus === 'SUCCESS' || taskStatus === 'success' || taskStatus === 'completed') {
          const resultUrls = taskData.result?.videoUrl || taskData.result?.resultUrls || []
          const videoUrl = Array.isArray(resultUrls) ? resultUrls[0] : resultUrls || ''

          if (videoUrl) {
            console.log(`[generate-story-video] [HappyHorse] 视频生成成功:`, { taskId, videoUrl })

            return { success: true, videoUrl, requestId: taskId }
          }
        }

        // 失败
        if (taskStatus === 'FAILED' || taskStatus === 'fail' || taskStatus === 'failed') {
          const errorMsg = taskData.result?.failMsg || taskData.errorMessage || taskData.message || "Video generation failed"
          console.error(`[generate-story-video] [HappyHorse] 视频生成失败:`, { taskId, errorMsg })
          return { success: false, error: errorMsg }
        }

        // 生成中
        if (taskStatus === 'PENDING' || taskStatus === 'PROCESSING' || taskStatus === 'pending' || taskStatus === 'running') {
          console.log(`[generate-story-video] [HappyHorse] 视频生成中...`, { taskId, status: taskStatus })
        }
      }

    } catch (queryError) {
      console.error(`[generate-story-video] [HappyHorse] 查询出错:`, queryError)
    }

    await new Promise(resolve => setTimeout(resolve, 5000))
    retryCount++
  }

  console.error(`[generate-story-video] [HappyHorse] 轮询超时:`, { taskId })
  return { success: false, error: "Video generation timeout" }
}


/**
 * 使用 Kie.ai Gemini Omni 1.2 Flash 生成视频
 * videoModel='geminiOmni' 时使用此函数（key 保持兼容，底层已升级到 1.2 Flash）
 * 2积分/s，model=google/gemini-omni-flash-1-2，默认 720p
 * 四种模式（每次请求只用一种）：
 *   A 文本/参考图：无首帧、无视频时，duration 必填 3-15；image_urls <=6
 *   B 仅首帧：first_frame_url 有值、无尾帧时，duration 必填 3-15
 *   C 首尾帧：first + last 都有值时，duration 必填 3-10
 *   D 视频改编：video_list 有值时（<=1，<=15s），不传 duration；可叠加 image_urls（配额：图片数 + 2 <= 7，有视频时图片 <=5）
 * 首尾帧与图片/视频/角色互斥；不支持独立音频输入
 * API文档: https://docs.kie.ai/cn/market/google/gemini-omni-flash-1-2
 */
async function generateWithGeminiOmni(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  webhookUrl?: string,
  userId?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string,
  additionalImageUrls?: string[],
  referenceVideoUrls?: string[],
  referenceAudioUrls?: string[],
  generationType?: string
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  if (!prompt || !prompt.trim()) {
    return { success: false, error: "Prompt is required" }
  }

  const cleanRefAudios = (referenceAudioUrls || []).filter((u) => typeof u === "string" && u.trim().length > 0)
  if (cleanRefAudios.length > 0) {
    return { success: false, error: "Gemini Omni 1.2 Flash 不支持音频输入" }
  }

  const cleanImageUrl = (imageUrl || "").trim()
  const cleanAdditional = (additionalImageUrls || []).filter((u) => typeof u === "string" && u.trim().length > 0)
  const cleanRefVideos = (referenceVideoUrls || []).filter((u) => typeof u === "string" && u.trim().length > 0)
  if (cleanRefVideos.length > 1) {
    return { success: false, error: "Gemini Omni 1.2 Flash 每次最多输入 1 个视频" }
  }

  const allImages = [cleanImageUrl, ...cleanAdditional].filter((u) => u.length > 0)
  if (cleanRefVideos.length === 0 && allImages.length === 0) {
    // 纯文本模式也允许（Mode A 无图），不强制 imageUrl
  }

  const requestedSeconds = parseInt(String(duration || '8').replace(/s$/i, ''), 10)
  const requestedSafe = (!isNaN(requestedSeconds) && requestedSeconds >= 3 && requestedSeconds <= 15)
    ? requestedSeconds
    : 8

  const validAspectRatios = ['16:9', '9:16', 'auto']
  const finalAspectRatio = validAspectRatios.includes(aspectRatio || '')
    ? aspectRatio!
    : (allImages.length > 0 ? 'auto' : '16:9')
  const resolution = '720p'
  const taskType = 'gemini_omni_1_2_flash_video'
  const pointsPerSecond = 2

  const requestBody: any = {
    model: 'google/gemini-omni-flash-1-2',
    input: {
      prompt: prompt.trim(),
      aspect_ratio: finalAspectRatio,
      resolution,
    }
  }

  let billingSeconds = requestedSafe
  let modeLabel = 'text'

  if (cleanRefVideos.length > 0) {
    // Mode D: 视频改编，不传 duration
    if (allImages.length + 2 > 7) {
      return { success: false, error: "Gemini Omni 1.2 Flash 配额超限：参考图数量 + 2（视频）需 <= 7，有视频时图片最多 5 张" }
    }
    requestBody.input.video_list = cleanRefVideos.slice(0, 1)
    const refImages = allImages.slice(0, 5)
    if (refImages.length > 0) {
      requestBody.input.image_urls = refImages
    }
    modeLabel = 'video-edit'
    billingSeconds = requestedSafe
  } else if (generationType === 'first-last-frame' || generationType === 'FIRST_AND_LAST_FRAMES_2_VIDEO') {
    // 首尾帧模式：首帧 + 可选尾帧，与 image_urls/video_list 互斥
    if (!cleanImageUrl) {
      return { success: false, error: "Gemini Omni 1.2 Flash 首尾帧模式需要提供首帧图片" }
    }
    requestBody.input.first_frame_url = cleanImageUrl
    if (cleanAdditional.length > 0) {
      requestBody.input.last_frame_url = cleanAdditional[0]
      const clamped = Math.min(10, Math.max(3, requestedSafe))
      requestBody.input.duration = clamped
      billingSeconds = clamped
      modeLabel = 'first-last-frame'
    } else {
      requestBody.input.duration = requestedSafe
      billingSeconds = requestedSafe
      modeLabel = 'first-frame'
    }
  } else if (allImages.length === 1) {
    // 单图默认走首帧模式（Mode B），控制更稳
    requestBody.input.first_frame_url = allImages[0]
    requestBody.input.duration = requestedSafe
    billingSeconds = requestedSafe
    modeLabel = 'first-frame'
  } else {
    // Mode A: 文本/多参考图
    if (allImages.length > 6) {
      return { success: false, error: "Gemini Omni 1.2 Flash 参考图最多 6 张" }
    }
    if (allImages.length > 0) {
      requestBody.input.image_urls = allImages.slice(0, 6)
    }
    requestBody.input.duration = requestedSafe
    billingSeconds = requestedSafe
    modeLabel = allImages.length > 0 ? 'reference-images' : 'text'
  }

  const pointsAmount = billingSeconds * pointsPerSecond

  const apiUrl = KIE_GEMINI_OMNI_API_URL
  const callbackUrl = webhookUrl || KLING_WEBHOOK_URL

  if (callbackUrl) {
    requestBody.callBackUrl = callbackUrl
  }

  console.log(`[generate-story-video] [Gemini Omni 1.2 Flash] 创建视频任务:`, {
    promptLength: prompt.length,
    mode: modeLabel,
    duration: requestBody.input.duration ?? `(video-edit, billing ${billingSeconds}s)`,
    resolution,
    aspectRatio: finalAspectRatio,
    imageCount: allImages.length,
    videoCount: cleanRefVideos.length,
    useWebhook: !!callbackUrl
  })

  // 调用 API
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${KIE_API_KEY}`
    },
    body: JSON.stringify(requestBody)
  })

  const responseText = await response.text()
  let data: any
  try {
    data = JSON.parse(responseText)
  } catch (e) {
    console.error(`[generate-story-video] [Gemini Omni 1.2 Flash] 解析响应失败:`, responseText)
    return { success: false, error: "Invalid API response" }
  }

  console.log(`[generate-story-video] [Gemini Omni 1.2 Flash] API 响应:`, data)

  if (data.code !== 200) {
    console.error(`[generate-story-video] [Gemini Omni 1.2 Flash] 生成失败:`, data.msg)
    return { success: false, error: data.msg || "Video generation failed" }
  }

  const taskId = data.data?.taskId
  if (!taskId) {
    console.error(`[generate-story-video] [Gemini Omni 1.2 Flash] 未返回 taskId:`, data)
    return { success: false, error: "No task ID returned" }
  }

  console.log(`[generate-story-video] [Gemini Omni 1.2 Flash] 任务创建成功:`, { taskId })

  // 存储任务映射（用于 webhook 回调时扣除积分）
  if (userId) {
    try {
      await db.insert(aiGenerationTasks).values({
        id: uuidv4(),
        taskId: taskId,
        userId: userId,
        taskType: taskType,
        pointsAmount: pointsAmount,
        pointsDeducted: false,
        status: 'pending',
        projectId: projectId || null,
        versionId: versionId || null,
        itemId: sceneIndex == null ? null : String(sceneIndex),
        versionGroupId: versionGroupId || null,
        newVersionId: null,
      })
      console.log(`[generate-story-video] [Gemini Omni 1.2 Flash] 任务映射已存储:`, { taskId, userId, pointsAmount, projectId, sceneIndex, sceneId, versionId, versionGroupId })
    } catch (dbError) {
      console.error(`[generate-story-video] [Gemini Omni 1.2 Flash] 存储任务映射失败:`, dbError)
      throw dbError
    }
  }

  if (callbackUrl) return { success: true, requestId: taskId }
  const result = await pollJobVideoStatus(taskId, KIE_GEMINI_OMNI_DETAIL_URL, 'Gemini Omni 1.2 Flash')
  if (userId && result.success && result.videoUrl) await saveSceneVideo(taskId, result.videoUrl)
  return result
}


/**
 * 使用 Kie.ai MiniMax H3 生成视频（图生视频/首尾帧视频）
 * videoModel='minimaxH3' 时使用此函数（2.5积分/s，4-15s，768P）
 * 支持首尾帧模式：first_frame_url / last_frame_url 至少提供一个（additionalImageUrls[0] 作为尾帧）
 * 输出分辨率固定 768P（MINIMAX_RESOLUTION），API 文档也支持 2K
 * API文档: https://docs.kie.ai/cn/market/minimax-h3/image-to-video
 */
async function generateWithMinimaxH3(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  webhookUrl?: string,
  userId?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string,
  additionalImageUrls?: string[]
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  // 首帧/尾帧：至少提供其一（文档要求 first_frame_url 或 last_frame_url 二选一）
  const firstFrameUrl = imageUrl?.trim() || ''
  const lastFrameUrl = additionalImageUrls?.[0]?.trim() || ''
  if (!firstFrameUrl && !lastFrameUrl) {
    return { success: false, error: "MiniMax H3 requires at least first_frame_url or last_frame_url" }
  }

  if (!prompt || !prompt.trim()) {
    return { success: false, error: "Prompt is required" }
  }

  // prompt 长度限制 1-7000 字符
  const promptParam = prompt.trim().slice(0, MINIMAX_MAX_PROMPT_LENGTH)

  // 验证时长 (4-15秒的整数)
  const durationSeconds = parseInt(String(duration || '6').replace(/s$/i, ''), 10)
  const durationParam = (!isNaN(durationSeconds) && durationSeconds >= 4 && durationSeconds <= 15)
    ? durationSeconds
    : 6

  const kieRequestBody: any = {
    model: "minimax-h3/image-to-video",
    input: {
      prompt: promptParam,
      first_frame_url: firstFrameUrl || undefined,
      last_frame_url: lastFrameUrl || undefined,
      duration: durationParam,
      resolution: MINIMAX_RESOLUTION,
    }
  }

  // 配置 webhook
  const finalWebhookUrl = webhookUrl || KLING_WEBHOOK_URL
  if (finalWebhookUrl) {
    kieRequestBody.callBackUrl = finalWebhookUrl
  }

  const taskType = 'minimax_h3_video'
  const pointsPerSecond = 2.5
  // ai_generation_tasks.pointsAmount 是 integer 列，按秒计费可能出现小数（如 7s × 2.5 = 17.5），必须取整
  const pointsAmount = Math.round(durationParam * pointsPerSecond)

  console.log(`[generate-story-video] [MiniMax H3] 创建视频任务:`, {
    imageUrl: imageUrl ? imageUrl.substring(0, 50) + '...' : 'none',
    lastFrameUrl: lastFrameUrl ? lastFrameUrl.substring(0, 50) + '...' : 'none',
    hasLastFrame: !!lastFrameUrl,
    promptLength: promptParam.length,
    duration: durationParam,
    resolution: MINIMAX_RESOLUTION,
    pointsPerSecond,
    useWebhook: !!finalWebhookUrl
  })

  // 调用 Kie.ai MiniMax H3 API
  const response = await fetch(KIE_MINIMAX_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${KIE_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(kieRequestBody)
  })

  const responseText = await response.text()

  if (!response.ok) {
    console.error(`[generate-story-video] [MiniMax H3] API error:`, response.status, responseText)
    return { success: false, error: `API error: ${response.status}` }
  }

  let data: any
  try {
    data = JSON.parse(responseText)
  } catch (e) {
    console.error(`[generate-story-video] [MiniMax H3] 解析响应失败:`, responseText)
    return { success: false, error: "Invalid API response" }
  }

  console.log(`[generate-story-video] [MiniMax H3] API 响应:`, data)

  if (data.code !== 200) {
    console.error(`[generate-story-video] [MiniMax H3] 生成失败:`, data.msg)
    return { success: false, error: data.msg || "Video generation failed" }
  }

  const taskId = data.data?.taskId
  if (!taskId) {
    console.error(`[generate-story-video] [MiniMax H3] 未返回 taskId:`, data)
    return { success: false, error: "No task ID returned" }
  }

  console.log(`[generate-story-video] [MiniMax H3] 任务创建成功:`, { taskId })

  // 存储任务映射（用于 webhook 回调时扣除积分）
  if (userId) {
    try {
      await db.insert(aiGenerationTasks).values({
        id: uuidv4(),
        taskId: taskId,
        userId: userId,
        taskType: taskType,
        pointsAmount: pointsAmount,
        pointsDeducted: false,
        status: 'pending',
        projectId: projectId || null,
        versionId: versionId || null,
        itemId: sceneIndex == null ? null : String(sceneIndex),
        versionGroupId: versionGroupId || null,
        newVersionId: null,
      })
      console.log(`[generate-story-video] [MiniMax H3] 任务映射已存储:`, { taskId, userId, pointsAmount, projectId, sceneIndex, sceneId, versionId, versionGroupId })
    } catch (dbError) {
      console.error(`[generate-story-video] [MiniMax H3] 存储任务映射失败:`, dbError)
      throw dbError
    }
  }

  // 判断是否使用 webhook 模式
  if (finalWebhookUrl) {
    return { success: true, requestId: taskId }
  }

  // 轮询模式
  const result = await pollMinimaxH3VideoStatus(taskId)
  if (userId && result.success && result.videoUrl) await saveSceneVideo(taskId, result.videoUrl)
  return result
}

/**
 * 轮询查询 MiniMax H3 视频状态
 */
async function pollMinimaxH3VideoStatus(
  taskId: string
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  // MiniMax H3 4-15s，轮询时间可以短一些
  const maxRetries = 180
  let retryCount = 0

  while (retryCount < maxRetries) {
    try {
      const queryResponse = await fetch(`${KIE_MINIMAX_DETAIL_URL}?taskId=${taskId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${KIE_API_KEY}`,
          'Content-Type': 'application/json'
        }
      })

      if (!queryResponse.ok) {
        console.error('[generate-story-video] [MiniMax H3] 查询失败:', queryResponse.status)
        retryCount++
        await new Promise(resolve => setTimeout(resolve, 5000))
        continue
      }

      const queryData = await queryResponse.json()
      console.log('[generate-story-video] [MiniMax H3] 查询状态:', {
        taskId,
        code: queryData.code,
        state: queryData.data?.state,
        successFlag: queryData.data?.successFlag
      })

      if (queryData.code === 200 && queryData.data) {
        const taskData = queryData.data
        const successFlag = taskData.successFlag
        const taskState = taskData.state

        // 成功
        if (successFlag === 1 || taskState === 'success') {
          // 文档回调结构：data.resultJson 为 JSON 字符串，内含 resultUrls
          let result: any = taskData.result || {}
          if (taskData.resultJson) {
            try {
              result = typeof taskData.resultJson === 'string' ? JSON.parse(taskData.resultJson) : taskData.resultJson
            } catch {
              console.error('[generate-story-video] [MiniMax H3] resultJson 解析失败:', taskData.resultJson)
            }
          }
          const response = taskData.response || {}
          const videoUrl = result.resultUrls?.[0] || result.videoUrl
            || response.videoUrl || response.url || (response.urls && response.urls[0])

          if (videoUrl) {
            console.log(`[generate-story-video] [MiniMax H3] 生成成功:`, { taskId, videoUrl })
            return { success: true, videoUrl, requestId: taskId }
          }
        }

        // 失败
        if (successFlag === 2 || successFlag === 3 || taskState === 'fail') {
          const errorMsg = taskData.failMsg || taskData.response?.errorMessage || taskData.response?.error || 'Video generation failed'
          console.error(`[generate-story-video] [MiniMax H3] 生成失败:`, { taskId, successFlag, taskState, errorMsg })
          return { success: false, error: errorMsg, requestId: taskId }
        }
      }

      retryCount++
      await new Promise(resolve => setTimeout(resolve, 5000))
    } catch (error) {
      console.error(`[generate-story-video] [MiniMax H3] 查询异常:`, error)
      retryCount++
      await new Promise(resolve => setTimeout(resolve, 5000))
    }
  }

  console.error(`[generate-story-video] [MiniMax H3] 轮询超时:`, { taskId })
  return { success: false, error: "Video generation timeout" }
}


/**
 * 使用 Kie.ai Kling 4.0 / 4.0 Flash 生成视频（reference-to-video）
 * 使用 Kie.ai Kling 4.5 Preview 生成视频（image-to-video，model=kling-4.5-preview/image-to-video，5积分/s，3-45s，480p/1080p）
 * videoModel='kling3' 时使用标准版（key 保持兼容，底层已升级到 4.0）
 * videoModel='kling4Flash' 时使用 Flash 版（model=kling-4.0/flash-reference-to-video，3积分/s，3-20s）
 * videoModel='kling45Preview' 时使用 Preview 版（首帧必填，支持尾帧，音频随视频生成不可关闭，不支持参考视频/音频）
 * imageUrl + additionalImageUrls 作为 image_urls 参考图；
 * referenceVideoUrls -> video_urls（<=5），标准版 referenceAudioUrls -> voices（<=3，Flash 不支持独立音频）
 * prompt 中未引用素材时自动追加 @image_1 / @video_1 / @Voice_1，避免“引用未声明素材”报错（Flash 无 voices）
 */
async function generateWithKling(
  imageUrl: string,
  prompt: string,
  aspectRatio?: string,
  duration?: string,
  videoModel?: string,
  videoStyle?: string,
  webhookUrl?: string,
  userId?: string,
  projectId?: string,
  sceneIndex?: number,
  sceneId?: string,
  versionId?: string,
  versionGroupId?: string,
  additionalImageUrls?: string[],
  referenceVideoUrls?: string[],
  referenceAudioUrls?: string[]
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  const isPreview = videoModel === 'kling45Preview'
  const isFlash = videoModel === 'kling4Flash'
  const maxDuration = isPreview ? 45 : isFlash ? 20 : 30
  const modelLabel = isPreview ? 'Kling 4.5 Preview' : isFlash ? 'Kling 4.0 Flash' : 'Kling 4.0'
  const kieModel = isPreview ? 'kling-4.5-preview/image-to-video' : isFlash ? 'kling-4.0/flash-reference-to-video' : 'kling-4.0/reference-to-video'
  const pointsPerSecond = isPreview ? 5 : isFlash ? 3 : 4
  const taskTypeValue = isPreview ? 'kling_4_5_preview_video' : isFlash ? 'kling_4_0_flash_video' : 'kling_4_0_video'
  const cleanImageUrl = (imageUrl || "").trim()
  const cleanAdditional = (additionalImageUrls || []).filter((u) => typeof u === "string" && u.trim().length > 0)
  const cleanRefVideos = (referenceVideoUrls || []).filter((u) => typeof u === "string" && u.trim().length > 0)
  const cleanRefAudios = (referenceAudioUrls || []).filter((u) => typeof u === "string" && u.trim().length > 0)
  if (!isPreview && isFlash && cleanRefAudios.length > 0) {
    return { success: false, error: "Kling 4.0 Flash 不支持独立音频参考（仅标准版支持 voices）" }
  }
  if (isPreview && (cleanRefVideos.length > 0 || cleanRefAudios.length > 0)) {
    return { success: false, error: "Kling 4.5 Preview 不支持参考视频/音频（音频随视频生成，无法关闭）" }
  }
  const hasAnyMaterial = cleanImageUrl.length > 0 || cleanAdditional.length > 0 || cleanRefVideos.length > 0 || cleanRefAudios.length > 0
  // Kling 4.5 Preview 要求首帧图必填；尾帧单独提供不支持
  if (isPreview && !cleanImageUrl) {
    return { success: false, error: "Kling 4.5 Preview 需要提供首帧图片" }
  }
  if (!isPreview && !cleanImageUrl && cleanRefVideos.length === 0 && cleanAdditional.length === 0) {
    return { success: false, error: "Image URL is required" }
  }

  if (!isPreview && (!prompt || !prompt.trim())) {
    return { success: false, error: "Prompt is required" }
  }

  // Kling 4.0 / Flash 支持的画面比例；无素材默认 16:9，有素材缺省可用 auto 自适应
  const validAspectRatios = ['16:9', '9:16', '1:1', '21:9', '4:3', '3:4', 'auto']
  const aspectRatioParam = validAspectRatios.includes(aspectRatio || '')
    ? aspectRatio!
    : (hasAnyMaterial ? 'auto' : '16:9')
  // Kling 4.5 Preview 仅支持 480p / 1080p（默认 1080p），aspect_ratio 由首帧自适应
  const previewResolution: '480p' | '1080p' = '1080p'

  // 验证时长（标准版 3-30，Flash 3-20，Preview 3-45）
  const durationSeconds = parseInt(String(duration || '5').replace(/s$/i, ''), 10)
  const durationParam = (!isNaN(durationSeconds) && durationSeconds >= 3 && durationSeconds <= maxDuration)
    ? durationSeconds
    : 5
  // Kling 4.5 Preview：duration 可选，未指定时模型从 prompt 中的时长描述推断（无描述则 30s），按实际长度计费
  const effectiveDuration = isPreview
    ? (duration != null && !isNaN(durationSeconds) && durationSeconds >= 3 && durationSeconds <= 45 ? durationSeconds : undefined)
    : durationParam

  // 视频风格映射到增强提示词
  const videoStyleMap: Record<string, string> = {
    anime: "anime style, Japanese animation style",
    hollywood: "Hollywood cinematic style, film-like quality, dramatic lighting, cinematic color grading",
    ads: "advertisement style, educational video style"
  }

  let enhancedPrompt = prompt
  if (videoStyle && videoStyle !== 'auto' && videoStyleMap[videoStyle]) {
    enhancedPrompt = `${prompt}, ${videoStyleMap[videoStyle]}`
  }

  // 构建 Kie.ai Kling 请求体
  const kieRequestBody: any = {
    model: kieModel,
    input: {
      prompt: enhancedPrompt,
      duration: effectiveDuration,
      resolution: isPreview ? previewResolution : "720p",
    }
  }

  if (isPreview) {
    // Kling 4.5 Preview：first_frame_url 必填，additionalImageUrls[0] 作为 last_frame_url（可选）
    kieRequestBody.input.first_frame_url = cleanImageUrl
    if (cleanAdditional.length > 0) {
      kieRequestBody.input.last_frame_url = cleanAdditional[0]
    }
  } else {
    kieRequestBody.input.aspect_ratio = aspectRatioParam

    // 参考素材：分镜首帧 + 尾帧图都作为 image_urls（Kling 4.0 / Flash 最多 10 张）
    const imageUrls = [cleanImageUrl, ...cleanAdditional].filter((u) => u.length > 0).slice(0, 10)
    // 参考视频：最多 5 个；标准版参考音频映射为 voices（最多 3 个，Flash 不支持）
    const refVideoUrls = cleanRefVideos.slice(0, 5)
    const refAudioUrls = isFlash ? [] : cleanRefAudios.slice(0, 3)

    // Kling 要求：提供了素材就必须在 prompt 里用 @ 引用，否则报参数错误；缺引用时自动追加
    const hasImageMention = /@image_\d+/i.test(enhancedPrompt)
    const hasVideoMention = /@video_\d+/i.test(enhancedPrompt)
    const mentionParts: string[] = []
    if (imageUrls.length > 0 && !hasImageMention) {
      mentionParts.push(imageUrls.map((_, i) => `@image_${i + 1}`).join(" "))
    }
    if (refVideoUrls.length > 0 && !hasVideoMention) {
      mentionParts.push(refVideoUrls.map((_, i) => `@video_${i + 1}`).join(" "))
    }
    const voices = refAudioUrls.map((url, i) => ({ name: `Voice_${i + 1}`, audio_url: url }))
    if (voices.length > 0 && !voices.some((v) => enhancedPrompt.includes(`@${v.name}`))) {
      mentionParts.push(voices.map((v) => `@${v.name}`).join(" "))
    }
    if (mentionParts.length > 0) {
      enhancedPrompt = `${enhancedPrompt} ${mentionParts.join(" ")}`
    }
    kieRequestBody.input.prompt = enhancedPrompt

    if (imageUrls.length > 0) {
      kieRequestBody.input.image_urls = imageUrls
    }
    if (refVideoUrls.length > 0) {
      kieRequestBody.input.video_urls = refVideoUrls
      kieRequestBody.input.keep_original_sound = false
    }
    if (voices.length > 0) {
      kieRequestBody.input.voices = voices
    }
  }

  // 配置 webhook（环境变量优先，支持前端覆盖）
  const finalWebhookUrl = KLING_WEBHOOK_URL || webhookUrl
  if (finalWebhookUrl) {
    kieRequestBody.callBackUrl = finalWebhookUrl
  }

  // Kling 使用 webhook 或轮询
  console.log(`[generate-story-video] [${modelLabel}] 创建视频任务:`, {
    imageUrl: cleanImageUrl.substring(0, 50) + '...',
    lastFrameUrl: isPreview && cleanAdditional.length > 0 ? cleanAdditional[0].substring(0, 50) + '...' : undefined,
    imageCount: isPreview ? (cleanImageUrl ? 1 : 0) + (cleanAdditional.length > 0 ? 1 : 0) : [cleanImageUrl, ...cleanAdditional].filter((u) => u.length > 0).slice(0, 10).length,
    videoCount: isPreview ? 0 : cleanRefVideos.slice(0, 5).length,
    voiceCount: isPreview ? 0 : (isFlash ? [] : cleanRefAudios.slice(0, 3)).length,
    promptLength: enhancedPrompt.length,
    aspectRatio: isPreview ? undefined : aspectRatioParam,
    resolution: isPreview ? previewResolution : '720p',
    duration: effectiveDuration ?? 'auto (from prompt)',
    videoStyle,
    useWebhook: !!finalWebhookUrl
  })

  // 调用 Kie.ai Kling API
  const response = await fetch(KIE_KLING_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${KIE_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(kieRequestBody)
  })

  const responseText = await response.text()

  if (!response.ok) {
    console.error(`[generate-story-video] [${modelLabel}] API error:`, response.status, responseText)
    return { success: false, error: `API error: ${response.status}` }
  }

  let data: any
  try {
    data = JSON.parse(responseText)
  } catch (e) {
    console.error(`[generate-story-video] [${modelLabel}] 解析响应失败:`, responseText)
    return { success: false, error: "Invalid API response" }
  }

  console.log(`[generate-story-video] [${modelLabel}] API 响应:`, data)

  if (data.code !== 200) {
    console.error(`[generate-story-video] [${modelLabel}] 生成失败:`, data.msg)
    return { success: false, error: data.msg || "Video generation failed" }
  }

  const taskId = data.data?.taskId
  if (!taskId) {
    console.error(`[generate-story-video] [${modelLabel}] 未返回 taskId:`, data)
    return { success: false, error: "No task ID returned" }
  }

  console.log(`[generate-story-video] [${modelLabel}] 任务创建成功:`, { taskId })

  // 存储任务映射（用于 webhook 回调时扣除积分）
  if (userId) {
    // 预览模型未指定 duration 时，文档按实际长度计费（无 prompt 时长描述则 30s）
    const billableSeconds = effectiveDuration ?? 30
    const pointsAmount = Math.round(billableSeconds * pointsPerSecond)
    try {
      await db.insert(aiGenerationTasks).values({
        id: uuidv4(),
        taskId: taskId,
        userId: userId,
        taskType: taskTypeValue,
        pointsAmount: pointsAmount,
        pointsDeducted: false,
        status: 'pending',
        projectId: projectId || null,
        versionId: versionId || null,
        itemId: sceneIndex == null ? null : String(sceneIndex),
        versionGroupId: versionGroupId || null,
        newVersionId: null,
      })
      console.log(`[generate-story-video] [${modelLabel}] 任务映射已存储:`, { taskId, userId, pointsAmount, projectId, sceneIndex, sceneId, versionId, versionGroupId })
    } catch (error) {
      console.error(`[generate-story-video] [${modelLabel}] 存储任务映射失败:`, error)
      throw error
    }
  }

  // 判断是否使用 webhook 模式
  if (finalWebhookUrl) {
    return { success: true, requestId: taskId }
  }

  // 轮询模式
  const result = await pollJobVideoStatus(taskId, KIE_KLING_DETAIL_URL, modelLabel)
  if (userId && result.success && result.videoUrl) await saveSceneVideo(taskId, result.videoUrl)
  return result
}

/**
 * 轮询查询 Kling 视频状态
 */
async function pollJobVideoStatus(
  taskId: string, detailUrl: string, model: string
): Promise<{ success: boolean; videoUrl?: string; requestId?: string; error?: string }> {
  const maxRetries = 180 // 15分钟超时
  let retryCount = 0

  while (retryCount < maxRetries) {
    try {
      const queryResponse = await fetch(`${detailUrl}?taskId=${taskId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${KIE_API_KEY}`,
          'Content-Type': 'application/json'
        }
      })

      if (!queryResponse.ok) {
        console.error(`[generate-story-video] [${model}] 查询失败:`, queryResponse.status)
        retryCount++
        await new Promise(resolve => setTimeout(resolve, 5000))
        continue
      }

      const queryData = await queryResponse.json()
      console.log(`[generate-story-video] [${model}] 查询状态:`, {
        taskId,
        code: queryData.code,
        task: queryData.data
      })

      if (queryData.code === 200 && queryData.data) {
        const taskData = queryData.data
        const taskStatus = taskData.taskStatus || taskData.task_status || taskData.state

        // 成功
        if (taskStatus === 'SUCCESS' || taskStatus === 'success') {
          const result = taskData.result || (taskData.resultJson ? JSON.parse(taskData.resultJson) : {})
          const videoUrl = result.resultUrls?.[0] || result.videoUrl

          if (videoUrl) {
            console.log(`[generate-story-video] [${model}] 视频生成成功:`, { taskId, videoUrl })

            return { success: true, videoUrl, requestId: taskId }
          }
          return { success: false, error: "No video URL in result" }
        }

        // 失败
        if (taskStatus === 'FAILED' || taskStatus === 'fail') {
          const errorMsg = taskData.result?.failMsg || taskData.errorMessage || "Video generation failed"
          console.error(`[generate-story-video] [${model}] 视频生成失败:`, { taskId, errorMsg })
          return { success: false, error: errorMsg }
        }

        // 生成中
        if (taskStatus === 'PENDING' || taskStatus === 'PROCESSING' || taskStatus === 'pending') {
          console.log(`[generate-story-video] [${model}] 视频生成中...`, { taskId, status: taskStatus })
        }
      }

    } catch (queryError) {
      console.error(`[generate-story-video] [${model}] 查询出错:`, queryError)
    }

    await new Promise(resolve => setTimeout(resolve, 5000))
    retryCount++
  }

  console.error(`[generate-story-video] [${model}] 轮询超时:`, { taskId })
  return { success: false, error: "Video generation timeout" }
}

export async function POST(request: NextRequest) {
  try {
    // 验证用户登录
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // 读取原始请求体
    const rawText = await request.text()
    console.log('[generate-story-video] rawBody:', rawText.substring(0, 200))

    let body: any = {}
    try {
      body = JSON.parse(rawText)
    } catch (e) {
      return NextResponse.json({ error: 'Invalid JSON body', details: String(e) }, { status: 400 })
    }

    // 检查是否是批量请求
    const isBatch = Array.isArray(body?.scenes) && body.scenes.length > 0
    const projectId: string | undefined = body.projectId || undefined

    // 批量请求模式
    if (isBatch) {
      const scenes = body.scenes
      console.log('[generate-story-video] 批量请求:', { count: scenes.length, projectId })

      // 计算需要扣除的积分总数
      let totalRequiredPoints = 0
      for (const s of scenes) {
        const duration = s.duration || '8s'
        const seconds = getDurationSeconds(duration)
        const videoModel = s.videoModel || body.videoModel
        const videoStyle = s.videoStyle || body.videoStyle
        const effectiveModel = ['seedance25', 'seedance25Flash', 'seedance2Fast', 'seedance2Mini', 'seedance2', 'kling3', 'kling4Flash', 'kling45Preview', 'happyHorse', 'happyWan', 'happyWanPrime', 'wan30', 'wan30Prime', 'geminiOmni', 'minimaxH3'].includes(videoModel || '') ? videoModel : null
        const styleFallback = !effectiveModel
          ? (videoStyle === 'anime' ? 'seedance2Fast' : (videoStyle === 'ads' ? 'seedance2' : (videoStyle && videoStyle !== 'auto' ? 'seedance2Fast' : 'seedance2Fast')))
          : null
        const routeTo = effectiveModel || styleFallback || 'seedance2Fast'
        const pps = routeTo === 'happyWanPrime' ? 4 : routeTo === 'happyWan' ? 3 : routeTo === 'seedance25Flash' ? 6 : routeTo === 'seedance25' ? 9 : routeTo === 'kling3' ? 4 : routeTo === 'kling4Flash' ? 3 : routeTo === 'kling45Preview' ? 5 : routeTo === 'seedance2Mini' ? 1.5 : routeTo === 'seedance2' ? 3 : routeTo === 'wan30' ? 3 : routeTo === 'wan30Prime' ? 4 : routeTo === 'happyHorse' ? 2 : routeTo === 'geminiOmni' ? 2 : routeTo === 'minimaxH3' ? 2.5 : 2
        // 预览模型未指定 duration 时按文档默认 30s 计费
        const billableSeconds = routeTo === 'kling45Preview' && (!duration || String(duration).toLowerCase() === 'auto') ? 30 : seconds
        totalRequiredPoints += billableSeconds * pps
      }

      // 数据库积分字段为整数，先按 Math.round 累加到近似整数
      totalRequiredPoints = Math.round(totalRequiredPoints)

      // 检查积分是否足够
      const userPoints = await getUserPoints(session.user.id)
      if (userPoints < totalRequiredPoints) {
        return NextResponse.json(
          {
            error: '积分不足',
            code: 'INSUFFICIENT_POINTS',
            currentPoints: userPoints,
            requiredPoints: totalRequiredPoints
          },
          { status: 400 }
        )
      }

      const results: any[] = []

      for (let index = 0; index < scenes.length; index++) {
        const s = scenes[index]
        const imageUrl = s.imageUrl || s.image_url || ''
        const prompt = s.prompt || ''
        const sceneId = s.id || null
        const aspectRatio = s.aspectRatio || s.aspect_ratio || '16:9'
        const duration = s.duration || '8s'
        const videoModel = s.videoModel || body.videoModel
        const videoStyle = s.videoStyle || body.videoStyle
        const effectiveModel = ['seedance25', 'seedance25Flash', 'seedance2Fast', 'seedance2Mini', 'seedance2', 'kling3', 'kling4Flash', 'kling45Preview', 'happyHorse', 'happyWan', 'happyWanPrime', 'wan30', 'wan30Prime', 'geminiOmni', 'minimaxH3'].includes(videoModel || '') ? videoModel : null
        const styleFallback = !effectiveModel
          ? (videoStyle === 'anime' ? 'seedance2Fast' : (videoStyle === 'ads' ? 'seedance2' : (videoStyle && videoStyle !== 'auto' ? 'seedance2Fast' : 'seedance2Fast')))
          : null
        const routeTo = effectiveModel || styleFallback || 'seedance2Fast'
        const getModelName = (model: string) => {
          const names: Record<string, string> = {
            'seedance25': 'Seedance 2.5',
            'seedance25Flash': 'Seedance 2.5 Flash',
            'seedance2Fast': 'Seedance 2.0 Fast',
            'seedance2Mini': 'Seedance 2.0 Mini',
            'seedance2': 'Seedance 2.0',
            'kling3': 'Kling 4.0',
            'kling4Flash': 'Kling 4.0 Flash',
            'kling45Preview': 'Kling 4.5 Preview',
            'happyWan': 'HappyWan',
            'happyWanPrime': 'HappyWan Prime',
            'wan30': 'Wan 3.0',
            'wan30Prime': 'Wan 3.0 Prime',
            'happyHorse': 'HappyHorse',
            'minimaxH3': 'MiniMax H3',
            'geminiOmni': 'Gemini Omni 1.2 Flash'
          }
          return names[model] || 'Seedance 2.0 Fast'
        }
        const modelName = getModelName(routeTo)

        console.log(`[generate-story-video] [${modelName}] 处理场景:`, { sceneId, promptLength: prompt.length, duration, videoModel, videoStyle })

        // 获取额外的图片URL和生成模式
        const additionalImageUrls = s.additionalImageUrls || body.additionalImageUrls
        const generationType = s.generationType || body.generationType

        // 多模态参考：支持 scene 级覆盖，否则使用 body 级（Seedance 系列 + Kling 4.0）
        const sceneVideoUrls = s.videoUrls || body.videoUrls
        const sceneAudioUrls = s.audioUrls || body.audioUrls

        // 除以下例外，模型仍然需要 imageUrl；Kling 4.0 / Flash 例外：有参考视频/额外图片时可不传分镜图（Flash 不支持独立音频，音频不计入参考）；Kling 4.5 Preview 必须提供首帧；Gemini Omni 1.2 Flash 支持纯文本/图片/单视频，音频直接拦截
        const sceneHasHappyWanRef = (routeTo === 'happyWan' || routeTo === 'happyWanPrime') && ((sceneVideoUrls || []).length > 0 || (sceneAudioUrls || []).length > 0)
        const sceneHasKlingRef = (routeTo === 'kling3' || routeTo === 'kling4Flash') && ((sceneVideoUrls || []).length > 0 || (additionalImageUrls || []).length > 0 || (routeTo === 'kling3' && (sceneAudioUrls || []).length > 0))
        if (routeTo === 'kling4Flash' && (sceneAudioUrls || []).length > 0) {
          results.push({ sceneId, error: 'Kling 4.0 Flash 不支持独立音频参考' })
          continue
        }
        if (routeTo === 'kling45Preview' && ((sceneVideoUrls || []).length > 0 || (sceneAudioUrls || []).length > 0)) {
          results.push({ sceneId, error: 'Kling 4.5 Preview 不支持参考视频/音频' })
          continue
        }
        if (routeTo === 'geminiOmni' && (sceneAudioUrls || []).length > 0) {
          results.push({ sceneId, error: 'Gemini Omni 1.2 Flash 不支持音频输入' })
          continue
        }
        if ((routeTo === 'seedance25' || routeTo === 'seedance25Flash' || routeTo === 'seedance2Fast' || routeTo === 'seedance2Mini' || routeTo === 'seedance2' || routeTo === 'wan30' || routeTo === 'wan30Prime' || routeTo === 'happyHorse' || routeTo === 'minimaxH3' || ((routeTo === 'happyWan' || routeTo === 'happyWanPrime') && !sceneHasHappyWanRef)) && !imageUrl.trim()) {
          results.push({ sceneId, error: 'Missing imageUrl' })
          continue
        }
        if ((routeTo === 'kling3' || routeTo === 'kling4Flash') && !imageUrl.trim() && !sceneHasKlingRef) {
          results.push({ sceneId, error: 'Missing imageUrl' })
          continue
        }
        if (routeTo === 'kling45Preview' && !imageUrl.trim()) {
          results.push({ sceneId, error: 'Kling 4.5 Preview 需要提供首帧图片' })
          continue
        }

        const result = await generateSingleVideo(
          sceneHasHappyWanRef ? '' : imageUrl,
          prompt,
          aspectRatio,
          duration,
          routeTo,
          videoStyle,
          undefined,
          session.user.id,
          projectId,
          index,
          sceneId,
          body.versionId,
          body.versionGroupId,
          additionalImageUrls,
          generationType,
          sceneHasHappyWanRef ? sceneVideoUrls : [],
          sceneHasHappyWanRef ? sceneAudioUrls : []
        )

        if (result.success) {
          console.log(`[generate-story-video] [${modelName}] 场景完成:`, { sceneId, requestId: result.requestId })
        } else {
          console.error(`[generate-story-video] [${modelName}] 场景失败:`, { sceneId, error: result.error })
        }

        results.push({
          sceneId,
          videoUrl: result.success ? result.videoUrl : undefined,
          requestId: result.requestId,
          error: result.error
        })
      }

      // 批量模式：积分扣除在 webhook 回调或轮询完成时进行
      // 这里不再扣除积分，因为任务可能还在处理中（webhook 模式）

      console.log('[generate-story-video] 批量完成:', { total: results.length, success: results.filter(r => !r.error).length })
      return NextResponse.json({ success: true, results })
    }

    // 单个请求模式
    const { imageUrl, prompt, aspectRatio, duration, videoModel, videoStyle, webhookUrl, versionId, versionGroupId, additionalImageUrls, generationType, videoUrls, audioUrls } = body
    const sceneIndex = body.sceneIndex
    const sceneId = body.sceneId
    const durationSeconds = getDurationSeconds(duration)
    const effectiveModel = ['seedance25', 'seedance25Flash', 'seedance2Fast', 'seedance2Mini', 'seedance2', 'kling3', 'kling4Flash', 'kling45Preview', 'happyHorse', 'happyWan', 'happyWanPrime', 'wan30', 'wan30Prime', 'geminiOmni', 'minimaxH3'].includes(videoModel || '') ? videoModel : null
    const styleFallback = !effectiveModel
      ? (videoStyle === 'anime' ? 'seedance2Fast' : (videoStyle === 'ads' ? 'seedance2' : (videoStyle && videoStyle !== 'auto' ? 'seedance2Fast' : 'seedance2Fast')))
      : null
    const routeTo = effectiveModel || styleFallback || 'seedance2Fast'
    // 计费：HappyWan 3积分/s，HappyWan Prime 4积分/s。其余模型规则见对应模型配置。
    const pointsPerSecond = routeTo === 'happyWanPrime' ? 4 : routeTo === 'happyWan' ? 3 : routeTo === 'seedance25Flash' ? 6 : routeTo === 'seedance25' ? 9 : routeTo === 'kling3' ? 4 : routeTo === 'kling4Flash' ? 3 : routeTo === 'kling45Preview' ? 5 : routeTo === 'seedance2Mini' ? 1.5 : routeTo === 'seedance2' ? 3 : routeTo === 'wan30' ? 3 : routeTo === 'wan30Prime' ? 4 : routeTo === 'happyHorse' ? 2 : routeTo === 'geminiOmni' ? 2 : routeTo === 'minimaxH3' ? 2.5 : 2
    // 预览模型未指定 duration 时按文档默认 30s 计费
    const billableSeconds = routeTo === 'kling45Preview' && (duration == null || String(duration).toLowerCase() === 'auto') ? 30 : durationSeconds
    const requiredPoints = Math.round(billableSeconds * pointsPerSecond)
    const getModelName = (model: string) => {
      const names: Record<string, string> = {
        'seedance25': 'Seedance 2.5',
        'seedance25Flash': 'Seedance 2.5 Flash',
        'seedance2Fast': 'Seedance 2.0 Fast',
        'seedance2Mini': 'Seedance 2.0 Mini',
        'seedance2': 'Seedance 2.0',
        'kling3': 'Kling 4.0',
        'kling4Flash': 'Kling 4.0 Flash',
        'kling45Preview': 'Kling 4.5 Preview',
        'happyWan': 'HappyWan',
        'happyWanPrime': 'HappyWan Prime',
        'wan30': 'Wan 3.0',
        'wan30Prime': 'Wan 3.0 Prime',
        'happyHorse': 'HappyHorse',
        'geminiOmni': 'Gemini Omni 1.2 Flash',
        'minimaxH3': 'MiniMax H3'
      }
      return names[model] || 'Seedance 2.0 Fast'
    }
    const modelName = getModelName(routeTo)

    console.log(`[generate-story-video] [${modelName}] 单个请求:`, {
      imageUrl: imageUrl?.substring(0, 50) + '...',
      additionalImageUrls: additionalImageUrls?.map?.((u: string) => u?.substring(0, 30) + '...'),
      generationType,
      promptLength: prompt?.length,
      aspectRatio,
      duration,
      videoStyle,
      durationSeconds,
      requiredPoints,
      versionId,
      versionGroupId
    })

    // 需要 imageUrl（Seedance, Wan 都基于图片生成视频；Kling 4.0 / Flash 无素材时可纯文本生成，有分镜图时优先用图；Kling 4.5 Preview 首帧必填；Gemini Omni 1.2 Flash 支持纯文本/图片/单视频）
    const hasKlingRef = (routeTo === 'kling3' || routeTo === 'kling4Flash') && ((videoUrls || []).length > 0 || (additionalImageUrls || []).length > 0 || (routeTo === 'kling3' && (audioUrls || []).length > 0))
    if (routeTo !== 'kling3' && routeTo !== 'kling4Flash' && routeTo !== 'kling45Preview' && routeTo !== 'geminiOmni' && routeTo !== 'happyWan' && routeTo !== 'happyWanPrime' && (!imageUrl || !imageUrl.trim())) {
      return NextResponse.json(
        { error: `${modelName} 模式需要提供 imageUrl` },
        { status: 400 }
      )
    }
    if (routeTo === 'kling45Preview' && ((videoUrls || []).length > 0 || (audioUrls || []).length > 0)) {
      return NextResponse.json({ error: 'Kling 4.5 Preview 不支持参考视频/音频' }, { status: 400 })
    }
    if ((routeTo === 'happyWan' || routeTo === 'happyWanPrime') && !imageUrl?.trim() && !(videoUrls || []).length && !(audioUrls || []).length) {
    return NextResponse.json({ error: 'HappyWan 模式需要提供图片、视频或音频素材' }, { status: 400 })
  }
  if (routeTo === 'geminiOmni' && (audioUrls || []).length > 0) {
      return NextResponse.json(
        { error: 'Gemini Omni 1.2 Flash 不支持音频输入' },
        { status: 400 }
      )
    }
    if ((routeTo === 'kling3' || routeTo === 'kling4Flash') && (!imageUrl || !imageUrl.trim()) && !hasKlingRef) {
      return NextResponse.json(
        { error: `${modelName} 模式需要提供 imageUrl 或参考视频${routeTo === 'kling3' ? '/音频' : ''}` },
        { status: 400 }
      )
    }
    if (routeTo === 'kling45Preview' && (!imageUrl || !imageUrl.trim())) {
      return NextResponse.json(
        { error: `${modelName} 模式需要提供首帧图片` },
        { status: 400 }
      )
    }

    // 检查积分是否足够
    const userPoints = await getUserPoints(session.user.id)
    if (userPoints < requiredPoints) {
      return NextResponse.json(
        {
          error: '积分不足',
          code: 'INSUFFICIENT_POINTS',
          currentPoints: userPoints,
          requiredPoints: requiredPoints
        },
        { status: 400 }
      )
    }

    const result = await generateSingleVideo(
      (routeTo === 'happyWan' || routeTo === 'happyWanPrime') && ((videoUrls || []).length > 0 || (audioUrls || []).length > 0) ? '' : imageUrl,
      prompt,
      aspectRatio,
      duration,
      videoModel,
      videoStyle,
      webhookUrl,
      session.user.id,
      projectId,
      sceneIndex,
      sceneId,
      versionId,
      versionGroupId,
      additionalImageUrls,
      generationType,
      videoUrls,
      audioUrls
    )

    if (!result.success) {
      console.error(`[generate-story-video] [${modelName}] 生成失败:`, { error: result.error })
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    // 积分扣除逻辑：
    // - Webhook 模式：在 webhook 回调成功时扣除（已在 generateSingleVideo 中存储任务映射）
    // - 轮询模式：在 generateSingleVideo 中已完成扣除
    // 这里不再需要扣除积分

    console.log(`[generate-story-video] [${modelName}] 成功:`, { requestId: result.requestId, videoUrl: result.videoUrl?.substring(0, 50) + '...' })
    return NextResponse.json({
      success: true,
      data: {
        videoUrl: result.videoUrl,
        prompt: body.prompt,
        requestId: result.requestId
      }
    })

  } catch (error) {
    console.error('[generate-story-video] API error:', error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}

