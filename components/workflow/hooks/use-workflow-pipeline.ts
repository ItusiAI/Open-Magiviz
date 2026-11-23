"use client"

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'

import type {
  GenerateCharacterParams,
  GenerateSceneVideoParams,
  GenerateStoryboardParams,
} from './use-workflow-generators'

/**
 * 工作流流水线的依赖。
 */
export interface WorkflowPipelineDeps {
  /** 取消控制器 */
  abortControllerRef: React.MutableRefObject<AbortController | null>
  /** 当前编辑会话的版本 ID */
  currentEditVersionId: React.MutableRefObject<string | null>
  /** 画面比例 */
  aspectRatio: string

  /** 生成单个主角 */
  generateCharacterForSingle: (params: GenerateCharacterParams) => Promise<any>
  /** 生成单个分镜图 */
  generateStoryboardForScene: (params: GenerateStoryboardParams) => Promise<any>
  /** 生成单个剧情视频 */
  generateSceneVideoForScene: (params: GenerateSceneVideoParams) => Promise<any>

  /** 合成完整视频 */
  composeSceneVideosWithFAL: (
    sceneVideosToCompose: any[],
    scriptDataForCompose?: any,
    abortSignal?: AbortSignal,
    projectId?: string,
    versionId?: string,
    versionGroupId?: string
  ) => Promise<any | null>

  /** 合并主角生成结果 */
  mergeCharactersFromResults: (allChars: any[], results: any[], consolePrefix: string) => any[]

  /** 等待工作流恢复（暂停时挂起） */
  waitForWorkflowResume: () => Promise<void>

  /** 设置工作流步骤 */
  setWorkflowStep: (step: 'idle' | 'script' | 'character' | 'storyboard' | 'scenes' | 'video') => void
  /** 设置加载态 */
  setWorkflowLoading: (loading: boolean) => void
}

/** 单个主角的生成结果 */
export interface CharacterGenerationResult {
  characterId: string | number
  imageUrl: string
  requestId: string | null
  raw: any
  error?: string
}

/**
 * 工作流流水线 hook。
 *
 * 把「主角 → 分镜图 → 剧情视频 → 完整视频」四段生成逻辑抽成阶段函数，
 * 供首次生成、重新生成、编辑后自动重生成、恢复继续四条流程共用。
 *
 * 各流程的差异只体现在：
 * - 传哪个 scenes 数组
 * - 是否跳过已有产物
 * - 日志前缀
 */
