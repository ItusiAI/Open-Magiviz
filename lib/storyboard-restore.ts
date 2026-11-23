/**
 * 分镜图数据恢复：把数据库里的 storyboardData 归一化成工作流内部使用的结构。
 *
 * 为什么需要单独一层：
 * 数据库里存的分镜图有三种历史格式，恢复时必须都能读出来，否则界面会显示
 * 「一张分镜图都没有」，进而把已完成的项目误判成「还没生成」，重复生成并重复扣积分。
 *
 * 1. 普通模式（当前主流）：
 *    [{ id: 1, sceneId: 1, imageUrl: '...', plot: '...' }, ...]
 *    —— sceneId 是纯数字的场景 id，一个元素对应一个场景。
 *
 * 2. 首尾帧模式：
 *    [{ id: '1_first', sceneId: 'scene_1', baseSceneIndex: 0, frameType: 'first', imageUrl: '...' }, ...]
 *    —— 一个场景拆成 first / last 两条记录。
 *
 * 3. 早期版本：单条记录里直接带 firstFrameUrl / lastFrameUrl。
 *
 * 归一化后的结构（按场景下标对齐）：
 *    { id, sceneId, sceneIndex, url, imageUrl, firstFrameUrl, lastFrameUrl, plot, ... }
 */

/** 归一化后的单个分镜图 */
export interface RestoredStoryboard {
  id: string
  sceneId: string | number
  /** 对应的场景下标（0 基），与 scriptData.scenes 的顺序一致 */
  sceneIndex: number
  /** 主图地址（普通模式即该场景的分镜图；首尾帧模式下为首帧） */
  url: string
  /** 主图地址，保留字段名以兼容按 imageUrl 判空的旧逻辑 */
  imageUrl: string
  firstFrameUrl: string
  lastFrameUrl: string
  firstFramePrompt: string
  lastFramePrompt: string
  plot: string
  prompt?: string
}

/** 从 sceneId / id 中解析出 1 起的场景序号 */
function parseSceneNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null

  const text = String(value).trim()
  if (!text) return null

  // scene_3 / scene_3_first
  const sceneMatch = text.match(/scene_(\d+)/)
  if (sceneMatch) return Number(sceneMatch[1])

  // 纯数字：1 / '1' / '1_first'
  const numMatch = text.match(/^(\d+)/)
  if (numMatch) return Number(numMatch[1])

  return null
}

/** 判断这一条记录代表首帧、尾帧还是普通模式下的单张图 */
function resolveFrameRole(item: any): 'first' | 'last' | 'main' {
  const id = String(item?.id ?? '')
  if (id.endsWith('_first') || item?.frameType === 'first') return 'first'
  if (id.endsWith('_last') || item?.frameType === 'last') return 'last'
  return 'main'
}

/**
 * 把数据库中的 storyboardData 归一化成按场景下标对齐的分镜图数组。
 *
 * @param rawData 数据库中的 storyboardData
 * @returns 按场景顺序排列的分镜图数组；无法解析出场景的记录会被跳过
 */
export function restoreStoryboards(rawData: any): RestoredStoryboard[] {
  if (!Array.isArray(rawData) || rawData.length === 0) return []

  // 先按场景序号聚合，再排序输出，避免数据库里记录顺序与场景顺序不一致
  const byScene = new Map<number, RestoredStoryboard & { hasFrameRecord: boolean }>()

  rawData.forEach((item: any, position: number) => {
    if (!item || typeof item !== 'object') return

    // 场景序号（1 基）：baseSceneIndex 是 0 基，其余都是 1 基
    let sceneNumber: number | null = null
    if (item.baseSceneIndex !== undefined && item.baseSceneIndex !== null) {
      sceneNumber = Number(item.baseSceneIndex) + 1
    } else {
      sceneNumber =
        parseSceneNumber(item.sceneId) ??
        parseSceneNumber(item.id) ??
        // 兜底：按记录在数组中的位置当作场景序号
        position + 1
    }
    if (!sceneNumber || !Number.isFinite(sceneNumber) || sceneNumber < 1) return

    const sceneIndex = sceneNumber - 1
    const role = resolveFrameRole(item)
    const image = item.imageUrl || item.url || ''
    const firstFrameUrl = item.firstFrameUrl || ''
    const lastFrameUrl = item.lastFrameUrl || ''

    let entry = byScene.get(sceneIndex)
    if (!entry) {
      entry = {
        id: `storyboard_${sceneIndex + 1}`,
        sceneId: item.sceneId ?? sceneNumber,
        sceneIndex,
        url: '',
        imageUrl: '',
        firstFrameUrl: '',
        lastFrameUrl: '',
        firstFramePrompt: item.firstFramePrompt || item.first_framePrompt || '',
        lastFramePrompt: item.lastFramePrompt || item.last_framePrompt || '',
        plot: item.plot || item.description || '',
        prompt: item.prompt || item.storyboardPrompt,
        hasFrameRecord: false,
      }
      byScene.set(sceneIndex, entry)
    }

    if (role === 'first') {
      entry.firstFrameUrl = image
      entry.hasFrameRecord = true
    } else if (role === 'last') {
      entry.lastFrameUrl = image
      entry.hasFrameRecord = true
    } else {
      // 普通模式：imageUrl / url 就是该场景的分镜图
      entry.url = image
      entry.imageUrl = image
      // 早期版本：单条记录里直接带首尾帧
      if (firstFrameUrl) entry.firstFrameUrl = firstFrameUrl
      if (lastFrameUrl) entry.lastFrameUrl = lastFrameUrl
      if (!entry.plot) entry.plot = item.plot || item.description || ''
    }

  })

  return Array.from(byScene.values())
    .sort((a, b) => a.sceneIndex - b.sceneIndex)
    .map(({ hasFrameRecord, ...rest }) => {
      // 等首尾帧全部归并后选择主图，兼容尾帧先到和单行旧格式。
      const url = hasFrameRecord || rest.firstFrameUrl || rest.lastFrameUrl
        ? rest.firstFrameUrl || rest.lastFrameUrl || rest.url : rest.url
      return { ...rest, url, imageUrl: url }
    })
}
