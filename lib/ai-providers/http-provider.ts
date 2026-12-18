import { deductPoints } from '@/lib/points'
import type {
  CharacterGenerationInput,
  CharacterGenerationResult,
  GenerationCapability,
  ProviderHttpResult,
  StoryboardGenerationInput,
  StoryboardGenerationResult,
  VideoGenerationInput,
  VideoGenerationResult,
} from './types'

/**
 * 通用 HTTP provider。
 *
 * 新服务商不需要改前端，只要提供一个符合统一契约的 HTTP 服务：
 *   POST <baseUrl><capability path> -> 立即产出结果，或返回 taskId 由 query path 轮询。
 *
 * 字段名可以通过环境变量映射，避免每个服务商都改代码。
 * 这个 provider 不依赖 webhook：异步任务通过 HTTP 轮询拿到最终结果后再扣积分。
 */

const env = (key: string, fallback = '') => (process.env[key] || fallback).trim()

const BASE_URL = () => env('HTTP_PROVIDER_BASE_URL') || env('AI_PROVIDER_BASE_URL')
const API_KEY = () => env('HTTP_PROVIDER_API_KEY') || env('AI_PROVIDER_API_KEY')
const AUTH_HEADER = () => env('HTTP_PROVIDER_AUTH_HEADER', 'Authorization')
const AUTH_SCHEME = () => env('HTTP_PROVIDER_AUTH_SCHEME', 'Bearer')
const AUTH_VALUE = () => env('HTTP_PROVIDER_AUTH_VALUE')
const TIMEOUT_MS = () => Number(env('HTTP_PROVIDER_TIMEOUT_MS', '480000')) || 480000
const POLL_INTERVAL_MS = () => Number(env('HTTP_PROVIDER_POLL_INTERVAL_MS', '3000')) || 3000
const QUERY_PATH = () => env('HTTP_PROVIDER_QUERY_PATH', '/status')
const FORWARD_WEBHOOK = () => env('HTTP_PROVIDER_FORWARD_WEBHOOK', 'false').toLowerCase() === 'true'

const CAPABILITY_PATH_ENV: Record<GenerationCapability, string> = {
  character: 'HTTP_PROVIDER_CHARACTER_PATH',
  storyboard: 'HTTP_PROVIDER_STORYBOARD_PATH',
  video: 'HTTP_PROVIDER_VIDEO_PATH',
}

const DEFAULT_CAPABILITY_PATH: Record<GenerationCapability, string> = {
  character: '/generate/character',
  storyboard: '/generate/storyboard',
  video: '/generate/video',
}

function requireConfig() {
  const baseUrl = BASE_URL()
  if (!baseUrl) {
    throw new Error('使用 HTTP provider 时必须配置 HTTP_PROVIDER_BASE_URL')
  }
  if (!API_KEY() && !AUTH_VALUE()) {
    throw new Error('使用 HTTP provider 时必须配置 HTTP_PROVIDER_API_KEY 或 HTTP_PROVIDER_AUTH_VALUE')
  }
  return baseUrl.replace(/\/+$/, '')
}

function authHeaders(): Record<string, string> {
  const value = AUTH_VALUE() || `${AUTH_SCHEME()} ${API_KEY()}`.trim()
  return {
    'Content-Type': 'application/json',
    [AUTH_HEADER()]: value,
  }
}

function getByPath(source: any, path: string): any {
  if (!path) return undefined
  return path.split('.').reduce((current, key) => {
    if (current == null || typeof current !== 'object') return undefined
    return current[key]
  }, source)
}

function firstDefined(source: any, paths: string[]): any {
  for (const path of paths) {
    const value = getByPath(source, path)
    if (value !== undefined && value !== null && value !== '') return value
  }
  return undefined
}

function asUrl(value: any): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (value && typeof value === 'object' && typeof value.url === 'string' && value.url.trim()) return value.url.trim()
  return undefined
}

