"use client"

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'

import type { WorkflowTaskType } from './use-pusher-tasks'
import { MEDIA_COMPATIBLE_MODELS } from '../workflow-constants'

/**
 * 生成器所需的依赖。
 *
 * 这些依赖由根组件持有并传入，hook 本身不持有工作流状态，
 * 便于在根组件里统一管理状态与副作用。
 */
export interface WorkflowGeneratorDeps {
  /** 当前项目 ID（ref 形式，避免异步闭包读到旧值） */
  currentProjectIdRef: React.MutableRefObject<string | null>
  /** 当前版本组 ID */
  versionGroupIdRef: React.MutableRefObject<string | null>
  /** 当前编辑会话的版本 ID */
  currentEditVersionId: React.MutableRefObject<string | null>
  /** 取消控制器 */
  abortControllerRef: React.MutableRefObject<AbortController | null>
  /** 工作流暂停标记 */
  workflowPausedRef: React.MutableRefObject<boolean>
  /** 工作流中断标记 */
  workflowInterruptedRef: React.MutableRefObject<boolean>

  /** 等待 Pusher 推送结果 */
  waitForGenerationResult: (params: {
    taskId: string
    type: WorkflowTaskType
    timeoutMs?: number
  }) => Promise<any>

  /** 更新主角数组 */
  setCharacterData: React.Dispatch<React.SetStateAction<any[]>>
  /** 更新分镜图数组 */
  setStoryboardImages: React.Dispatch<React.SetStateAction<any[]>>
  /** 更新剧情视频数组 */
  setSceneVideos: React.Dispatch<React.SetStateAction<any[]>>
  /** 设置工作流暂停 */
  setWorkflowPaused: React.Dispatch<React.SetStateAction<boolean>>
  /** 设置当前积分 */
  setCurrentPoints: React.Dispatch<React.SetStateAction<number | null>>
  /** 设置购买弹窗类型 */
  setPurchaseDialogType: React.Dispatch<React.SetStateAction<'points' | 'subscription'>>
  /** 显示购买弹窗 */
  setShowPurchaseDialog: React.Dispatch<React.SetStateAction<boolean>>

  /** 生成模式（影响首尾帧请求体） */
  generationMode: string
  /** 视频风格 */
  videoStyle: string
  /** 视频模型 */
  videoModel: string
  /** 已上传的视频 URL */
  videoUrls: string[]
  /** 已上传的音频 URL */
  audioUrls: string[]
}

/** 生成单个主角的入参 */
export interface GenerateCharacterParams {
  localRetry?: boolean
  character: any
  allCharactersSnapshot: any[]
  consolePrefix: string
  versionId?: string
  versionGroupId?: string
  itemId?: string
}

/** 生成单个分镜图的入参 */
export interface GenerateStoryboardParams {
  localRetry?: boolean
  scene: any
  sceneIndex: number
  aspectRatio: string
  characterImages: any[]
  consolePrefix: string
  versionId?: string
  versionGroupId?: string
  itemId?: string
  /** 只重新生成单个帧 */
  regenerateFrameType?: 'first' | 'last'
}

/** 生成单个剧情视频的入参 */
export interface GenerateSceneVideoParams {
  localRetry?: boolean
  scene: any
  sceneIndex: number
  storyboardImage: any
  aspectRatio: string
  consolePrefix: string
  versionId?: string
  versionGroupId?: string
}

/**
 * 工作流产物生成 hook。
 *
 * 封装「生成单个主角 / 分镜图 / 剧情视频」三类请求，
 * 统一处理：积分不足中断、Pusher 等待、失败回写与实时状态更新。
 */
