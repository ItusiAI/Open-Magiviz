/**
 * AI 生成服务商的统一契约。
 *
 * 外部 API（/api/ai/kie/generate-*）保持不变，路由内部通过这里的类型
 * 把不同服务商的实现收敛成同一种输入/输出结构。
 */

export type GenerationCapability = 'character' | 'storyboard' | 'video'

export type GenerationProviderMode = 'kie-native' | 'http'

/** 非 Kie provider 没有 webhook 扣费链路，成功后由 adapter 按这个字段扣积分。 */
export interface ProviderBillingContext {
  pointsAmount?: number
  pointsDescription?: string
}

export interface CharacterGenerationInput extends ProviderBillingContext {
  prompt: string
  aspectRatio?: string
  referenceImage?: string
  webhookUrl?: string
  userId?: string
  projectId?: string
  itemId?: string
  versionId?: string
  versionGroupId?: string
}

export interface CharacterGenerationResult {
  success: boolean
  images?: Array<{ url: string }>
  requestId?: string
  error?: string
}

export type StoryboardFrameType = 'first' | 'last'

export interface StoryboardGenerationInput extends ProviderBillingContext {
  storyboardPrompt: string
  aspectRatio: string
  characterImages?: string[]
  webhookUrl?: string
  userId?: string
  projectId?: string
  itemId?: string
  versionId?: string
  versionGroupId?: string
  options?: {
    firstFramePrompt?: string
    lastFramePrompt?: string
    regenerateFrameType?: StoryboardFrameType
    referenceImage?: string
  }
}

export interface StoryboardGenerationResult {
  success: boolean
  images?: {
    firstFrame?: { url: string }
    lastFrame?: { url: string }
    default?: { url: string }
  }
  requestId?: string
  requestIds?: string[]
  error?: string
}

export interface VideoGenerationInput extends ProviderBillingContext {
  imageUrl: string
  prompt: string
  aspectRatio?: string
  duration?: string
  // Kie 专有模型名只在 kie-native provider 内部解析；其它 provider 收到的是能力提示
  videoModel?: string
  videoStyle?: string
  webhookUrl?: string
  userId?: string
  projectId?: string
  sceneIndex?: number
  sceneId?: string
  versionId?: string
  versionGroupId?: string
  additionalImageUrls?: string[]
  generationType?: string
  referenceVideoUrls?: string[]
  referenceAudioUrls?: string[]
}

export interface VideoGenerationResult {
  success: boolean
  videoUrl?: string
  requestId?: string
  error?: string
}

export interface GenerationProvider {
  name: string
  mode: GenerationProviderMode
  generateCharacter?: (input: CharacterGenerationInput) => Promise<CharacterGenerationResult>
  generateStoryboard?: (input: StoryboardGenerationInput) => Promise<StoryboardGenerationResult>
  generateVideo?: (input: VideoGenerationInput) => Promise<VideoGenerationResult>
}

/** 服务商返回的通用结果，HTTP provider 会把它归一化成上面的契约。 */
export interface ProviderHttpResult {
  success?: boolean
  error?: string
  message?: string
  taskId?: string
  requestId?: string
  requestIds?: string[]
  imageUrl?: string
  imageUrls?: string[]
  videoUrl?: string
  images?: {
    default?: { url: string } | string
    firstFrame?: { url: string } | string
    lastFrame?: { url: string } | string
    [key: string]: { url: string } | string | undefined
  }
  status?: string
  state?: string
}
