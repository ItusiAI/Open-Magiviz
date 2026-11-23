/**
 * 工作流共享常量。
 */

/** 输入框最大字符数 */
export const MAX_CHARACTERS = 10000

/** 视频模型 → i18n key 映射 */
export const VIDEO_MODEL_MAP: Record<string, string> = {
  veo31Fast: 'videoModelVeo31Fast',
  veo31Lite: 'videoModelVeo31Lite',
  veo31Quality: 'videoModelVeo31Quality',
  geminiOmni: 'videoModelGeminiOmni',
  seedance25: 'videoModelSeedance25',
  seedance2Fast: 'videoModelSeedance2Fast',
  seedance2Mini: 'videoModelSeedance2Mini',
  seedance2: 'videoModelSeedance2',
  kling3: 'videoModelKling3',
  happyHorse: 'videoModelHappyHorse',
  wan30: 'videoModelWan30',
  wan30Prime: 'videoModelWan30Prime',
  minimaxH3: 'videoModelMinimaxH3',
}

/** 视频风格 → i18n key 映射 */
export const VIDEO_STYLE_MAP: Record<string, string> = {
  auto: 'auto',
  anime: 'videoStyleAnime',
  hollywood: 'videoStyleHollywood',
  ads: 'videoStyleAdsEducation',
}

/** 允许搭配媒体（视频/音频）使用的模型 */
export const MEDIA_COMPATIBLE_MODELS = ['seedance2', 'seedance2Fast', 'seedance2Mini', 'seedance25']

/** 不支持首尾帧模式的模型 */
export const FIRST_LAST_FRAME_UNSUPPORTED_MODELS = ['happyHorse', 'geminiOmni']

/** 把字节数格式化为可读文本 */
export function formatBytes(bytes: number): string {
  if (bytes < 0) return '无限制'
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)}GB`
}