export function useWorkflowPipeline(deps: WorkflowPipelineDeps) {
  const t = useTranslations('operate')

  const {
    abortControllerRef,
    currentEditVersionId,
    aspectRatio,
    generateCharacterForSingle,
    generateStoryboardForScene,
    generateSceneVideoForScene,
    composeSceneVideosWithFAL,
    mergeCharactersFromResults,
    waitForWorkflowResume,
    setWorkflowStep,
    setWorkflowLoading,
  } = deps

  /**
   * 生成全部主角。
   *
   * @param characters - 角色数组（为空时用默认主角兜底）
   * @param options.consolePrefix - 日志前缀
   * @param options.versionGroupId - 版本组 ID
   * @param options.fallbackTitle - 默认主角提示词里使用的标题
   */
  const runCharacterStage = useCallback(
    async (
      characters: any[],
      options: { consolePrefix: string; versionGroupId?: string; fallbackTitle?: string; skipCompleted?: boolean }
    ): Promise<any[]> => {
      const { consolePrefix, versionGroupId } = options

      setWorkflowStep('character')
      setWorkflowLoading(true)

      // 创建 AbortController 用于暂停
      abortControllerRef.current = new AbortController()

      const allChars =
        Array.isArray(characters) && characters.length > 0
          ? characters
          : [
              {
                id: 'char_default',
                name: t('protagonist'),
                generationPrompt: `realistic portrait, mid-shot, soft key light, ${
                  options.fallbackTitle || 'protagonist'
                }`,
              },
            ]

      const pending = options.skipCompleted ? allChars.filter(c => !c.imageUrl) : allChars
      const promises = pending.map((c: any) =>
        generateCharacterForSingle({
          character: c,
          allCharactersSnapshot: allChars,
          consolePrefix,
          versionId: currentEditVersionId.current || undefined,
          versionGroupId,
        })
      )

      const results: CharacterGenerationResult[] = await Promise.all(promises)
      const finalCharacterData = mergeCharactersFromResults(allChars, results, consolePrefix)

      setWorkflowLoading(false)

      // 检查是否暂停
      await waitForWorkflowResume()

      return finalCharacterData
    },
    [
      abortControllerRef,
      currentEditVersionId,
      generateCharacterForSingle,
      mergeCharactersFromResults,
      setWorkflowLoading,
      setWorkflowStep,
      t,
      waitForWorkflowResume,
    ]
  )

  /**
   * 按场景筛选需要传给分镜图生成器的角色图片。
   */
  const buildCharacterImages = useCallback((scene: any, characterData: any[]) => {
    const sceneCharacterIds =
      scene.characterIds && scene.characterIds.length > 0 ? scene.characterIds : []

    // 只筛选出场景中实际出现的角色，如果没有指定角色则不传递任何主角
    const relevantCharacters =
      sceneCharacterIds.length > 0
        ? characterData.filter((char: any) => sceneCharacterIds.includes(char.id))
        : []

    return relevantCharacters.map((char: any) => ({
      characterId: char.id,
      imageUrl: char.imageUrl,
      imagePrompt: char.generationPrompt || char.prompt || char.description || '',
    }))
  }, [])

  /**
   * 生成全部分镜图。
   *
   * @param scenes - 场景数组
   * @param options.characterData - 用于筛选角色图片的主角数据
   * @param options.consolePrefix - 日志前缀
   * @param options.versionGroupId - 版本组 ID
   * @param options.aspectRatio - 画面比例（缺省用全局值）
   * @param options.existingResults - 已有的分镜图结果（恢复流程用）
   * @param options.shouldSkipExisting - 判断某一项是否已有产物、无需重新生成
   * @param options.sceneIndices - 只处理这些索引的场景（编辑后局部重生成用）；缺省处理全部
   * @param options.sceneOverrides - 按索引覆盖场景对象（编辑 prompt 后用）
   * @param options.regenerateFrameType - 只重新生成指定的帧
   * @param options.waitForResume - 生成后是否等待工作流恢复；调用方自行等待时可关掉
   */
  const runStoryboardStage = useCallback(
    async (
      scenes: any[],
      options: {
        characterData: any[]
        consolePrefix: string
        versionGroupId?: string
        aspectRatio?: string
        existingResults?: any[]
        shouldSkipExisting?: (existing: any, index: number) => boolean
        sceneIndices?: number[]
        sceneOverrides?: Record<number, any>
        regenerateFrameType?: 'first' | 'last'
        resumeMissingFrames?: boolean
        waitForResume?: boolean
      }
    ): Promise<any[]> => {
      const { characterData, consolePrefix, versionGroupId } = options
      const ratio = options.aspectRatio || aspectRatio
      const {
        existingResults,
        shouldSkipExisting,
        sceneIndices,
        sceneOverrides,
        regenerateFrameType,
        waitForResume = !sceneIndices,
      } = options

      // 只处理指定索引的场景；缺省处理全部
      const targets = sceneIndices
        ? sceneIndices.map((index) => ({ scene: scenes[index], index }))
        : scenes.map((scene, index) => ({ scene, index }))

      setWorkflowStep('storyboard')
      setWorkflowLoading(true)

      // 创建 AbortController 用于暂停
      abortControllerRef.current = new AbortController()

      const promises = targets.map(async ({ scene, index }: { scene: any; index: number }) => {
        // 已有产物且调用方要求跳过时，直接复用
        const existing = existingResults?.[index]
        if (existing && shouldSkipExisting && shouldSkipExisting(existing, index)) {
          console.log(`${consolePrefix} 分镜图 ${index + 1} 已存在，跳过`)
          return existing
        }

        const characterImages = buildCharacterImages(scene, characterData)
        const effectiveScene = sceneOverrides?.[index] ?? scene

        let missingFrame: 'first' | 'last' | undefined
        if (options.resumeMissingFrames && existing) {
          if (existing.firstFrameUrl && !existing.lastFrameUrl) missingFrame = 'last'
          if (existing.lastFrameUrl && !existing.firstFrameUrl) missingFrame = 'first'
        }
        const generated = await generateStoryboardForScene({
          localRetry: !!sceneIndices,
          scene: effectiveScene,
          sceneIndex: index,
          aspectRatio: ratio,
          characterImages,
          consolePrefix,
          versionId: currentEditVersionId.current || undefined,
          versionGroupId,
          itemId: effectiveScene.id,
          regenerateFrameType: missingFrame ?? regenerateFrameType,
        })
        if (!missingFrame) return generated
        if (!generated?.url || generated.error) {
          return { ...existing, error: generated?.error || t('storyboardGenerationFailed') }
        }
        const merged = { ...existing, ...generated, [`${missingFrame}FrameUrl`]: generated.url }
        return { ...merged, url: merged.firstFrameUrl, imageUrl: merged.firstFrameUrl, error: undefined }
      })

      // 等待所有分镜图处理完成（错误不会中断流程）
      const results = await Promise.all(promises)

      // 按原始场景索引回填，便于调用方与已有结果合并
      const indexedResults: any[] = scenes.map(() => undefined)
      targets.forEach(({ index }: { index: number }, i: number) => {
        indexedResults[index] = results[i]
      })

      setWorkflowLoading(false)

      // 检查是否暂停
      if (waitForResume) {
        await waitForWorkflowResume()
      }

      return indexedResults
    },
    [
      abortControllerRef,
      aspectRatio,
      buildCharacterImages,
      currentEditVersionId,
      generateStoryboardForScene,
      setWorkflowLoading,
      setWorkflowStep,
      t,
      waitForWorkflowResume,
    ]
  )

  /**
   * 生成全部剧情视频。
   *
   * @param scenes - 场景数组
   * @param options.storyboardResults - 对应的分镜图结果
   * @param options.consolePrefix - 日志前缀
   * @param options.versionGroupId - 版本组 ID
   * @param options.aspectRatio - 画面比例（缺省用全局值）
   * @param options.existingResults - 已有的剧情视频结果（恢复流程用）
   * @param options.shouldSkipExisting - 判断某一项是否已有产物、无需重新生成
   * @param options.sceneIndices - 只处理这些索引的场景（编辑后局部重生成用）；缺省处理全部
   * @param options.sceneOverrides - 按索引覆盖场景对象（编辑 prompt 后用）
   * @param options.waitForResume - 生成后是否等待工作流恢复；调用方自行等待时可关掉
   */
  const runSceneVideoStage = useCallback(
    async (
      scenes: any[],
      options: {
        storyboardResults: any[]
        consolePrefix: string
        versionGroupId?: string
        aspectRatio?: string
        existingResults?: any[]
        shouldSkipExisting?: (existing: any, index: number) => boolean
        sceneIndices?: number[]
        sceneOverrides?: Record<number, any>
        waitForResume?: boolean
      }
    ): Promise<any[]> => {
      const { storyboardResults, consolePrefix, versionGroupId } = options
      const ratio = options.aspectRatio || aspectRatio
      const {
        existingResults,
        shouldSkipExisting,
        sceneIndices,
        sceneOverrides,
        waitForResume = !sceneIndices,
      } = options

      // 只处理指定索引的场景；缺省处理全部
      const targets = sceneIndices
        ? sceneIndices.map((index) => ({ scene: scenes[index], index }))
        : scenes.map((scene, index) => ({ scene, index }))

      setWorkflowStep('scenes')
      setWorkflowLoading(true)

      // 创建 AbortController 用于暂停
      abortControllerRef.current = new AbortController()

      const promises = targets.map(async ({ scene, index }: { scene: any; index: number }) => {
        // 已有产物且调用方要求跳过时，直接复用
        const existing = existingResults?.[index]
        if (existing && shouldSkipExisting && shouldSkipExisting(existing, index)) {
          console.log(`${consolePrefix} 剧情视频 ${index + 1} 已存在，跳过`)
          return existing
        }

        const storyboardImage = storyboardResults[index]
        const effectiveScene = sceneOverrides?.[index] ?? scene

        return await generateSceneVideoForScene({
          localRetry: !!sceneIndices,
          scene: effectiveScene,
          sceneIndex: index,
          storyboardImage,
          aspectRatio: ratio,
          consolePrefix,
          versionId: currentEditVersionId.current || undefined,
          versionGroupId,
        })
      })

      const results = await Promise.all(promises)

      // 按原始场景索引回填，便于调用方与已有结果合并
      const indexedResults: any[] = scenes.map(() => undefined)
      targets.forEach(({ index }: { index: number }, i: number) => {
        indexedResults[index] = results[i]
      })

      setWorkflowLoading(false)

      // 检查是否暂停
      if (waitForResume) {
        await waitForWorkflowResume()
      }

      return indexedResults
    },
    [
      abortControllerRef,
      aspectRatio,
      currentEditVersionId,
      generateSceneVideoForScene,
      setWorkflowLoading,
      setWorkflowStep,
      waitForWorkflowResume,
    ]
  )

  /**
   * 合成完整视频（工作流第 5 步）。
   *
   * 统一封装「切到 video 步骤 → 建 AbortController → 调用合成 → 收尾」这套样板，
   * 供所有需要产出最终视频的流程复用。
   *
   * @param sceneVideos - 要合成的剧情视频数组
   * @param options.script - 剧情数据（用于合成的提示词上下文）
   * @param options.projectId - 项目 ID
   * @param options.versionId - 版本 ID
   * @param options.versionGroupId - 版本组 ID
   * @param options.useAbortSignal - 是否传入取消信号（缺省 true）
   * @param options.setStep - 是否由本阶段切换到 video 步骤（缺省 true）
   */
  const runVideoComposeStage = useCallback(
    async (
      sceneVideos: any[],
      options: {
        script?: any
        projectId?: string
        versionId?: string
        versionGroupId?: string
        useAbortSignal?: boolean
        setStep?: boolean
      }
    ): Promise<any | null> => {
      if (options.setStep !== false) {
        setWorkflowStep('video')
      }
      setWorkflowLoading(true)
      abortControllerRef.current = new AbortController()
      const signal = options.useAbortSignal === false ? undefined : abortControllerRef.current.signal

      try {
        return await composeSceneVideosWithFAL(
          sceneVideos, options.script, signal, options.projectId, options.versionId, options.versionGroupId
        )
      } finally {
        setWorkflowLoading(false)
      }
    },
    [abortControllerRef, composeSceneVideosWithFAL, setWorkflowLoading, setWorkflowStep]
  )

  return {
    runCharacterStage,
    runStoryboardStage,
    runSceneVideoStage,
    runVideoComposeStage,
    buildCharacterImages,
  }
}