function asUrlList(value: any): string[] {
  if (typeof value === 'string' && value.trim()) return [value.trim()]
  if (Array.isArray(value)) {
    return value
      .map((item) => asUrl(item) || (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
  }
  if (value && typeof value === 'object') {
    return Object.values(value).map(asUrl).filter((url): url is string => Boolean(url))
  }
  return []
}

function errorMessage(source: any): string | undefined {
  const value = firstDefined(source, [
    env('HTTP_PROVIDER_ERROR_PATH', 'error'),
    'message',
    'msg',
    'error.message',
    'data.error',
    'data.msg',
  ])
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') return JSON.stringify(value)
  return undefined
}

function taskIdFrom(source: any): string | undefined {
  const value = firstDefined(source, [
    env('HTTP_PROVIDER_TASK_ID_PATH', 'taskId'),
    'requestId',
    'id',
    'data.taskId',
    'data.requestId',
    'data.id',
  ])
  return typeof value === 'string' ? value : undefined
}

function isSuccessState(source: any): boolean {
  const state = String(firstDefined(source, ['status', 'state', 'data.status', 'data.state']) || '').toLowerCase()
  return ['success', 'succeeded', 'completed', 'done', 'ok'].includes(state)
}

function isFailureState(source: any): boolean {
  const state = String(firstDefined(source, ['status', 'state', 'data.status', 'data.state']) || '').toLowerCase()
  return ['fail', 'failed', 'error', 'canceled', 'cancelled'].includes(state)
}

/** 把服务商响应归一化成统一契约，同时兼容几种常见字段布局。 */
function normalizeResult(source: any): ProviderHttpResult {
  const imagesField = firstDefined(source, [env('HTTP_PROVIDER_IMAGES_PATH', 'images'), 'data.images'])
  const imageUrl = firstDefined(source, [
    env('HTTP_PROVIDER_IMAGE_URL_PATH', 'imageUrl'),
    'url',
    'data.imageUrl',
    'data.url',
  ])
  const imageUrls = firstDefined(source, [
    env('HTTP_PROVIDER_IMAGE_URLS_PATH', 'imageUrls'),
    'resultUrls',
    'data.resultUrls',
    'data.imageUrls',
  ])
  const videoUrl = firstDefined(source, [
    env('HTTP_PROVIDER_VIDEO_URL_PATH', 'videoUrl'),
    'data.videoUrl',
    'data.video.url',
  ])
  const requestIds = firstDefined(source, [
    env('HTTP_PROVIDER_REQUEST_IDS_PATH', 'requestIds'),
    'data.requestIds',
  ])

  return {
    success: source?.success === true || isSuccessState(source),
    error: errorMessage(source),
    message: typeof source?.message === 'string' ? source.message : undefined,
    taskId: taskIdFrom(source),
    requestId: taskIdFrom(source),
    requestIds: Array.isArray(requestIds) ? requestIds.filter((id) => typeof id === 'string') : undefined,
    imageUrl: asUrl(imageUrl),
    imageUrls: asUrlList(imageUrls),
    videoUrl: asUrl(videoUrl),
    images: imagesField && typeof imagesField === 'object' ? imagesField : undefined,
    status: typeof source?.status === 'string' ? source.status : undefined,
    state: typeof source?.state === 'string' ? source.state : undefined,
  }
}

function hasFinalResult(result: ProviderHttpResult, capability: GenerationCapability): boolean {
  if (capability === 'video') return Boolean(result.videoUrl)
  if (capability === 'character') return Boolean(result.imageUrl || result.imageUrls?.length || result.images)
  return Boolean(result.imageUrl || result.imageUrls?.length || result.images)
}

function toCharacterImages(result: ProviderHttpResult): CharacterGenerationResult['images'] {
  if (result.imageUrl) return [{ url: result.imageUrl }]
  if (result.imageUrls?.length) return result.imageUrls.map((url) => ({ url }))
  if (result.images?.default) {
    const url = asUrl(result.images.default)
    return url ? [{ url }] : undefined
  }
  const first = result.images ? asUrlList(Object.values(result.images))[0] : undefined
  return first ? [{ url: first }] : undefined
}

function toStoryboardImages(result: ProviderHttpResult): StoryboardGenerationResult['images'] {
  const images: NonNullable<StoryboardGenerationResult['images']> = {}
  const direct = result.imageUrl || result.imageUrls?.[0]
  if (direct) images.default = { url: direct }

  if (result.images?.firstFrame) {
    const url = asUrl(result.images.firstFrame)
    if (url) images.firstFrame = { url }
  }
  if (result.images?.lastFrame) {
    const url = asUrl(result.images.lastFrame)
    if (url) images.lastFrame = { url }
  }
  if (result.images?.default) {
    const url = asUrl(result.images.default)
    if (url) images.default = { url }
  }

  if (!images.default && !images.firstFrame && !images.lastFrame) {
    const first = result.imageUrls?.[0]
    if (first) images.default = { url: first }
  }

  return Object.keys(images).length ? images : undefined
}

async function fetchJson(url: string, init: RequestInit, label: string): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS())
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    const text = await response.text()
    let data: any
    try {
      data = text ? JSON.parse(text) : {}
    } catch {
      data = { error: text || `Invalid JSON from ${label}` }
    }
    if (!response.ok) {
      throw new Error(data?.error || data?.message || `${label} HTTP ${response.status}`)
    }
    return data
  } finally {
    clearTimeout(timer)
  }
}

