"use client"

import type React from "react"

import { useState, useRef, useEffect, type KeyboardEvent } from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { PricingDialog } from "@/components/pricing-dialog"
import { ChevronLeft, ChevronRight, X, Download } from "lucide-react"
import { cn } from "@/lib/utils"
import type { WorkflowSceneVideo, WorkflowUploadingItem } from "./workflow-types"
import { alignRestoredScenes, getResumeStep, isStoryboardComplete } from "./workflow-resume"
import { type WorkflowEdit, prepareWorkflowEdit, sceneUsesCharacter } from "@/lib/workflow-edit"
import { restoreStoryboards } from "@/lib/storyboard-restore"
import {
  probeMediaUrl,
  validateVideoMeta,
  validateAudioMeta,
  getMediaLimits,
  type MediaMeta,
} from "@/lib/media-validation"
import { useTranslations } from "next-intl"
import { useSession } from "next-auth/react"
import { SignInDialog } from "@/components/auth/signin-dialog"
import { useToast } from "@/hooks/use-toast"

import {
  WorkflowProvider,
  type WorkflowActions,
  type WorkflowSetters,
  type WorkflowState,
} from "@/components/workflow/workflow-context"
import { usePusherTasks, type WaitForGenerationResultParams } from "@/components/workflow/hooks/use-pusher-tasks"
import { useWorkflowGenerators } from "@/components/workflow/hooks/use-workflow-generators"
import { useWorkflowPipeline } from "@/components/workflow/hooks/use-workflow-pipeline"
import {
  extractScriptPayload,
  mapToUiScriptData,
} from "@/components/workflow/workflow-script-parser"
import { WorkflowStepIndicator } from "@/components/workflow/steps/workflow-step-indicator"
import { WorkflowStepScript } from "@/components/workflow/steps/workflow-step-script"
import { WorkflowStepCharacter } from "@/components/workflow/steps/workflow-step-character"
import { WorkflowStepVideo } from "@/components/workflow/steps/workflow-step-video"
import { WorkflowSceneRows } from "@/components/workflow/panels/workflow-scene-rows"
import { WorkflowInputPanel } from "@/components/workflow/panels/workflow-input-panel"
import { WorkflowImagePreviewOverlay } from "@/components/workflow/panels/workflow-image-preview-overlay"
import { WorkflowLibraryDialog, WorkflowLinkInputDialog } from "@/components/workflow/dialogs/workflow-input-dialogs"
import { WorkflowPurchaseDialog } from "@/components/workflow/dialogs/workflow-purchase-dialog"
import {
  WorkflowFileSizeLimitDialog,
  WorkflowStorageLimitDialog,
} from "@/components/workflow/dialogs/workflow-limit-dialogs"
import { WorkflowMediaValidationDialog } from "@/components/workflow/dialogs/workflow-media-validation-dialog"
import { WorkflowScriptPreviewDialog } from "@/components/workflow/dialogs/workflow-script-preview-dialog"
import { WorkflowCharacterPreviewDialog } from "@/components/workflow/dialogs/workflow-character-preview-dialog"
import { WorkflowStoryboardPreviewDialog } from "@/components/workflow/dialogs/workflow-storyboard-preview-dialog"
import { WorkflowSceneVideoPreviewDialog } from "@/components/workflow/dialogs/workflow-scene-video-preview-dialog"
import { WorkflowRegenerateCharacterDialog } from "@/components/workflow/dialogs/workflow-regenerate-character-dialog"
import { WorkflowSaveEditCharacterDialog } from "@/components/workflow/dialogs/workflow-save-edit-character-dialog"
import { WorkflowRegenerateStoryboardDialog } from "@/components/workflow/dialogs/workflow-regenerate-storyboard-dialog"
import { WorkflowSaveEditStoryboardDialog } from "@/components/workflow/dialogs/workflow-save-edit-storyboard-dialog"
import { WorkflowRegenerateScriptDialog } from "@/components/workflow/dialogs/workflow-regenerate-script-dialog"
import { WorkflowRegenerateSceneVideoDialog } from "@/components/workflow/dialogs/workflow-regenerate-scene-video-dialog"
import { WorkflowSaveEditSceneVideoDialog } from "@/components/workflow/dialogs/workflow-save-edit-scene-video-dialog"

// Pusher 客户端导入
import { subscribeToTask, disconnectPusher } from '@/lib/pusher-client'

export interface AIFunctionProps {
  onSend?: (message: string) => void
  onImageUpload?: (file: File) => void
  placeholder?: string
  resumeProjectId?: string | null
  resumeVersionId?: string | null  // 指定恢复的版本ID
}

export function WorkflowRoot(props: AIFunctionProps) {
  const route = JSON.stringify([props.resumeProjectId, props.resumeVersionId])
  const localRoutes = useRef(new Set<string>())
  const [session, setSession] = useState({ route, initialRoute: route })
  if (session.route !== route) {
    const local = localRoutes.current.delete(route)
    if (!local) localRoutes.current.clear()
    setSession({ route, initialRoute: local ? session.initialRoute : route })
  }

  function updateAddress(projectId: string, version?: number) {
    const url = new URL(window.location.href)
    const versionId = version == null ? null : String(version)
    url.searchParams.set('projectId', projectId)
    if (versionId) url.searchParams.set('versionId', versionId)
    else url.searchParams.delete('versionId')
    if (url.href === window.location.href) return
    localRoutes.current.add(JSON.stringify([projectId, versionId]))
    window.history.replaceState(null, '', url)
  }

  const [projectId, versionId] = JSON.parse(session.initialRoute)
  return <WorkflowSession key={session.initialRoute} {...props} resumeProjectId={projectId}
    resumeVersionId={versionId} updateAddress={updateAddress} />
}

