import type { GenerationCapability } from './types'

/**
 * 服务商选择配置。
 *
 * 优先级：
 *   1. 能力级变量（CHARACTER_IMAGE_PROVIDER / STORYBOARD_IMAGE_PROVIDER / STORY_VIDEO_PROVIDER）
 *   2. 全局 AI_GENERATION_PROVIDER（或兼容别名 AI_IMAGE_PROVIDER / AI_VIDEO_PROVIDER / GENERATION_PROVIDER）
 *   3. 默认 kie
 *
 * 不配置任何变量时，行为与改造前完全一致。
 */

const CAPABILITY_ENV_KEYS: Record<GenerationCapability, string[]> = {
  character: ['CHARACTER_IMAGE_PROVIDER'],
  storyboard: ['STORYBOARD_IMAGE_PROVIDER'],
  video: ['STORY_VIDEO_PROVIDER'],
}

const GLOBAL_ENV_KEYS = [
  'AI_GENERATION_PROVIDER',
  'AI_IMAGE_PROVIDER',
  'AI_VIDEO_PROVIDER',
  'GENERATION_PROVIDER',
]

function normalizeProviderName(value: string | undefined): string | null {
  if (!value) return null
  const name = value.trim().toLowerCase()
  return name || null
}

export function getConfiguredProviderNames() {
  const global = GLOBAL_ENV_KEYS.map((key) => normalizeProviderName(process.env[key])).find(Boolean)

  return {
    global: global || 'kie',
    character: normalizeProviderName(process.env[CAPABILITY_ENV_KEYS.character[0]]) || global || 'kie',
    storyboard: normalizeProviderName(process.env[CAPABILITY_ENV_KEYS.storyboard[0]]) || global || 'kie',
    video: normalizeProviderName(process.env[CAPABILITY_ENV_KEYS.video[0]]) || global || 'kie',
  }
}

export function getProviderName(capability: GenerationCapability): string {
  return getConfiguredProviderNames()[capability]
}

/** 供启动日志/调试接口使用，不输出任何密钥。 */
export function describeProviderConfig() {
  return {
    envKeys: {
      global: GLOBAL_ENV_KEYS,
      capabilities: CAPABILITY_ENV_KEYS,
    },
    selected: getConfiguredProviderNames(),
  }
}