async function runWithPolling(capability: GenerationCapability, payload: any): Promise<ProviderHttpResult> {
  const baseUrl = requireConfig()
  const path = env(CAPABILITY_PATH_ENV[capability]) || DEFAULT_CAPABILITY_PATH[capability]
  const created = normalizeResult(await fetchJson(
    `${baseUrl}${path}`,
    { method: 'POST', headers: authHeaders(), body: JSON.stringify(payload) },
    `HTTP provider ${capability}`,
  ))

  if (created.error && !hasFinalResult(created, capability)) return created
  if (hasFinalResult(created, capability)) return created

  const taskId = created.taskId
  if (!taskId) {
    return { ...created, error: created.error || 'HTTP provider 未返回结果，也没有返回 taskId' }
  }

  const queryPath = QUERY_PATH()
  const deadline = Date.now() + TIMEOUT_MS()

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS()))
    const queryUrl = `${baseUrl}${queryPath}?${new URLSearchParams({ taskId })}`
    const queried = normalizeResult(await fetchJson(
      queryUrl,
      { method: 'GET', headers: authHeaders() },
      `HTTP provider ${capability} query`,
    ))

    if (queried.error && !hasFinalResult(queried, capability)) return queried
    if (hasFinalResult(queried, capability)) return queried
    if (isFailureState(queried)) {
      return { ...queried, success: false, error: queried.error || 'HTTP provider 任务失败' }
    }
  }

  return { taskId, success: false, error: 'HTTP provider 轮询超时' }
}

function withClientContext(input: any, capability: GenerationCapability) {
  const { webhookUrl, pointsAmount, pointsDescription, ...rest } = input
  return {
    ...rest,
    capability,
    // 默认不把本站 webhook 地址透传给第三方，避免对方回调到未适配的 Kie 回调路由
    webhookUrl: FORWARD_WEBHOOK() ? webhookUrl : undefined,
  }
}

async function settlePoints(input: any, capability: GenerationCapability) {
  if (!input.userId || !input.pointsAmount || input.pointsAmount <= 0) return
  const description = input.pointsDescription
    || {
      character: 'Generate character',
      storyboard: 'Generate storyboard',
      video: 'Generate story video',
    }[capability]
  await deductPoints(input.userId, input.pointsAmount, description)
}

export const httpProvider = {
  name: 'http',
  mode: 'http' as const,

  async generateCharacter(input: CharacterGenerationInput): Promise<CharacterGenerationResult> {
    const result = await runWithPolling('character', withClientContext(input, 'character'))
    const images = toCharacterImages(result)
    if (!images?.length) return { success: false, error: result.error || 'HTTP provider 未返回图片' }
    await settlePoints(input, 'character')
    return { success: true, images, requestId: result.requestId }
  },

  async generateStoryboard(input: StoryboardGenerationInput): Promise<StoryboardGenerationResult> {
    const result = await runWithPolling('storyboard', withClientContext(input, 'storyboard'))
    const images = toStoryboardImages(result)
    if (!images) return { success: false, error: result.error || 'HTTP provider 未返回分镜图' }
    await settlePoints(input, 'storyboard')
    return {
      success: true,
      images,
      requestId: result.requestId,
      requestIds: result.requestIds,
    }
  },

  async generateVideo(input: VideoGenerationInput): Promise<VideoGenerationResult> {
    const result = await runWithPolling('video', withClientContext(input, 'video'))
    if (!result.videoUrl) return { success: false, error: result.error || 'HTTP provider 未返回视频' }
    await settlePoints(input, 'video')
    return { success: true, videoUrl: result.videoUrl, requestId: result.requestId }
  },
}