export function useWorkflowGenerators(deps: WorkflowGeneratorDeps) {
  const t = useTranslations('operate')

  const {
    currentProjectIdRef,
    versionGroupIdRef,
    currentEditVersionId,
    abortControllerRef,
    workflowPausedRef,
    workflowInterruptedRef,
    waitForGenerationResult,
    setCharacterData,
    setStoryboardImages,
    setSceneVideos,
    setWorkflowPaused,
    setCurrentPoints,
    setPurchaseDialogType,
    setShowPurchaseDialog,
    generationMode,
    videoStyle,
    videoModel,
    videoUrls,
    audioUrls,
  } = deps

  /** 积分不足时中断工作流并弹出购买弹窗 */
  const handleInsufficientPoints = (currentPoints: number, localRetry?: boolean) => {
    setCurrentPoints(currentPoints || 0)
    setPurchaseDialogType('points')
    setShowPurchaseDialog(true)

    if (localRetry) throw new Error(t('pointsInsufficientDesc', { points: currentPoints }))

    // 立即暂停工作流
    workflowPausedRef.current = true
    setWorkflowPaused(true)
    workflowInterruptedRef.current = true
  }

  /** 判断错误是否为积分不足 */
  const isPointsInsufficient = (errorData: any, errorText?: string) => {
    return (
      errorData?.code === 'INSUFFICIENT_POINTS' ||
      (errorData?.error && errorData.error.includes('积分不足'))
    ) && errorText !== undefined
  }

  // ========== 生成单个主角 ==========
  const requestCharacter = useCallback(
    async (params: GenerateCharacterParams) => {
      const { character: c, allCharactersSnapshot: allChars, consolePrefix, itemId } = params
      const versionGroupId = params.versionGroupId || versionGroupIdRef.current

      const promptText = c.generationPrompt || `portrait of ${c.id || 'character'}`
      const payload = {
        prompt: String(promptText || '').trim(),
        projectId: currentProjectIdRef.current || undefined,
        versionId: params.versionId || currentEditVersionId.current || undefined,
        versionGroupId: versionGroupId || undefined,
        itemId: itemId || c.id,
        // 图生图：用户上传的角色图作为参考图（如果有）
        referenceImage:
          typeof c.userImageUrl === 'string' && c.userImageUrl.trim().length > 0
            ? c.userImageUrl
            : typeof c.referenceImage === 'string' && c.referenceImage.trim().length > 0
              ? c.referenceImage
              : undefined,
      }

      console.log(`${consolePrefix} sending character generation payload:`, payload)

      const characterResponse = await fetch('/api/ai/kie/generate-character-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: abortControllerRef.current?.signal,
      })

      /** 把错误写入角色状态 */
      const applyCharacterError = (errorMessage: string) => {
        setCharacterData((prev: any[]) => {
          const newItems = prev.length > 0 ? [...prev] : [...allChars]
          const idx = newItems.findIndex((item: any) => item.id === c.id)
          if (idx >= 0) {
            newItems[idx] = { ...newItems[idx], generationError: errorMessage }
          }
          return newItems
        })
      }

      // 处理非 OK 响应
      if (!characterResponse.ok) {
        let errorData: any = {}
        let errorText = ''
        try {
          errorText = await characterResponse.text()
          errorData = errorText ? JSON.parse(errorText) : {}
        } catch (e) {
          errorData = { error: errorText || `HTTP ${characterResponse.status}` }
        }

        if (isPointsInsufficient(errorData, errorText)) {
          const errorMessage = t('pointsInsufficientDesc', { points: errorData.currentPoints || 0 })
          handleInsufficientPoints(errorData.currentPoints || 0, params.localRetry)
          applyCharacterError(errorMessage)
          return {
            characterId: c.id,
            imageUrl: '',
            requestId: null,
            raw: null,
            error: errorMessage,
            code: 'INSUFFICIENT_POINTS',
          }
        }

        // 积分不足是可预期的业务错误，不打印 error 级别日志
        if (errorData.code === 'INSUFFICIENT_POINTS' || (errorData.error && errorData.error.includes('积分不足'))) {
          console.warn(`${consolePrefix} 积分不足，跳过生成主角`)
        } else {
          console.error(`${consolePrefix} character generation failed:`, characterResponse.status, errorData)
        }

        const errorMessage = errorData.error || t('characterGenerationFailed') + ` (status ${characterResponse.status})`
        applyCharacterError(errorMessage)
        return {
          characterId: c.id,
          imageUrl: '',
          requestId: null,
          raw: null,
          error: errorMessage,
        }
      }

      const characterResult = await characterResponse.json().catch((e) => {
        console.error(`${consolePrefix} failed to parse JSON from character generation response`, e)
        const errorMessage = t('parseCharacterResponseFailed')
        applyCharacterError(errorMessage)
        return {
          characterId: c.id,
          imageUrl: '',
          requestId: null,
          raw: null,
          error: errorMessage,
        }
      })

      // 如果 characterResult 是错误结果（有 error 字段），直接返回
      if (characterResult && characterResult.error) {
        if (characterResult.code === 'INSUFFICIENT_POINTS' || characterResult.error.includes('积分不足')) {
          handleInsufficientPoints(characterResult.currentPoints || 0, params.localRetry)
        }
        return characterResult
      }

      try {
        console.log(`${consolePrefix} single character generation - raw response:`, JSON.stringify(characterResult, null, 2))
      } catch (e) {
        console.log(`${consolePrefix} single character generation - raw response (non-serializable):`, characterResult)
      }

      let imageUrl = ''

      // ========== Pusher 模式处理 ==========
      if (characterResult.requestId && (!characterResult.images || characterResult.images?.length === 0)) {
        console.log(`${consolePrefix} single character - 使用 Pusher 模式:`, {
          requestId: characterResult.requestId,
        })

        try {
          const pusherData = await waitForGenerationResult({
            taskId: characterResult.requestId,
            type: 'character',
            timeoutMs: 900000,
          })

          if (pusherData?.error) {
            const errorMessage = pusherData.error
            applyCharacterError(errorMessage)
            return {
              characterId: c.id,
              imageUrl: '',
              requestId: characterResult.requestId || characterResult.request_id || null,
              raw: characterResult,
              error: errorMessage,
            }
          }

          imageUrl = pusherData?.imageUrl || pusherData?.resultUrls?.[0] || ''
          console.log(`${consolePrefix} single character - Pusher 完成:`, imageUrl)
        } catch (pusherError) {
          console.error(`${consolePrefix} single character - Pusher 失败:`, pusherError)
          const errorMessage = pusherError instanceof Error ? pusherError.message : t('generationFailed')
          // 超时不显示错误，任务可能还在后台处理
          if (errorMessage.includes('等待生成结果超时')) {
            return {
              characterId: c.id,
              imageUrl: '',
              requestId: characterResult.requestId || characterResult.request_id || null,
              raw: characterResult,
              error: undefined,
            }
          }
          applyCharacterError(errorMessage)
          return {
            characterId: c.id,
            imageUrl: '',
            requestId: characterResult.requestId || characterResult.request_id || null,
            raw: characterResult,
            error: errorMessage,
          }
        }
      } else {
        // 轮询模式（回退）
        imageUrl =
          characterResult.images?.[0]?.url ||
          characterResult.imageUrl ||
          characterResult.images?.[0] ||
          ''
      }

      const pushed = {
        characterId: c.id,
        imageUrl,
        requestId: characterResult.requestId || characterResult.request_id || null,
        raw: characterResult,
      }

      // ========== 实时更新：每成功生成一个主角就立即更新状态 ==========
      if (imageUrl && String(imageUrl).trim() !== '') {
        setCharacterData((prev: any[]) => {
          const newItems = prev.length > 0 ? [...prev] : [...allChars]
          const idx = newItems.findIndex((item: any) => item.id === c.id)
          if (idx >= 0) {
            newItems[idx] = {
              ...newItems[idx],
              imageUrl,
              thumbnailUrl: imageUrl,
              generationError: undefined,
            }
          }
          return newItems
        })
        console.log(`${consolePrefix} 主角 ${c.id} 生成成功，已实时更新显示`)
      }

      return pushed
    },
    [
      t,
      abortControllerRef,
      currentEditVersionId,
      currentProjectIdRef,
      versionGroupIdRef,
      waitForGenerationResult,
      setCharacterData,
      setCurrentPoints,
      setPurchaseDialogType,
      setShowPurchaseDialog,
      setWorkflowPaused,
      workflowInterruptedRef,
      workflowPausedRef,
    ]
  )

  // ========== 生成单个分镜图 ==========
  const generateStoryboardForScene = useCallback(
    async (params: GenerateStoryboardParams): Promise<any> => {
      const { scene, sceneIndex, aspectRatio, characterImages, consolePrefix, itemId, regenerateFrameType } = params
      const versionGroupId = params.versionGroupId || versionGroupIdRef.current

      const basePrompt = scene.storyboardPrompt || scene.plot || scene.description || t('noPlotDescription')
      const logPrefix = `${consolePrefix} 分镜图 ${sceneIndex + 1}`

      // 首尾帧模式：从 scene 中提取首帧和尾帧提示词
      const firstFramePrompt = scene.firstFramePrompt || null
      const lastFramePrompt = scene.lastFramePrompt || null
      const useFirstLastFrame = generationMode === 'first-last-frame' && firstFramePrompt && lastFramePrompt

      console.log(
        `${logPrefix} - request:`,
        {
          storyboardPrompt: basePrompt,
          aspectRatio,
          characterImagesCount: characterImages?.length ?? 0,
          itemId: itemId || scene.id,
          versionGroupId,
          generationMode,
          useFirstLastFrame,
        }
      )

      const requestBody: any = {
        storyboardPrompt: basePrompt,
        aspectRatio,
        characterImages,
        projectId: currentProjectIdRef.current || undefined,
        versionId: params.versionId || currentEditVersionId.current || undefined,
        versionGroupId: versionGroupId || undefined,
        itemId: itemId || scene.id,
        // 图生图：用户上传的场景图作为参考图（如果有），将作为 image_input 的第一张图
        referenceImage:
          typeof scene.userImageUrl === 'string' && scene.userImageUrl.trim().length > 0
            ? scene.userImageUrl
            : typeof scene.referenceImage === 'string' && scene.referenceImage.trim().length > 0
              ? scene.referenceImage
              : undefined,
      }

      if (regenerateFrameType) {
        const prompt = regenerateFrameType === 'first' ? firstFramePrompt : lastFramePrompt
        requestBody.regenerateFrameType = regenerateFrameType
        requestBody[`${regenerateFrameType}FramePrompt`] = prompt || basePrompt
      } else if (useFirstLastFrame) {
        requestBody.firstFramePrompt = firstFramePrompt
        requestBody.lastFramePrompt = lastFramePrompt
      }

      const reportFailure = (error: string, code?: string) => {
        if (params.localRetry) throw new Error(error)
        const item = {
          id: `storyboard_${sceneIndex + 1}`, url: '', sceneId: scene.id, sceneIndex,
          aspectRatio, prompt: basePrompt, generatedAt: new Date().toISOString(), error, code,
        }
        setStoryboardImages(prev => {
          const next = [...prev]
          next[sceneIndex] = item
          return next
        })
        return item
      }

      const storyboardResponse = await fetch('/api/ai/kie/generate-storyboard-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: abortControllerRef.current?.signal,
      })

      const storyboardResult = await storyboardResponse.json().catch(() => null)
      if (!storyboardResponse.ok || storyboardResult?.error || !storyboardResult) {
        if (storyboardResult?.code === 'INSUFFICIENT_POINTS' || storyboardResult?.error?.includes('积分不足')) {
          const points = storyboardResult.currentPoints || 0
          handleInsufficientPoints(points, params.localRetry)
          return reportFailure(t('pointsInsufficientDesc', { points }), 'INSUFFICIENT_POINTS')
        }
        const fallback = storyboardResponse.ok ? t('parseStoryboardResponseFailed')
          : `${t('storyboardGenerationFailed')} (status ${storyboardResponse.status})`
        return reportFailure(storyboardResult?.error || fallback)
      }

      // 同步接口直接返回图片，webhook 接口返回对应帧的任务 ID。
      const images = storyboardResult?.images
      const imageUrl = (image: any): string => {
        const url = typeof image === 'string' ? image : image?.url
        return typeof url === 'string' ? url.trim() : ''
      }
      const resolveImage = async (url: string, taskId?: string): Promise<string> => {
        if (url || !taskId) return url
        const pushed = await waitForGenerationResult({ taskId, type: 'storyboard', timeoutMs: 900000 })
        if (pushed?.error) throw new Error(pushed.error)
        return imageUrl(pushed?.imageUrl) || imageUrl(pushed?.resultUrls?.[0])
      }

      const defaultUrl = imageUrl(images?.default) || imageUrl(images?.[0]) || imageUrl(storyboardResult?.imageUrl)
      const first = imageUrl(images?.firstFrame) || imageUrl(storyboardResult?.firstFrameUrl)
      const last = imageUrl(images?.lastFrame) || imageUrl(storyboardResult?.lastFrameUrl)
      const ids = storyboardResult?.requestIds || []
      const firstTask = ids[0] || storyboardResult?.requestId
      const storyboardItem: any = {
        id: `storyboard_${sceneIndex + 1}`,
        sceneId: scene.id,
        sceneIndex,
        aspectRatio,
        prompt: storyboardResult?.prompt || basePrompt,
        generatedAt: new Date().toISOString(),
      }
      try {
        if (regenerateFrameType) {
          const frameUrl = regenerateFrameType === 'first' ? first : last
          storyboardItem.url = await resolveImage(frameUrl || defaultUrl, firstTask)
          storyboardItem[`${regenerateFrameType}FrameUrl`] = storyboardItem.url
        } else if (useFirstLastFrame || ids.length >= 2 || first || last) {
          const [firstUrl, lastUrl] = await Promise.all([
            resolveImage(first || defaultUrl, firstTask),
            resolveImage(last, ids[1]),
          ])
          if (!firstUrl || !lastUrl) throw new Error(t('storyboardGenerationFailed'))
          Object.assign(storyboardItem, {
            url: firstUrl, firstFrameUrl: firstUrl, lastFrameUrl: lastUrl, firstFramePrompt, lastFramePrompt,
          })
        } else {
          storyboardItem.url = await resolveImage(defaultUrl, firstTask)
        }
        if (!storyboardItem.url) throw new Error(t('storyboardGenerationFailed'))
      } catch (error) {
        return reportFailure(error instanceof Error ? error.message : t('storyboardGenerationFailed'))
      }

      // 调用方会将新帧与原来的另一帧合并后写回。
      if (regenerateFrameType) return storyboardItem

      // ========== 实时更新：每成功生成分镜图就立即更新状态 ==========
      setStoryboardImages((prev: any[]) => {
        const newItems = [...prev]
        newItems[sceneIndex] = { ...storyboardItem, error: undefined }
        return newItems
      })
      console.log(`${logPrefix} 已更新显示`, {
        hasFirstFrame: !!storyboardItem.firstFrameUrl,
        hasLastFrame: !!storyboardItem.lastFrameUrl,
        useFirstLastFrame,
      })

      return storyboardItem
    },
    [
      t,
      abortControllerRef,
      currentEditVersionId,
      currentProjectIdRef,
      generationMode,
      versionGroupIdRef,
      waitForGenerationResult,
      setCurrentPoints,
      setPurchaseDialogType,
      setShowPurchaseDialog,
      setStoryboardImages,
      setWorkflowPaused,
      workflowInterruptedRef,
      workflowPausedRef,
    ]
  )

  // ========== 生成单个剧情视频 ==========
  const requestSceneVideo = useCallback(
    async (params: GenerateSceneVideoParams): Promise<any> => {
      const { scene, sceneIndex, storyboardImage, aspectRatio, consolePrefix } = params
      const versionGroupId = params.versionGroupId || versionGroupIdRef.current

      const basePrompt = scene.sceneVideoPrompt || scene.plot || scene.description || t('noPlotDescription')
      const logPrefix = `${consolePrefix} 剧情视频 ${sceneIndex + 1}`

      const storyboardUrl = storyboardImage?.url
      const lastFrameUrl = storyboardImage?.lastFrameUrl || null
      console.log(`${logPrefix} - storyboardUrl:`, storyboardUrl, '- lastFrameUrl:', lastFrameUrl)

      if (!storyboardUrl && !(MEDIA_COMPATIBLE_MODELS.includes(videoModel) && (videoUrls.length > 0 || audioUrls.length > 0))) {
        const emptyResult = {
          videoUrl: '',
          sceneId: scene.id,
          sceneIndex,
          storyboardImage,
          prompt: basePrompt,
          error: t('missingStoryboard'),
        }
        setSceneVideos((prev: any[]) => {
          const newItems = [...prev]
          newItems[sceneIndex] = emptyResult
          return newItems
        })
        return emptyResult
      }

      // 构建视频生成请求体
      const videoRequestBody: any = {
        imageUrl: storyboardUrl,
        prompt: basePrompt,
        aspectRatio,
        duration: scene.duration,
        videoStyle: videoStyle !== 'auto' ? videoStyle : undefined,
        videoModel: videoModel !== 'auto' ? videoModel : undefined,
        projectId: currentProjectIdRef.current,
        sceneIndex,
        sceneId: scene.id,
        versionId: params.versionId || currentEditVersionId.current || undefined,
        versionGroupId: versionGroupId || undefined,
      }

      // 首尾帧模式：尾帧作为附加参考图
      if (lastFrameUrl) {
        videoRequestBody.additionalImageUrls = [lastFrameUrl]
      }

      // Seedance 2.0 多模态参考
      if (videoUrls.length > 0) {
        videoRequestBody.videoUrls = videoUrls
      }
      if (audioUrls.length > 0) {
        videoRequestBody.audioUrls = audioUrls
      }

      /** 构造错误条目并实时写入 */
      const buildErrorResult = (errorMessage: string, extra?: any) => ({
        ...(extra || {}),
        videoUrl: '',
        sceneId: scene.id,
        sceneIndex,
        storyboardImage,
        prompt: basePrompt,
        error: errorMessage,
      })

      const sceneResponse = await fetch('/api/ai/kie/generate-story-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(videoRequestBody),
        signal: abortControllerRef.current?.signal,
      })

      // 先检查响应状态，再解析 JSON
      if (!sceneResponse.ok) {
        let errorText = ''
        try {
          errorText = await sceneResponse.text()
          const parsedData = errorText ? JSON.parse(errorText) : {}
          const insufficient =
            parsedData.code === 'INSUFFICIENT_POINTS' ||
            (parsedData.error && parsedData.error.includes('积分不足'))
          if (insufficient) {
            console.warn(`${logPrefix} 积分不足，跳过生成`)
          } else {
            console.error(`${logPrefix} API 失败:`, sceneResponse.status, errorText)
          }
        } catch (e) {
          errorText = `HTTP ${sceneResponse.status}`
          console.error(`${logPrefix} API 失败:`, sceneResponse.status)
        }

        let errorData: any = {}
        try {
          errorData = errorText ? JSON.parse(errorText) : {}
        } catch (e) {
          errorData = { error: errorText }
        }

        if (isPointsInsufficient(errorData, errorText)) {
          const errorMessage = t('pointsInsufficientDesc', { points: errorData.currentPoints || 0 })
          handleInsufficientPoints(errorData.currentPoints || 0, params.localRetry)
          const errorResult = {
            ...buildErrorResult(errorMessage),
            code: 'INSUFFICIENT_POINTS',
          }
          setSceneVideos((prev: any[]) => {
            const newItems = [...prev]
            newItems[sceneIndex] = errorResult
            return newItems
          })
          return errorResult
        }

        const errorMessage = errorData.error || t('generationFailed') + ` (status ${sceneResponse.status})`
        const errorResult = buildErrorResult(errorMessage)
        setSceneVideos((prev: any[]) => {
          const newItems = [...prev]
          newItems[sceneIndex] = errorResult
          return newItems
        })
        return errorResult
      }

      const sceneResult = await sceneResponse.json()

      // 返回结果本身带 error 字段
      if (sceneResult && sceneResult.error) {
        if (sceneResult.code === 'INSUFFICIENT_POINTS' || sceneResult.error?.includes('积分不足')) {
          handleInsufficientPoints(sceneResult.currentPoints || 0, params.localRetry)
        }

        const errorResult = {
          ...(sceneResult.data || {}),
          videoUrl: '',
          sceneId: scene.id,
          sceneIndex,
          storyboardImage,
          prompt: sceneResult.data?.prompt || basePrompt,
          error: sceneResult.error,
          code: sceneResult.code,
        }

        setSceneVideos((prev: any[]) => {
          const newItems = [...prev]
          newItems[sceneIndex] = errorResult
          return newItems
        })

        return errorResult
      }

      console.log(
        `${logPrefix} - raw response:`,
        (() => {
          try {
            return JSON.stringify(sceneResult, null, 2)
          } catch {
            return sceneResult
          }
        })()
      )

      // ========== Pusher 模式处理 ==========
      let videoUrl = sceneResult.data?.videoUrl || sceneResult.data?.url

      if (sceneResult.data?.requestId && !videoUrl) {
        console.log(`${logPrefix} 使用 Pusher 模式:`, { requestId: sceneResult.data.requestId })

        try {
          const pusherData = await waitForGenerationResult({
            taskId: sceneResult.data.requestId,
            type: 'video',
            timeoutMs: 900000, // 10分钟超时
          })

          if (pusherData?.error) {
            const errorResult = {
              ...(sceneResult.data || {}),
              videoUrl: '',
              sceneId: scene.id,
              sceneIndex,
              storyboardImage,
              requestId: sceneResult.data.requestId,
              error: pusherData.error,
              prompt: sceneResult.data?.prompt || basePrompt,
            }
            setSceneVideos((prev: any[]) => {
              const newItems = [...prev]
              newItems[sceneIndex] = errorResult
              return newItems
            })
            return errorResult
          }

          videoUrl = pusherData.videoUrl || pusherData.resultUrls?.[0]
          console.log(`${logPrefix} Pusher 结果:`, videoUrl)
        } catch (pusherError) {
          console.error(`${logPrefix} Pusher 等待失败:`, pusherError)

          const errorMessage = pusherError instanceof Error ? pusherError.message : String(pusherError)
          // 超时不显示错误，任务可能还在后台处理
          if (errorMessage.includes('等待生成结果超时')) {
            return {
              videoUrl: '',
              sceneId: scene.id,
              sceneIndex,
              storyboardImage,
              requestId: sceneResult.data?.requestId,
              prompt: sceneResult.data?.prompt || basePrompt,
              error: undefined,
            }
          }

          const errorResult = {
            ...(sceneResult.data || {}),
            videoUrl: '',
            sceneId: scene.id,
            sceneIndex,
            storyboardImage,
            requestId: sceneResult.data.requestId,
            error: String(pusherError),
            prompt: sceneResult.data?.prompt || basePrompt,
          }
          setSceneVideos((prev: any[]) => {
            const newItems = [...prev]
            newItems[sceneIndex] = errorResult
            return newItems
          })
          return errorResult
        }
      }

      const videoItem = {
        ...(sceneResult.data || {}),
        videoUrl: videoUrl || '',
        sceneId: scene.id,
        sceneIndex,
        storyboardImage,
        prompt: sceneResult.data?.prompt || basePrompt,
      }

      // ========== 实时更新 ==========
      setSceneVideos((prev: any[]) => {
        const newItems = [...prev]
        newItems[sceneIndex] = { ...videoItem, error: undefined }
        return newItems
      })
      console.log(`${logPrefix} 已更新显示`)

      return videoItem
    },
    [
      t,
      abortControllerRef,
      audioUrls,
      currentEditVersionId,
      currentProjectIdRef,
      versionGroupIdRef,
      videoModel,
      videoStyle,
      videoUrls,
      waitForGenerationResult,
      setCurrentPoints,
      setPurchaseDialogType,
      setSceneVideos,
      setShowPurchaseDialog,
      setWorkflowPaused,
      workflowInterruptedRef,
      workflowPausedRef,
    ]
  )

  const generateCharacterForSingle = useCallback(async (params: GenerateCharacterParams) => {
    const result = await requestCharacter(params)
    if (params.localRetry && !result?.imageUrl) {
      throw new Error(result?.error || t('characterGenerationFailed'))
    }
    return result
  }, [requestCharacter, t])

  const generateSceneVideoForScene = useCallback(async (params: GenerateSceneVideoParams) => {
    const result = await requestSceneVideo(params)
    if (params.localRetry && !result?.videoUrl) {
      throw new Error(result?.error || t('sceneVideoRegenerateFailed'))
    }
    return result
  }, [requestSceneVideo, t])

  return {
    generateCharacterForSingle,
    generateStoryboardForScene,
    generateSceneVideoForScene,
  }
}