function WorkflowSession({
  onSend,
  onImageUpload,
  placeholder,
  resumeProjectId,
  resumeVersionId,
  updateAddress,
}: AIFunctionProps & { updateAddress: (projectId: string, version?: number) => void }) {
  const [message, setMessage] = useState("")
  const [uploadingItems, setUploadingItems] = useState<WorkflowUploadingItem[]>([])
  const readyUrls = (type: WorkflowUploadingItem['type']) =>
    uploadingItems.flatMap(item => item.type === type && item.status === 'done' && item.url ? [item.url] : [])
  const imageUrls = readyUrls('image')
  const audioUrls = readyUrls('audio')
  const videoUrls = readyUrls('video')
  const [previewImage, setPreviewImage] = useState<string | null>(null)
  const [aspectRatio, setAspectRatio] = useState<string>("16:9")
  const [duration, setDuration] = useState<string>("auto")
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [showUploadPopover, setShowUploadPopover] = useState(false)
  const [isSignInDialogOpen, setIsSignInDialogOpen] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [pointsCost, setPointsCost] = useState(10) // 积分消耗，根据是否有图片动态设置
  const [showPurchaseDialog, setShowPurchaseDialog] = useState(false)
  const [showPricingInline, setShowPricingInline] = useState(false)
  const pricingDialogTriggerRef = useRef<HTMLButtonElement>(null)
  const [currentPoints, setCurrentPoints] = useState<number | null>(null)
  const [purchaseDialogType, setPurchaseDialogType] = useState<'points' | 'subscription'>('points') // 区分积分不足还是订阅不足
  const { data: session, status } = useSession()
  const { toast } = useToast()

  // 文件大小超限弹窗状态
  const [showFileSizeLimitDialog, setShowFileSizeLimitDialog] = useState(false)
  const [fileSizeLimitMB, setFileSizeLimitMB] = useState(10)

  // 存储空间超限弹窗状态
  const [showStorageLimitDialog, setShowStorageLimitDialog] = useState(false)
  // 媒体文件不符合 Seedance 约束弹窗状态
  const [showMediaValidationDialog, setShowMediaValidationDialog] = useState(false)
  const [mediaValidationMessage, setMediaValidationMessage] = useState<string>("")
  const [storageLimitInfo, setStorageLimitInfo] = useState<{
    usedStorage: number
    storageLimit: number
    availableStorage: number
  } | null>(null)

  // 素材库选择弹窗状态
  const [showLibraryDialog, setShowLibraryDialog] = useState(false)

  // 订阅计划状态
  const [subscriptionPlan, setSubscriptionPlan] = useState<string | null>(null)
  const [subscriptionStatus, setSubscriptionStatus] = useState<string | null>(null)
  const [isLoadingSubscription, setIsLoadingSubscription] = useState(false)

  // 获取订阅信息
  useEffect(() => {
    const fetchSubscription = async () => {
      if (status !== "authenticated" || !session?.user?.id) {
        setSubscriptionPlan(null)
        setSubscriptionStatus(null)
        return
      }
      try {
        setIsLoadingSubscription(true)
        const response = await fetch('/api/user/subscription')
        if (response.ok) {
          const data = await response.json()
          setSubscriptionPlan(data.subscriptionPlan || null)
          setSubscriptionStatus(data.subscriptionStatus || null)
        }
      } catch (error) {
        console.error('Failed to fetch subscription:', error)
      } finally {
        setIsLoadingSubscription(false)
      }
    }
    fetchSubscription()
  }, [status, session?.user?.id])

  // 获取存储空间信息
  useEffect(() => {
    const fetchStorage = async () => {
      if (!session?.user?.id) {
        return
      }
      try {
        const res = await fetch("/api/library/storage")
        if (res.ok) {
          const data = await res.json()
          setStorageLimitInfo({
            usedStorage: data.usedStorage || 0,
            storageLimit: data.storageLimit || 0,
            availableStorage: data.availableStorage || 0,
          })
        }
      } catch (err) {
        console.error("获取存储空间失败:", err)
      }
    }
    fetchStorage()
  }, [status, session?.user?.id])

  const t = useTranslations("operate")
  const tAi = useTranslations("aiImage")
  const tWorkflow = useTranslations("operate.workflow")
  const placeholderText = placeholder ?? t("placeholder")

  // 工作流状态
  const [workflowStep, setWorkflowStep] = useState<'idle' | 'script' | 'character' | 'storyboard' | 'scenes' | 'video'>('idle')
  const [scriptData, setScriptData] = useState<any>(null)
  const [characterData, setCharacterData] = useState<any[]>([])
  const [storyboardImages, setStoryboardImages] = useState<any[]>([])
  const [sceneVideos, setSceneVideos] = useState<any[]>([])
  const [videoData, setVideoData] = useState<any>(null)
  const [workflowLoading, setWorkflowLoading] = useState(false)
  const [workflowError, setWorkflowError] = useState<string | null>(null)
  const [workflowPaused, setWorkflowPaused] = useState(false)
  const workflowPausedRef = useRef(false)
  const abortControllerRef = useRef<AbortController | null>(null)
  const workflowInterruptedRef = useRef(false)

  // 项目状态
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null)
  const currentProjectIdRef = useRef<string | null>(null) // 使用 ref 同步存储，避免状态异步问题
  const versionGroupIdRef = useRef<string | null>(null) // 版本组ID（用于关联同一批次的重新生成任务）

  // 首尾帧编辑状态：'first' | 'last' | null
  const [editingFrameType, setEditingFrameType] = useState<'first' | 'last' | null>(null)

  // 追踪每个分镜图轮播的当前位置 ('first' | 'last')
  const [storyboardCarouselPositions, setStoryboardCarouselPositions] = useState<{ [index: number]: 'first' | 'last' }>({})

  // 同步更新 ref
  useEffect(() => {
    currentProjectIdRef.current = currentProjectId
  }, [currentProjectId])

  // 生成新的版本组ID
  const generateVersionGroupId = () => {
    const newVersionGroupId = `vg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    versionGroupIdRef.current = newVersionGroupId
    console.log('[generateVersionGroupId] 生成新版本组ID:', newVersionGroupId)
    return newVersionGroupId
  }

  // 恢复项目数据
  // 如果传入 resumeVersionId，则恢复指定版本；否则获取最新版本
  const restoreProjectData = async (projectId: string, versionId: string | null | undefined, signal: AbortSignal) => {
    try {
      console.log('[恢复] 开始恢复项目数据:', projectId, '版本:', versionId || '(最新)')

      // 获取项目主表信息
      const projectResp = await fetch(`/api/projects/${projectId}`, { signal })
      const projectResult = await projectResp.json()

      if (!projectResp.ok || !projectResult.success) {
        throw new Error(projectResult.error || '获取项目信息失败')
      }

      const projectInfo = projectResult.data.project

      // 获取项目数据（支持指定版本）
      const dataUrl = versionId
        ? `/api/projects/${projectId}/data?version=${encodeURIComponent(versionId)}`
        : `/api/projects/${projectId}/data`
      const dataResp = await fetch(dataUrl, { signal })
      const dataResult = await dataResp.json()

      if (!dataResp.ok || !dataResult.success) {
        throw new Error(dataResult.error || '获取项目数据失败')
      }

      if (signal.aborted) return
      const projectData = dataResult.data
      if (!projectData) throw new Error(t("resume.failed"))

      // 恢复原始输入参数
      if (projectInfo.originalPrompt) {
        setMessage(projectInfo.originalPrompt)
      }
      if (projectInfo.aspectRatio) {
        setAspectRatio(projectInfo.aspectRatio)
      }
      if (projectInfo.duration) {
        setDuration(projectInfo.duration)
      }
      if (projectInfo.videoStyle) {
        setVideoStyle(projectInfo.videoStyle)
      }
      if (projectInfo.videoModel) {
        setVideoModel(projectInfo.videoModel)
      }
      if (projectInfo.generationMode) {
        setGenerationMode(projectInfo.generationMode)
        console.log('[恢复] 生成模式:', projectInfo.generationMode)
      }

      const scenes = (projectData?.scriptScenes || []).map((scene: any) => ({
        ...scene,
        plot: scene.plot || scene.description || scene.plotText || '',
        duration: Number(scene.duration) || 5,
        firstFramePrompt: scene.firstFramePrompt || scene.first_framePrompt,
        lastFramePrompt: scene.lastFramePrompt || scene.last_framePrompt,
      }))
      const characters = projectData?.characterData || []
      const storyboards = alignRestoredScenes(scenes, restoreStoryboards(projectData.storyboardData)).map((board, index) => ({
        ...board,
        prompt: scenes[index]?.storyboardPrompt || board.prompt,
        firstFramePrompt: scenes[index]?.firstFramePrompt || board.firstFramePrompt,
        lastFramePrompt: scenes[index]?.lastFramePrompt || board.lastFramePrompt,
      }))
      const videos = alignRestoredScenes<WorkflowSceneVideo>(scenes, projectData.sceneVideoData || []).map((video, index) => ({
        ...video,
        prompt: video.prompt || scenes[index]?.sceneVideoPrompt,
      }))
      setCharacterData(characters)
      setStoryboardImages(storyboards)
      setSceneVideos(videos)

      if (scenes.length > 0) {
        const script = {
          title: projectData.scriptTitle || '',
          summary: projectData.scriptDescription || '',
          aspectRatio: projectInfo.aspectRatio || projectData.aspectRatio || aspectRatio,
          totalDuration: scenes.reduce((sum: number, scene: any) => sum + scene.duration, 0),
          scenes,
          characters,
        }
        setScriptData(script)
        setWorkflowStep(getResumeStep(script, characters, storyboards, videos, projectData.finalVideoUrl, projectInfo.generationMode))
        setShowInputBox(false)
      }

      // 恢复最终视频数据
      if (projectData?.finalVideoUrl) {
        console.log('[恢复] 最终视频数据:', {
          url: projectData.finalVideoUrl,
          thumbnailUrl: projectData.finalVideoThumbnail,
          duration: projectData.finalVideoDuration,
          fileSize: projectData.finalVideoSize,
        })
        setVideoData({
          url: projectData.finalVideoUrl,
          thumbnailUrl: projectData.finalVideoThumbnail,
          duration: projectData.finalVideoDuration,
          fileSize: projectData.finalVideoSize,
        })
      }

      // 设置项目 ID 和版本组 ID 和版本 ID
      // 如果已有 versionGroupId 则复用
      // 注意：继续生成时不应生成新的 versionGroupId，因为不需要创建新的版本组
      setCurrentProjectId(projectId)

      currentProjectIdRef.current = projectId
      versionGroupIdRef.current = projectData.versionGroupId ?? null
      currentEditVersionId.current = projectData.id

      console.log('[恢复] 项目数据恢复成功')

      toast({
        title: t("resume.detected"),
        description: t("resume.hint"),
      })

    } catch (error) {
      if (signal.aborted) return
      console.error('[恢复] 恢复项目数据失败:', error)
      toast({
        title: t("resume.failed"),
        description: error instanceof Error ? error.message : t("retryLater"),
        variant: "destructive",
      })
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    if (resumeProjectId) {
      void restoreProjectData(resumeProjectId, resumeVersionId, controller.signal)
    }
    return () => {
      controller.abort()
      abortControllerRef.current?.abort()
    }
  }, [resumeProjectId, resumeVersionId])

  // 创建新项目
  const createProject = async () => {
    try {
      const response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalPrompt: message,
          aspectRatio: aspectRatio,
          duration: duration,
          videoStyle: videoStyle !== 'auto' ? videoStyle : 'auto',
          videoModel: videoModel !== 'auto' ? videoModel : 'auto',
          generationMode: generationMode,
        }),
      })

      if (response.ok) {
        const result = await response.json()
        const newProjectId = result.data.id
        // 同步更新状态和 ref，确保立即可用
        if (!isMountedRef.current) return null
        setCurrentProjectId(newProjectId)
        currentProjectIdRef.current = newProjectId
        updateAddress(newProjectId)
        console.log('[createProject] 项目创建成功:', newProjectId)
        return newProjectId
      }
    } catch (error) {
      console.error('创建项目失败:', error)
    }
    return null
  }

  // 编辑状态
  const [isEditingScript, setIsEditingScript] = useState(false)
  const [editedScriptData, setEditedScriptData] = useState<any>(null)
  const [isEditingCharacter, setIsEditingCharacter] = useState(false)
  const [editedCharacterData, setEditedCharacterData] = useState<any>(null)
  const [isEditingSceneVideo, setIsEditingSceneVideo] = useState(false)
  const [editingSceneVideoIndex, setEditingSceneVideoIndex] = useState<number | null>(null)
  const [editedSceneVideoData, setEditedSceneVideoData] = useState<any>(null)
  const [isEditingStoryboard, setIsEditingStoryboard] = useState(false)
  const [editingStoryboardIndex, setEditingStoryboardIndex] = useState<number | null>(null)
  const [editedStoryboardData, setEditedStoryboardData] = useState<any>(null)
  const [isRegeneratingStoryboard, setIsRegeneratingStoryboard] = useState<number | null>(null)
  const [isGeneratingScenePlot, setIsGeneratingScenePlot] = useState(false)
  const [isRegeneratingSceneVideo, setIsRegeneratingSceneVideo] = useState<number | null>(null)
  const [isRegeneratingVideo, setIsRegeneratingVideo] = useState(false)
  const [isRegeneratingCharacterId, setIsRegeneratingCharacterId] = useState<string | null>(null)
  const [showScriptPreview, setShowScriptPreview] = useState(false)
  const [showCharacterPreview, setShowCharacterPreview] = useState(false)
  const [showStoryboardPreview, setShowStoryboardPreview] = useState(false)
  const [showSceneVideoPreview, setShowSceneVideoPreview] = useState(false)
  const [characterImageFile, setCharacterImageFile] = useState<File | null>(null)
  // 追踪用户编辑模式：'none' | 'image' | 'prompt'（互斥）
  const [characterEditMode, setCharacterEditMode] = useState<'none' | 'image' | 'prompt'>('none')
  const characterImageInputRef = useRef<HTMLInputElement>(null)

  // ========== Pusher 实时推送 ==========
  const {
    waitForGenerationResult: waitForTask,
    isMountedRef,
    resumeCheckTimersRef,
    pendingTasksRef,
  } = usePusherTasks()

  // 追踪当前编辑会话的版本 ID：首次保存时由后端返回，后续复用
  const currentEditVersionId = useRef<string | null>(null)

  function selectEditVersion(projectId: string, rowId: string, version?: number) {
    if (!isMountedRef.current || currentProjectIdRef.current !== projectId) return
    currentEditVersionId.current = rowId
    updateAddress(projectId, version)
  }

  async function waitForGenerationResult(params: WaitForGenerationResultParams) {
    const result = await waitForTask(params)
    if (result?.versionId && result.projectId === currentProjectIdRef.current &&
        result.versionGroupId && result.versionGroupId === versionGroupIdRef.current) {
      selectEditVersion(result.projectId, result.versionId, result.version)
    }
    return result
  }

  // 分镜图图片上传状态
  const [storyboardImageFile, setStoryboardImageFile] = useState<File | null>(null)
  const storyboardImageInputRef = useRef<HTMLInputElement>(null)
  // 追踪用户编辑模式：'none' | 'image' | 'prompt'（互斥）
  const [storyboardEditMode, setStoryboardEditMode] = useState<'none' | 'image' | 'prompt'>('none')

  // 图片上传状态
  const [isUploadingCharacterImage, setIsUploadingCharacterImage] = useState(false)
  const [isUploadingStoryboardImage, setIsUploadingStoryboardImage] = useState(false)

  // 下载状态（用于显示正在下载 / 进度）
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null)

  // 单个主角重新生成确认弹窗
  const [showRegenerateCharacterDialog, setShowRegenerateCharacterDialog] = useState(false)
  const [characterToRegenerate, setCharacterToRegenerate] = useState<any>(null)

  // 编辑主角保存确认弹窗
  const [showSaveEditCharacterDialog, setShowSaveEditCharacterDialog] = useState(false)

  // 分镜图重新生成确认弹窗
  const [showRegenerateStoryboardDialog, setShowRegenerateStoryboardDialog] = useState(false)
  const [storyboardToRegenerate, setStoryboardToRegenerate] = useState<number | null>(null)

  // 编辑分镜图保存确认弹窗
  const [showSaveEditStoryboardDialog, setShowSaveEditStoryboardDialog] = useState(false)

  // 剧情视频重新生成确认弹窗
  const [showRegenerateSceneVideoDialog, setShowRegenerateSceneVideoDialog] = useState(false)
  const [sceneVideoToRegenerate, setSceneVideoToRegenerate] = useState<number | null>(null)

  // 重新生成全部剧情确认弹窗
  const [showRegenerateScriptDialog, setShowRegenerateScriptDialog] = useState(false)

  // 编辑剧情视频保存确认弹窗
  const [showSaveEditSceneVideoDialog, setShowSaveEditSceneVideoDialog] = useState(false)

  // 控制输入框显示
  const [showInputBox, setShowInputBox] = useState(true)

  // 辅助函数：等待工作流继续（处理暂停状态）
  const waitForWorkflowResume = () => {
    return new Promise<void>((resolve, reject) => {
      if (!isMountedRef.current) {
        reject(new DOMException('Workflow closed', 'AbortError'))
        return
      }
      // 用于跟踪这个 Promise 相关的所有定时器
      const timers: NodeJS.Timeout[] = []

      const cleanup = () => {
        // 清理所有相关的定时器
        timers.forEach(timer => {
          clearTimeout(timer)
          resumeCheckTimersRef.current.delete(timer)
        })
        timers.length = 0
      }

      console.log('检查工作流暂停状态:', workflowPausedRef.current)
      if (!workflowPausedRef.current) {
        console.log('工作流未暂停，继续执行')
        resolve()
        return
      }

      console.log('工作流已暂停，等待继续...')
      const checkResume = () => {
        // 检查组件是否已卸载
        if (!isMountedRef.current) {
          console.log('组件已卸载，停止等待工作流恢复')
          cleanup()
          reject(new DOMException('Workflow closed', 'AbortError'))
          return
        }

        console.log('重新检查暂停状态:', workflowPausedRef.current)
        if (!workflowPausedRef.current) {
          console.log('工作流继续')
          cleanup()
          resolve()
        } else {
          const timer = setTimeout(checkResume, 100) // 每100ms检查一次
          // 记录定时器，以便清理
          timers.push(timer)
          resumeCheckTimersRef.current.add(timer)
        }
      }
      const initialTimer = setTimeout(checkResume, 100)
      timers.push(initialTimer)
      resumeCheckTimersRef.current.add(initialTimer)
    })
  }

  // 通用函数：将单个主角生成结果合并为最终主角数组，并更新状态（不发请求）
  const mergeCharactersFromResults = (
    allChars: any[],
    results: {
      characterId: string | number
      imageUrl: string
      requestId: string | null
      raw: any
      error?: string
    }[],
    consolePrefix: string
  ): any[] => {
    console.log(`${consolePrefix} 所有主角生成完成:`, results.length)

    // Build a map from characterId -> resolved image URL
    const resultMap: Record<string, string> = {}
    for (const r of results) {
      if (r && r.characterId) {
        resultMap[String(r.characterId)] = r.imageUrl || ''
      }
    }

    const finalCharacterData = allChars.map((orig: any) => {
      const foundImage = (resultMap[String(orig.id)] || '').trim()
      const rawImage = (orig.imageUrl || '').trim()
      const rawThumb = (orig.thumbnailUrl || '').trim()

      // 如果本次有新的生成结果，**强制**使用新图片，避免被旧快照覆盖
      if (foundImage !== '') {
        return {
          ...orig,
          imageUrl: foundImage,
          thumbnailUrl: foundImage,
          // 清理旧的错误状态
          generationError: undefined,
        }
      }

      // 否则保持原有图片（并做标准化）
      return {
        ...orig,
        imageUrl: rawImage !== '' ? rawImage : (rawThumb !== '' ? rawThumb : null),
        thumbnailUrl: rawThumb !== '' ? rawThumb : (rawImage !== '' ? rawImage : null),
      }
    })

    // log merged characters and image URLs to help diagnose missing images
    console.log(`${consolePrefix} finalCharacterData:`, finalCharacterData)
    finalCharacterData.forEach((mc: any) =>
      console.log(
        `${consolePrefix} finalCharacterData imageUrl:`,
        mc.id,
        mc.imageUrl,
        'thumbnailUrl:',
        mc.thumbnailUrl
      )
    )

    setCharacterData(finalCharacterData)
    console.log(
      `${consolePrefix} 分镜图生成前 - finalCharacterData:`,
      finalCharacterData.map((c: any) => ({ id: c.id, imageUrl: c.imageUrl }))
    )

    return finalCharacterData
  }

  // 读取视频文件的实际时长（秒）
  const getVideoDuration = (videoUrl: string): Promise<number> => {
    return new Promise((resolve, reject) => {
      const video = document.createElement('video')
      video.preload = 'metadata'
      video.src = videoUrl

      video.onloadedmetadata = () => {
        window.URL.revokeObjectURL(video.src)
        const duration = video.duration // 单位：秒
        if (isNaN(duration) || duration <= 0) {
          reject(new Error(t('cannotReadVideoDuration')))
        } else {
          resolve(duration)
        }
      }

      video.onerror = () => {
        window.URL.revokeObjectURL(video.src)
        reject(new Error(t('videoLoadFailed')))
      }

      // 设置超时，避免长时间等待
      setTimeout(() => {
        if (video.readyState < 1) {
          window.URL.revokeObjectURL(video.src)
          reject(new Error(t('videoLoadTimeout')))
        }
      }, 60000)
    })
  }

  // 读取所有视频的时长并返回（秒），失败时使用 API 返回的时长
  const getAllVideoDurations = async (sceneVideos: any[]): Promise<number[]> => {
    const durations = await Promise.all(
      sceneVideos.map(async (sceneVideo) => {
        try {
          // 先尝试读取视频的实际时长
          return await getVideoDuration(sceneVideo?.videoUrl)
        } catch (error) {
          // 获取失败时使用兜底逻辑，这是正常行为不需要报错
          console.warn('[getAllVideoDurations] 视频时长获取失败，使用兜底逻辑:', {
            videoUrl: sceneVideo?.videoUrl,
            fallbackReason: error instanceof Error ? error.message : '未知原因',
          })

          // 读取失败时，使用 API 返回的时长（秒）
          // sceneVideo.duration 可能是毫秒或秒，需要判断
          const apiDuration = sceneVideo?.duration
          if (typeof apiDuration === 'number' && apiDuration > 0) {
            // 如果 duration > 100，可能是毫秒，转换为秒
            // 如果 duration <= 100，可能是秒，直接使用
            return apiDuration > 100 ? apiDuration / 1000 : apiDuration
          }

          // 如果 API 也没有返回时长，使用一个保守的默认时长（秒），避免整个工作流报错中断
          const fallbackDuration = 5
          console.log(
            '[getAllVideoDurations] 使用默认时长:',
            fallbackDuration,
            '秒 (视频:',
            sceneVideo?.videoUrl, ')'
          )
          return fallbackDuration
        }
      })
    )
    return durations
  }

  // 使用 FAL AI 生成完整视频（通用函数）
  const composeSceneVideosWithFAL = async (sceneVideosToCompose: any[], scriptDataForCompose?: any, abortSignal?: AbortSignal, projectId?: string, versionId?: string, versionGroupId?: string) => {
    const scenes = scriptDataForCompose?.scenes
    const sceneCount = scenes?.length ?? sceneVideosToCompose.length
    if (!sceneCount) return null

    for (let index = 0; index < sceneCount; index++) {
      const clip = sceneVideosToCompose[index]
      if (clip?.error || typeof clip?.videoUrl !== 'string' || !clip.videoUrl.trim()) {
        throw new Error(t('sceneMissingForCompose', { index: index + 1 }))
      }
    }
    if (sceneVideosToCompose.length !== sceneCount) throw new Error(t('videoComposeFailed'))

    // 读取所有视频的实际时长（秒），失败时使用 API 返回的时长
    const videoDurations = await getAllVideoDurations(sceneVideosToCompose) // 单位：秒

    // 计算每个视频的时间戳（毫秒）和总时长（秒）
    let currentTimestamp = 0 // 当前时间戳（毫秒）
    const keyframes = sceneVideosToCompose.map((sceneVideo: any, index: number) => {
      const durationInSeconds = videoDurations[index] // 秒
      const durationInMs = Math.round(durationInSeconds * 1000) // 转换为毫秒
      const timestamp = currentTimestamp
      currentTimestamp += durationInMs
      return {
        timestamp,
        duration: durationInMs,
        url: sceneVideo.videoUrl
      }
    })

    // 计算总时长（秒）
    const totalDuration = Math.round(videoDurations.reduce((acc, duration) => acc + duration, 0))

    // 使用 FAL AI 生成完整视频（webhook 模式）
    const effectiveVersionGroupId = versionGroupId || versionGroupIdRef.current
    const composeResponse = await fetch('/api/ai/fal/compose-story-video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId,
        versionId: versionId || currentEditVersionId.current || undefined,
        versionGroupId: effectiveVersionGroupId || undefined,
        tracks: [
          {
            id: 'main_video',
            type: 'video',
            keyframes: keyframes
          },
          // 音频轨道：每个视频自带的音频
          {
            id: 'main_audio',
            type: 'audio',
            keyframes: keyframes.map(kf => ({
              timestamp: kf.timestamp,
              duration: kf.duration,
              url: kf.url
            }))
          }
        ]
      }),
      signal: abortSignal
    })

    const composeResult = await composeResponse.json()

    if (!composeResponse.ok) {
      throw new Error(composeResult.error || t('videoComposeFailed'))
    }

    // ========== Pusher 模式等待 ==========
    if (composeResult.requestId) {
      console.log('[composeStoryVideo] 使用 Pusher 模式等待合成结果:', composeResult.requestId)

      try {
        const pusherData = await waitForGenerationResult({
          taskId: composeResult.requestId,
          type: 'compose',
          timeoutMs: 900000, // FAL 合成可能需要更长时间
        })

        // 失败处理
        if (pusherData?.error || !pusherData?.videoUrl) {
          throw new Error(pusherData?.error || t('videoComposeFailed'))
        }

        const videoData = {
          url: pusherData?.videoUrl || '',
          thumbnailUrl: pusherData?.thumbnailUrl || '',
          duration: pusherData?.duration || totalDuration,
          aspectRatio: pusherData?.aspectRatio || '16:9',
          fileSize: pusherData?.fileSize || t('unknown'),
          prompt: t("videoPrompt", { count: sceneVideosToCompose.length })
        }

        console.log('[composeStoryVideo] Pusher 完成:', videoData.url?.substring(0, 80))
        return videoData
      } catch (pusherError) {
        console.error('[composeStoryVideo] Pusher 等待失败:', pusherError)
        throw pusherError
      }
    }

    throw new Error(t('videoComposeFailed'))
  }

  // 五步骤工作流：生成剧情 → 生成主角 → 生成分镜图 → 生成剧情视频 → 生成完整视频
  const handleSend = async () => {
    // 登录验证
    if (status !== 'authenticated') {
      setIsSignInDialogOpen(true)
      return
    }

    // 上传视频/音频时，强制只能使用 seedance2 / seedance2Fast / seedance2Mini / seedance25 / seedance25Flash / kling3 / kling4Flash / geminiOmni（视频；geminiOmni/kling4Flash 不支持音频，由校验层拦截）
    // Kling 4.5 Preview 仅支持首/尾帧图片，不支持视频/音频参考
    const mediaItems = uploadingItems.filter(
      (it) => it.type === "video" || it.type === "audio",
    )
    const hasMedia = mediaItems.length > 0
    if (hasMedia && videoModel !== "seedance2" && videoModel !== "seedance2Fast" && videoModel !== "seedance2Mini" && videoModel !== "seedance25" && videoModel !== "seedance25Flash" && videoModel !== "kling3" && videoModel !== "kling4Flash" && videoModel !== "geminiOmni") {
      toast({
        title: t("videoModelMediaLockedTitle") || "模型不兼容",
        description: t("videoModelMediaLockedHint"),
        variant: "destructive",
      })
      // 自动帮用户切到 seedance2Fast
      setVideoModel("seedance2Fast")
      setShowSettingsPopover(true)
      return
    }

    // 上传视频/音频时，校验每个文件是否符合 Seedance/Kling 约束
    if (hasMedia) {
      const mediaCheck = await validateSeedanceMedia(mediaItems, t, videoModel)
      if (!mediaCheck.ok) {
        setMediaValidationMessage(mediaCheck.message)
        setShowMediaValidationDialog(true)
        return
      }
    }

    // 如果是因为积分不足导致的暂停，并且工作流已经被中断过，从中断处继续
    if (workflowPausedRef.current && workflowInterruptedRef.current && workflowStep !== 'idle') {
      console.log('检测到积分不足导致的暂停，从中断处继续工作流')
      // 恢复暂停状态
      workflowPausedRef.current = false
      setWorkflowPaused(false)
      // 从中断处继续
      await resumeWorkflow()
      return
    }

    if (!message.trim()) {
      return
    }

    // 隐藏输入框
    setShowInputBox(false)

    // 重置工作流状态
    setScriptData(null)
    setCharacterData([])
    setStoryboardImages([])
    setSceneVideos([])
    setVideoData(null)
    setWorkflowError(null)
    setIsGenerating(true)

    // 立即显示工作流，不等待项目创建
    setWorkflowStep('script')
    setWorkflowLoading(true)

    // 创建新项目（后台执行，不阻塞工作流显示）
    const projectId = currentProjectIdRef.current || await createProject()
    if (!projectId) {
      toast({
        title: t("createProjectFailed"),
        description: t("retryLater"),
        variant: "destructive",
      })
      setIsGenerating(false)
      setWorkflowLoading(false)
      setWorkflowStep('idle')
      return
    }

    try {
      // 步骤1: 生成剧情（工作流已经在上面显示了）

      // 创建 AbortController 用于暂停
      abortControllerRef.current = new AbortController()

      const scriptResponse = await fetch('/api/ai/generate-story-details', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: message,
          duration: duration !== 'auto' ? Number(duration) : undefined,  // 传递用户选择的时长
          videoModel: videoModel !== 'auto' ? videoModel : undefined,  // 传递视频模型
          videoStyle: videoStyle !== 'auto' ? videoStyle : undefined,  // 传递用户选择的视频风格
          projectId: projectId,  // 传递项目 ID
          userImages: imageUrls, // 传递用户上传的图片URL数组（用于图生图识别）
        }),
        signal: abortControllerRef.current.signal
      })

      const scriptResult = await scriptResponse.json()
      console.debug('generate-story scriptResult:', scriptResult)
      console.log('[handleSend] 用户选择的时长:', duration)
      console.log('[handleSend] 剧情返回的 scenes:', scriptResult.data?.scenes?.map((s: any) => ({
        id: s.id,
        title: s.title,
        duration: s.duration,
        description: s.description?.substring(0, 50) + '...'
      })))

      // 检查是否是积分不足错误
      if (scriptResult.code === 'INSUFFICIENT_POINTS' || scriptResult.error?.includes('积分不足')) {
        setCurrentPoints(scriptResult.currentPoints || 0)
        setPurchaseDialogType('points')
        setShowPurchaseDialog(true)
        workflowPausedRef.current = true
        setWorkflowPaused(true)
        workflowInterruptedRef.current = true // 标记工作流被中断，以便后续可以继续
        setIsGenerating(false)
        setWorkflowLoading(false)
        return
      }

      if (!scriptResponse.ok) {
        throw new Error(scriptResult.error || t('scriptGenerationFailed'))
      }

      // 保存版本 ID，后续生成主角/分镜图/剧情视频时需要
      if (scriptResult.version) {
        selectEditVersion(projectId, String(scriptResult.version), scriptResult.versionNumber)
        console.log('[handleSend] 设置版本 ID:', currentEditVersionId.current)
      }

      // 解析模型输出：优先尝试 scriptResult.output（文本形式的 JSON）
      const parsedScriptData = extractScriptPayload(scriptResult)

      // 映射并填入 UI
      const uiScript = mapToUiScriptData(parsedScriptData, aspectRatio, t)
      setScriptData(uiScript)

      // 填充主角区域
      setCharacterData(uiScript.characters)

      // 清空/重置分镜与场景视频为初始状态（由后续步骤填充）
      setStoryboardImages([])
      setSceneVideos([])
      // 若模型返回了 imageUrl，可以预先填充 storyboardCharacterImages 或其他字段（已包含在 scenes）
      setWorkflowLoading(false)

      // 检查是否暂停
      await waitForWorkflowResume()

      // 步骤2: 生成主角
      let mergedChars: any[] = []
      if (!characterData || characterData.length === 0) {
        mergedChars = await runCharacterStage(uiScript.characters, {
          consolePrefix: '[operate]',
          fallbackTitle: uiScript?.title || 'protagonist',
        })
        setCharacterData(mergedChars)
      }

      // 步骤3: 生成分镜图
      let storyboardResults: any[] = []
      if (storyboardImages.length === 0) {
        storyboardResults = await runStoryboardStage(scriptResult.data.scenes, {
          characterData: mergedChars,
          consolePrefix: '[handleSend]',
        })
        // 最终统一更新一次分镜图数组（中途已实时更新）
        setStoryboardImages(storyboardResults)
      }

      if (storyboardImages.length > 0) {
        storyboardResults = storyboardImages
      }

      // 步骤4: 生成剧情视频
      let sceneVideosResults: any[] = []
      if (sceneVideos.length === 0) {
        sceneVideosResults = await runSceneVideoStage(scriptResult.data.scenes, {
          storyboardResults,
          consolePrefix: '[handleSend]',
        })
      }

      // 步骤5: 生成完整视频
      if (!videoData) {
        // 使用通用函数生成完整视频
        const composedVideoData = await runVideoComposeStage(sceneVideosResults, {
          script: scriptResult.data,
          projectId: projectId || undefined,
          versionId: currentEditVersionId.current || undefined,
        })

        if (!composedVideoData) {
          setWorkflowLoading(false)
          toast({
            title: t("videoComposeSkipped"),
            description: t("noValidSceneVideosSkipFinal"),
          })
          setIsGenerating(false)
        } else {
          setVideoData(composedVideoData)

          setWorkflowLoading(false)

          toast({
            title: t("videoGeneratedSuccess"),
            description: t("videoReady"),
          })

          // 工作流完成，设置生成状态为 false
          setIsGenerating(false)
        }
      }

    } catch (error) {
      // 如果是用户主动取消（暂停），设置中断标志
      if (error instanceof Error && error.name === 'AbortError') {
        console.log('工作流被用户暂停')
        workflowInterruptedRef.current = true
        // 暂停时不设置 isGenerating 为 false，保持暂停按钮可见
        setWorkflowLoading(false)
        abortControllerRef.current = null
        return
      }

      console.error('工作流错误:', error)
      setWorkflowError(error instanceof Error ? error.message : t('generationFailed'))
      toast({
        title: t("generationFailed"),
        description: error instanceof Error ? error.message : t("retryLater"),
        variant: "destructive",
      })

      // 只有在真正出错时才设置 isGenerating 为 false
      setIsGenerating(false)
      setWorkflowLoading(false)
      abortControllerRef.current = null
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  // 显示重新生成全部剧情确认弹窗
  const handleShowRegenerateScriptDialog = () => {
    setShowRegenerateScriptDialog(true)
  }

  // 执行重新生成全部剧情
  const handleConfirmRegenerateScript = async () => {
    setShowRegenerateScriptDialog(false)
    await handleRegenerateScript()
  }

  // 重新生成脚本
  const handleRegenerateScript = async () => {
    setIsGenerating(true)
    setScriptData(null)
    setCharacterData([])
    setStoryboardImages([])
    setSceneVideos([])
    setVideoData(null)
    setWorkflowError(null)

    // 如果当前是暂停状态，重新生成脚本时自动恢复工作流
    if (workflowPausedRef.current) {
      workflowPausedRef.current = false
      setWorkflowPaused(false)
      workflowInterruptedRef.current = false
    }

    // 立即显示工作流
    setWorkflowStep('script')
    setWorkflowLoading(true)

    // 生成版本组ID（用于关联同一批次的重新生成任务）
    const vgId = generateVersionGroupId()

    try {
      // 步骤1: 生成剧情（工作流已经在上面显示了）

      // 创建 AbortController 用于暂停（与第一次生成一致）
      abortControllerRef.current = new AbortController()

      // 调用正式剧情生成 API
      const scriptResponse = await fetch('/api/ai/generate-story-details', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: message,
          duration: duration !== 'auto' ? Number(duration) : undefined,  // 传递用户选择的时长
          videoModel: videoModel !== 'auto' ? videoModel : undefined,  // 传递视频模型
          videoStyle: videoStyle !== 'auto' ? videoStyle : undefined,  // 传递用户选择的视频风格
          projectId: currentProjectIdRef.current || undefined,  // 传递项目 ID
          versionGroupId: vgId,  // 传递版本组 ID
        }),
        signal: abortControllerRef.current?.signal
      })

      const scriptResult = await scriptResponse.json()
      console.debug('regenerate-script scriptResult:', scriptResult)

      // 检查是否是积分不足错误（与第一次生成一致）
      if (scriptResult.code === 'INSUFFICIENT_POINTS' || scriptResult.error?.includes('积分不足')) {
        setCurrentPoints(scriptResult.currentPoints || 0)
        setPurchaseDialogType('points')
        setShowPurchaseDialog(true)
        workflowPausedRef.current = true
        setWorkflowPaused(true)
        workflowInterruptedRef.current = true // 标记工作流被中断，以便后续可以继续
        setIsGenerating(false)
        setWorkflowLoading(false)
        return
      }

      if (!scriptResponse.ok) {
        throw new Error(scriptResult.error || t('scriptGenerationFailed'))
      }

      // 保存版本 ID，后续生成主角/分镜图/剧情视频时需要
      if (scriptResult.version && currentProjectIdRef.current) {
        selectEditVersion(currentProjectIdRef.current, String(scriptResult.version), scriptResult.versionNumber)
        console.log('[handleRegenerateScript] 设置版本 ID:', currentEditVersionId.current)
      }

      // 解析模型输出：优先尝试 scriptResult.output（文本形式的 JSON）
      const parsedScriptData = extractScriptPayload(scriptResult)

      // 映射并填入 UI
      const uiScript = mapToUiScriptData(parsedScriptData, aspectRatio, t)
      setScriptData(uiScript)

      // 清空后续步骤的数据，开始一轮全新的工作流
      setCharacterData(uiScript.characters)
      setStoryboardImages([])
      setSceneVideos([])
      setWorkflowLoading(false)

      // 检查是否暂停（与第一次生成一致）
      await waitForWorkflowResume()

      // 步骤2: 生成主角
      const finalCharacterData = await runCharacterStage(uiScript.characters, {
        consolePrefix: '[handleRegenerateScript]',
        versionGroupId: vgId,
        fallbackTitle: uiScript?.title || t('protagonist'),
      })
      setCharacterData(finalCharacterData)

      // 步骤3: 生成分镜图
      const storyboardResults = await runStoryboardStage(scriptResult.data.scenes, {
        characterData: finalCharacterData,
        consolePrefix: '[handleRegenerateScript]',
        versionGroupId: vgId,
      })
      setStoryboardImages(storyboardResults)

      // 步骤4: 生成剧情视频
      const sceneVideosResults = await runSceneVideoStage(scriptResult.data.scenes, {
        storyboardResults,
        consolePrefix: '[handleRegenerateScript]',
        versionGroupId: vgId,
      })
      setSceneVideos(sceneVideosResults)

      // 步骤5: 生成完整视频
      // 使用通用函数生成完整视频
      const videoData = await runVideoComposeStage(sceneVideosResults, {
        script: scriptData,
        projectId: currentProjectId || undefined,
        versionId: currentEditVersionId.current || undefined,
        versionGroupId: vgId,
      })

      if (!videoData) {
        setWorkflowLoading(false)
        toast({
          title: t("videoComposeSkipped"),
          description: t("noValidSceneVideosSkipFinal"),
        })
        setIsGenerating(false)
      } else {
        setVideoData(videoData)

        setWorkflowLoading(false)

        toast({
          title: t("videoGeneratedSuccess"),
          description: t("videoReady"),
        })
        setIsGenerating(false)
      }

    } catch (error) {
      // 如果是用户主动取消（暂停），设置中断标志（与第一次生成一致）
      if (error instanceof Error && error.name === 'AbortError') {
        console.log('重新生成工作流被用户暂停')
        workflowInterruptedRef.current = true
        // 暂停时不设置 isGenerating 为 false，保持暂停按钮可见
        setWorkflowLoading(false)
        abortControllerRef.current = null
        return
      }

      console.error('重新生成工作流错误:', error)
      setWorkflowError(error instanceof Error ? error.message : t('generationFailed'))
      toast({
        title: t("generationFailed"),
        description: error instanceof Error ? error.message : t("retryLater"),
        variant: "destructive",
      })

      // 只有在真正出错时才设置 isGenerating 为 false
      setIsGenerating(false)
      setWorkflowLoading(false)
      abortControllerRef.current = null
    }
  }

  async function beginLocalEdit(versionGroupId: string, edit: WorkflowEdit) {
    const projectId = currentProjectIdRef.current
    const versionId = currentEditVersionId.current
    if (!projectId || !versionId) throw new Error(t('missingScriptData'))
    const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/edits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionId, versionGroupId, ...edit }),
    })
    const saved = await response.json()
    if (!response.ok || !saved.versionId) throw new Error(saved.error || t('regenerateFailed'))
    if (!isMountedRef.current || currentProjectIdRef.current !== projectId || versionGroupIdRef.current !== versionGroupId) {
      throw new DOMException('Edit superseded', 'AbortError')
    }

    selectEditVersion(projectId, saved.versionId, saved.version)
    const draft = prepareWorkflowEdit({
      scriptScenes: scriptData.scenes, characterData, storyboardData: storyboardImages, sceneVideoData: sceneVideos,
    }, edit)
    if (draft) {
      setScriptData({ ...scriptData, scenes: draft.scriptScenes, characters: draft.characterData })
      setCharacterData(draft.characterData)
      setSceneVideos(draft.sceneVideoData)
      if (draft.affectedScenes.length) {
        setStoryboardImages(draft.storyboardData)
        setVideoData(null)
      }
    }
  }

  // 显示重新生成单个主角确认弹窗
  const handleShowRegenerateCharacterDialog = (character: any) => {
    setCharacterToRegenerate(character)
    setShowRegenerateCharacterDialog(true)
  }

  // 执行单个主角重新生成
  const handleConfirmRegenerateCharacter = async () => {
    if (!characterToRegenerate || !scriptData) {
      toast({
        title: t("cannotRegenerate"),
        description: t("missingCharacterOrScript"),
        variant: "destructive",
      })
      return
    }

    setShowRegenerateCharacterDialog(false)
    setWorkflowStep('character')
    setWorkflowLoading(true)
    setIsRegeneratingCharacterId(characterToRegenerate.id)
    setWorkflowError(null)

    // 创建 AbortController 用于暂停（与第一次生成一致）
    abortControllerRef.current = new AbortController()

    try {
      // 基础角色快照：只使用当前已有的主角数据，不做兜底
      const baseChars: any[] =
        (Array.isArray(characterData) && characterData.length > 0)
          ? characterData
          : (Array.isArray(scriptData.characters) && scriptData.characters.length > 0
            ? scriptData.characters
            : [])

      if (!baseChars.length) {
        toast({
          title: t("cannotRegenerate"),
          description: t("noCharacterData"),
          variant: "destructive",
        })
        setWorkflowLoading(false)
        setIsRegeneratingCharacterId(null)
        return
      }

      // 取当前全量主角数据作为快照（保证生成时能拿到其它角色的图片）
      const allCharsSnapshot = [...baseChars]

      // 找到要重新生成的主角
      const targetCharInSnapshot = allCharsSnapshot.find(
        (ch: any) => ch.id === characterToRegenerate.id
      )

      if (!targetCharInSnapshot) {
        toast({
          title: t("cannotRegenerate"),
          description: t("characterNotFound"),
          variant: "destructive",
        })
        setWorkflowLoading(false)
        setIsRegeneratingCharacterId(null)
        return
      }

      // 仅用于日志展示，不回写覆盖原有提示词
      const generationPrompt =
        targetCharInSnapshot.generationPrompt ??
        targetCharInSnapshot.prompt ??
        targetCharInSnapshot.generation_prompt ??
        ''

      // 生成版本组ID（用于关联同一批次的重新生成任务）
      const vgId = generateVersionGroupId()

      await beginLocalEdit(vgId, { kind: 'character', itemId: targetCharInSnapshot.id })
      console.log('[operate] regenerate character - request (via generateCharacterForSingle):', {
        characterId: characterToRegenerate.id,
        generationPrompt,
        versionGroupId: vgId,
      })

      // 调用通用单个主角生成函数（直接用当前主角 & 原始提示词）
      const singleResult = await generateCharacterForSingle({
        localRetry: true,
        character: targetCharInSnapshot,
        allCharactersSnapshot: allCharsSnapshot,
        consolePrefix: '[handleConfirmRegenerateCharacter]',
        versionId: currentEditVersionId.current || undefined,
        versionGroupId: vgId,
      })

      // 将结果合并回全量主角数组（只有这个角色会被更新）
      const updatedCharacters = mergeCharactersFromResults(
        allCharsSnapshot,
        [singleResult],
        '[handleConfirmRegenerateCharacter]'
      )
      // 当前主角已重新生成完成，清除该主角的「重新生成中」状态
      setIsRegeneratingCharacterId(null)

      setWorkflowLoading(false)

      // 检查是否暂停（与第一次生成一致）
      await waitForWorkflowResume()

      // 找出引用了被重新生成角色的场景索引
      const affectedSceneIndices = scriptData.scenes
        .map((scene: any, index: number) => {
          return sceneUsesCharacter(scene, characterToRegenerate) ? index : -1
        })
        .filter((index: number) => index !== -1)

      console.log('[handleConfirmRegenerateCharacter] 受影响的场景索引:', affectedSceneIndices)

      if (affectedSceneIndices.length === 0) {
        // 如果没有场景引用该角色，直接返回
        setCharacterData(updatedCharacters)
        toast({
          title: t("characterRegeneratedSuccess"),
          description: t("noScenesAffected"),
        })
        setWorkflowLoading(false)
        return
      }

      // 保存角色数据
      setCharacterData(updatedCharacters)

      toast({
        title: t("characterRegeneratedSuccess"),
        description: t("regeneratingScenes", { count: affectedSceneIndices.length }),
      })

      // 只重新生成分镜图（只处理引用了该角色的场景）
      setWorkflowStep('storyboard')
      setWorkflowLoading(true)

      // 创建 AbortController 用于暂停（与第一次生成一致）
      abortControllerRef.current = new AbortController()

      const regeneratedStoryboards = await runStoryboardStage(scriptData.scenes, {
        characterData: updatedCharacters,
        consolePrefix: '[handleRegenerateCharacter]',
        versionGroupId: vgId,
        sceneIndices: affectedSceneIndices,
      })

      // 把重新生成的分镜图合并回全量数组（只更新受影响场景，不保留旧图）
      const mergedStoryboards = (() => {
        const base = Array.isArray(storyboardImages) ? [...storyboardImages] : []
        regeneratedStoryboards.forEach((item: any, index: number) => {
          if (item) {
            base[index] = { ...item, error: undefined, isGenerating: undefined }
          }
        })
        return base
      })()
      setStoryboardImages((prev: any[]) => {
        const next = [...(prev || [])]
        mergedStoryboards.forEach((item: any, index: number) => {
          if (item) next[index] = item
        })
        return next
      })

      const storyboardResults = mergedStoryboards

      setIsRegeneratingStoryboard(null)
      setIsRegeneratingSceneVideo(affectedSceneIndices[0])

      setWorkflowLoading(false)

      // 检查是否暂停（与第一次生成一致）
      await waitForWorkflowResume()

      // 只重新生成剧情视频（只处理引用了该角色的场景）
      setWorkflowStep('scenes')
      setWorkflowLoading(true)

      const regeneratedSceneVideos = await runSceneVideoStage(scriptData.scenes, {
        storyboardResults,
        consolePrefix: '[handleRegenerateCharacter]',
        versionGroupId: vgId,
        sceneIndices: affectedSceneIndices,
      })

      // 合并回全量场景视频数组（只更新受影响场景，不保留旧视频）
      const allSceneVideos = (() => {
        const base = Array.isArray(sceneVideos) ? [...sceneVideos] : []
        regeneratedSceneVideos.forEach((video: any, index: number) => {
          if (video) base[index] = { ...video, error: undefined }
        })
        return base
      })()
      setSceneVideos((prev: any[]) => {
        const next = [...(prev || [])]
        regeneratedSceneVideos.forEach((video: any, index: number) => {
          if (video) next[index] = { ...video, error: undefined }
        })
        return next
      })

      setWorkflowLoading(false)

      // 检查是否暂停（与第一次生成一致）
      await waitForWorkflowResume()

      // 自动重新生成完整视频（与第一次生成一致）
      setVideoData(null) // 清空旧的总视频，显示"生成中"状态

      // 使用通用函数生成完整视频
      const videoData = await runVideoComposeStage(allSceneVideos, {
        script: scriptData,
        projectId: currentProjectId || undefined,
        versionId: currentEditVersionId.current || undefined,
        versionGroupId: vgId,
      })

      if (!videoData) {
        setWorkflowLoading(false)
        setIsRegeneratingCharacterId(null)
        toast({
          title: t("videoComposeSkipped"),
          description: t("noValidSceneVideosSkipFinal"),
        })
      } else {
        setVideoData(videoData)
        setWorkflowLoading(false)
        setIsGenerating(false)
        toast({
          title: t("videoGeneratedSuccess"),
          description: t("videoReady"),
        })
      }

    } catch (error) {
      // 如果是用户主动取消（暂停），设置中断标志（与第一次生成一致）
      if (error instanceof Error && error.name === 'AbortError') {
        console.log('单个主角重新生成工作流被用户暂停')
        workflowInterruptedRef.current = true
        // 暂停时不设置 isGenerating 为 false，保持暂停按钮可见
        setWorkflowLoading(false)
        abortControllerRef.current = null
        setIsRegeneratingCharacterId(null)
        return
      }

      console.error('单个主角重新生成工作流错误:', error)
      setWorkflowError(error instanceof Error ? error.message : t('regenerationFailed'))
      toast({
        title: t("regenerationFailed"),
        description: error instanceof Error ? error.message : t("retryLater"),
        variant: "destructive",
      })

      // 只有在真正出错时才设置 isGenerating 为 false
      setIsGenerating(false)
      setWorkflowLoading(false)
      abortControllerRef.current = null
      setIsRegeneratingCharacterId(null)
    }
  }

  // 显示单个分镜图重新生成确认弹窗
  const handleShowRegenerateStoryboardDialog = (index: number) => {
    setStoryboardToRegenerate(index)
    setShowRegenerateStoryboardDialog(true)
  }

  // 显示单个帧重新生成确认弹窗
  const handleShowRegenerateSingleFrame = (index: number, frameType: 'first' | 'last') => {
    setEditingFrameType(frameType)
    setStoryboardToRegenerate(index)
    setShowRegenerateStoryboardDialog(true)
  }

  // 重新生成单个帧（首帧或尾帧）- 完整流程
  const regenerateSingleFrame = async (index: number, frameType: 'first' | 'last') => {
    if (!scriptData || !characterData) return

    setIsRegeneratingStoryboard(index)
    setIsRegeneratingSceneVideo(null)
    setWorkflowLoading(true)
    setWorkflowError(null)
    // 不保留原图：先清空旧分镜与下游视频，分镜占位显示生成中，视频占位先显示等待（走到视频阶段再显示生成中）
    setStoryboardImages((prev: any[]) => {
      const next = [...(prev || [])]
      const cur = next[index] as any
      next[index] = { sceneId: cur?.sceneId, sceneIndex: index, url: '', imageUrl: '', thumbnailUrl: '', firstFrameUrl: '', lastFrameUrl: '', error: undefined, isGenerating: true }
      return next
    })
    setSceneVideos((prev: any[]) => {
      const next = [...(prev || [])]
      next[index] = { sceneId: scriptData.scenes[index]?.id, sceneIndex: index, videoUrl: '', prompt: scriptData.scenes[index]?.sceneVideoPrompt || '' }
      return next
    })
    setVideoData(null)

    // 创建 AbortController 用于暂停
    abortControllerRef.current = new AbortController()

    const scene = scriptData.scenes[index]
    const storyboard = storyboardImages[index]
    const vgId = generateVersionGroupId()

    try {
      await beginLocalEdit(vgId, { kind: 'storyboard', itemId: scene.id, frame: frameType })
      console.log(`[regenerateSingleFrame] 开始重新生成${frameType === 'first' ? '首帧' : '尾帧'}:`, { sceneIndex: index, frameType })

      // 1. 重新生成分镜图
      setWorkflowStep('storyboard')

      const storyboardResults = await runStoryboardStage(scriptData.scenes, {
        characterData,
        consolePrefix: '[regenerateSingleFrame]',
        versionGroupId: vgId,
        sceneIndices: [index],
        sceneOverrides: {
          [index]: {
            ...scene,
            firstFramePrompt: storyboard?.firstFramePrompt || scene.firstFramePrompt,
            lastFramePrompt: storyboard?.lastFramePrompt || scene.lastFramePrompt,
          },
        },
        regenerateFrameType: frameType,
      })
      const storyboardItem = storyboardResults[index]

      // 检查错误
      if (storyboardItem && storyboardItem.error) {
        setWorkflowError(storyboardItem.error)
        throw new Error(storyboardItem.error)
      }

      // 获取新生成的图片 URL
      const newImageUrl = storyboardItem.images?.firstFrame?.url ||
                          storyboardItem.images?.lastFrame?.url ||
                          storyboardItem.url ||
                          storyboardItem.imageUrl || ''

      // 更新分镜图状态 - 只更新指定的帧（不保留旧图，清空占位靠生成中提示）
      const updatedStoryboards = (() => {
        const base = Array.isArray(storyboardImages) ? [...storyboardImages] : []
        base[index] = {
          ...(storyboardItem as any),
          sceneId: (scene as any)?.id,
          sceneIndex: index,
          url: newImageUrl,
          imageUrl: newImageUrl,
          thumbnailUrl: newImageUrl,
          firstFrameUrl: frameType === 'first' ? newImageUrl : '',
          lastFrameUrl: frameType === 'last' ? newImageUrl : '',
          error: undefined,
          isGenerating: undefined,
        }
        return base
      })()

      setStoryboardImages((prev: any[]) => {
        const next = [...(prev || [])]
        next[index] = { ...updatedStoryboards[index] }
        return next
      })

      setIsRegeneratingStoryboard(null)
      setIsRegeneratingSceneVideo(index)

      // 检查是否暂停
      await waitForWorkflowResume()

      // 2. 重新生成该场景的剧情视频
      setWorkflowStep('scenes')
      setWorkflowLoading(true)

      abortControllerRef.current = new AbortController()

      const sceneVideoResults = await runSceneVideoStage(scriptData.scenes, {
        storyboardResults: updatedStoryboards,
        consolePrefix: '[regenerateSingleFrame]',
        versionGroupId: vgId,
        sceneIndices: [index],
      })
      const videoItem = sceneVideoResults[index]

      // 检查错误
      if (videoItem && videoItem.error) {
        throw new Error(videoItem.error)
      }

      // 合并回全量场景视频数组（不保留旧视频：直接替换为新结果）
      setSceneVideos((prev: any[]) => {
        const next = [...(prev || [])]
        next[index] = {
          ...(videoItem as any),
          sceneId: (scene as any)?.id,
          sceneIndex: index,
          error: undefined,
        }
        return next
      })
      const finalSceneVideos = (() => {
        const base = Array.isArray(sceneVideos) ? [...sceneVideos] : []
        base[index] = {
          ...(videoItem as any),
          sceneId: (scene as any)?.id,
          sceneIndex: index,
          error: undefined,
        }
        return base
      })()

      setWorkflowLoading(false)

      // 检查是否暂停
      await waitForWorkflowResume()

      // 3. 重新生成完整视频
      setVideoData(null) // 清空旧的总视频

      const videoData = await runVideoComposeStage(finalSceneVideos, {
        script: scriptData,
        projectId: currentProjectId || undefined,
        versionId: currentEditVersionId.current || undefined,
        versionGroupId: vgId,
      })

      setWorkflowLoading(false)
      setIsRegeneratingStoryboard(null)

      if (videoData) {
        setVideoData(videoData)
        toast({
          title: frameType === 'first' ? t("firstFrameRegenerated") : t("lastFrameRegenerated"),
          description: t("newStoryboardReady", { index: index + 1 }),
        })
      } else {
        toast({
          title: frameType === 'first' ? t("firstFrameRegenerated") : t("lastFrameRegenerated"),
          description: t("videoComposeSkipped"),
        })
      }

    } catch (error) {
      // 失败不恢复原图：保持清空占位并写入错误
      const message = error instanceof Error ? error.message : t('regenerationFailed')
      setWorkflowError(message)
      setStoryboardImages((prev: any[]) => {
        const next = [...(prev || [])]
        next[index] = { sceneId: (scene as any)?.id, sceneIndex: index, url: '', imageUrl: '', thumbnailUrl: '', firstFrameUrl: '', lastFrameUrl: '', error: message, isGenerating: undefined }
        return next
      })

      // 如果是用户主动取消（暂停）
      if (error instanceof Error && error.name === 'AbortError') {
        console.log(`重新生成${frameType === 'first' ? '首帧' : '尾帧'}被用户暂停`)
        workflowInterruptedRef.current = true
        setWorkflowLoading(false)
        abortControllerRef.current = null
        setIsRegeneratingStoryboard(null)
        return
      }

      console.error(`重新生成${frameType === 'first' ? '首帧' : '尾帧'}失败:`, error)
      setWorkflowError(error instanceof Error ? error.message : t('regenerationFailed'))
      toast({
        title: t("regenerateFailed"),
        description: error instanceof Error ? error.message : t("retryLater"),
        variant: "destructive",
      })
      setWorkflowLoading(false)
      abortControllerRef.current = null
      setIsRegeneratingStoryboard(null)
    }
  }

  // 执行单个分镜图重新生成
  const handleConfirmRegenerateStoryboard = async () => {
    if (storyboardToRegenerate === null || !scriptData || !characterData || characterData.length === 0) {
      setShowRegenerateStoryboardDialog(false)
      setIsRegeneratingStoryboard(null)
      return
    }

    setShowRegenerateStoryboardDialog(false)
    const index = storyboardToRegenerate
    setIsRegeneratingStoryboard(index)
    setIsRegeneratingSceneVideo(null)
    // 不保留原图：先清空旧分镜与下游视频，分镜占位显示生成中，视频占位先显示等待（走到视频阶段再显示生成中）
    setStoryboardImages((prev: any[]) => {
      const next = [...(prev || [])]
      const cur = next[index] as any
      next[index] = { sceneId: cur?.sceneId ?? cur?.id, sceneIndex: index, url: '', imageUrl: '', thumbnailUrl: '', firstFrameUrl: '', lastFrameUrl: '', error: undefined, isGenerating: true }
      return next
    })
    setSceneVideos((prev: any[]) => {
      const next = [...(prev || [])]
      next[index] = { sceneId: scriptData.scenes[index]?.id, sceneIndex: index, videoUrl: '', prompt: scriptData.scenes[index]?.sceneVideoPrompt || '' }
      return next
    })
    setVideoData(null)

    // 生成版本组ID（用于关联同一批次的重新生成任务）
    const vgId = generateVersionGroupId()

    setWorkflowStep('storyboard')
    setWorkflowLoading(true)
    setWorkflowError(null)  // 初始化错误状态（与第一次生成一致）

    // 创建 AbortController 用于暂停（与第一次生成一致）
    abortControllerRef.current = new AbortController()

    try {
      const scene = scriptData.scenes[index]

      // 日志：记录即将发送的生成请求（与第一次生成一致）
      await beginLocalEdit(vgId, { kind: 'storyboard', itemId: scene.id })
      console.log('[operate] regenerate storyboard - request:', { sceneIndex: index, storyboardPrompt: scene.storyboardPrompt || scene.plot || scene.description })

      const storyboardResults = await runStoryboardStage(scriptData.scenes, {
        characterData,
        consolePrefix: '[operate]',
        versionGroupId: vgId,
        sceneIndices: [index],
      })
      const storyboardItem = storyboardResults[index]

      // 如果是错误结果（有 error 字段），将 workflowError 一并设置并中断后续流程
      if (storyboardItem && storyboardItem.error) {
        const errorMessage = storyboardItem.error
        setWorkflowError(errorMessage)
        throw new Error(errorMessage)
      }

      // 更新分镜图状态（在重新生成剧情视频之前，不保留旧图：直接替换为新结果）
      setStoryboardImages((prev: any[]) => {
        const next = [...(prev || [])]
        next[index] = {
          ...(storyboardItem as any),
          sceneId: (scene as any)?.id,
          sceneIndex: index,
          error: undefined,
          isGenerating: undefined,
        }
        return next
      })
      const updatedStoryboards = (() => {
        const base = Array.isArray(storyboardImages) ? [...storyboardImages] : []
        base[index] = {
          ...(storyboardItem as any),
          sceneId: (scene as any)?.id,
          sceneIndex: index,
          error: undefined,
          isGenerating: undefined,
        }
        return base
      })()

      setIsRegeneratingStoryboard(null)
      setIsRegeneratingSceneVideo(index)

      // 检查是否暂停（与第一次生成一致）
      await waitForWorkflowResume()

      // 只重新生成对应的剧情视频（与重新生成主角一致）
      setWorkflowStep('scenes')
      setWorkflowLoading(true)

      // 创建 AbortController 用于暂停（与第一次生成一致）
      abortControllerRef.current = new AbortController()

      const sceneVideoResults = await runSceneVideoStage(scriptData.scenes, {
        storyboardResults: updatedStoryboards,
        consolePrefix: '[handleConfirmRegenerateStoryboard]',
        versionGroupId: vgId,
        sceneIndices: [index],
      })
      const videoItem = sceneVideoResults[index]

      // 如果是错误结果（有 error 字段），直接抛出错误，中断后续的完整视频生成
      if (videoItem && videoItem.error) {
        throw new Error(videoItem.error)
      }

      // 合并回全量场景视频数组（不保留旧视频：直接替换为新结果）
      setSceneVideos((prev: any[]) => {
        const next = [...(prev || [])]
        next[index] = {
          ...(videoItem as any),
          sceneId: (scene as any)?.id,
          sceneIndex: index,
          error: undefined,
        }
        return next
      })
      const updatedSceneVideos = (() => {
        const base = Array.isArray(sceneVideos) ? [...sceneVideos] : []
        base[index] = {
          ...(videoItem as any),
          sceneId: (scene as any)?.id,
          sceneIndex: index,
          error: undefined,
        }
        return base
      })()

      setWorkflowLoading(false)

      // 检查是否暂停（与第一次生成一致）
      await waitForWorkflowResume()

      // 自动重新生成完整视频（与重新生成主角一致）
      setVideoData(null) // 清空旧的总视频，显示"生成中"状态

      // 使用通用函数生成完整视频
      const videoData = await runVideoComposeStage(updatedSceneVideos, {
        script: scriptData,
        projectId: currentProjectId || undefined,
        versionId: currentEditVersionId.current || undefined,
        versionGroupId: vgId,
      })

      if (!videoData) {
        setWorkflowLoading(false)
        setIsRegeneratingStoryboard(null)
        toast({
          title: t("videoComposeSkipped"),
          description: t("noValidSceneVideosSkipFinal"),
        })
      } else {
        setVideoData(videoData)
        setWorkflowLoading(false)
        setIsRegeneratingStoryboard(null)

        toast({
          title: t("storyboardRegenerated"),
          description: t("newStoryboardReady", { index: index + 1 }),
        })
      }
    } catch (error) {
      // 如果是用户主动取消（暂停），设置中断标志（与第一次生成一致）
      if (error instanceof Error && error.name === 'AbortError') {
        console.log('单个分镜图重新生成工作流被用户暂停')
        workflowInterruptedRef.current = true
        // 暂停时不设置 isGenerating 为 false，保持暂停按钮可见
        setWorkflowLoading(false)
        abortControllerRef.current = null
        setIsRegeneratingStoryboard(null)
        return
      }

      console.error('单个分镜图重新生成工作流错误:', error)
      setWorkflowError(error instanceof Error ? error.message : t('regenerationFailed'))
      toast({
        title: t("regenerationFailed"),
        description: error instanceof Error ? error.message : t("retryLater"),
        variant: "destructive",
      })

      // 只有在真正出错时才设置 isGenerating 为 false
      setWorkflowLoading(false)
      abortControllerRef.current = null
      setIsRegeneratingStoryboard(null)
    }
  }

  // 显示单个剧情视频重新生成确认弹窗
  const handleShowRegenerateSceneVideoDialog = (index: number) => {
    setSceneVideoToRegenerate(index)
    setShowRegenerateSceneVideoDialog(true)
  }
  // 执行单个剧情视频重新生成（使用通用函数）
  const handleConfirmRegenerateSceneVideo = async () => {
    if (sceneVideoToRegenerate === null || !scriptData || !characterData || characterData.length === 0) {
      setShowRegenerateSceneVideoDialog(false)
      setIsRegeneratingSceneVideo(null)
      return
    }

    setShowRegenerateSceneVideoDialog(false)
    const index = sceneVideoToRegenerate
    setIsRegeneratingSceneVideo(index)
    // 不保留原视频：先清空旧视频，靠占位显示生成中
    setSceneVideos((prev: any[]) => {
      const next = [...(prev || [])]
      next[index] = { sceneId: scriptData.scenes[index]?.id, sceneIndex: index, videoUrl: '', prompt: scriptData.scenes[index]?.sceneVideoPrompt || '' }
      return next
    })
    setVideoData(null)

    // 生成版本组ID（用于关联同一批次的重新生成任务）
    const vgId = generateVersionGroupId()

    // 设置工作流状态（与第一次生成一致）
    setWorkflowStep('scenes')
    setWorkflowLoading(true)
    setWorkflowError(null)  // 初始化错误状态（与第一次生成一致）

    // 创建 AbortController 用于暂停（与第一次生成一致）
    abortControllerRef.current = new AbortController()

    try {
      await beginLocalEdit(vgId, { kind: 'scene_video', itemId: scriptData.scenes[index].id })
      // 使用通用函数生成单个剧情视频
      const sceneVideoResults = await runSceneVideoStage(scriptData.scenes, {
        storyboardResults: storyboardImages,
        consolePrefix: '[operate] regenerate',
        versionGroupId: vgId,
        sceneIndices: [index],
      })
      const videoItem = sceneVideoResults[index]

      // 检查是否有错误
      if (videoItem.error) {
        setWorkflowError(videoItem.error)
        setWorkflowLoading(false)
        setIsRegeneratingSceneVideo(null)
        return
      }

      // 检查是否有有效的视频 URL
      if (!videoItem.videoUrl) {
        const errorMessage = t('sceneVideoRegenerateFailed')
        setWorkflowError(errorMessage)
        setWorkflowLoading(false)
        setIsRegeneratingSceneVideo(null)
        return
      }

      console.log('[operate] regenerate scene video - updated videoItem:', {
        sceneIndex: videoItem.sceneIndex,
        videoUrl: videoItem.videoUrl ? videoItem.videoUrl.substring(0, 80) + '...' : null
      })

      // 回填该场景剧情视频到 UI state（否则会一直停留在“生成中”，不保留旧视频）
      setSceneVideos((prev: any[]) => {
        const next = [...(prev || [])]
        next[index] = { ...(videoItem as any), sceneId: scriptData.scenes[index]?.id, sceneIndex: index, error: undefined }
        return next
      })
      const nextSceneVideos = (() => {
        const base = Array.isArray(sceneVideos) ? [...sceneVideos] : []
        base[index] = { ...(videoItem as any), sceneId: scriptData.scenes[index]?.id, sceneIndex: index, error: undefined }
        return base
      })()

      // 检查是否暂停（与第一次生成一致）
      await waitForWorkflowResume()

      // 自动重新生成完整视频（与单个主角一致）
      setVideoData(null) // 清空旧的总视频，显示"生成中"状态

      const mergedSceneVideos = nextSceneVideos

      const videoData = await runVideoComposeStage(mergedSceneVideos, {
        script: scriptData,
        projectId: currentProjectId || undefined,
        versionId: currentEditVersionId.current || undefined,
        versionGroupId: vgId,
      })

      if (!videoData) {
        setWorkflowLoading(false)
        setIsRegeneratingSceneVideo(null)
        toast({
          title: t("videoComposeSkipped"),
          description: t("noValidSceneVideosSkipFinal"),
        })
      } else {
        setVideoData(videoData)
        setWorkflowLoading(false)

        // 检查是否暂停（与第一次生成一致）
        await waitForWorkflowResume()

        if (videoData) {
          setWorkflowLoading(false)
        }

        toast({
          title: t("videoGeneratedSuccess"),
          description: t("newVideoAndFinalReady", { index: index + 1 }),
        })
        setIsRegeneratingSceneVideo(null)
      }

    } catch (error) {
      // 如果是用户主动取消（暂停），设置中断标志（与第一次生成一致）
      if (error instanceof Error && error.name === 'AbortError') {
        console.log('单个剧情视频重新生成工作流被用户暂停')
        workflowInterruptedRef.current = true
        // 暂停时不设置 isGenerating 为 false，保持暂停按钮可见
        setWorkflowLoading(false)
        abortControllerRef.current = null
        setIsRegeneratingSceneVideo(null)
        return
      }

      console.warn('单个剧情视频重新生成工作流错误:', error)
      setWorkflowError(error instanceof Error ? error.message : t('regenerationFailed'))
      // 只显示普通提示，不显示错误弹窗
      toast({
        title: t("regenerationFailed"),
        description: t("retryLater"),
      })

      // 只有在真正出错时才设置 isGenerating 为 false
      setWorkflowLoading(false)
      abortControllerRef.current = null
      setIsRegeneratingSceneVideo(null)
    }
  }

  // 从中断处继续工作流
  const resumeWorkflow = async () => {
    if (workflowStep === 'script' || !scriptData) {
      if (versionGroupIdRef.current) await handleRegenerateScript()
      else await handleSend()
      return
    }
    await handleResumeContinue()
  }

  // 暂停/继续工作流
  const handlePauseResumeWorkflow = async () => {
    const newPausedState = !workflowPausedRef.current
    console.log(`工作流${newPausedState ? t('workflowPaused') : t('workflowResumed')}`)
    workflowPausedRef.current = newPausedState
    setWorkflowPaused(newPausedState)

    // 如果暂停，先等待已发送的 API 请求完成（Pusher 回调回来），再真正暂停
    if (newPausedState) {
      // 检查是否有正在等待的 Pusher 任务
      const pendingTaskIds = Array.from(pendingTasksRef.current.keys())
      console.log(`[暂停] 检查待完成的任务: ${pendingTaskIds.length} 个任务`)

      if (pendingTaskIds.length > 0) {
        console.log(`[暂停] 等待 ${pendingTaskIds.length} 个任务完成...`)
        setWorkflowLoading(true) // 保持加载状态

        // 等待所有 pending 任务完成
        const pendingPromises = Array.from(pendingTasksRef.current.values()).map(
          (task) => new Promise((resolve) => {
            // 用一个临时变量存储原来的 resolve
            const originalResolve = task.resolve
            task.resolve = (data: any) => {
              originalResolve(data)
              resolve(data)
            }
            // 设置一个超时，防止任务永远不完成
            setTimeout(() => {
              console.log(`[暂停] 任务超时，继续暂停流程`)
              resolve(null)
            }, 60000) // 60秒超时
          })
        )

        await Promise.all(pendingPromises)
        console.log(`[暂停] 所有任务完成，继续暂停流程`)
      }

      // 现在所有已发送的请求都有结果了，可以安全地取消新的请求
      if (abortControllerRef.current) {
        console.log('[暂停] 取消新请求')
        abortControllerRef.current.abort()
        abortControllerRef.current = null
      }

      // 停止加载状态
      setWorkflowLoading(false)
    }

    // 如果是从暂停状态继续，并且工作流被中断过，从中断处继续工作流
    if (!newPausedState && workflowInterruptedRef.current) {
      console.log('从暂停状态恢复，从中断处继续工作流')
      workflowInterruptedRef.current = false
      try {
        await resumeWorkflow()
      } catch (error) {
        console.error('继续工作流失败:', error)
      }
    }
  }

  // 通用下载文件（图片/视频）
  const handleDownloadFile = async (url?: string, filename?: string, key?: string) => {
    if (!url) {
      toast({
        title: t("downloadFailed"),
        description: t("noFileToDownload"),
        variant: "destructive",
      })
      return
    }

    const downloadKey = key || filename || url.split('/').pop() || Date.now().toString()
    setDownloadingKey(downloadKey)
    setDownloadProgress(0)

    try {
      // 检查是否是 Kie.ai 的 URL（需要先转换）
      let finalUrl = url
      if (url.includes('kie.ai') || url.includes('tempfile.')) {
        try {
          const downloadResp = await fetch('/api/ai/kie/download-url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url })
          })
          const downloadData = await downloadResp.json()
          if (downloadData.success && downloadData.downloadUrl) {
            finalUrl = downloadData.downloadUrl
          }
        } catch (e) {
          console.error('获取下载 URL 失败:', e)
        }
      }

      // 尝试使用 fetch 流式下载以显示进度（若被 CORS 限制则回退到直接打开链接下载）
      const resp = await fetch(finalUrl)
      if (!resp.ok) throw new Error(t('downloadFailed'))

      const contentLength = resp.headers.get('content-length')
      if (!resp.body || !contentLength) {
        // 回退：使用 a 标签直接下载（不可获取进度）
        const a = document.createElement('a')
        a.href = url
        a.download = filename || url.split('/').pop() || 'file'
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        document.body.appendChild(a)
        a.click()
        a.remove()
        toast({
          title: t("downloadStarted"),
          description: filename || t("fileDownloading"),
        })
        setDownloadingKey(null)
        setDownloadProgress(null)
        return
      }

      const total = parseInt(contentLength, 10)
      const reader = resp.body.getReader()
      const chunks: Uint8Array[] = []
      let received = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          chunks.push(value)
          received += value.length
          setDownloadProgress(Math.round((received / total) * 100))
        }
      }

      const blob = new Blob(chunks as any)
      const downloadUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = downloadUrl
      a.download = filename || url.split('/').pop() || 'file'
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(downloadUrl)

      toast({
        title: t("downloadCompleted"),
        description: filename || t("fileDownloaded"),
      })
    } catch (error) {
      // 如果 fetch 出错，降级到 a 标签下载尝试
      try {
        const a = document.createElement('a')
        a.href = url
        a.download = filename || url.split('/').pop() || 'file'
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        document.body.appendChild(a)
        a.click()
        a.remove()
        toast({
          title: t("downloadStarted"),
          description: filename || t("fileDownloading"),
        })
      } catch (err) {
        toast({
          title: t("downloadFailed"),
          description: error instanceof Error ? error.message : t("retryLater"),
          variant: "destructive",
        })
      }
    } finally {
      setDownloadingKey(null)
      setDownloadProgress(null)
    }
  }

  // 编辑剧情后，在保存脚本后自动重新生成后续步骤（主角 -> 分镜图 -> 剧情视频 -> 完整视频）
  // 注意：保存脚本后 setScriptData 是异步的，因此这里必须使用保存时的脚本快照，避免读到旧的 scriptData。
  const handleAutoRegenerateAfterSave = async (scriptOverride?: any) => {
    const scriptSnapshot = scriptOverride ?? scriptData
    if (!scriptSnapshot) return
    setWorkflowLoading(true)
    setIsGenerating(true)
    setWorkflowError(null)

    // 生成版本组ID（用于关联同一批次的重新生成任务）
    const vgId = generateVersionGroupId()

    try {
      // 生成主角（使用正式 API）
      const finalCharacterData = await runCharacterStage(scriptSnapshot.characters, {
        consolePrefix: '[handleAutoRegenerateAfterSave]',
        versionGroupId: vgId,
        fallbackTitle: scriptSnapshot?.title || 'protagonist',
      })
      setCharacterData(finalCharacterData)

      // 生成分镜图
      const storyboardResults = await runStoryboardStage(scriptSnapshot.scenes, {
        characterData: finalCharacterData,
        consolePrefix: '[handleAutoRegenerateAfterSave]',
        versionGroupId: vgId,
        aspectRatio: scriptSnapshot?.aspectRatio || aspectRatio,
      })
      setStoryboardImages(storyboardResults)

      // 自动重新生成剧情视频
      const sceneVideosResults = await runSceneVideoStage(scriptSnapshot.scenes, {
        storyboardResults,
        consolePrefix: '[handleAutoRegenerateAfterSave]',
        versionGroupId: vgId,
        aspectRatio: scriptSnapshot?.aspectRatio || aspectRatio,
      })
      setSceneVideos(sceneVideosResults)

      // 使用通用函数生成完整视频
      const videoData = await runVideoComposeStage(sceneVideosResults, {
        script: scriptSnapshot,
        projectId: currentProjectId || undefined,
        versionId: currentEditVersionId.current || undefined,
        versionGroupId: vgId,
      })

      if (!videoData) {
        setWorkflowLoading(false)
        toast({
          title: t("videoComposeSkipped"),
          description: t("noValidSceneVideosSkipFinal"),
        })
        setIsGenerating(false)
      } else {
        setVideoData(videoData)

        setWorkflowLoading(false)

        toast({
          title: t("videoGeneratedSuccess"),
          description: t("videoReady"),
        })

        // 工作流完成，设置生成状态为 false（与第一次生成一致）
        setIsGenerating(false)
      }

    } catch (error) {
      // 如果是用户主动取消（暂停），设置中断标志
      if (error instanceof Error && error.name === 'AbortError') {
        console.log('自动重新生成工作流被用户暂停')
        workflowInterruptedRef.current = true
        // 暂停时不设置 isGenerating 为 false，保持暂停按钮可见
        setWorkflowLoading(false)
        abortControllerRef.current = null
        return
      }

      console.error('自动重新生成工作流错误:', error)
      setWorkflowError(error instanceof Error ? error.message : t('autoRegenerateFailed'))
      toast({
        title: t("autoGenerationFailed"),
        description: error instanceof Error ? error.message : t("retryLater"),
        variant: "destructive",
      })

      // 只有在真正出错时才设置 isGenerating 为 false
      setIsGenerating(false)
      setWorkflowLoading(false)
      abortControllerRef.current = null
    }
  }

  // 从恢复的项目继续生成（跳过已完成步骤）
  const handleResumeContinue = async () => {
    if (!scriptData) {
      console.log('[恢复继续生成] ❌ 没有脚本数据')
      toast({
        title: t("resume.noScript"),
        variant: "destructive",
      })
      return
    }

    const startStep = getResumeStep(scriptData, characterData, storyboardImages, sceneVideos, videoData?.url, generationMode)
    if (startStep === 'idle') {
      toast({ title: t("resume.alreadyCompleted") })
      return
    }

    setWorkflowStep(startStep)
    setWorkflowLoading(true)
    setIsGenerating(true)
    setWorkflowError(null)

    // 继续生成时使用已有的版本ID，不生成新的版本组ID
    // versionGroupIdRef.current 可能为 null（如果是旧项目），这是正常的
    const vgId = versionGroupIdRef.current
    console.log('[恢复继续生成] 使用版本组ID:', vgId ?? '(无)')

    // 用于存储各步骤结果
    let finalCharacterData = characterData
    let storyboardResults = storyboardImages
    let sceneVideosResults = sceneVideos

    try {
      // ========== 主角生成步骤 ==========
      if (startStep === 'character') {
        console.log('[恢复继续生成] 执行: 主角生成')
        const characters = scriptData.characters.map((character: any) => ({
          ...character,
          ...characterData.find(saved => saved && String(saved.id) === String(character.id)),
        }))
        finalCharacterData = await runCharacterStage(characters, {
          skipCompleted: true,
          consolePrefix: '[恢复继续生成]',
          versionGroupId: vgId ?? undefined,
          fallbackTitle: scriptData?.title || 'protagonist',
        })
        setCharacterData(finalCharacterData)
      }

      // ========== 分镜图生成步骤 ==========
      if (startStep === 'character' || startStep === 'storyboard') {
        console.log('[恢复继续生成] 执行: 分镜图生成')
        storyboardResults = await runStoryboardStage(scriptData.scenes, {
          characterData: finalCharacterData,
          consolePrefix: '[恢复继续生成]',
          versionGroupId: vgId ?? undefined,
          aspectRatio: scriptData?.aspectRatio || aspectRatio,
          existingResults: storyboardImages,
          shouldSkipExisting: (existing, i) => isStoryboardComplete(existing, scriptData.scenes[i], generationMode),
          resumeMissingFrames: generationMode === 'first-last-frame',
        })
        setStoryboardImages(storyboardResults)
        const incomplete = scriptData.scenes.findIndex((scene: any, i: number) =>
          !isStoryboardComplete(storyboardResults[i], scene, generationMode))
        if (incomplete >= 0) throw new Error(storyboardResults[incomplete]?.error || t('storyboardGenerationFailed'))
      }

      // ========== 剧情视频生成步骤 ==========
      if (startStep === 'character' || startStep === 'storyboard' || startStep === 'scenes') {
        console.log('[恢复继续生成] 执行: 剧情视频生成')
        sceneVideosResults = await runSceneVideoStage(scriptData.scenes, {
          storyboardResults,
          consolePrefix: '[恢复继续生成]',
          versionGroupId: vgId ?? undefined,
          aspectRatio: scriptData?.aspectRatio || aspectRatio,
          existingResults: sceneVideos,
          shouldSkipExisting: (existing, i) => !!existing?.videoUrl &&
            isStoryboardComplete(storyboardImages[i], scriptData.scenes[i], generationMode),
        })
        setSceneVideos(sceneVideosResults)
      }

      // ========== 完整视频生成步骤 ==========
      console.log('[恢复继续生成] 执行: 完整视频生成')

      const videoData = await runVideoComposeStage(sceneVideosResults, {
        script: scriptData,
        projectId: currentProjectId || undefined,
        versionId: currentEditVersionId.current || undefined,
        versionGroupId: vgId ?? undefined,
      })

      if (!videoData) {
        setWorkflowLoading(false)
        toast({
          title: t("videoComposeSkipped"),
          description: t("noValidSceneVideosSkipFinal"),
        })
        setIsGenerating(false)
      } else {
        setVideoData(videoData)
        console.log('[恢复继续生成] videoData 已设置:', { url: videoData.url, thumbnail: videoData.thumbnailUrl })
        setWorkflowLoading(false)
        toast({
          title: t("videoGeneratedSuccess"),
          description: t("videoReady"),
        })
        setIsGenerating(false)
      }

    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        console.log('[恢复继续生成] 用户暂停')
        workflowInterruptedRef.current = true
        setWorkflowLoading(false)
        abortControllerRef.current = null
        return
      }

      console.error('[恢复继续生成] 错误:', error)
      setWorkflowError(error instanceof Error ? error.message : t('autoRegenerateFailed'))
      toast({
        title: t("autoGenerationFailed"),
        description: error instanceof Error ? error.message : t("retryLater"),
        variant: "destructive",
      })
      setIsGenerating(false)
      setWorkflowLoading(false)
      abortControllerRef.current = null
    }
  }

  // =============================================
  // 剧情编辑功能已暂时禁用（因数据库保存逻辑不完整）
  // =============================================
  // // 开始编辑脚本
  // const handleStartEditScript = () => {
  //   if (scriptData) {
  //     setEditedScriptData(JSON.parse(JSON.stringify(scriptData))) // 深拷贝
  //     setIsEditingScript(true)
  //     setShowScriptPreview(true)
  //   }
  // }

  // 保存编辑的脚本
  // =============================================
  // 剧情编辑功能已暂时禁用（因数据库保存逻辑不完整）
  // =============================================
  // const handleSaveEditedScript = async () => {
  //   if (editedScriptData) {
  //     setScriptData(editedScriptData)
  //     setIsEditingScript(false)
  //     setShowScriptPreview(false)
  //
  //     // 清空后续步骤，开始自动重新生成工作流
  //     setCharacterData([])
  //     setStoryboardImages([])
  //     setSceneVideos([])
  //     setVideoData(null)
  //     toast({
  //       title: t("scriptSaved"),
  //       description: t("canContinueGenerateCharacter"),
  //     })
  //     // 保存后自动生成后续步骤
  //     void handleAutoRegenerateAfterSave(editedScriptData)
  //   }
  // }

  // // 取消编辑脚本
  // const handleCancelEditScript = () => {
  //   setIsEditingScript(false)
  //   setEditedScriptData(null)
  // }

  // // 更新场景
  // const handleUpdateScene = (sceneId: number, field: string, value: any) => {
  //   if (!editedScriptData) return
  //
  //   const updatedScenes = editedScriptData.scenes.map((scene: any) => {
  //     if (scene.id === sceneId) {
  //       return { ...scene, [field]: value }
  //     }
  //     return scene
  //   })
  //
  //   // 重新计算总时长
  //   const totalDuration = updatedScenes.reduce((sum: number, scene: any) => sum + (scene.duration || 5), 0)
  //
  //   setEditedScriptData({
  //     ...editedScriptData,
  //     scenes: updatedScenes,
  //     totalDuration
  //   })
  // }

  // // 删除场景
  // const handleDeleteScene = (sceneId: number) => {
  //   if (!editedScriptData) return
  //
  //   // 找到要删除的场景索引
  //   const deletedSceneIndex = editedScriptData.scenes.findIndex((scene: any) => scene.id === sceneId)
  //   if (deletedSceneIndex === -1) return
  //
  //   const updatedScenes = editedScriptData.scenes
  //     .filter((scene: any) => scene.id !== sceneId)
  //     .map((scene: any, index: number) => ({ ...scene, id: index + 1 })) // 重新编号
  //
  //   // 重新计算总时长
  //   const totalDuration = updatedScenes.reduce((sum: number, scene: any) => sum + (scene.duration || 5), 0)
  //
  //   // 同步删除对应的 storyboard 数据
  //   const updatedStoryboards = storyboardImages
  //     .filter((sb: any) => sb.sceneIndex !== deletedSceneIndex)
  //     .map((sb: any, index: number) => ({
  //       ...sb,
  //       sceneIndex: index // 重新编号
  //     }))
  //
  //   // 同步删除对应的 video 数据
  //   const updatedSceneVideos = sceneVideos
  //     .filter((sv: any) => sv.sceneIndex !== deletedSceneIndex)
  //     .map((sv: any, index: number) => ({
  //       ...sv,
  //       sceneIndex: index // 重新编号
  //     }))
  //
  //   setEditedScriptData({
  //     ...editedScriptData,
  //     scenes: updatedScenes,
  //     totalDuration
  //   })
  //   setStoryboardImages(updatedStoryboards)
  //   setSceneVideos(updatedSceneVideos)
  // }

  // // 添加场景（自动生成plot）
  // const handleAddScene = async () => {
  //   if (!editedScriptData || isGeneratingScenePlot) return
  //
  //   setIsGeneratingScenePlot(true)
  //   const newSceneIndex = editedScriptData.scenes.length
  //
  //   // 先添加一个空场景（带加载状态）
  //   const emptyScene = {
  //     id: newSceneIndex + 1,
  //     duration: 5,
  //     plot: t("newScenePlot"),
  //     narration: "",
  //     visualElements: [],
  //     isGenerating: true // 标记正在生成
  //   }
  //
  //   const updatedScenesWithLoading = [...editedScriptData.scenes, emptyScene]
  //   const totalDurationWithLoading = updatedScenesWithLoading.reduce((sum: number, scene: any) => sum + (scene.duration || 5), 0)
  //
  //   setEditedScriptData({
  //     ...editedScriptData,
  //     scenes: updatedScenesWithLoading,
  //     totalDuration: totalDurationWithLoading
  //   })
  //
  //   // 调用AI生成plot
  //   try {
  //     const response = await fetch('/api/ai/generate-scene-plot', {
  //       method: 'POST',
  //       headers: { 'Content-Type': 'application/json' },
  //       body: JSON.stringify({
  //         storyTitle: editedScriptData.title,
  //         summary: editedScriptData.description,
  //         existingScenes: editedScriptData.scenes,
  //         newSceneIndex: newSceneIndex,
  //         aspectRatio: editedScriptData.aspectRatio || '16:9',
  //         targetDuration: 5,
  //       }),
  //     })
  //
  //     if (!response.ok) {
  //       const errorData = await response.json().catch(() => ({}))
  //       toast({
  //         title: t("generatePlotFailed"),
  //         description: errorData.error || t("retryLater"),
  //         variant: "destructive",
  //       })
  //       // 生成失败时移除空场景
  //       const updatedScenesFailed = editedScriptData.scenes
  //       setEditedScriptData({
  //         ...editedScriptData,
  //         scenes: updatedScenesFailed,
  //         totalDuration: updatedScenesFailed.reduce((sum: number, scene: any) => sum + (scene.duration || 5), 0)
  //       })
  //       return
  //     }
  //
  //     const result = await response.json()
  //
  //     if (result.success && result.data) {
  //       // Get aspect ratio from previous scene or use default
  //       const previousScene = editedScriptData.scenes[newSceneIndex - 1]
  //       const newAspectRatio = previousScene?.aspectRatio || editedScriptData.aspectRatio || '16:9'
  //
  //       // AI成功生成plot，更新新场景
  //       const generatedScene = {
  //         id: newSceneIndex + 1,
  //         duration: result.data.duration || 5,
  //         aspectRatio: newAspectRatio,
  //         plot: result.data.description || result.data.plot || t("newScenePlot"),
  //         narration: result.data.narration || "",
  //         visualElements: result.data.visualElements || [],
  //         storyboardPrompt: result.data.storyboardPrompt || '',
  //         sceneVideoPrompt: result.data.sceneVideoPrompt || '',
  //         transition: result.data.transition || 'cut',
  //         characterIds: result.data.characterIds || [],
  //         storyboardCharacterImages: result.data.storyboardCharacterImages || [],
  //         isGenerating: false
  //       }
  //
  //       const finalScenes = [...editedScriptData.scenes, generatedScene]
  //       const finalDuration = finalScenes.reduce((sum: number, scene: any) => sum + (scene.duration || 5), 0)
  //
  //       setEditedScriptData({
  //         ...editedScriptData,
  //         scenes: finalScenes,
  //         totalDuration: finalDuration
  //       })
  //
  //       toast({
  //         title: t("plotGeneratedSuccess"),
  //         description: t("plotGeneratedForNewScene"),
  //       })
  //       // 分镜图/剧情视频/完整视频在用户点击「保存编辑」后由 handleAutoRegenerateAfterSave 统一生成
  //     } else {
  //       throw new Error(result.error || 'Failed to generate plot')
  //     }
  //   } catch (error) {
  //     console.error('生成plot失败:', error)
  //     toast({
  //       title: t("generatePlotFailed"),
  //       description: t("retryLater"),
  //       variant: "destructive",
  //     })
  //     // 生成失败时移除空场景
  //     const updatedScenesFailed = editedScriptData.scenes
  //     setEditedScriptData({
  //       ...editedScriptData,
  //       scenes: updatedScenesFailed,
  //       totalDuration: updatedScenesFailed.reduce((sum: number, scene: any) => sum + (scene.duration || 5), 0)
  //     })
  //   } finally {
  //     setIsGeneratingScenePlot(false)
  //   }
  // }

  // 开始编辑主角
  const handleStartEditCharacter = (character?: any) => {
    if (character) {
      const copy = JSON.parse(JSON.stringify(character)) // 深拷贝
      // 始终确保 prompt 和 generationPrompt 同步，避免保存时比较不一致
      const inferred = copy.generationPrompt ?? copy.generation_prompt ?? copy.prompt ?? (copy.description ? `realistic portrait, mid-shot, soft key light, ${copy.description}` : `realistic portrait, mid-shot, soft key light, ${copy.name ?? 'character'}`)
      copy.prompt = inferred
      copy.generationPrompt = inferred
      setEditedCharacterData(copy)
      setIsEditingCharacter(true)
      setCharacterEditMode('none') // 重置编辑模式
      setShowCharacterPreview(true)
    }
  }

  // 显示编辑主角保存确认弹窗
  const handleShowSaveEditCharacterDialog = () => {
    setShowSaveEditCharacterDialog(true)
  }

  // 执行保存编辑的主角
  const handleConfirmSaveEditedCharacter = async () => {
    // 先关闭确认弹窗、编辑弹窗和详情弹窗，并清空选中状态，避免确认后仍看到「主角详情」或关闭动画时闪现 Close 按钮
    const dataToSave = editedCharacterData ? { ...editedCharacterData } : null
    const wasUploadingImage = Boolean(characterImageFile)

    setShowSaveEditCharacterDialog(false)
    setIsEditingCharacter(false)
    setShowCharacterPreview(false)
    setEditedCharacterData(null)
    setCharacterImageFile(null)
    setCharacterEditMode('none')

    // 记录本次编辑是否包含用户上传的新图片（File 对象），必须在清理状态之前读取
    const uploadedThisEditAtSave = wasUploadingImage

    if (dataToSave && characterData && scriptData) {
      // 查找原始主角数据，检查图片和 prompt 是否被修改
      const originalCharacter = characterData.find(char => char.id === dataToSave.id)
      const originalImageUrl = originalCharacter ? (originalCharacter.imageUrl ?? originalCharacter.thumbnailUrl ?? '') : ''

      // 更宽松的比较：使用任意一个可用的 prompt 字段
      const originalPrompt = originalCharacter
        ? (originalCharacter.generationPrompt ?? originalCharacter.prompt ?? originalCharacter.generation_prompt ?? '')
        : ''

      // 如果用户刚刚上传了图片，则优先使用上传图片
      const imageProvided = Boolean(dataToSave.imageUrl && dataToSave.imageUrl !== originalImageUrl)
      const imageChanged = uploadedThisEditAtSave || imageProvided

      // 检查 prompt 是否被修改 - 更宽松的比较
      const currentPrompt = dataToSave.generationPrompt || dataToSave.prompt || ''
      const promptChanged = currentPrompt.trim() !== originalPrompt.trim()

      // 如果没有上传新图片且没有修改 prompt，则提示未做修改
      if (!imageChanged && !promptChanged) {
        toast({
          title: t("noChanges"),
          description: t("uploadNewImageOrEditPrompt"),
        })
        return
      }

      // 生成版本组ID（用于关联同一批次的重新生成任务）
      // 如果修改了 prompt 或图片，都需要创建新版本
      const vgId = generateVersionGroupId()

      try {
        await beginLocalEdit(vgId, {
          kind: 'character', itemId: dataToSave.id,
          imageUrl: imageChanged ? dataToSave.imageUrl : undefined,
          prompt: promptChanged ? currentPrompt : undefined,
        })
      } catch (error) {
        setWorkflowError(error instanceof Error ? error.message : t('regenerateFailed'))
        return
      }
      let finalCharacterData = { ...dataToSave, ...(imageChanged ? { thumbnailUrl: dataToSave.imageUrl } : {}) }

        // 如果修改了 prompt 但没有上传新图片，需要重新生成主角图片
      if (promptChanged && !imageChanged) {
        setWorkflowLoading(true)
        setWorkflowStep('character')
        setIsRegeneratingCharacterId(dataToSave.id)

        toast({
          title: t("regeneratingCharacterImage"),
          description: t("pleaseWait"),
        })

        try {
          // 调用 AI 重新生成主角图片
          const singleResult = await generateCharacterForSingle({
            localRetry: true,
            character: {
              ...finalCharacterData,
              generationPrompt: currentPrompt,
            },
            allCharactersSnapshot: characterData,
            consolePrefix: '[edit-character]',
            versionId: currentEditVersionId.current || undefined,
            versionGroupId: vgId,
          })

          if (singleResult?.imageUrl) {
            finalCharacterData = {
              ...finalCharacterData,
              imageUrl: singleResult.imageUrl,
              thumbnailUrl: (singleResult as any).thumbnailUrl || singleResult.imageUrl
            }
          }
        } catch (error) {
          console.error('重新生成主角图片失败:', error)
          toast({
            title: t("regenerateFailed"),
            description: t("retryLater"),
            variant: "destructive",
          })
          setWorkflowLoading(false)
          setIsRegeneratingCharacterId(null)
          return
        }

        // 清除「重新生成中」状态
        setIsRegeneratingCharacterId(null)
        setWorkflowLoading(false)
      }

      // 更新主角数据
      const updatedCharacters = characterData.map(char =>
        char.id === dataToSave.id ? finalCharacterData : char
      )
      setCharacterData(updatedCharacters)

      // 同步更新 scriptData.characters（如果存在），保证所有地方读取到最新主角数据
      if (scriptData && Array.isArray(scriptData.characters)) {
        setScriptData({
          ...scriptData,
          characters: updatedCharacters
        })
      }

      // 提示保存成功
      if (imageChanged) {
        toast({
          title: t("imageUpdated"),
          description: t("characterImageUpdated"),
        })
      } else if (promptChanged) {
        toast({
          title: t("promptUpdated"),
          description: t("characterImageRegenerated"),
        })
      }

      // 如果修改了图片或 prompt，分析哪些分镜图需要重新生成（包含修改主角的场景）
      if (imageChanged || promptChanged) {
        const targetIndices = scriptData.scenes
          .map((scene: any, index: number) => sceneUsesCharacter(scene, finalCharacterData) ? index : -1)
          .filter((index: number) => index >= 0)

        // 不保留原图：先清空受影响的分镜与下游视频，分镜占位显示生成中，视频占位先显示等待
        // 只重新生成包含修改主角的场景的分镜图

        if (targetIndices.length > 0) {
          // 先落库清空态，避免旧图闪现
          setStoryboardImages((prev: any[]) => {
            const next = [...(prev || [])]
            targetIndices.forEach((i: number) => {
              const cur = next[i] as any
              next[i] = { sceneId: cur?.sceneId ?? cur?.id, sceneIndex: i, url: '', imageUrl: '', thumbnailUrl: '', firstFrameUrl: '', lastFrameUrl: '', error: undefined, isGenerating: true }
            })
            return next
          })
          setSceneVideos((prev: any[]) => {
            const next = [...(prev || [])]
            targetIndices.forEach((i: number) => {
              next[i] = { sceneId: scriptData.scenes[i]?.id, sceneIndex: i, videoUrl: '', prompt: scriptData.scenes[i]?.sceneVideoPrompt || '' }
            })
            return next
          })
          setVideoData(null)
          toast({
            title: t("imageUpdated"),
            description: t("regeneratingStoryboardsWithCharacter", { name: finalCharacterData.name, count: targetIndices.length }),
          })

          try {
            // 只重新生成包含该主角的场景的分镜图
            setWorkflowStep('storyboard')
            setWorkflowLoading(true)
            // 设置「重新生成中」状态（设为第一个需要重新生成的场景索引）
            setIsRegeneratingStoryboard(targetIndices[0])

            // 只重新生成包含该主角的场景的分镜图

            const regeneratedStoryboards = await runStoryboardStage(scriptData.scenes, {
              characterData: updatedCharacters,
              consolePrefix: '[edit-character]',
              versionGroupId: vgId,
              sceneIndices: targetIndices,
            })

            // 把重新生成的分镜图写回完整数组（不保留旧图：直接替换为新结果）
            setStoryboardImages((prev: any[]) => {
              const next = [...(prev || [])]
              regeneratedStoryboards.forEach((item: any, index: number) => {
                if (item) next[index] = { ...item, error: undefined, isGenerating: undefined }
              })
              return next
            })
            const updatedStoryboardImages = (() => {
              const base = Array.isArray(storyboardImages) ? [...storyboardImages] : []
              regeneratedStoryboards.forEach((item: any, index: number) => {
                if (item) base[index] = { ...item, error: undefined, isGenerating: undefined }
              })
              return base
            })()

            // 清除分镜图「重新生成中」状态
            setIsRegeneratingStoryboard(null)
            setIsRegeneratingSceneVideo(targetIndices[0])

            const regeneratedSceneVideos = await runSceneVideoStage(scriptData.scenes, {
              storyboardResults: updatedStoryboardImages,
              consolePrefix: '[edit-character]',
              versionGroupId: vgId,
              sceneIndices: targetIndices,
            })

            // 保存剧情视频到数据库（不保留旧视频：直接替换为新结果）
            setSceneVideos((prev: any[]) => {
              const next = [...(prev || [])]
              regeneratedSceneVideos.forEach((video: any, index: number) => {
                if (video) next[index] = { ...video, error: undefined }
              })
              return next
            })
            const allSceneVideos = (() => {
              const base = Array.isArray(sceneVideos) ? [...sceneVideos] : []
              regeneratedSceneVideos.forEach((video: any, index: number) => {
                if (video) base[index] = { ...video, error: undefined }
              })
              return base
            })()

            // 清除剧情视频「重新生成中」状态
            setIsRegeneratingSceneVideo(null)
            setWorkflowLoading(false)

            // 重新生成完整视频
            setVideoData(null) // 清空旧的总视频，显示"生成中"状态

            // 使用通用函数生成完整视频
            const videoDataResult = await runVideoComposeStage(allSceneVideos, {
              script: scriptData,
              projectId: currentProjectId || undefined,
              versionId: currentEditVersionId.current || undefined,
              versionGroupId: vgId,
              useAbortSignal: false,
            })

            if (videoDataResult) {
              setVideoData(videoDataResult)
              setWorkflowLoading(false)

              toast({
                title: t("regenerateCompleted"),
                description: t("characterUpdatedAll", { name: finalCharacterData.name }),
              })
            } else {
              setWorkflowLoading(false)
              toast({
                title: t("videoComposeSkipped"),
                description: t("noValidSceneVideosSkipFinal"),
              })
            }

          } catch (error) {
            console.error('重新生成分镜图/剧情视频/总视频失败:', error)
            setWorkflowLoading(false)
            toast({
              title: t("autoRegenerateFailedTitle"),
              description: t("manuallyRegenerateNextSteps"),
              variant: "destructive",
            })
          }
        }
      }
    }
  }

  // 取消编辑主角
  const handleCancelEditCharacter = () => {
    setIsEditingCharacter(false)
    setEditedCharacterData(null)
    setCharacterImageFile(null)
    setCharacterEditMode('none')
  }

  // 开始编辑分镜图
  const handleStartEditStoryboard = (index: number, frameType?: 'first' | 'last') => {
    if (storyboardImages[index]) {
      const sb = storyboardImages[index]
      const dataToEdit = JSON.parse(JSON.stringify(sb))
      dataToEdit.prompt ||= scriptData?.scenes[index]?.storyboardPrompt || ''

      // 如果是首尾帧模式且有尾帧，根据传入的 frameType 设置编辑数据
      if (sb.lastFrameUrl && sb.lastFrameUrl !== sb.firstFrameUrl && frameType) {
        if (frameType === 'first') {
          // 只编辑首帧
          dataToEdit.prompt = sb.firstFramePrompt || scriptData?.scenes[index]?.firstFramePrompt || sb.prompt || ''
          dataToEdit.url = sb.firstFrameUrl || sb.url
          dataToEdit.isEditingFirstFrame = true
        } else {
          // 只编辑尾帧
          dataToEdit.prompt = sb.lastFramePrompt || scriptData?.scenes[index]?.lastFramePrompt || ''
          dataToEdit.url = sb.lastFrameUrl
          dataToEdit.isEditingLastFrame = true
          dataToEdit.lastFrameUrl = sb.lastFrameUrl  // 确保 lastFrameUrl 被复制
          dataToEdit.firstFrameUrl = sb.firstFrameUrl  // 保留首帧 URL
        }
      }

      setEditedStoryboardData(dataToEdit)
      setEditingStoryboardIndex(index)
      setIsEditingStoryboard(true)
      setShowStoryboardPreview(true)
      setStoryboardEditMode('none')
    }
  }

  // 显示编辑分镜图保存确认弹窗
  const handleShowSaveEditStoryboardDialog = () => {
    setShowSaveEditStoryboardDialog(true)
  }

  // 执行保存编辑的分镜图
  const handleConfirmSaveEditedStoryboard = async () => {
    // 先关闭确认弹窗、编辑弹窗和详情弹窗，并清空选中状态，避免确认后仍看到「分镜图详情」或关闭动画时闪现 Close 按钮
    const indexToSave = editingStoryboardIndex
    const dataToSave = editedStoryboardData ? { ...editedStoryboardData } : null
    if (!dataToSave || indexToSave === null || !scriptData) return
    const scene = scriptData.scenes[indexToSave]
    const original = storyboardImages[indexToSave]
    const frame = dataToSave.isEditingFirstFrame ? 'first' : dataToSave.isEditingLastFrame ? 'last' : undefined
    const promptKey = frame ? `${frame}FramePrompt` : 'storyboardPrompt'
    const previousUrl = frame === 'last' ? original.lastFrameUrl : original.url
    const previousPrompt = frame ? original[promptKey] || scene[promptKey] : original.prompt || scene.storyboardPrompt
    const prompt = (dataToSave.prompt || '').trim()
    const changedPrompt = prompt !== (previousPrompt || '').trim()
    const imageUrl = dataToSave.url && dataToSave.url !== previousUrl ? dataToSave.url : undefined

    setShowSaveEditStoryboardDialog(false)
    if (imageUrl && changedPrompt) {
      toast({ title: t('cannotDoBoth'), description: t('chooseImageOrPrompt') })
      return
    }
    if (!imageUrl && (!changedPrompt || !prompt)) {
      toast({ title: t('noChanges'), description: t('uploadNewImageOrEditPrompt') })
      return
    }

    setIsEditingStoryboard(false)
    setShowStoryboardPreview(false)
    setEditingStoryboardIndex(null)
    setEditedStoryboardData(null)
    setStoryboardImageFile(null)
    setStoryboardEditMode('none')
    setWorkflowLoading(true)
    setIsRegeneratingStoryboard(indexToSave)
    setIsRegeneratingSceneVideo(null)
    // 不保留原图：先清空旧分镜与下游视频，分镜占位显示生成中，视频占位先显示等待（走到视频阶段再显示生成中）
    setStoryboardImages((prev) => {
      const next = [...prev]
      if (next[indexToSave]) {
        const cur = next[indexToSave] as any
        next[indexToSave] = { sceneId: cur?.sceneId, sceneIndex: indexToSave, url: '', imageUrl: '', thumbnailUrl: '', firstFrameUrl: '', lastFrameUrl: '', error: undefined, isGenerating: true }
      }
      return next
    })
    setSceneVideos((prev: any[]) => {
      const next = [...(prev || [])]
      next[indexToSave] = { sceneId: (scene as any)?.id, sceneIndex: indexToSave, videoUrl: '', prompt: (scene as any)?.sceneVideoPrompt || '' }
      return next
    })
    setVideoData(null)
    const group = generateVersionGroupId()
    try {
      await beginLocalEdit(group, {
        kind: 'storyboard', itemId: scene.id, frame, imageUrl,
        prompt: changedPrompt ? prompt : undefined,
      })
      // beginLocalEdit 已用版本草稿清空旧分镜与下游视频，靠 isRegenerating 标志显示生成中占位（不保留原图）
      let newUrl = imageUrl
      let generated
      if (!imageUrl) {
        const results = await runStoryboardStage(scriptData.scenes, {
          characterData, consolePrefix: '[edit-storyboard]', versionGroupId: group,
          sceneIndices: [indexToSave], sceneOverrides: { [indexToSave]: { ...scene, [promptKey]: prompt } },
          regenerateFrameType: frame, aspectRatio: scene.aspectRatio || aspectRatio,
        })
        generated = results[indexToSave]
        newUrl = generated.url
      }

      // 不保留原图：只用新结果组装（被编辑帧用新图，未编辑的另一帧沿用编辑前快照，避免整卡被清空）
      const updatedBoard = {
        ...((generated as any) || {}),
        sceneId: scene.id, sceneIndex: indexToSave,
        url: newUrl,
        imageUrl: newUrl,
        thumbnailUrl: newUrl,
        firstFrameUrl: frame === 'last' ? ((original as any)?.firstFrameUrl || (original as any)?.url || '') : ((generated as any)?.firstFrameUrl || newUrl),
        lastFrameUrl: frame === 'first' ? ((original as any)?.lastFrameUrl || '') : frame === 'last' ? newUrl : ((generated as any)?.lastFrameUrl || ''),
        ...(changedPrompt ? { [frame ? promptKey : 'prompt']: prompt } : {}),
        error: undefined, isGenerating: undefined,
      }
      // 函数式更新，避免闭包里的 storyboardImages 是旧数组导致旧图闪回；失败不恢复原图，保持清空占位 + 生成中/错误态
      setStoryboardImages((prev: any[]) => {
        const next = [...(prev || [])]
        next[indexToSave] = updatedBoard
        return next
      })
      setIsRegeneratingStoryboard(null)
      const sparseBoards: any[] = []
      sparseBoards[indexToSave] = updatedBoard
      await regenerateCorrespondingSceneVideo(indexToSave, sparseBoards, group)
      if (frame) window.dispatchEvent(new CustomEvent('storyboard-saved', { detail: { index: indexToSave, data: updatedBoard, frameType: frame } }))
      toast({ title: t(imageUrl ? 'imageUpdated' : 'promptUpdated'), description: t('storyboardUpdated') })
    } catch (error) {
      const message = error instanceof Error ? error.message : t('retryLater')
      setWorkflowError(message)
      setStoryboardImages((prev) => {
        const next = [...prev]
        if (next[indexToSave]) {
          next[indexToSave] = { sceneId: scene.id, sceneIndex: indexToSave, url: '', imageUrl: '', thumbnailUrl: '', firstFrameUrl: '', lastFrameUrl: '', error: message, isGenerating: undefined }
        }
        return next
      })
      toast({ title: t('regenerationFailed'), description: message, variant: 'destructive' })
    } finally {
      setWorkflowLoading(false)
      setIsRegeneratingStoryboard(null)
      setIsRegeneratingSceneVideo(null)
    }
  }

  // 取消编辑分镜图
  const handleCancelEditStoryboard = () => {
    setIsEditingStoryboard(false)
    setEditingStoryboardIndex(null)
    setEditedStoryboardData(null)
    setStoryboardImageFile(null)
    setStoryboardEditMode('none')
  }

  // 重新生成对应的剧情视频和完整视频
  const regenerateCorrespondingSceneVideo = async (index: number, boards: any[], versionGroupId: string) => {
    setIsRegeneratingSceneVideo(index)
    const generated = await runSceneVideoStage(scriptData.scenes, {
      storyboardResults: boards, consolePrefix: '[edit-storyboard]', versionGroupId,
      sceneIndices: [index], waitForResume: false,
    })
    await waitForWorkflowResume()
    setSceneVideos((prev: any[]) => {
      const next = [...(prev || [])]
      next[index] = { ...(generated[index] as any), sceneId: scriptData.scenes[index]?.id, sceneIndex: index, error: undefined }
      return next
    })
    const clips = (() => {
      const base = Array.isArray(sceneVideos) ? [...sceneVideos] : []
      base[index] = { ...(generated[index] as any), sceneId: scriptData.scenes[index]?.id, sceneIndex: index, error: undefined }
      return base
    })()
    const finalVideo = await runVideoComposeStage(clips, {
      script: scriptData, projectId: currentProjectId || undefined,
      versionId: currentEditVersionId.current || undefined, versionGroupId,
    })
    if (!finalVideo?.url) throw new Error(t('videoComposeFailed'))
    setVideoData(finalVideo)
  }

    // 开始编辑场景视频
    const handleStartEditSceneVideo = (index: number) => {
      if (sceneVideos[index]) {
        setEditedSceneVideoData({ ...sceneVideos[index], prompt: sceneVideos[index].prompt || scriptData?.scenes[index]?.sceneVideoPrompt || '' })
        setEditingSceneVideoIndex(index)
        setIsEditingSceneVideo(true)
        setShowSceneVideoPreview(true)
      }
    }

    // 显示编辑剧情视频保存确认弹窗
    const handleShowSaveEditSceneVideoDialog = () => {
      setShowSaveEditSceneVideoDialog(true)
    }

  const handleConfirmSaveEditedSceneVideo = async () => {
    const index = editingSceneVideoIndex
    const prompt = editedSceneVideoData?.prompt?.trim() || ''
    setShowSaveEditSceneVideoDialog(false)
    if (index === null || !scriptData) return
    const scene = scriptData.scenes[index]
    if (!prompt || prompt === (sceneVideos[index]?.prompt || scene.sceneVideoPrompt || '').trim()) {
      toast({ title: t('noChanges') })
      return
    }
    setIsEditingSceneVideo(false)
    setShowSceneVideoPreview(false)
    setEditedSceneVideoData(null)
    setEditingSceneVideoIndex(null)
    setWorkflowLoading(true)
    setIsRegeneratingSceneVideo(index)
    // 不保留原视频：先清空旧视频，靠占位显示生成中
    setSceneVideos((prev: any[]) => {
      const next = [...(prev || [])]
      next[index] = { sceneId: (scene as any)?.id, sceneIndex: index, videoUrl: '', prompt }
      return next
    })
    setVideoData(null)
    const versionGroupId = generateVersionGroupId()
    try {
      await beginLocalEdit(versionGroupId, { kind: 'scene_video', itemId: scene.id, prompt })
      const generated = await runSceneVideoStage(scriptData.scenes, {
        storyboardResults: storyboardImages, consolePrefix: '[edit-scene-video]', versionGroupId,
        sceneIndices: [index], sceneOverrides: { [index]: { ...scene, sceneVideoPrompt: prompt } },
        aspectRatio: editedSceneVideoData?.aspectRatio || aspectRatio,
      })
      setSceneVideos((prev: any[]) => {
        const next = [...(prev || [])]
        next[index] = { ...(generated[index] as any), sceneId: (scene as any)?.id, sceneIndex: index, error: undefined }
        return next
      })
      const clips = (() => {
        const base = Array.isArray(sceneVideos) ? [...sceneVideos] : []
        base[index] = { ...(generated[index] as any), sceneId: (scene as any)?.id, sceneIndex: index, error: undefined }
        return base
      })()
      setIsRegeneratingSceneVideo(null)
      const finalVideo = await runVideoComposeStage(clips, {
        script: scriptData, projectId: currentProjectId || undefined,
        versionId: currentEditVersionId.current || undefined, versionGroupId, useAbortSignal: false,
      })
      if (!finalVideo?.url) throw new Error(t('videoComposeFailed'))
      setVideoData(finalVideo)
      toast({ title: t('finalVideoRecomposed'), description: t('sceneVideosAndFinalUpdated') })
    } catch (error) {
      const message = error instanceof Error ? error.message : t('retryLater')
      setWorkflowError(message)
      toast({ title: t('regenerateFailed'), description: message, variant: 'destructive' })
    } finally {
      setIsRegeneratingSceneVideo(null)
      setWorkflowLoading(false)
    }
  }

    // 取消编辑场景视频
    const handleCancelEditSceneVideo = () => {
      setIsEditingSceneVideo(false)
      setEditingSceneVideoIndex(null)
      setEditedSceneVideoData(null)
    }

  // 处理主角图片上传
  const handleCharacterImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // 检查文件类型
    if (!file.type.startsWith('image/')) {
      toast({
        title: t("fileTypeError"),
        description: t("pleaseUploadImageFile"),
        variant: "destructive",
      })
      return
    }

    // 检查文件大小
    const sizeLimit = getFileSizeLimit()
    if (file.size > sizeLimit) {
      handleFileSizeExceeded()
      return
    }

    setCharacterImageFile(file)
    setIsUploadingCharacterImage(true)

    // 直接上传，不显示本地预览
    ;(async () => {
      // 读取文件为 base64
      const reader = new FileReader()
      const dataUrl: string = await new Promise((resolve, reject) => {
        reader.onerror = () => reject(new Error("File read error"))
        reader.onload = () => resolve(String(reader.result))
        reader.readAsDataURL(file)
      })
      const base64Data = dataUrl.split(',')[1]

      // 检查存储空间
      const { available, storageInfo } = await checkStorageAvailable(file.size)
      if (!available && storageInfo) {
        handleStorageLimitExceeded(storageInfo)
        setIsUploadingCharacterImage(false)
        return
      }

      try {
        // 上传到服务器
        const uploadResponse = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            contentType: file.type,
            data: base64Data
          })
        })

        if (!uploadResponse.ok) {
          const data = await uploadResponse.json().catch(() => ({}))
          throw new Error(data.message || t('uploadFailed'))
        }

        const uploadResult = await uploadResponse.json()

        // 上传成功，显示预览
        setEditedCharacterData({
          ...editedCharacterData,
          imageUrl: uploadResult.url,
          thumbnailUrl: uploadResult.url
        })
        setCharacterEditMode('image') // 设置为图片编辑模式
        setIsUploadingCharacterImage(false)
      } catch (error) {
        setIsUploadingCharacterImage(false)
        toast({
          title: t("uploadFailed"),
          description: error instanceof Error ? error.message : t("pleaseRetry"),
          variant: "destructive",
        })
      }
    })()
  }

  // 处理主角图片URL输入
  const handleCharacterImageUrl = (url: string) => {
    if (!url.trim()) return

    setEditedCharacterData({
      ...editedCharacterData,
      imageUrl: url,
      thumbnailUrl: url
    })
  }

  // 处理粘贴图片
  const handleCharacterImagePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return

    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile()
        if (file) {
          // 检查文件大小
          const sizeLimit = getFileSizeLimit()
          if (file.size > sizeLimit) {
            handleFileSizeExceeded()
            return
          }

          setCharacterImageFile(file)
          setIsUploadingCharacterImage(true)

          // 直接上传，不显示本地预览
          ;(async () => {
            const reader = new FileReader()
            const dataUrl: string = await new Promise((resolve, reject) => {
              reader.onerror = () => reject(new Error("File read error"))
              reader.onload = () => resolve(String(reader.result))
              reader.readAsDataURL(file)
            })
            const base64Data = dataUrl.split(',')[1]

            // 检查存储空间
            const { available, storageInfo } = await checkStorageAvailable(file.size)
            if (!available && storageInfo) {
              handleStorageLimitExceeded(storageInfo)
              setIsUploadingCharacterImage(false)
              return
            }

            try {
              const uploadResponse = await fetch('/api/upload', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  filename: file.name || 'pasted-image.png',
                  contentType: file.type || 'image/png',
                  data: base64Data
                })
              })

              if (!uploadResponse.ok) {
                const data = await uploadResponse.json().catch(() => ({}))
                throw new Error(data.message || t('uploadFailed'))
              }

              const uploadResult = await uploadResponse.json()

              setEditedCharacterData({
                ...editedCharacterData,
                imageUrl: uploadResult.url,
                thumbnailUrl: uploadResult.url
              })
              setIsUploadingCharacterImage(false)
            } catch (error) {
              setIsUploadingCharacterImage(false)
              toast({
                title: t("uploadFailed"),
                description: error instanceof Error ? error.message : t("pleaseRetry"),
                variant: "destructive",
              })
            }
          })()
        }
        break
      }
    }
  }

  // 处理分镜图图片上传
  const handleStoryboardImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // 检查文件类型
    if (!file.type.startsWith('image/')) {
      toast({
        title: t("fileTypeError"),
        description: t("pleaseUploadImageFile"),
        variant: "destructive",
      })
      return
    }

    // 检查文件大小
    const sizeLimit = getFileSizeLimit()
    if (file.size > sizeLimit) {
      handleFileSizeExceeded()
      return
    }

    setStoryboardImageFile(file)
    setIsUploadingStoryboardImage(true)

    // 直接上传，不显示本地预览
    ;(async () => {
      const reader = new FileReader()
      const dataUrl: string = await new Promise((resolve, reject) => {
        reader.onerror = () => reject(new Error("File read error"))
        reader.onload = () => resolve(String(reader.result))
        reader.readAsDataURL(file)
      })
      const base64Data = dataUrl.split(',')[1]

      // 检查存储空间
      const { available, storageInfo } = await checkStorageAvailable(file.size)
      if (!available && storageInfo) {
        handleStorageLimitExceeded(storageInfo)
        setIsUploadingStoryboardImage(false)
        return
      }

      try {
        const uploadResponse = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            contentType: file.type,
            data: base64Data
          })
        })

        if (!uploadResponse.ok) {
          const data = await uploadResponse.json().catch(() => ({}))
          throw new Error(data.message || t('uploadFailed'))
        }

        const uploadResult = await uploadResponse.json()

        // 上传成功，显示预览
        setEditedStoryboardData({
          ...editedStoryboardData,
          url: uploadResult.url
        })
        // 用户上传图片时设置为 image 模式（用于 UI 禁用 Prompt 输入框）
        setStoryboardEditMode('image')
        setIsUploadingStoryboardImage(false)
      } catch (error) {
        setIsUploadingStoryboardImage(false)
        toast({
          title: t("uploadFailed"),
          description: error instanceof Error ? error.message : t("pleaseRetry"),
          variant: "destructive",
        })
      }
    })()
  }

  // 处理粘贴分镜图图片
  const handleStoryboardImagePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return

    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile()
        if (file) {
          // 检查文件大小
          const sizeLimit = getFileSizeLimit()
          if (file.size > sizeLimit) {
            handleFileSizeExceeded()
            return
          }

          setStoryboardImageFile(file)
          setIsUploadingStoryboardImage(true)

          // 直接上传，不显示本地预览
          ;(async () => {
            const reader = new FileReader()
            const dataUrl: string = await new Promise((resolve, reject) => {
              reader.onerror = () => reject(new Error("File read error"))
              reader.onload = () => resolve(String(reader.result))
              reader.readAsDataURL(file)
            })
            const base64Data = dataUrl.split(',')[1]

            // 检查存储空间
            const { available, storageInfo } = await checkStorageAvailable(file.size)
            if (!available && storageInfo) {
              handleStorageLimitExceeded(storageInfo)
              setIsUploadingStoryboardImage(false)
              return
            }

            try {
              const uploadResponse = await fetch('/api/upload', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  filename: file.name || 'pasted-image.png',
                  contentType: file.type || 'image/png',
                  data: base64Data
                })
              })

              if (!uploadResponse.ok) {
                const data = await uploadResponse.json().catch(() => ({}))
                throw new Error(data.message || t('uploadFailed'))
              }

              const uploadResult = await uploadResponse.json()

              setEditedStoryboardData({
                ...editedStoryboardData,
                url: uploadResult.url
              })
              // 用户上传图片时设置为 image 模式
              setStoryboardEditMode('image')
              setIsUploadingStoryboardImage(false)
            } catch (error) {
              setIsUploadingStoryboardImage(false)
              toast({
                title: t("uploadFailed"),
                description: error instanceof Error ? error.message : t("pleaseRetry"),
                variant: "destructive",
              })
            }
          })()
        }
        break
      }
    }
  }

  // TODO: 测试阶段暂时注释积分获取，正式上线时取消注释
  useEffect(() => {
    // 获取当前用户积分
    // const fetchPoints = async () => {
    //   try {
    //     const res = await fetch("/api/user/points")
    //     if (!res.ok) return
    //     const json = await res.json()
    //     if (json?.success && json?.data?.points != null) {
    //       setCurrentPoints(Number(json.data.points))
    //     }
    //   } catch (err) {
    //     console.error("fetch points error:", err)
    //   }
    // }

    // if (status === "authenticated") {
    //   fetchPoints()
    // }
  }, [status])

  // 获取文件类型分类
  const getFileType = (file: File): "image" | "audio" | "video" => {
    if (file.type.startsWith("image/")) return "image"
    if (file.type.startsWith("audio/")) return "audio"
    if (file.type.startsWith("video/")) return "video"
    return "image" // 默认当作图片
  }

  // 获取上传文件大小限制 (字节)
  const getFileSizeLimit = (): number => {
    // 未登录或加载中：默认限制 10MB
    if (!subscriptionPlan) {
      return 10 * 1024 * 1024 // 10MB
    }
    // Annual 无限制，返回一个很大的值
    if (subscriptionPlan === 'annual') {
      return 500 * 1024 * 1024 // 500MB 作为无限制的合理上限
    }
    // Pro: 100MB
    if (subscriptionPlan === 'pro') {
      return 100 * 1024 * 1024
    }
    // Trial: 50MB
    if (subscriptionPlan === 'trial') {
      return 50 * 1024 * 1024
    }
    // Free 或其他：10MB
    return 10 * 1024 * 1024
  }

  // 获取文件大小超限提示
  const getFileSizeExceededMessage = (type: "image" | "audio" | "video"): { title: string; description: string } => {
    const limit = getFileSizeLimit()
    const limitMB = Math.round(limit / (1024 * 1024))
    let limitText = `${limitMB}MB`

    // Annual 显示无限制
    if (subscriptionPlan === 'annual') {
      limitText = t("noLimit")
    }

    const typeText = type === "image" ? t("image") : (type === "audio" ? t("audio") : t("video"))
    return {
      title: t("fileTooLarge"),
      description: t("fileSizeExceeded", { type: typeText, limit: limitText })
    }
  }

  // 处理文件大小超限 - 打开弹窗
  const handleFileSizeExceeded = () => {
    const limitMB = Math.round(getFileSizeLimit() / (1024 * 1024))
    if (subscriptionPlan === 'annual') {
      // Annual 不应该超限，这只是保底处理
      toast({
        title: t("fileTooLarge"),
        description: t("uploadFailed"),
        variant: "destructive",
      })
      return
    }
    setFileSizeLimitMB(limitMB)
    setShowFileSizeLimitDialog(true)
  }

  // 获取存储空间信息
  const fetchStorageInfo = async () => {
    try {
      const res = await fetch("/api/library/storage")
      if (res.ok) {
        const data = await res.json()
        return {
          usedStorage: data.usedStorage,
          storageLimit: data.storageLimit,
          availableStorage: data.storageLimit - data.usedStorage,
        }
      }
    } catch (err) {
      console.error("获取存储空间失败:", err)
    }
    return null
  }

  // 检查存储空间是否足够
  const checkStorageAvailable = async (totalFileSize: number): Promise<{ available: boolean; storageInfo?: { usedStorage: number; storageLimit: number; availableStorage: number } }> => {
    // Annual 无限制
    if (subscriptionPlan === 'annual') {
      return { available: true }
    }

    const storageInfo = await fetchStorageInfo()
    if (!storageInfo) {
      return { available: true } // 获取失败时允许上传
    }

    if (totalFileSize > storageInfo.availableStorage) {
      return { available: false, storageInfo }
    }

    return { available: true, storageInfo }
  }

  // 处理存储空间不足 - 打开弹窗
  const handleStorageLimitExceeded = (storageInfo: { usedStorage: number; storageLimit: number; availableStorage: number }) => {
    setStorageLimitInfo(storageInfo)
    setShowStorageLimitDialog(true)
  }

  const uploadFiles = async (files: File[]) => {
    const totalSize = files.reduce((sum, file) => sum + file.size, 0)
    const { available, storageInfo } = await checkStorageAvailable(totalSize)
    if (!available && storageInfo) {
      handleStorageLimitExceeded(storageInfo)
      return
    }
    await Promise.all(files.map(async file => {
      if (file.size > getFileSizeLimit()) {
        handleFileSizeExceeded()
        return
      }
      const type = getFileType(file)
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
      const localUrl = URL.createObjectURL(file)
      if (type === 'image') onImageUpload?.(file)
      setUploadingItems(prev => [...prev, { id, filename: file.name, localUrl, status: 'uploading', type }])
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = () => reject(new Error('File read error'))
          reader.onload = () => resolve(String(reader.result))
          reader.readAsDataURL(file)
        })
        const match = dataUrl.match(/^data:(.+);base64,(.+)$/)
        if (!match) throw new Error('Invalid file data')
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, contentType: match[1], data: match[2], assetType: type }),
        })
        const result = await res.json()
        if (!res.ok || !result.url) throw new Error(result.message || t('uploadFailed'))
        // 仅更新仍在列表中的记录，删除后到达的上传回调无法重新添加素材。
        setUploadingItems(prev => prev.map(item =>
          item.id === id ? { ...item, status: 'done', url: result.url, localUrl: '' } : item))
        URL.revokeObjectURL(localUrl)
      } catch (error) {
        console.error('Upload error:', error)
        setUploadingItems(prev => prev.map(item => item.id === id ? { ...item, status: 'error' } : item))
      }
    }))
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    void uploadFiles(files)
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
    // close upload popover after selecting files
    setShowUploadPopover(false)
  }

  /**
   * 点击发送时校验已上传/上传中的视频/音频文件是否符合 Seedance/Kling 约束。
   * - 探测每个文件的元数据（时长/宽高/像素/帧率）
   * - 校验数量上限与总时长（Kling 标准版：视频<=5/音频 voices<=3，视频 2-30s；Flash：视频<=5合计2-20s，不支持独立音频）
   * - 不通过返回失败原因，全部通过返回 ok
   */
  const validateSeedanceMedia = async (
    items: WorkflowUploadingItem[],
    t: (key: string, opts?: any) => string,
    videoModel?: string,
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    const LIMITS = getMediaLimits(videoModel)
    const probed: Array<{ item: WorkflowUploadingItem; meta: MediaMeta | null; err?: string }> = []
    for (const it of items) {
      const src = it.url || it.localUrl
      if (!src) {
        probed.push({ item: it, meta: null, err: "no source" })
        continue
      }
      try {
        const meta = await probeMediaUrl(src, it.type as "video" | "audio")
        probed.push({ item: it, meta })
      } catch (e: any) {
        probed.push({ item: it, meta: null, err: e?.message || String(e) })
      }
    }

    const videoItems = probed.filter((p) => p.item.type === "video")
    const audioItems = probed.filter((p) => p.item.type === "audio")

    if (videoModel === "kling4Flash" && audioItems.length > 0) {
      return {
        ok: false,
        message: t("videoModelMediaLockedTooltip"),
      }
    }

    if (videoModel === "geminiOmni" && audioItems.length > 0) {
      return {
        ok: false,
        message: t("videoModelMediaLockedTooltip"),
      }
    }

    if (videoItems.length > LIMITS.video.maxCount) {
      return {
        ok: false,
        message: t("mediaValidationVideoCount", {
          max: LIMITS.video.maxCount,
          got: videoItems.length,
        }),
      }
    }
    if (audioItems.length > LIMITS.audio.maxCount) {
      return {
        ok: false,
        message: t("mediaValidationAudioCount", {
          max: LIMITS.audio.maxCount,
          got: audioItems.length,
        }),
      }
    }

    const totalVideoDur = videoItems.reduce((s, p) => s + (p.meta?.duration || 0), 0)
    const totalAudioDur = audioItems.reduce((s, p) => s + (p.meta?.duration || 0), 0)
    if (totalVideoDur > LIMITS.video.maxTotalDuration + 0.01) {
      return {
        ok: false,
        message: t("mediaValidationVideoTotalDuration", {
          max: LIMITS.video.maxTotalDuration,
          got: totalVideoDur.toFixed(1),
        }),
      }
    }
    if (totalAudioDur > LIMITS.audio.maxTotalDuration + 0.01) {
      return {
        ok: false,
        message: t("mediaValidationAudioTotalDuration", {
          max: LIMITS.audio.maxTotalDuration,
          got: totalAudioDur.toFixed(1),
        }),
      }
    }

    for (const p of probed) {
      if (!p.meta) {
        return {
          ok: false,
          message: t("mediaValidationProbeFailed", { filename: p.item.filename, err: p.err }),
        }
      }
      const err =
        p.item.type === "video"
          ? validateVideoMeta(p.meta, LIMITS)
          : p.item.type === "audio"
          ? validateAudioMeta(p.meta, LIMITS)
          : null
      if (err) {
        return {
          ok: false,
          message: t("mediaValidationFileFailed", {
            filename: p.item.filename,
            type: p.item.type,
            reason: err.message,
          }),
        }
      }
    }
    return { ok: true }
  }

  const addImageUrl = (value: string) => {
    const url = value.trim()
    if (!url) return
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    setUploadingItems(prev => prev.some(item => item.type === 'image' && item.url === url) ? prev :
      [...prev, { id, url, type: 'image', status: 'done', localUrl: '', filename: '' }])
  }

  const removeUpload = (id: string) => {
    const item = uploadingItems.find(item => item.id === id)
    if (item?.localUrl) URL.revokeObjectURL(item.localUrl)
    setUploadingItems(prev => prev.filter(item => item.id !== id))
  }

  const handleAddLink = () => {
    if (linkInput.trim()) {
      addImageUrl(linkInput.trim())
      setLinkInput("")
      setShowLinkInput(false)
    }
  }

  const handleLinkInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault()
      handleAddLink()
    }
  }

  const [previewIndex, setPreviewIndex] = useState<number | null>(null)
  const [showLinkInput, setShowLinkInput] = useState(false)
  const [linkInput, setLinkInput] = useState("")

  // 视频模型映射
  const [videoModel, setVideoModel] = useState<string>("auto") // auto/geminiOmni/seedance25/seedance25Flash/seedance2Fast/seedance2Mini/seedance2/kling3/kling4Flash/kling45Preview/happyHorse/happyWan/happyWanPrime/wan30/wan30Prime/minimaxH3
  const [generationMode, setGenerationMode] = useState<string>("auto") // auto/first-last-frame

  // 上传视频/音频时，强制只允许 seedance2 / seedance2Fast / seedance2Mini / seedance25 / seedance25Flash / kling3 / kling4Flash / geminiOmni（geminiOmni/kling4Flash 仅视频）；当前模型不兼容则自动切换
  // Kling 4.5 Preview 仅支持首/尾帧图片，不支持媒体参考，同样需要自动切换
  const hasVideo = uploadingItems.some((it) => it.type === "video")
  const hasAudio = uploadingItems.some((it) => it.type === "audio")
  const hasMedia = hasVideo || hasAudio
  useEffect(() => {
    if (hasMedia) {
      if (videoModel !== "seedance2" && videoModel !== "seedance2Fast" && videoModel !== "seedance2Mini" && videoModel !== "seedance25" && videoModel !== "seedance25Flash" && videoModel !== "kling3" && videoModel !== "kling4Flash" && videoModel !== "geminiOmni") {
        setVideoModel("seedance25")
      } else if (hasAudio && (videoModel === "geminiOmni" || videoModel === "kling4Flash")) {
        setVideoModel("seedance25")
      }
    }
  }, [hasMedia, hasAudio])

  // 视频风格映射
  const [videoStyle, setVideoStyle] = useState<string>("auto")
  const [showSettingsPopover, setShowSettingsPopover] = useState(false)

  // ========== 产物生成器 ==========
  const { generateCharacterForSingle, generateStoryboardForScene, generateSceneVideoForScene } =
    useWorkflowGenerators({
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
    })

  // ========== 工作流流水线（主角 → 分镜图 → 剧情视频 → 完整视频） ==========
  // 四条流程（首次生成 / 重新生成 / 编辑后自动重生成 / 恢复继续）共用同一套阶段逻辑
  const {
    runCharacterStage,
    runStoryboardStage,
    runSceneVideoStage,
    runVideoComposeStage,
  } = useWorkflowPipeline({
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
  })

  const openPreviewAt = (index: number) => {
    if (index < 0 || index >= imageUrls.length) return
    if (previewImage) {
      // no object URL to revoke when previewing remote images, just clear state
      setPreviewImage(null)
    }
    const url = imageUrls[index]
    setPreviewImage(url)
    setPreviewIndex(index)
    if (typeof window !== "undefined") {
      document.body.classList.add("preview-open")
    }
  }

  const openPreview = (url: string) => {
    const idx = imageUrls.findIndex((u) => u === url)
    if (idx !== -1) openPreviewAt(idx)
  }

  const closePreview = () => {
    if (previewImage) {
      setPreviewIndex(null)
      setPreviewImage(null)
      if (typeof window !== "undefined") {
        document.body.classList.remove("preview-open")
      }
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items
    if (!items) return

    const files: File[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const file = item.getAsFile()
      if (file) files.push(file)
    }
    if (files.length === 0) return

    // 支持图片、音频、视频
    const validFiles = files.filter((f) => {
      const type = f.type.startsWith("image/") || f.type.startsWith("audio/") || f.type.startsWith("video/")
      return type
    })
    const invalidCount = files.length - validFiles.length
    if (invalidCount > 0) {
      toast({
        title: t("fileTypeError"),
        description: t("invalidFileType"),
        variant: "destructive",
      })
    }
    if (validFiles.length === 0) return

    // prevent default paste behavior when files are present
    e.preventDefault()

    void uploadFiles(validFiles)
  }

  const characterCount = message.length

  // ========== 工作流 Context ==========
  // 把分散的 useState 与处理函数组装成一份契约，供各步骤组件通过
  // useWorkflow() 读取，避免把 40+ 个 props 逐层下传。
  const workflowState: WorkflowState = {
    workflowStep,
    workflowLoading,
    workflowError,
    workflowPaused,
    isGenerating,
    scriptData,
    characterData,
    storyboardImages,
    sceneVideos,
    videoData,
    currentProjectId,
    isEditingScript,
    editedScriptData,
    isEditingCharacter,
    editedCharacterData,
    isEditingSceneVideo,
    editingSceneVideoIndex,
    editedSceneVideoData,
    isEditingStoryboard,
    editingStoryboardIndex,
    editedStoryboardData,
    editingFrameType,
    characterEditMode,
    storyboardEditMode,
    isRegeneratingStoryboard,
    isRegeneratingSceneVideo,
    isRegeneratingCharacterId,
    isUploadingCharacterImage,
    isUploadingStoryboardImage,
    characterImageFile,
    storyboardImageFile,
    downloadingKey,
    downloadProgress,
    storyboardCarouselPositions,
    showScriptPreview,
    showCharacterPreview,
    showStoryboardPreview,
    showSceneVideoPreview,
    showRegenerateCharacterDialog,
    showSaveEditCharacterDialog,
    showRegenerateStoryboardDialog,
    showSaveEditStoryboardDialog,
    showRegenerateScriptDialog,
    showRegenerateSceneVideoDialog,
    showSaveEditSceneVideoDialog,
    showLibraryDialog,
    showLinkInput,
    showPurchaseDialog,
    showPricingInline,
    showFileSizeLimitDialog,
    showStorageLimitDialog,
    showMediaValidationDialog,
    characterToRegenerate,
    storyboardToRegenerate,
    sceneVideoToRegenerate,
    mediaValidationMessage,
    fileSizeLimitMB,
    storageLimitInfo,
    purchaseDialogType,
    currentPoints,
    message,
    imageUrls,
    uploadingItems,
    videoUrls,
    audioUrls,
    previewImage,
    previewIndex,
    aspectRatio,
    duration,
    videoModel,
    generationMode,
    videoStyle,
    linkInput,
    showUploadPopover,
    showSettingsPopover,
    showInputBox,
  }

  const workflowActions: WorkflowActions = {
    openScriptPreview: () => setShowScriptPreview(true),
    openCharacterPreview: (character) => {
      setEditedCharacterData(character)
      setIsEditingCharacter(false)
      setShowCharacterPreview(true)
    },
    openStoryboardPreview: (index) => {
      setEditingStoryboardIndex(index)
      setIsEditingStoryboard(false)
      setShowStoryboardPreview(true)
    },
    openSceneVideoPreview: (index) => {
      const target = sceneVideos.find((v: any) => v?.sceneIndex === index) || sceneVideos[index]
      setEditedSceneVideoData(target)
      setEditingSceneVideoIndex(index)
      setIsEditingSceneVideo(false)
      setShowSceneVideoPreview(true)
    },
    handleShowRegenerateScriptDialog,
    handleConfirmRegenerateScript,
    handleShowRegenerateCharacterDialog,
    handleConfirmRegenerateCharacter,
    handleStartEditCharacter,
    handleShowSaveEditCharacterDialog,
    handleConfirmSaveEditedCharacter,
    handleCancelEditCharacter,
    handleCharacterImageUpload,
    handleCharacterImagePaste,
    handleShowRegenerateStoryboardDialog,
    handleShowRegenerateSingleFrame,
    regenerateSingleFrame,
    handleConfirmRegenerateStoryboard,
    handleStartEditStoryboard,
    handleShowSaveEditStoryboardDialog,
    handleConfirmSaveEditedStoryboard,
    handleCancelEditStoryboard,
    handleStoryboardImageUpload,
    handleStoryboardImagePaste,
    handleShowRegenerateSceneVideoDialog,
    handleConfirmRegenerateSceneVideo,
    handleStartEditSceneVideo,
    handleShowSaveEditSceneVideoDialog,
    handleConfirmSaveEditedSceneVideo,
    handleCancelEditSceneVideo,
    handleDownloadFile,
    openUpgradeDialog: () => {
      // 延迟一下再触发，避免与当前弹窗关闭动画冲突
      setTimeout(() => {
        pricingDialogTriggerRef.current?.click()
      }, 100)
    },
    handlePauseResumeWorkflow,
    handleResumeContinue,
    setStoryboardCarouselPosition: (index, position) =>
      setStoryboardCarouselPositions((prev) => ({ ...prev, [index]: position })),
    handleAddLink,
    handleLinkInputKeyDown,
    handlePaste,
    handleKeyDown,
    handleSend,
    handleFileSelect,
    addImageUrl,
    removeUpload,
    openPreviewAt,
    openPreview,
    closePreview,
    fetchStorageInfo,
    getFileSizeLimit,
  }

  const workflowSetters: WorkflowSetters = {
    setIsEditingScript,
    setEditedScriptData,
    setShowScriptPreview,
    setIsEditingCharacter,
    setEditedCharacterData,
    setCharacterEditMode,
    setCharacterImageFile,
    setShowCharacterPreview,
    setIsEditingStoryboard,
    setEditingStoryboardIndex,
    setEditedStoryboardData,
    setStoryboardEditMode,
    setStoryboardImageFile,
    setShowStoryboardPreview,
    setIsEditingSceneVideo,
    setEditingSceneVideoIndex,
    setEditedSceneVideoData,
    setShowSceneVideoPreview,
    setShowRegenerateCharacterDialog,
    setShowSaveEditCharacterDialog,
    setShowRegenerateStoryboardDialog,
    setShowSaveEditStoryboardDialog,
    setShowRegenerateScriptDialog,
    setShowRegenerateSceneVideoDialog,
    setShowSaveEditSceneVideoDialog,
    setShowPurchaseDialog,
    setShowPricingInline,
    setShowFileSizeLimitDialog,
    setShowStorageLimitDialog,
    setShowMediaValidationDialog,
    setMediaValidationMessage,
    setShowLibraryDialog,
    setShowLinkInput,
    setLinkInput,
    setMessage,
    setPreviewImage,
    setPreviewIndex,
    setAspectRatio,
    setDuration,
    setVideoModel,
    setGenerationMode,
    setVideoStyle,
    setShowUploadPopover,
    setShowSettingsPopover,
    setStorageLimitInfo,
    setIsSignInDialogOpen,
  }

  const workflowContextValue = {
    state: workflowState,
    actions: workflowActions,
    setters: workflowSetters,
    refs: {
      characterImageInputRef,
      storyboardImageInputRef,
      pricingDialogTriggerRef,
      fileInputRef,
      textareaRef,
    },
  }

  return (
    <WorkflowProvider value={workflowContextValue}>
    <div className="w-full h-full flex items-center justify-center p-4 md:p-8 pb-16">
      <div className="w-full max-w-full px-2 md:px-0">
        <div className="relative">
          {showInputBox && (
            <WorkflowInputPanel placeholderText={placeholderText} />
          )}
        </div>

        {/* 工作流步骤展示 - 独立区域 */}
        {(workflowStep !== 'idle' || scriptData) && (
          <div className="w-full max-w-7xl -mt-24">
            <div className={cn(
              "rounded-[28px] bg-background/95 backdrop-blur-md border p-4 md:p-6 shadow-2xl shadow-primary/5",
              workflowPaused ? "border-orange-500/50 bg-orange-500/5" : "border-border"
            )}>
              <div className="space-y-4">
              {/* 步骤指示器 */}
              <WorkflowStepIndicator />

              {/* 步骤1: 剧情展示 */}
              <WorkflowStepScript />

              {/* 步骤2: 主角展示 */}
              <WorkflowStepCharacter />

              {/* 合并展示：每个剧情一行三栏（剧情详情 + 分镜图 + 剧情视频） */}
              <WorkflowSceneRows />

              {/* 步骤5: 完整视频展示（仅在已生成完整视频时显示） */}
              <WorkflowStepVideo />

              {/* 错误提示 */}
              {workflowError && (
                <div className="p-3 rounded-lg bg-destructive/10 border border-destructive text-destructive text-sm">
                  ❌ {workflowError}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <WorkflowLibraryDialog />

      <WorkflowLinkInputDialog />

      <WorkflowImagePreviewOverlay />

      </div>

      <WorkflowPurchaseDialog />

      <WorkflowFileSizeLimitDialog />

      <WorkflowStorageLimitDialog />

      <WorkflowMediaValidationDialog />

      {/* 订阅弹窗（使用PricingDialog组件） */}
      <PricingDialog>
        <button
          ref={pricingDialogTriggerRef}
          className="hidden"
          aria-hidden="true"
        >
          {t("upgrade")}
        </button>
      </PricingDialog>

      <WorkflowScriptPreviewDialog />

      <WorkflowCharacterPreviewDialog />

      <WorkflowStoryboardPreviewDialog />

      <WorkflowSceneVideoPreviewDialog />

      <WorkflowRegenerateCharacterDialog />

      <WorkflowSaveEditCharacterDialog />

      <WorkflowRegenerateStoryboardDialog />

      <WorkflowSaveEditStoryboardDialog />

      <WorkflowRegenerateScriptDialog />

      <WorkflowRegenerateSceneVideoDialog />

      <WorkflowSaveEditSceneVideoDialog />

      <SignInDialog open={isSignInDialogOpen} onOpenChange={setIsSignInDialogOpen} />
    </div>
    </WorkflowProvider>
  )
}
