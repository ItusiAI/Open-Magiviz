/**
 * 剧情脚本解析工具。
 *
 * 模型返回的剧情数据可能是：
 * - 标准 JSON（放在 `data` 或顶层）
 * - 带 ```json 包裹的代码块文本
 * - 括号不完整 / 有多余文案的畸形 JSON
 *
 * 这里统一做「宽松解析 + 映射到 UI 结构」，供首次生成与重新生成两条流程共用。
 */

/** 尝试从任意文本中解析出 JSON 对象或数组 */
export function tryParsePossiblyMalformedJson(text: string): any {
  if (!text || typeof text !== 'string') return null

  // 去掉 ``` 或 ```json 包裹
  let clean = text.trim()
  clean = clean.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()

  // 直接尝试完整解析
  try {
    return JSON.parse(clean)
  } catch (e) {}

  // 尝试定位第一个 JSON 对象/数组并做括号匹配提取
  const firstBrace = (() => {
    const i1 = clean.indexOf('{')
    const i2 = clean.indexOf('[')
    if (i1 === -1 && i2 === -1) return -1
    if (i1 === -1) return i2
    if (i2 === -1) return i1
    return Math.min(i1, i2)
  })()

  if (firstBrace >= 0) {
    const openChar = clean[firstBrace]
    const closeChar = openChar === '{' ? '}' : ']'
    let depth = 0
    for (let i = firstBrace; i < clean.length; i++) {
      if (clean[i] === openChar) depth++
      else if (clean[i] === closeChar) {
        depth--
        if (depth === 0) {
          const candidate = clean.slice(firstBrace, i + 1)
          try {
            return JSON.parse(candidate)
          } catch (e) {
            break
          }
        }
      }
    }
  }

  const objectRegex = /\{[\s\S]*?\}/g
  let m
  while ((m = objectRegex.exec(clean)) !== null) {
    try {
      return JSON.parse(m[0])
    } catch (e) {}
  }

  const arrayRegex = /\[[\s\S]*?\]/g
  while ((m = arrayRegex.exec(clean)) !== null) {
    try {
      return JSON.parse(m[0])
    } catch (e) {}
  }

  return null
}

/** UI 层的场景结构 */
export interface UiScene {
  id: string | number
  title: string
  plot: string
  duration: number
  aspectRatio: string
  storyboardPrompt: string
  sceneVideoPrompt: string
  visualElements: any[]
  characterIds: any[]
  storyboardCharacterImages: any[]
  firstFramePrompt: string
  lastFramePrompt: string
  [key: string]: any
}

/** UI 层的角色结构 */
export interface UiCharacter {
  id: string
  name: string
  role: string
  description: string
  generationPrompt: string
  prompt: string
  imageUrl: string
  thumbnailUrl: string
  personality: string
  appearance: string
  [key: string]: any
}

/** UI 层的剧情结构 */
export interface UiScriptData {
  title: string
  aspectRatio: string
  totalDuration: number
  scenes: UiScene[]
  characters: UiCharacter[]
  raw: any
}

/** mapToUiScriptData 需要的翻译函数（只用到这几个 key） */
export interface ScriptDataTranslator {
  (key: string, values?: Record<string, any>): string
}

/**
 * 把模型返回的剧情数据映射为 UI 结构。
 *
 * @param data - 模型返回的原始数据
 * @param fallbackAspectRatio - 用户当前选择的画面比例
 * @param t - 翻译函数
 */
export function mapToUiScriptData(
  data: any,
  fallbackAspectRatio: string,
  t: ScriptDataTranslator
): UiScriptData {
  const scenes: UiScene[] = Array.isArray(data?.scenes)
    ? data.scenes.map((s: any, idx: number) => ({
        id: s.id ?? idx + 1,
        title: s.title ?? t('scriptTitleDefault', { index: idx + 1 }),
        plot: s.description ?? s.plot ?? s.plotText ?? '',
        duration: Number(s.duration ?? s.seconds ?? 5),
        aspectRatio: s.aspectRatio ?? data?.aspectRatio ?? fallbackAspectRatio,
        userImageUrl: s.userImageUrl,
        referenceImage: s.referenceImage,
        storyboardPrompt: s.storyboardPrompt ?? '',
        sceneVideoPrompt: s.sceneVideoPrompt ?? '',
        visualElements: Array.isArray(s.visualElements)
          ? s.visualElements
          : Array.isArray(s.visuals)
            ? s.visuals
            : [],
        characterIds: Array.isArray(s.characterIds) ? s.characterIds : [],
        storyboardCharacterImages: Array.isArray(s.storyboardCharacterImages)
          ? s.storyboardCharacterImages
          : [],
        firstFramePrompt: s.firstFramePrompt ?? s.first_framePrompt ?? '',
        lastFramePrompt: s.lastFramePrompt ?? s.last_framePrompt ?? '',
      }))
    : []

  const characters: UiCharacter[] = Array.isArray(data?.characters)
    ? data.characters.map((c: any) => {
        const inferredPrompt =
          c.generationPrompt ??
          c.prompt ??
          c.generation_prompt ??
          (c.description
            ? `realistic portrait, mid-shot, soft key light, ${c.description}`
            : `realistic portrait, mid-shot, soft key light, ${c.name ?? 'character'}`)
        return {
          id: c.id ?? String(c.name ?? `char_${Math.random().toString(36).slice(2, 8)}`),
          name: c.name ?? c.id ?? t('characterTitle'),
          role: c.role ?? c.roleLabel ?? 'protagonist',
          description: c.description ?? c.desc ?? c.summary ?? '',
          // 同时提供 generationPrompt 与 prompt 别名，编辑器与生成器都能取到
          userImageUrl: c.userImageUrl,
          referenceImage: c.referenceImage,
          generationPrompt: inferredPrompt,
          prompt: inferredPrompt,
          imageUrl: c.imageUrl ?? c.image_url ?? '',
          thumbnailUrl: c.thumbnailUrl ?? c.thumbnail_url ?? '',
          personality: c.personality ?? '',
          appearance: c.appearance ?? '',
        }
      })
    : []

  const title = data?.title ?? data?.summary ?? ''
  const aspect = data?.aspectRatio ?? fallbackAspectRatio
  const totalDuration = scenes.reduce((sum: number, s: any) => sum + (Number(s.duration) || 0), 0)

  return {
    title,
    aspectRatio: aspect,
    totalDuration,
    scenes,
    characters,
    raw: data,
  }
}

/**
 * 从模型响应中提取可用的剧情数据。
 *
 * 优先尝试 `output` 字段的宽松解析，其次 `data`，最后退回整个响应体。
 */
export function extractScriptPayload(scriptResult: any): any {
  if (scriptResult?.output && typeof scriptResult.output === 'string') {
    const parsed = tryParsePossiblyMalformedJson(scriptResult.output)
    return parsed !== null ? parsed : (scriptResult.raw ?? scriptResult.output)
  }
  if (scriptResult?.data) {
    return scriptResult.data
  }
  return scriptResult
}
